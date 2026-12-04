from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace

import pytest
from django.contrib import admin
from django.contrib.auth.models import Group
from django.core.cache import cache
from django.core.exceptions import PermissionDenied
from django.test import RequestFactory

from apps.accounts.admin import ProtectedGroupAdmin
from apps.accounts.models import User
from apps.management.admin_security import admin_login_rate_limit, prevent_privilege_escalation


def test_delegated_django_admin_cannot_grant_staff_or_group_access() -> None:
    request = RequestFactory().get("/admin/")
    request.user = SimpleNamespace(is_staff=True, is_superuser=False)
    account_admin = admin.site._registry[User]
    readonly_fields = set(account_admin.get_readonly_fields(request))

    assert {"is_staff", "is_superuser", "groups", "user_permissions"} <= readonly_fields
    group_admin = admin.site._registry[Group]
    assert isinstance(group_admin, ProtectedGroupAdmin)
    assert not group_admin.has_module_permission(request)
    assert not group_admin.has_add_permission(request)
    assert not group_admin.has_change_permission(request)
    assert not group_admin.has_delete_permission(request)
    with pytest.raises(PermissionDenied, match="staff access"):
        prevent_privilege_escalation(request, None, {"is_staff": True})


def test_admin_login_rate_limit_counts_concurrent_attempts_atomically() -> None:
    cache.clear()
    request_factory = RequestFactory()

    def attempt(_index: int) -> bool:
        request = request_factory.post(
            "/admin/login/",
            REMOTE_ADDR="203.0.113.76",
        )
        return admin_login_rate_limit(request, limit=8, seconds=60)

    with ThreadPoolExecutor(max_workers=32) as pool:
        allowed = list(pool.map(attempt, range(32)))

    assert sum(allowed) == 8
    assert cache.get("admin:login:throttle:203.0.113.76") == 32
