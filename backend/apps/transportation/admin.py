from django.contrib import admin

from apps.core.admin import KarfansaModelAdmin, KarfansaTabularInline, image_preview

from .models import TransportCompany, TransportCompanyImage, TransportMode, VehicleType


class TransportCompanyImageInline(KarfansaTabularInline):
    model = TransportCompanyImage
    extra = 1
    fields = (
        "preview",
        "image",
        "alt_text",
        "sort_order",
        "review_status",
        "uploaded_by",
        "reviewed_by",
        "created_at",
    )
    readonly_fields = ("preview", "reviewed_by", "created_at")
    autocomplete_fields = ("uploaded_by", "reviewed_by")

    @admin.display(description="پیش‌نمایش")
    def preview(self, obj: TransportCompanyImage) -> str:
        return image_preview(obj.image, alt=obj.alt_text or "گالری")


@admin.register(TransportMode)
class TransportModeAdmin(KarfansaModelAdmin):
    list_display = ("name_fa", "name_en", "code", "sort_order")
    search_fields = ("name_fa", "name_en", "code")
    ordering = ("sort_order", "name_fa")


@admin.register(VehicleType)
class VehicleTypeAdmin(KarfansaModelAdmin):
    list_display = ("name_fa", "name_en", "slug", "mode")
    list_filter = ("mode",)
    search_fields = ("name_fa", "name_en", "slug", "mode__name_fa")
    autocomplete_fields = ("mode",)
    list_select_related = ("mode",)
    ordering = ("name_fa",)


@admin.register(TransportCompany)
class TransportCompanyAdmin(KarfansaModelAdmin):
    inlines = (TransportCompanyImageInline,)
    list_display = (
        "logo_thumb",
        "name",
        "english_name",
        "organization",
        "is_verified",
        "is_active",
        "tracking_available",
        "insurance_available",
        "customs_services",
        "created_at",
    )
    list_filter = (
        "is_verified",
        "is_active",
        "tracking_available",
        "insurance_available",
        "customs_services",
        "transport_types",
        "country",
        "province",
    )
    search_fields = (
        "name",
        "english_name",
        "slug",
        "national_id",
        "registration_number",
        "email",
        "phone",
    )
    autocomplete_fields = (
        "organization",
        "transport_types",
        "vehicle_types",
        "service_provinces",
        "origin_countries",
        "destination_countries",
        "country",
        "province",
        "city",
    )
    list_select_related = ("country", "province", "city", "organization")
    date_hierarchy = "created_at"
    ordering = ("name",)
    readonly_fields = ("id", "created_at", "updated_at", "logo_preview", "cover_preview")
    fieldsets = (
        (
            "اطلاعات شرکت",
            {"fields": ("name", "english_name", "slug", "national_id", "registration_number")},
        ),
        ("هویت کسب‌وکار", {"fields": ("organization",)}),
        (
            "رسانه و معرفی",
            {
                "fields": (
                    "logo_preview",
                    "logo",
                    "cover_preview",
                    "cover_image",
                    "description",
                )
            },
        ),
        ("خدمات حمل‌ونقل", {"fields": ("transport_types", "vehicle_types", "fleet_capacity")}),
        (
            "محدوده خدمات",
            {"fields": ("service_provinces", "origin_countries", "destination_countries")},
        ),
        ("امکانات", {"fields": ("tracking_available", "insurance_available", "customs_services")}),
        ("موقعیت و نشانی", {"fields": ("country", "province", "city", "address")}),
        (
            "راه‌های ارتباطی",
            {
                "fields": (
                    "phone",
                    "mobile",
                    "email",
                    "website",
                    "whatsapp",
                    "telegram",
                    "instagram",
                )
            },
        ),
        ("وضعیت", {"fields": ("is_verified", "is_active")}),
        ("زمان‌ها", {"fields": ("id", "created_at", "updated_at")}),
    )

    @admin.display(description="لوگو")
    def logo_thumb(self, obj: TransportCompany) -> str:
        return image_preview(obj.logo, alt=obj.name)

    @admin.display(description="پیش‌نمایش لوگو")
    def logo_preview(self, obj: TransportCompany) -> str:
        return image_preview(obj.logo, alt=obj.name)

    @admin.display(description="پیش‌نمایش کاور")
    def cover_preview(self, obj: TransportCompany) -> str:
        return image_preview(obj.cover_image, alt=obj.name)


@admin.register(TransportCompanyImage)
class TransportCompanyImageAdmin(KarfansaModelAdmin):
    list_display = (
        "preview",
        "company",
        "sort_order",
        "review_status",
        "uploaded_by",
        "created_at",
    )
    list_filter = ("review_status",)
    list_select_related = ("company", "uploaded_by")
    search_fields = ("company__name", "alt_text")
    autocomplete_fields = ("company", "uploaded_by", "reviewed_by")
    readonly_fields = ("preview", "reviewed_at", "created_at", "updated_at")
    fields = (
        "preview",
        "company",
        "image",
        "alt_text",
        "sort_order",
        "review_status",
        "uploaded_by",
        "reviewed_by",
        "reviewed_at",
        "created_at",
        "updated_at",
    )

    @admin.display(description="پیش‌نمایش")
    def preview(self, obj: TransportCompanyImage) -> str:
        return image_preview(getattr(obj, "image", None), alt=getattr(obj, "alt_text", "") or "گالری")
