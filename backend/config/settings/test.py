import os

os.environ.setdefault("DJANGO_SECRET_KEY", "test-only-secret-key-not-for-any-real-use")

from .base import *  # noqa: F403

DEBUG = False
# Docker tests use PostgreSQL. An opt-in local SQLite database lets the test
# suite run where the Compose services are unavailable.
if os.environ.get("KARFANSA_TEST_SQLITE") == "1":
    DATABASES = {"default": {"ENGINE": "django.db.backends.sqlite3", "NAME": ":memory:"}}

ALLOWED_HOSTS = ["testserver", "localhost"]
MANAGEMENT_ALLOWED_HOSTS = ["testserver", "localhost"]
MANAGEMENT_MFA_REQUIRED = False
API_DOCS_ENABLED = True
PHONE_OTP_EMAIL_FALLBACK = True

CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"

CELERY_TASK_ALWAYS_EAGER = True
CELERY_TASK_EAGER_PROPAGATES = True
