"""Dependency checks used by the readiness endpoint."""

import logging
from dataclasses import dataclass

import redis
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.db import connection

from apps.seo.bundle import load_bundle

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class CheckResult:
    name: str
    ok: bool


def check_database() -> CheckResult:
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
    except Exception:
        logger.exception("Database readiness check failed")
        return CheckResult("database", ok=False)
    return CheckResult("database", ok=True)


def check_redis() -> CheckResult:
    try:
        client = redis.Redis.from_url(
            f"{settings.REDIS_URL}/0", socket_connect_timeout=2, socket_timeout=2
        )
        client.ping()
    except Exception:
        logger.exception("Redis readiness check failed")
        return CheckResult("redis", ok=False)
    return CheckResult("redis", ok=True)


def check_seo_frontend_bundle() -> CheckResult:
    try:
        load_bundle()
    except ImproperlyConfigured:
        logger.exception("SEO frontend bundle readiness check failed")
        return CheckResult("seo_frontend_bundle", ok=False)
    return CheckResult("seo_frontend_bundle", ok=True)


def run_checks() -> list[CheckResult]:
    results = [check_database(), check_redis()]
    if settings.SEO_BUNDLE_REQUIRED:
        results.append(check_seo_frontend_bundle())
    return results
