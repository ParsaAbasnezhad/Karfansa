from concurrent.futures import ThreadPoolExecutor
from contextlib import suppress
from threading import Lock

import pytest
from django.conf import settings
from django.core.cache import cache

from apps.accounts import otp
from apps.core.errors import ApiError


def test_otp_verification_limit_is_atomic_under_concurrent_guesses(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    cache.clear()
    challenge_key = "auth-test:concurrent-otp"
    otp.issue_challenge(challenge_key, "123456", ttl=60)
    compare_count = 0
    lock = Lock()
    original_compare = otp.secrets.compare_digest

    def count_comparisons(expected: str, actual: str) -> bool:
        nonlocal compare_count
        with lock:
            compare_count += 1
        return original_compare(expected, actual)

    monkeypatch.setattr(otp.secrets, "compare_digest", count_comparisons)

    def guess(index: int) -> None:
        with suppress(ApiError):
            otp.consume_challenge(
                challenge_key,
                f"wrong-{index}",
                ttl=60,
                invalid_message="Invalid code",
            )

    with ThreadPoolExecutor(max_workers=32) as pool:
        list(pool.map(guess, range(32)))

    assert compare_count == settings.AUTH_OTP_VERIFY_MAX_ATTEMPTS
