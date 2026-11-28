from uuid import UUID

from django.core.cache import cache
from django.db.models import QuerySet
from django.http import FileResponse, HttpRequest
from django.shortcuts import get_object_or_404
from django.views.decorators.csrf import csrf_protect
from ninja import Field, File, Form, Query, Router, Schema, UploadedFile
from ninja.decorators import decorate_view
from ninja.pagination import LimitOffsetPagination, paginate

from apps.core.errors import ApiError
from apps.organizations.access import (
    PROFILE_ROLES,
    identity_or_default,
    require_org_role,
    require_user,
)

from . import selectors
from .models import ImageReviewStatus, TransportCompany, TransportCompanyImage, TransportMode
from .schemas import (
    ImageDescriptionIn,
    ImageOrderIn,
    ManagedGalleryOut,
    ManagedTransportCompanyImageOut,
    TransportCompanyDetailOut,
    TransportCompanyFilters,
    TransportCompanyListOut,
    TransportModeOut,
)
from .services import gallery

router = Router()


def _managed_company(request: HttpRequest) -> tuple[TransportCompany, object]:
    user = require_user(request)
    identity = identity_or_default(request, user)
    if identity is None or identity.organization is None:
        raise ApiError("هویت شرکتی فعال لازم است.", status_code=403)
    organization = identity.organization
    if not organization.is_active or organization.verification_status == "suspended":
        raise ApiError("شرکت تعلیق‌شده اجازه مدیریت تصاویر را ندارد.", status_code=403)
    require_org_role(user, organization, PROFILE_ROLES)
    company = TransportCompany.objects.filter(organization=organization, is_active=True).first()
    if company is None:
        raise ApiError("پروفایل حمل‌ونقل پیوندخورده پیدا نشد.", status_code=404)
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
    if cache.incr(key) > 20:
        raise ApiError("تعداد بارگذاری‌ها بیش از حد مجاز است. بعداً تلاش کنید.", status_code=429)  # noqa: RUF001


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


# Declared before "/{slug}/" so "transport-types" is never read as a company slug.
@router.get(
    "/transport-types/", response=list[TransportModeOut], operation_id="transport_types_list"
)
def list_transport_types(request: HttpRequest) -> QuerySet[TransportMode]:
    return selectors.list_transport_modes()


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
