"""Security helpers shared by native Django Admin and the management app."""

from __future__ import annotations

from django.core.cache import cache
from django.core.exceptions import PermissionDenied
from django.http import HttpRequest, HttpResponse, JsonResponse
from django.utils.deprecation import MiddlewareMixin

from apps.management.audit import audit_management, client_ip


def admin_login_rate_limit(request: HttpRequest, *, limit: int = 8, seconds: int = 900) -> bool:
    """Return True when the request is allowed; False when throttled."""
    ip = client_ip(request) or "unknown"
    key = f"admin:login:throttle:{ip}"
    for _ in range(3):
        if cache.add(key, 1, timeout=seconds):
            return True
        try:
            return int(cache.incr(key)) <= limit
        except ValueError:
            # The key expired between add and increment.
            continue
    raise RuntimeError("Could not increment admin login rate counter")


class AdminLoginThrottleMiddleware(MiddlewareMixin):
    """Preserve login rate limiting for native Django Admin password auth."""

    def process_request(self, request: HttpRequest) -> HttpResponse | None:
        if request.method != "POST" or not request.path.startswith("/admin/login"):
            return None
        if admin_login_rate_limit(request):
            return None
        audit_management(request, "admin.login.rate_limited", result="denied")
        return JsonResponse(
            {"detail": "تعداد تلاش‌های ورود بیش از حد مجاز است. کمی بعد دوباره تلاش کنید."},
            status=429,
        )


def prevent_privilege_escalation(request: HttpRequest, obj, cleaned_data: dict) -> None:
    """Block delegated admins from granting staff or superuser access."""
    actor = request.user
    if actor.is_superuser:
        return

    if obj is not None and getattr(obj, "is_superuser", False):
        raise PermissionDenied("Delegated administrators cannot modify superusers.")

    if cleaned_data.get("is_staff") and (obj is None or not obj.is_staff):
        raise PermissionDenied("Delegated administrators cannot grant staff access.")

    if cleaned_data.get("is_superuser"):
        raise PermissionDenied("Delegated administrators cannot grant superuser access.")

    if obj is not None and obj.pk == actor.pk and cleaned_data.get("is_staff") is False:
        raise PermissionDenied("Administrators cannot remove their own staff access.")
