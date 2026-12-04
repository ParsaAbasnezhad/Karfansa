from math import ceil
from mimetypes import guess_type
from time import time
from uuid import UUID

from django.core.cache import cache
from django.db import transaction
from django.db.models import QuerySet
from django.http import FileResponse, HttpRequest
from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_protect
from ninja import Field, File, Form, Query, Router, Schema, UploadedFile
from ninja.decorators import decorate_view
from ninja.pagination import LimitOffsetPagination, paginate

from apps.core.errors import ApiError
from apps.organizations import business
from apps.organizations.access import (
    PROFILE_ROLES,
    VERIFICATION_ROLES,
    identity_or_default,
    require_org_role,
    require_user,
    switch_identity,
)
from apps.organizations.models import DocumentReviewStatus, Organization

from . import selectors
from .models import (
    ImageReviewStatus,
    TransportCompany,
    TransportCompanyImage,
    TransportMode,
    VehicleType,
)
from .registration_schemas import (
    TransportCompletionOut,
    TransportDocumentOut,
    TransportDraftIn,
    TransportProfileOut,
    TransportStartIn,
    VehicleLookupOut,
    VerificationCodeIn,
)
from .schemas import (
    HomepageTransportCompaniesOut,
    ImageDescriptionIn,
    ImageOrderIn,
    ManagedGalleryOut,
    ManagedTransportCompanyImageOut,
    TransportCompanyDetailOut,
    TransportCompanyFilters,
    TransportCompanyListOut,
    TransportModeOut,
)
from .services import contact_verification, gallery, registration

router = Router()


def _managed_company(request: HttpRequest) -> tuple[TransportCompany, object]:
    user = require_user(request)
    identity = identity_or_default(request, user)
    if identity is None or identity.organization is None:
        raise ApiError("هویت شرکتی فعال لازم است.", status_code=403)
    organization = identity.organization
    require_org_role(user, organization, PROFILE_ROLES)
    if organization.verification_status == "suspended" or (
        organization.verification_status == "verified" and not organization.is_active
    ):
        raise ApiError("شرکت تعلیق‌شده یا غیرفعال اجازه مدیریت تصاویر را ندارد.", status_code=403)
    company = TransportCompany.objects.filter(organization=organization).first()
    if company is None:
        raise ApiError("پروفایل حمل‌ونقل پیوندخورده پیدا نشد.", status_code=404)
    if company.registration_status == "suspended" or not company.is_active:
        raise ApiError("پروفایل حمل‌ونقل تعلیق‌شده قابل مدیریت نیست.", status_code=403)
    return company, user


def _managed_image(company: TransportCompany, image_id: UUID) -> TransportCompanyImage:
    return get_object_or_404(TransportCompanyImage, pk=image_id, company=company)


def _image_out(row: TransportCompanyImage) -> ManagedTransportCompanyImageOut:
    return ManagedTransportCompanyImageOut(
        id=row.pk,
        image=f"/api/v1/transport-companies/my-gallery/{row.pk}/file/",
        alt_text=row.alt_text,
        sort_order=row.sort_order,
        review_status=row.review_status,
    )


def _gallery_out(company: TransportCompany) -> ManagedGalleryOut:
    return ManagedGalleryOut(
        company_id=company.pk,
        can_manage=True,
        images=[_image_out(row) for row in company.gallery_images.all()],
    )


def _check_upload_rate(user_id: object) -> None:
    key = f"transport-gallery-upload:{user_id}"
    cache.add(key, 0, timeout=3600)
    cache.add(f"{key}:reset_at", time() + 3600, timeout=3600)
    if cache.incr(key) > 20:
        reset_at = cache.get(f"{key}:reset_at", time() + 3600)
        raise ApiError(
            "تعداد بارگذاری‌ها بیش از حد مجاز است. بعداً تلاش کنید.",  # noqa: RUF001
            status_code=429,
            retry_after=max(1, ceil(reset_at - time())),
        )


def _file_response(row: TransportCompanyImage) -> FileResponse:
    response = FileResponse(row.image.open("rb"), content_type="image/webp")
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response


class TransportPagination(LimitOffsetPagination):
    class Input(Schema):
        limit: int = Field(12, ge=1, le=100)
        offset: int = Field(0, ge=0)


@router.get("/", response=list[TransportCompanyListOut], operation_id="transport_companies_list")
@paginate(TransportPagination)
def list_transport_companies(
    request: HttpRequest, filters: Query[TransportCompanyFilters]
) -> QuerySet[TransportCompany]:
    return selectors.list_public_transport_companies(**filters.model_dump())


@router.get(
    "/homepage/",
    response=HomepageTransportCompaniesOut,
    operation_id="transport_companies_homepage",
)
def list_homepage_transport_companies(
    request: HttpRequest, transport_type: str | None = None
) -> dict[str, object]:
    return {
        "items": selectors.list_homepage_transport_companies(transport_type=transport_type),
        "counts": selectors.homepage_transport_company_counts(),
    }


# Declared before "/{slug}/" so "transport-types" is never read as a company slug.
@router.get(
    "/transport-types/", response=list[TransportModeOut], operation_id="transport_types_list"
)
def list_transport_types(request: HttpRequest) -> QuerySet[TransportMode]:
    return selectors.list_transport_modes()


@router.get("/vehicle-types/", response=list[VehicleLookupOut])
def list_vehicle_types(request: HttpRequest) -> list[dict[str, str | None]]:
    return [
        {
            "slug": row.slug,
            "name_fa": row.name_fa,
            "name_en": row.name_en,
            "mode_code": row.mode.code if row.mode else None,
        }
        for row in VehicleType.objects.select_related("mode").order_by("name_fa")
    ]


def _active_transport_org(request: HttpRequest) -> tuple[Organization, object]:
    user = require_user(request)
    identity = identity_or_default(request, user)
    if identity is None or identity.organization is None:
        raise ApiError("ابتدا یک شرکت را به عنوان هویت فعال انتخاب کنید.", status_code=403)
    org = identity.organization
    require_org_role(user, org, VERIFICATION_ROLES)
    if org.verification_status == "suspended":
        raise ApiError("شرکت تعلیق‌شده قابل مدیریت نیست.", status_code=403)
    if org.verification_status == "verified" and not org.is_active:
        raise ApiError("شرکت غیرفعال قابل مدیریت نیست.", status_code=403)
    return org, user


def _active_profile(request: HttpRequest) -> tuple[TransportCompany, object]:
    org, user = _active_transport_org(request)
    company = (
        TransportCompany.objects.select_related("organization", "organization__country")
        .filter(organization=org)
        .first()
    )
    if company is None:
        raise ApiError("پروفایل حمل‌ونقل پیدا نشد.", status_code=404)
    return company, user


def _profile_data(company: TransportCompany) -> dict[str, object]:
    org = company.organization
    proposal = company.proposed_changes

    def val(key: str, stored: object) -> object:
        return proposal.get(key, stored)

    data: dict[str, object] = {
        "id": company.pk,
        "organization_id": org.pk,
        "slug": company.slug,
        "registration_status": company.registration_status,
        "status": company.registration_status,
        "organization_type": org.organization_type,
        "rejection_reason": company.rejection_reason,
        "name": val("name", org.name),
        "english_name": val("english_name", org.english_name),
        "national_id": val("national_id", org.national_id),
        "registration_number": val("registration_number", org.registration_number),
        "legal_company_type": val("legal_company_type", org.legal_entity_type),
        "activity_license_number": val("activity_license_number", company.activity_license_number),
        "license_number": val("activity_license_number", company.activity_license_number),
        "description": val("description", org.description),
        "establishment_year": val(
            "establishment_year", org.established_at.year if org.established_at else None
        ),
        "country_id": val("country_id", org.country_id),
        "province_id": val("province_id", org.province_id),
        "city_id": val("city_id", org.city_id),
        "address": val("address", org.address),
        "postal_code": val("postal_code", org.postal_code),
        "phone": val("phone", org.phone),
        "mobile": val("mobile", org.mobile),
        "email": val("email", org.email),
        "website": val("website", org.website),
        "whatsapp": val("whatsapp", org.whatsapp),
        "telegram": val("telegram", org.telegram),
        "instagram": val("instagram", org.instagram),
        "transport_type_codes": val(
            "transport_type_codes", list(company.transport_types.values_list("code", flat=True))
        ),
        "vehicle_type_slugs": val(
            "vehicle_type_slugs", list(company.vehicle_types.values_list("slug", flat=True))
        ),
        "service_province_ids": val(
            "service_province_ids", list(company.service_provinces.values_list("pk", flat=True))
        ),
        "origin_country_ids": val(
            "origin_country_ids", list(company.origin_countries.values_list("pk", flat=True))
        ),
        "destination_country_ids": val(
            "destination_country_ids",
            list(company.destination_countries.values_list("pk", flat=True)),
        ),
        "service_categories": val("service_categories", company.service_categories),
        "activity_scope": val("activity_scope", company.activity_scope),
        "fleet_model": val("fleet_model", company.fleet_model),
        "fleet_capacity": val("fleet_capacity", company.fleet_capacity),
        "representative_first_name": val(
            "representative_first_name", company.representative_first_name
        ),
        "representative_last_name": val(
            "representative_last_name", company.representative_last_name
        ),
        "representative_identity_number": val(
            "representative_identity_number", company.representative_identity_number
        ),
        "representative_mobile": val("representative_mobile", company.representative_mobile),
        "representative_position": val("representative_position", company.representative_position),
        "representative_relationship": val(
            "representative_relationship", company.representative_relationship
        ),
        "tracking_available": val("tracking_available", company.tracking_available),
        "insurance_available": val("insurance_available", company.insurance_available),
        "customs_services": val("customs_services", company.customs_services),
        "international_transportation": val(
            "international_transportation", company.international_transportation
        ),
        "warehousing_services": val("warehousing_services", company.warehousing_services),
        "logo": "/api/v1/transport-companies/my-profile/media/logo/file/"
        if company.proposed_logo
        else (company.logo.url if company.logo and not proposal.get("remove_logo") else None),
        "cover": "/api/v1/transport-companies/my-profile/media/cover/file/"
        if company.proposed_cover
        else (
            company.cover_image.url
            if company.cover_image and not proposal.get("remove_cover")
            else None
        ),
        "representative_mobile_verified": company.representative_mobile_verified,
        "official_email_verified": company.official_email_verified,
        "completion": registration.completion(company),
    }
    data["logo_url"] = data["logo"]
    data["cover_url"] = data["cover"]
    return data


@router.post("/registration/", response={200: TransportProfileOut, 201: TransportProfileOut})
@decorate_view(csrf_protect)
def start_transport_registration(
    request: HttpRequest, payload: TransportStartIn
) -> tuple[int, dict[str, object]]:
    user = require_user(request)
    company, created = registration.start_registration(user, payload.name)
    switch_identity(request, user, "organization", str(company.organization_id))
    return (201 if created else 200), _profile_data(company)


@router.post("/my-profile/", response={200: TransportProfileOut, 201: TransportProfileOut})
@decorate_view(csrf_protect)
def create_transport_profile(request: HttpRequest) -> tuple[int, dict[str, object]]:
    org, user = _active_transport_org(request)
    existing = TransportCompany.objects.filter(organization=org).first()
    if existing is not None:
        return 200, _profile_data(existing)
    return 201, _profile_data(registration.create_draft(org, user))


@router.get("/my-profile/", response=TransportProfileOut)
def get_my_transport_profile(request: HttpRequest) -> dict[str, object]:
    company, _user = _active_profile(request)
    return _profile_data(company)


@router.patch("/my-profile/", response=TransportProfileOut)
@decorate_view(csrf_protect)
def patch_my_transport_profile(
    request: HttpRequest, payload: TransportDraftIn
) -> dict[str, object]:
    company, user = _active_profile(request)
    data = payload.model_dump(exclude_unset=True)
    return _profile_data(registration.update_draft(company, user, data))


@router.get("/my-profile/completion/", response=TransportCompletionOut)
def get_transport_completion(request: HttpRequest) -> dict[str, object]:
    company, _user = _active_profile(request)
    return registration.completion(company)


@router.post("/my-profile/submit/", response=TransportProfileOut)
@decorate_view(csrf_protect)
def submit_transport_profile(request: HttpRequest) -> dict[str, object]:
    company, user = _active_profile(request)
    return _profile_data(registration.submit(company, user))


@router.post("/my-profile/media/{slot}/", response=TransportProfileOut)
@decorate_view(csrf_protect)
def upload_transport_media(
    request: HttpRequest,
    slot: str,
    upload: UploadedFile = File(...),  # noqa: B008
) -> dict[str, object]:
    company, user = _active_profile(request)
    _check_upload_rate(user.pk)
    return _profile_data(registration.set_media(company, user, slot, upload))


@router.delete("/my-profile/media/{slot}/", response=TransportProfileOut)
@decorate_view(csrf_protect)
def delete_transport_media(request: HttpRequest, slot: str) -> dict[str, object]:
    company, user = _active_profile(request)
    return _profile_data(registration.delete_media(company, user, slot))


@router.get("/my-profile/media/{slot}/file/")
def preview_transport_media(request: HttpRequest, slot: str) -> FileResponse:
    company, _user = _active_profile(request)
    field = (
        company.proposed_logo
        if slot == "logo"
        else company.proposed_cover
        if slot == "cover"
        else None
    )
    if not field:
        raise ApiError("تصویر پیدا نشد.", status_code=404)
    response = FileResponse(field.open("rb"), content_type="image/webp")
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response


def _doc_out(document: object) -> TransportDocumentOut:
    return TransportDocumentOut(
        id=document.pk,
        document_type=document.document_type,
        review_status=document.review_status,
        rejection_reason=document.rejection_reason,
        created_at=document.created_at,
    )


@router.get("/my-profile/documents/", response=list[TransportDocumentOut])
def get_transport_documents(request: HttpRequest) -> list[TransportDocumentOut]:
    company, _user = _active_profile(request)
    return [_doc_out(doc) for doc in registration.documents(company).order_by("-created_at")]


@router.post("/my-profile/documents/", response={201: TransportDocumentOut})
@decorate_view(csrf_protect)
def upload_transport_document(
    request: HttpRequest,
    document_type: str = Form(...),
    upload: UploadedFile = File(...),  # noqa: B008
) -> tuple[int, TransportDocumentOut]:
    company, user = _active_profile(request)
    if document_type not in registration.REQUIRED_DOCUMENTS:
        raise ApiError("نوع مدرک معتبر نیست.")
    _check_upload_rate(user.pk)
    with transaction.atomic():
        document = business.add_document(
            user,
            kind="organization",
            identity_id=str(company.organization_id),
            document_type=document_type,
            upload=upload,
        )
        registration.documents(company).filter(document_type=document_type).exclude(
            pk=document.pk
        ).update(
            review_status=DocumentReviewStatus.REJECTED, rejection_reason="با نسخه جدید جایگزین شد"
        )
    return 201, _doc_out(document)


@router.get("/my-profile/documents/{document_id}/file/")
def download_transport_document(request: HttpRequest, document_id: int) -> FileResponse:
    company, user = _active_profile(request)
    document = registration.documents(company).filter(pk=document_id).first()
    if document is None:
        raise ApiError("مدرک پیدا نشد.", status_code=404)
    from apps.organizations.audit import audit

    audit(user, "transport.document_download", document)
    response = FileResponse(
        document.file.open("rb"),
        as_attachment=True,
        filename=document.file.name.split("/")[-1],
        content_type=guess_type(document.file.name)[0] or "application/octet-stream",
    )
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response


@router.post("/my-profile/verify-mobile/request/")
@decorate_view(csrf_protect)
def request_transport_mobile_verification(request: HttpRequest) -> dict[str, str]:
    company, _user = _active_profile(request)
    contact_verification.request_mobile(company)
    return {"message": "کد تأیید ارسال شد."}


@router.post("/my-profile/verify-mobile/confirm/")
@decorate_view(csrf_protect)
def confirm_transport_mobile_verification(
    request: HttpRequest, payload: VerificationCodeIn
) -> dict[str, str]:
    company, user = _active_profile(request)
    contact_verification.confirm_mobile(company, user, payload.code)
    return {"message": "شماره همراه تأیید شد."}


@router.post("/my-profile/verify-email/request/")
@decorate_view(csrf_protect)
def request_transport_email_verification(request: HttpRequest) -> dict[str, str]:
    company, _user = _active_profile(request)
    contact_verification.request_email(company)
    return {"message": "کد تأیید ارسال شد."}


@router.post("/my-profile/verify-email/confirm/")
@decorate_view(csrf_protect)
def confirm_transport_email_verification(
    request: HttpRequest, payload: VerificationCodeIn
) -> dict[str, str]:
    company, user = _active_profile(request)
    contact_verification.confirm_email(company, user, payload.code)
    return {"message": "ایمیل رسمی تأیید شد."}


@router.get("/my-gallery/", response=ManagedGalleryOut)
def my_gallery(request: HttpRequest) -> ManagedGalleryOut:
    company, _user = _managed_company(request)
    return _gallery_out(company)


@router.post("/my-gallery/", response={201: ManagedTransportCompanyImageOut})
@decorate_view(csrf_protect)
def upload_gallery_image(
    request: HttpRequest,
    upload: UploadedFile = File(...),  # noqa: B008
    alt_text: str = Form(""),
) -> tuple[int, ManagedTransportCompanyImageOut]:
    company, user = _managed_company(request)
    _check_upload_rate(user.pk)
    row = gallery.add_image(company, upload, user, alt_text)
    return 201, _image_out(row)


@router.post("/my-gallery/reorder/", response=ManagedGalleryOut)
@decorate_view(csrf_protect)
def reorder_gallery(request: HttpRequest, payload: ImageOrderIn) -> ManagedGalleryOut:
    company, user = _managed_company(request)
    gallery.reorder_images(company, payload.image_ids, user)
    return _gallery_out(company)


@router.get("/my-gallery/{image_id}/file/")
def my_gallery_file(request: HttpRequest, image_id: UUID) -> FileResponse:
    company, _user = _managed_company(request)
    return _file_response(_managed_image(company, image_id))


@router.post("/my-gallery/{image_id}/replace/", response=ManagedTransportCompanyImageOut)
@decorate_view(csrf_protect)
def replace_gallery_image(
    request: HttpRequest,
    image_id: UUID,
    upload: UploadedFile = File(...),  # noqa: B008
    alt_text: str | None = Form(None),
) -> ManagedTransportCompanyImageOut:
    company, user = _managed_company(request)
    _check_upload_rate(user.pk)
    row = gallery.replace_image(_managed_image(company, image_id), upload, user, alt_text)
    return _image_out(row)


@router.patch("/my-gallery/{image_id}/", response=ManagedTransportCompanyImageOut)
@decorate_view(csrf_protect)
def describe_gallery_image(
    request: HttpRequest,
    image_id: UUID,
    payload: ImageDescriptionIn,
) -> ManagedTransportCompanyImageOut:
    company, user = _managed_company(request)
    row = gallery.update_alt_text(_managed_image(company, image_id), payload.alt_text, user)
    return _image_out(row)


@router.delete("/my-gallery/{image_id}/", response={204: None})
@decorate_view(csrf_protect)
def delete_gallery_image(request: HttpRequest, image_id: UUID) -> tuple[int, None]:
    company, user = _managed_company(request)
    gallery.delete_image(_managed_image(company, image_id), user)
    return 204, None


@router.get("/{slug}/gallery/{image_id}/file/")
def public_gallery_file(request: HttpRequest, slug: str, image_id: UUID) -> FileResponse:
    company = selectors.get_public_transport_company(slug)
    row = get_object_or_404(
        TransportCompanyImage,
        pk=image_id,
        company=company,
        review_status=ImageReviewStatus.APPROVED,
    )
    return _file_response(row)


@router.get(
    "/{slug}/", response=TransportCompanyDetailOut, operation_id="transport_companies_detail"
)
def get_transport_company(request: HttpRequest, slug: str) -> TransportCompany:
    return selectors.get_public_transport_company(slug)
