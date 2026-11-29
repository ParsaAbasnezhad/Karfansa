from django.contrib import admin

from apps.core.admin import KarfansaModelAdmin, image_preview

from .models import Advertisement


@admin.register(Advertisement)
class AdvertisementAdmin(KarfansaModelAdmin):
    list_display = (
        "image_thumb",
        "title",
        "organization",
        "status",
        "created_via",
        "start_at",
        "end_at",
        "created_at",
    )
    list_filter = ("status", "created_via", "created_at")
    search_fields = ("title", "description", "organization__name", "organization__english_name")
    autocomplete_fields = ("organization",)
    list_select_related = ("organization",)
    date_hierarchy = "created_at"
    ordering = ("-created_at",)
    readonly_fields = ("id", "published_at", "created_at", "updated_at", "image_preview")
    fieldsets = (
        (
            "اطلاعات آگهی",
            {
                "fields": (
                    "organization",
                    "title",
                    "slug",
                    "description",
                    "image_preview",
                    "image",
                )
            },
        ),
        ("نمایش و انتشار", {"fields": ("target_url", "status", "created_via", "published_at")}),
        ("زمان‌بندی", {"fields": ("start_at", "end_at")}),
        ("بررسی", {"fields": ("rejection_reason",)}),
        ("زمان‌ها", {"fields": ("id", "created_at", "updated_at")}),
    )

    @admin.display(description="تصویر")
    def image_thumb(self, obj: Advertisement) -> str:
        return image_preview(obj.image, alt=obj.title)

    @admin.display(description="پیش‌نمایش تصویر")
    def image_preview(self, obj: Advertisement) -> str:
        return image_preview(obj.image, alt=obj.title)
