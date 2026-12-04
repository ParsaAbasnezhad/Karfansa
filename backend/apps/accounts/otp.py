"""Atomic cache counters and single-use, bounded OTP challenges."""

import hashlib
import hmac
import secrets

from django.conf import settings
from django.core.cache import cache
from django.http import HttpRequest

from apps.core.errors import ApiError


def digest_identifier(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def client_ip(request: HttpRequest) -> str:
    remote = request.META.get("REMOTE_ADDR", "")
    if remote in settings.AUTH_TRUSTED_PROXY_IPS:
        forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
        if forwarded:
            return forwarded.split(",", 1)[0].strip() or remote
    return remote


def increment_counter(key: str, *, window: int) -> int:
    # add (SET NX in Redis) retains the first attempt's expiry; incr is atomic.
    for _ in range(3):
        if cache.add(key, 1, timeout=window):
            return 1
        try:
            return int(cache.incr(key))
        except ValueError:
            # The key expired between add and incr.
            continue
    raise RuntimeError("Could not increment authentication rate counter")


def enforce_limit(key: str, *, limit: int, window: int, message: str) -> None:
    if increment_counter(key, window=window) > limit:
        raise ApiError(message, status_code=429, code="rate_limited", retry_after=window)


def _code_digest(nonce: str, code: str) -> str:
    return hmac.new(
        settings.SECRET_KEY.encode(), f"{nonce}:{code}".encode(), hashlib.sha256
    ).hexdigest()


def issue_challenge(key: str, code: str, *, ttl: int) -> None:
    nonce = secrets.token_urlsafe(16)
    cache.set(key, {"nonce": nonce, "digest": _code_digest(nonce, code)}, timeout=ttl)


def consume_challenge(key: str, code: str, *, ttl: int, invalid_message: str) -> None:
    payload = cache.get(key)
    if not isinstance(payload, dict):
        raise ApiError(invalid_message, status_code=400, code="invalid_code")
    nonce = payload.get("nonce")
    expected = payload.get("digest")
    if not isinstance(nonce, str) or not isinstance(expected, str):
        raise ApiError(invalid_message, status_code=400, code="invalid_code")
    attempt_key = f"{key}:attempts:{nonce}"
    used_key = f"{key}:used:{nonce}"
    max_attempts = settings.AUTH_OTP_VERIFY_MAX_ATTEMPTS
    if cache.get(used_key):
        raise ApiError(invalid_message, status_code=400, code="invalid_code")
    if increment_counter(attempt_key, window=ttl) > max_attempts:
        raise ApiError(invalid_message, status_code=400, code="invalid_code")
    submitted = _code_digest(nonce, code.strip())
    if not secrets.compare_digest(expected, submitted):
        raise ApiError(invalid_message, status_code=400, code="invalid_code")
    # add is atomic. Only one concurrent request can claim this challenge.
    if not cache.add(used_key, True, timeout=ttl):
        raise ApiError(invalid_message, status_code=400, code="invalid_code")
