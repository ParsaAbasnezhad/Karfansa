from django import forms
from django.db import transaction
from django.utils.html import format_html
from unfold.admin import ModelAdmin, TabularInline
from unfold.forms import ActionForm

from apps.management.audit import audit_management


class KarfansaModelAdmin(ModelAdmin):
    list_per_page = 30
    list_max_show_all = 100
    show_full_result_count = False
    save_on_top = True

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        request.management_actor = request.user  # type: ignore[attr-defined]
        audit_management(
            request,
            "admin.save" if change else "admin.create",
            obj=obj,
            changed_fields=list(getattr(form, "changed_data", []) or []),
        )

    def delete_model(self, request, obj):
        request.management_actor = request.user  # type: ignore[attr-defined]
        audit_management(request, "admin.delete", obj=obj)
        super().delete_model(request, obj)

    def delete_queryset(self, request, queryset):
        request.management_actor = request.user  # type: ignore[attr-defined]
        with transaction.atomic():
            for obj in queryset.iterator():
                audit_management(request, "admin.delete", obj=obj)
            super().delete_queryset(request, queryset)


KarfansaTabularInline = TabularInline


class ModerationActionForm(ActionForm):
    rejection_reason = forms.CharField(
        label="دلیل رد یا درخواست اصلاح",
        required=False,
        widget=forms.Textarea(attrs={"rows": 2, "class": "vLargeTextField"}),
    )


class ModerationModelAdmin(KarfansaModelAdmin):
    action_form = ModerationActionForm

    def has_moderate_permission(self, request):
        return request.user.has_perm(self.moderation_permission)


def status_badge(label: str, state: str) -> str:
    allowed_states = {"pending", "approved", "rejected", "suspended", "neutral"}
    style = state if state in allowed_states else "neutral"
    return format_html('<span class="ka-status ka-status--{}">{}</span>', style, label)


def image_preview(field, *, alt: str = "پیش‌نمایش تصویر") -> str:
    if not field:
        return "—"
    return format_html(
        '<img class="ka-image-preview" src="{}" alt="{}" loading="lazy">',
        field.url,
        alt,
    )
