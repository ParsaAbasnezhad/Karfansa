from django.contrib import admin
from django.contrib.auth.admin import GroupAdmin as DjangoGroupAdmin
from django.contrib.auth.admin import UserAdmin as DjangoUserAdmin
from django.contrib.auth.forms import UserChangeForm, UserCreationForm
from django.contrib.auth.models import Group
from django.core.exceptions import PermissionDenied
from django.utils.html import format_html

from apps.core.admin import KarfansaModelAdmin
from apps.management.admin_security import prevent_privilege_escalation

from .models import User


class ProtectedGroupAdmin(DjangoGroupAdmin):
    def has_module_permission(self, request):
        return request.user.is_superuser

    def has_view_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_add_permission(self, request):
        return request.user.is_superuser

    def has_change_permission(self, request, obj=None):
        return request.user.is_superuser

    def has_delete_permission(self, request, obj=None):
        return request.user.is_superuser


admin.site.unregister(Group)
admin.site.register(Group, ProtectedGroupAdmin)


class AccountCreationForm(UserCreationForm):
    class Meta(UserCreationForm.Meta):
        model = User
        fields = ("email", "phone")


class AccountChangeForm(UserChangeForm):
    class Meta:
        model = User
        fields = "__all__"


@admin.register(User)
class AccountAdmin(KarfansaModelAdmin, DjangoUserAdmin):
    add_form = AccountCreationForm
    form = AccountChangeForm
    model = User
    list_display = (
        "email",
        "first_name",
        "last_name",
        "phone",
        "access_badge",
        "province",
        "date_joined",
    )
    list_filter = ("is_staff", "is_superuser", "is_active", "groups")
    search_fields = ("email", "first_name", "last_name", "phone")
    ordering = ("email",)
    readonly_fields = ("last_login", "date_joined")
    autocomplete_fields = ("province", "city")
    list_select_related = ("province",)
    list_per_page = 30
    list_max_show_all = 100
    show_full_result_count = False
    date_hierarchy = "date_joined"
    save_on_top = True
    filter_horizontal = ("groups", "user_permissions")
    fieldsets = (
        (None, {"fields": ("email", "password")}),
        (
            "اطلاعات هویتی و تماس",
            {"fields": ("first_name", "last_name", "phone", "province", "city")},
        ),
        (
            "دسترسی‌ها",
            {"fields": ("is_active", "is_staff", "is_superuser", "groups", "user_permissions")},
        ),
        ("زمان‌ها", {"fields": ("last_login", "date_joined")}),
    )
    add_fieldsets = (
        (
            None,
            {
                "classes": ("wide",),
                "fields": ("email", "phone", "password1", "password2", "is_staff", "is_active"),
            },
        ),
    )

    def get_readonly_fields(self, request, obj=None):
        readonly = list(super().get_readonly_fields(request, obj))
        if not request.user.is_superuser:
            readonly.extend(["is_staff", "is_superuser", "groups", "user_permissions"])
            if obj is not None and obj.is_superuser:
                readonly.extend(["is_staff", "is_active", "groups", "password", "email"])
        return list(dict.fromkeys(readonly))

    def has_change_permission(self, request, obj=None):
        if obj is not None and obj.is_superuser and not request.user.is_superuser:
            return False
        return super().has_change_permission(request, obj)

    def has_delete_permission(self, request, obj=None):
        if obj is not None and obj.is_superuser and not request.user.is_superuser:
            return False
        return super().has_delete_permission(request, obj)

    def save_model(self, request, obj, form, change):
        prevent_privilege_escalation(request, obj if change else None, form.cleaned_data)
        if not request.user.is_superuser:
            if form.cleaned_data.get("is_superuser"):
                raise PermissionDenied("Delegated administrators cannot grant superuser access.")
            if change and obj.is_superuser:
                raise PermissionDenied("Delegated administrators cannot modify superusers.")
        super().save_model(request, obj, form, change)

    @admin.display(description="دسترسی", ordering="is_active")
    def access_badge(self, obj: User) -> str:
        if not obj.is_active:
            label, state = "غیرفعال", "rejected"
        elif obj.is_superuser:
            label, state = "مدیر کل", "approved"
        elif obj.is_staff:
            label, state = "کارمند", "pending"
        else:
            label, state = "کاربر", "neutral"
        return format_html('<span class="ka-status ka-status--{}">{}</span>', state, label)
