"""Native Django Admin registration for Control Center security models."""

from __future__ import annotations

from django.contrib import admin

from apps.core.admin import KarfansaModelAdmin, KarfansaTabularInline

from .models import (
    AdminAuditEvent,
    AdminObjectGrant,
    AdminProfile,
    AdminRole,
    AdminRoleAssignment,
    AdminSession,
)


class AdminRoleAssignmentInline(KarfansaTabularInline):
    model = AdminRoleAssignment
    extra = 0
    autocomplete_fields = ("user",)
    readonly_fields = ("assigned_at",)


@admin.register(AdminProfile)
class AdminProfileAdmin(KarfansaModelAdmin):
    list_display = (
        "user",
        "suspended",
        "mfa_confirmed",
        "session_epoch",
        "updated_at",
    )
    list_filter = ("suspended", "mfa_confirmed")
    search_fields = ("user__email", "user__first_name", "user__last_name")
    autocomplete_fields = ("user",)
    list_select_related = ("user",)
    readonly_fields = (
        "mfa_seed",
        "enrollment_code_hash",
        "recovery_code_hashes",
        "last_totp_step",
        "created_at",
        "updated_at",
    )
    fieldsets = (
        ("حساب", {"fields": ("user", "suspended", "session_epoch")}),
        (
            "مواد MFA (فقط خواندنی — ورود مرکز کنترل بدون MFA است)",
            {
                "classes": ("collapse",),
                "fields": (
                    "mfa_confirmed",
                    "mfa_seed",
                    "enrollment_code_hash",
                    "recovery_code_hashes",
                    "last_totp_step",
                ),
            },
        ),
        ("اقدامات فردی", {"fields": ("individual_actions",)}),
        ("زمان‌ها", {"fields": ("created_at", "updated_at")}),
    )


@admin.register(AdminRole)
class AdminRoleAdmin(KarfansaModelAdmin):
    list_display = ("name", "is_active", "created_at")
    list_filter = ("is_active",)
    search_fields = ("name", "description")
    readonly_fields = ("created_at",)
    inlines = (AdminRoleAssignmentInline,)
    fieldsets = (
        (None, {"fields": ("name", "description", "is_active")}),
        ("کدهای اقدام", {"fields": ("action_codes",)}),
        ("زمان‌ها", {"fields": ("created_at",)}),
    )


@admin.register(AdminRoleAssignment)
class AdminRoleAssignmentAdmin(KarfansaModelAdmin):
    list_display = ("user", "role", "assigned_at")
    list_filter = ("role",)
    search_fields = ("user__email", "role__name")
    autocomplete_fields = ("user", "role")
    list_select_related = ("user", "role")
    readonly_fields = ("assigned_at",)


@admin.register(AdminObjectGrant)
class AdminObjectGrantAdmin(KarfansaModelAdmin):
    list_display = ("user", "content_type", "object_id", "created_at")
    list_filter = ("content_type",)
    search_fields = ("user__email", "object_id")
    autocomplete_fields = ("user",)
    list_select_related = ("user", "content_type")
    readonly_fields = ("created_at",)


@admin.register(AdminSession)
class AdminSessionAdmin(KarfansaModelAdmin):
    list_display = (
        "user",
        "created_at",
        "last_seen_at",
        "expires_at",
        "revoked_at",
        "ip_address",
    )
    list_filter = ("revoked_at",)
    search_fields = ("user__email", "ip_address", "user_agent")
    list_select_related = ("user",)
    readonly_fields = (
        "user",
        "key_digest",
        "created_at",
        "last_seen_at",
        "expires_at",
        "revoked_at",
        "ip_address",
        "user_agent",
    )

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False


@admin.register(AdminAuditEvent)
class AdminAuditEventAdmin(KarfansaModelAdmin):
    list_display = (
        "created_at",
        "actor",
        "action",
        "target_app",
        "target_model",
        "target_id",
        "result",
        "ip_address",
    )
    list_filter = ("result", "target_app", "action")
    search_fields = (
        "actor__email",
        "action",
        "target_app",
        "target_model",
        "target_id",
        "request_id",
        "ip_address",
    )
    list_select_related = ("actor",)
    date_hierarchy = "created_at"
    readonly_fields = (
        "actor",
        "action",
        "target_app",
        "target_model",
        "target_id",
        "result",
        "request_id",
        "ip_address",
        "user_agent",
        "safe_changes",
        "created_at",
    )

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
