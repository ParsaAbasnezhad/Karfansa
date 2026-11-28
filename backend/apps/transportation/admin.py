from django.contrib import admin

from apps.core.admin import KarfansaModelAdmin

from .models import TransportCompany, TransportCompanyImage, TransportMode, VehicleType


class TransportCompanyImageInline(admin.TabularInline):
    model = TransportCompanyImage
    extra = 0
    can_delete = False
    fields = (
        "image",
        "alt_text",
        "sort_order",
        "review_status",
        "uploaded_by",
        "reviewed_by",
        "created_at",
    )
    readonly_fields = fields

    def has_add_permission(self, request, obj=None):
        return False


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
    list_select_related = ("country", "province", "city")
    date_hierarchy = "created_at"
    ordering = ("name",)
    readonly_fields = ("id", "created_at", "updated_at")
    fieldsets = (
        (
            "اطلاعات شرکت",
            {"fields": ("name", "english_name", "slug", "national_id", "registration_number")},
        ),
        ("هویت کسب‌وکار", {"fields": ("organization",)}),
        ("رسانه و معرفی", {"fields": ("logo", "cover_image", "description")}),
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


@admin.register(TransportCompanyImage)
class TransportCompanyImageAdmin(KarfansaModelAdmin):
    list_display = ("company", "sort_order", "review_status", "uploaded_by", "created_at")
    list_filter = ("review_status",)
    list_select_related = ("company", "uploaded_by")
    search_fields = ("company__name", "alt_text")
    readonly_fields = (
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

    def has_add_permission(self, request):
        # The Control Center API routes every upload through the locked gallery service.
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
