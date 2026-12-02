"""Content-cache helpers for public geography / industry endpoints."""

from __future__ import annotations

from django.core.cache import cache

CACHE_VERSION_KEY = "geography:content_version:v1"
CACHE_TIMEOUT = 60 * 15  # 15 minutes


def content_version() -> int:
    version = cache.get(CACHE_VERSION_KEY)
    if version is None:
        cache.add(CACHE_VERSION_KEY, 1, timeout=None)
        version = cache.get(CACHE_VERSION_KEY) or 1
    return int(version)


def make_cache_key(prefix: str, *parts: object) -> str:
    suffix = ":".join("" if part is None else str(part) for part in parts)
    return f"{prefix}:v{content_version()}:{suffix}"


def get_cached(key: str):
    return cache.get(key)


def set_cached(key: str, value, *, timeout: int = CACHE_TIMEOUT) -> None:
    cache.set(key, value, timeout=timeout)


def invalidate_geography_content_cache() -> None:
    """Bump the shared version so all geography content keys miss on next read."""
    try:
        cache.incr(CACHE_VERSION_KEY)
    except ValueError:
        cache.set(CACHE_VERSION_KEY, (cache.get(CACHE_VERSION_KEY) or 1) + 1, timeout=None)
