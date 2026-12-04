from django import forms
from django.contrib import admin
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import UploadedFile
from django.forms.models import BaseInlineFormSet
from django.http import FileResponse, Http404, HttpResponseForbidden
from django.urls import path, reverse
from django.utils.html import format_html
from unfold.forms import ActionForm

from apps.core.admin import KarfansaModelAdmin, KarfansaTabularInline, image_preview
from apps.core.errors import ApiError
from apps.organizations.audit import audit
from apps.organizations.models import (
    DocumentReviewStatus,
    DocumentType,
    Organization,
    VerificationDocument,
)

from .models import (
    TransportCompany,
    TransportCompanyImage,
    TransportMode,
    TransportReviewEvent,
    VehicleType,
)
from .services.gallery import prepare_image
from .services.registration import completion, review


class TransportDecisionForm(ActionForm):
    decision_reason = forms.CharField(required=False, label="دلیل تصمیم", max_length=500)


class TransportCompanyAdminForm(forms.ModelForm):
    class Meta:
        model = TransportCompany
        fields = (
            "name",
            "english_name",
            "slug",
            "logo",
            "cover_image",
            "proposed_logo",
            "proposed_cover",
            "national_id",
            "registration_number",
            "description",
            "organization",
            "registration_status",
            "rejection_reason",
            "submitted_at",
            "reviewed_at",
            "reviewed_by",
            "proposed_changes",
            "activity_license_number",
            "representative_first_name",
            "representative_last_name",
            "representative_identity_number",
            "representative_mobile",
            "representative_mobile_verified",
            "representative_position",
            "representative_relationship",
            "official_email_verified",
            "activity_scope",
            "service_categories",
            "fleet_model",
            "international_transportation",
            "warehousing_services",
            "transport_types",
            "vehicle_types",
            "service_provinces",
            "origin_countries",
            "destination_countries",
            "fleet_capacity",
            "tracking_available",
            "insurance_available",
            "customs_services",
            "country",
            "province",
            "city",
            "address",
            "phone",
            "mobile",
            "email",
            "website",
            "whatsapp",
            "telegram",
            "instagram",
            "is_verified",
            "is_active",
        )

    def clean_organization(self):
        org = self.cleaned_data.get("organization")
        previous = self.instance.organization_id if self.instance.pk else None
        if org and org.pk != previous:
            content_type = ContentType.objects.get_for_model(Organization)
            proof = VerificationDocument.objects.filter(
                content_type=content_type,
                object_id=str(org.pk),
                document_type=DocumentType.OWNERSHIP_PROOF,
                review_status=DocumentReviewStatus.APPROVED,
            ).exists()
            if not proof:
                raise ValidationError(
                    "برای اتصال شرکت، مدرک مالکیت یا نمایندگی قانونی تأییدشده لازم است."
                )
        return org


class TransportReviewInline(KarfansaTabularInline):
    model = TransportReviewEvent
    extra = 0
    can_delete = False
    fields = ("from_status", "to_status", "actor", "reason", "created_at")
    readonly_fields = fields

    def has_add_permission(self, request, obj=None):
        return False


class TransportCompanyImageAdminForm(forms.ModelForm):
    class Meta:
        model = TransportCompanyImage
        fields = (
            "company",
            "image",
            "alt_text",
            "sort_order",
            "review_status",
            "uploaded_by",
            "reviewed_by",
        )

    def clean_image(self):
        image = self.cleaned_data["image"]
        if not isinstance(image, UploadedFile):
            return image
        try:
            return prepare_image(image)
        except ApiError as exc:
            raise ValidationError(str(exc)) from exc


class TransportCompanyImageInlineFormSet(BaseInlineFormSet):
    default_error_messages = {
        **BaseInlineFormSet.default_error_messages,
        "too_many_forms": "حداکثر سه تصویر برای هر شرکت مجاز است.",
    }


class TransportCompanyImageInline(KarfansaTabularInline):
    model = TransportCompanyImage
    form = TransportCompanyImageAdminForm
    formset = TransportCompanyImageInlineFormSet
    extra = 1
    max_num = 3
    validate_max = True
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
        if not obj or obj._state.adding or not obj.image:
            return "—"
        url = reverse(
            "admin:transportation_transportcompanyimage_preview",
            args=(obj.pk,),
        )
        return format_html(
            '<a href="{}"><img src="{}" alt="{}" style="max-width:110px;max-height:70px" /></a>',
            url,
            url,
            obj.alt_text or "گالری",
        )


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
    form = TransportCompanyAdminForm
    inlines = (TransportCompanyImageInline, TransportReviewInline)
    action_form = TransportDecisionForm
    actions = (
        "approve_applications",
        "reject_applications",
        "suspend_companies",
        "reactivate_companies",
    )

    list_display = (
        "logo_thumb",
        "name",
        "english_name",
        "organization",
        "registration_status",
        "is_verified",
        "is_active",
        "tracking_available",
        "insurance_available",
        "customs_services",
        "created_at",
    )
    list_filter = (
        "registration_status",
        ("organization", admin.EmptyFieldListFilter),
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
    readonly_fields = (
        "id",
        "created_at",
        "updated_at",
        "logo_preview",
        "cover_preview",
        "proposed_logo_preview",
        "proposed_cover_preview",
        "registration_status",
        "is_verified",
        "is_active",
        "reviewed_at",
        "reviewed_by",
        "proposed_changes",
        "completion_summary",
        "organization_legal_summary",
    )
    fieldsets = (
        (
            "اطلاعات شرکت",
            {
                "fields": (
                    "name",
                    "english_name",
                    "slug",
                    "national_id",
                    "registration_number",
                    "activity_license_number",
                    "organization_legal_summary",
                )
            },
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
                    "proposed_logo_preview",
                    "proposed_cover_preview",
                    "description",
                )
            },
        ),
        (
            "نماینده قانونی — اطلاعات خصوصی",
            {
                "fields": (
                    "representative_first_name",
                    "representative_last_name",
                    "representative_identity_number",
                    "representative_mobile",
                    "representative_mobile_verified",
                    "representative_position",
                    "representative_relationship",
                    "official_email_verified",
                )
            },
        ),
        (
            "خدمات حمل‌ونقل و ناوگان",
            {
                "fields": (
                    "transport_types",
                    "vehicle_types",
                    "activity_scope",
                    "service_categories",
                    "fleet_model",
                    "fleet_capacity",
                )
            },
        ),
        (
            "محدوده خدمات",
            {"fields": ("service_provinces", "origin_countries", "destination_countries")},
        ),
        (
            "امکانات",
            {
                "fields": (
                    "tracking_available",
                    "insurance_available",
                    "customs_services",
                    "international_transportation",
                    "warehousing_services",
                )
            },
        ),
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
        (
            "تغییرات پیشنهادی — خصوصی",
            {"fields": ("proposed_changes",)},
        ),
        (
            "وضعیت",
            {
                "fields": (
                    "registration_status",
                    "is_verified",
                    "is_active",
                    "reviewed_at",
                    "reviewed_by",
                    "rejection_reason",
                    "completion_summary",
                )
            },
        ),
        ("زمان‌ها", {"fields": ("id", "created_at", "updated_at")}),  # noqa: RUF001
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

    def _pending_media_preview(self, obj: TransportCompany, slot: str) -> str:
        if not obj or not obj.pk:
            return "—"
        field = getattr(obj, f"proposed_{slot}")
        if not field:
            return "—"
        url = reverse(
            "admin:transportation_transportcompany_pending_media",
            args=(obj.pk, slot),
        )
        return format_html(
            '<a href="{}"><img src="{}" alt="پیش‌نمایش {}" '
            'style="max-width:180px;max-height:100px" /></a>',
            url,
            url,
            "لوگو" if slot == "logo" else "کاور",
        )

    @admin.display(description="لوگوی پیشنهادی — خصوصی")
    def proposed_logo_preview(self, obj: TransportCompany) -> str:
        return self._pending_media_preview(obj, "logo")

    @admin.display(description="کاور پیشنهادی — خصوصی")
    def proposed_cover_preview(self, obj: TransportCompany) -> str:
        return self._pending_media_preview(obj, "cover")

    @admin.display(description="نواقص پرونده")
    def completion_summary(self, obj: TransportCompany) -> str:
        if not obj.pk or not obj.organization_id:
            return "هویت حقوقی شرکت ثبت نشده است."
        result = completion(obj)
        return f"{result['percentage']}٪ — " + (", ".join(result["missing"]) or "کامل")

    @admin.display(description="نوع حقوقی و سال تأسیس")
    def organization_legal_summary(self, obj: TransportCompany) -> str:
        if not obj.organization_id:
            return "هویت حقوقی سازمانی پیوند نخورده است."
        organization = obj.organization
        established = organization.established_at.year if organization.established_at else "—"
        legal_type = (
            organization.get_legal_entity_type_display() or organization.legal_entity_type or "—"
        )
        return f"{legal_type} · {established}"

    def has_moderate_permission(self, request):
        return request.user.has_perm("transportation.moderate_transportcompany")

    def get_readonly_fields(self, request, obj=None):
        base = tuple(super().get_readonly_fields(request, obj))
        if obj and obj.is_verified:
            protected = (
                "name",
                "english_name",
                "slug",
                "national_id",
                "registration_number",
                "activity_license_number",
                "description",
                "logo",
                "cover_image",
                "proposed_logo",
                "proposed_cover",
                "representative_first_name",
                "representative_last_name",
                "representative_identity_number",
                "representative_mobile",
                "representative_mobile_verified",
                "representative_position",
                "representative_relationship",
                "official_email_verified",
                "activity_scope",
                "service_categories",
                "fleet_model",
                "fleet_capacity",
                "transport_types",
                "vehicle_types",
                "service_provinces",
                "origin_countries",
                "destination_countries",
                "tracking_available",
                "insurance_available",
                "customs_services",
                "international_transportation",
                "warehousing_services",
                "country",
                "province",
                "city",
                "address",
                "phone",
                "mobile",
                "email",
                "website",
                "whatsapp",
                "telegram",
                "instagram",
            )
            return (
                *base,
                *(("organization",) if obj.organization_id else ()),
                *protected,
            )
        return base

    def get_urls(self):
        custom_urls = [
            path(
                "<uuid:object_id>/pending-media/<str:slot>/",
                self.admin_site.admin_view(self.pending_media),
                name="transportation_transportcompany_pending_media",
            ),
        ]
        return [*custom_urls, *super().get_urls()]

    def pending_media(self, request, object_id, slot):
        if not (
            request.user.has_perm("transportation.view_transportcompany")
            or request.user.has_perm("transportation.change_transportcompany")
        ):
            return HttpResponseForbidden()
        company = self.get_object(request, object_id)
        if company is None or slot not in {"logo", "cover"}:
            raise Http404
        image = getattr(company, f"proposed_{slot}")
        if not image:
            raise Http404
        audit(request.user, "transport.pending_media_view", company, slot=slot)
        response = FileResponse(image.open("rb"), content_type="image/webp")
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    def save_model(self, request, obj, form, change):
        previous_org_id = None
        if change:
            previous_org_id = (
                TransportCompany.objects.filter(pk=obj.pk)
                .values_list("organization_id", flat=True)
                .first()
            )
        super().save_model(request, obj, form, change)
        if obj.organization_id and obj.organization_id != previous_org_id:
            audit(
                request.user,
                "transport.legacy_assignment",
                obj,
                organization_id=str(obj.organization_id),
            )

    def _decide(self, request, queryset, status, reason=""):
        if not request.user.has_perm("transportation.moderate_transportcompany"):
            self.message_user(request, "مجوز بررسی شرکت حمل‌ونقل را ندارید.", level="error")
            return
        count = 0
        for company in queryset:
            try:
                review(company, request.user, status, reason)
                count += 1
            except ValidationError as exc:
                self.message_user(request, f"{company.name}: {exc}", level="error")
        if count:
            self.message_user(request, f"{count} پرونده بررسی شد.")

    @admin.action(description="تأیید درخواست‌های انتخاب‌شده", permissions=["moderate"])
    def approve_applications(self, request, queryset):
        self._decide(request, queryset, "approved")

    @admin.action(description="رد درخواست‌های انتخاب‌شده", permissions=["moderate"])
    def reject_applications(self, request, queryset):
        reason = request.POST.get("decision_reason", "").strip()
        if not reason:
            self.message_user(request, "دلیل رد الزامی است.", level="error")
            return
        self._decide(request, queryset, "rejected", reason)

    @admin.action(description="تعلیق شرکت‌های انتخاب‌شده", permissions=["moderate"])
    def suspend_companies(self, request, queryset):
        self._decide(request, queryset, "suspended", request.POST.get("decision_reason", ""))

    @admin.action(
        description="بازگشایی شرکت‌های انتخاب‌شده برای بررسی مجدد", permissions=["moderate"]
    )
    def reactivate_companies(self, request, queryset):
        if not request.user.has_perm("transportation.moderate_transportcompany"):
            self.message_user(request, "مجوز بررسی شرکت حمل‌ونقل را ندارید.", level="error")
            return
        count = 0
        for company in queryset.filter(registration_status="suspended"):
            if company.organization_id and company.organization.verification_status == "suspended":
                self.message_user(
                    request,
                    f"{company.name}: ابتدا تعلیق هویت حقوقی شرکت را بازگشایی کنید.",
                    level="error",
                )
                continue
            company.registration_status = "rejected"
            company.is_active = True
            company.is_verified = False
            company.rejection_reason = "برای فعال‌سازی مجدد مدارک و اطلاعات را اصلاح و ارسال کنید."
            company.save(
                update_fields=[
                    "registration_status",
                    "is_active",
                    "is_verified",
                    "rejection_reason",
                    "updated_at",
                ]
            )
            TransportReviewEvent.objects.create(
                company=company,
                from_status="suspended",
                to_status="rejected",
                actor=request.user,
                reason=company.rejection_reason,
            )
            audit(request.user, "transport.reactivate_for_review", company)
            count += 1
        if count:
            self.message_user(request, f"{count} پرونده برای ارسال مجدد باز شد.")


@admin.register(TransportCompanyImage)
class TransportCompanyImageAdmin(KarfansaModelAdmin):
    form = TransportCompanyImageAdminForm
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
        if not obj or obj._state.adding or not obj.image:
            return "—"
        url = reverse(
            "admin:transportation_transportcompanyimage_preview",
            args=(obj.pk,),
        )
        return format_html(
            '<a href="{}"><img src="{}" alt="{}" style="max-width:180px;max-height:110px" /></a>',
            url,
            url,
            getattr(obj, "alt_text", "") or "گالری",
        )

    def get_urls(self):
        custom_urls = [
            path(
                "<uuid:object_id>/preview/",
                self.admin_site.admin_view(self.private_preview),
                name="transportation_transportcompanyimage_preview",
            ),
        ]
        return custom_urls + super().get_urls()

    def private_preview(self, request, object_id):
        if not (
            request.user.has_perm("transportation.view_transportcompanyimage")
            or request.user.has_perm("transportation.change_transportcompanyimage")
        ):
            return HttpResponseForbidden()
        image = self.get_object(request, object_id)
        if image is None or not image.image:
            raise Http404
        audit(request.user, "transport.gallery_admin_preview", image)
        response = FileResponse(image.image.open("rb"), content_type="image/webp")
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response
