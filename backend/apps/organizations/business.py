from __future__ import annotations

from datetime import timedelta
from math import ceil
from typing import Any
from uuid import UUID

from django.conf import settings
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.uploadedfile import UploadedFile
from django.db import IntegrityError, transaction
from django.db.models import QuerySet
from django.utils import timezone

from apps.accounts.models import User
from apps.core.errors import ApiError
from apps.core.validators import validate_image_extension, validate_image_size
from apps.core.verification import VerificationStatus
from apps.geography.models import City, Country, Province
from apps.organizations.models.industry import Industry
from apps.organizations.registration import (
    approved_documents,
    ascii_digits,
    company_completion,
    ensure_individual_editable,
    ensure_org_editable,
    established_at_from_year,
    individual_completion,
    required_company_documents,
    required_individual_documents,
    submit_company_registration,
    submit_individual_registration,
    validate_company_identifiers,
    validate_individual_identifiers,
)
from apps.services.models import ProductInquiry, ProductListing, SellerProfile
from apps.trade.models import OpportunityReviewStatus, TradeOpportunity

from .access import (
    PROFILE_ROLES,
    PUBLISH_ROLES,
    VERIFICATION_ROLES,
    ActiveIdentity,
    require_org_role,
    sync_trade_members,
)
from .audit import audit
from .files import validate_private_document
from .models import (
    MEMBER_ADMIN_ROLES,
    BusinessAuditLog,
    DocumentReviewStatus,
    DocumentType,
    InvitationStatus,
    MemberRole,
    MembershipStatus,
    Organization,
    OrganizationMember,
    OrganizationType,
    VerificationDocument,
)

_LEGAL_FIELDS = (
    "name", "national_id", "registration_number", "economic_code",
    "legal_entity_type", "organization_type", "representative_first_name",
    "representative_last_name", "representative_identity_number",
    "representative_position", "representative_relationship", "representative_phone",
    "activity_license_number", "products_services", "description", "established_at",
    "industry_id", "country_id", "province_id", "city_id", "address", "postal_code",
    "phone", "mobile", "email",
)
_INDIVIDUAL_REVIEW_FIELDS = (
    "display_name", "first_name", "last_name", "national_id", "professional_title",
    "bio", "industry_id", "products_services", "activity_license_number",
    "country_id", "province_id", "city_id", "activity_address", "postal_code",
    "public_phone", "public_email",
)
_MAX_DOCUMENTS = 10


def _location(
    province_id: int | None,
    city_id: int | None,
    country_id: int | None = None,
) -> tuple[Country | None, Province | None, City | None]:
    country = None
    if country_id:
        country = Country.objects.filter(pk=country_id).first()
        if country is None:
            raise ApiError("کشور انتخاب‌شده معتبر نیست.")
    if province_id is None:
        if city_id:
            raise ApiError("برای انتخاب شهر، استان را هم انتخاب کنید.")
        return country or Country.objects.filter(iso2="IR").first(), None, None
    province_qs = Province.objects.filter(pk=province_id)
    if country:
        province_qs = province_qs.filter(country=country)
    province = province_qs.first()
    if province is None:
        raise ApiError("استان انتخاب‌شده معتبر نیست.")
    city = None
    if city_id:
        city = City.objects.filter(pk=city_id, province=province).first()
        if city is None:
            raise ApiError("شهر انتخاب‌شده با استان انتخابی مطابقت ندارد.")
    return country or province.country, province, city


def _industry(industry_id: int | None) -> Industry | None:
    if not industry_id:
        return None
    industry = Industry.objects.filter(pk=industry_id, is_published=True).first()
    if industry is None:
        raise ApiError("صنعت انتخاب‌شده معتبر نیست.")
    return industry


def _validation_message(exc: DjangoValidationError) -> str:
    if hasattr(exc, "message_dict"):
        return " ".join(
            f"{field}: {' '.join(messages)}" for field, messages in exc.message_dict.items()
        )
    return " ".join(exc.messages)


def list_identities(user: User, active: ActiveIdentity | None) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    seller = SellerProfile.objects.filter(user=user).first()
    if seller is not None:
        rows.append(
            {
                "kind": "individual",
                "id": str(seller.pk),
                "label": seller.display_name,
                "role": None,
                "verification_status": seller.verification_status,
                "is_active_context": bool(
                    active
                    and active.kind == "individual"
                    and active.seller
                    and active.seller.pk == seller.pk
                ),
            }
        )
    memberships = OrganizationMember.objects.select_related("organization").filter(
        user=user,
        status=MembershipStatus.ACTIVE,
    )
    for membership in memberships:
        org = membership.organization
        rows.append(
            {
                "kind": "organization",
                "id": str(org.pk),
                "label": org.name,
                "role": membership.role,
                "verification_status": org.verification_status,
                "is_active_context": bool(
                    active
                    and active.kind == "organization"
                    and active.organization
                    and active.organization.pk == org.pk
                ),
            }
        )
    return rows


def create_individual(user: User, data: dict[str, Any]) -> SellerProfile:
    if SellerProfile.objects.filter(user=user).exists():
        raise ApiError(
            "پروفایل فردی این حساب از قبل وجود دارد.",
            status_code=409,
            code="duplicate_profile",
        )
    country, province, city = _location(
        data.get("province_id"), data.get("city_id"), data.get("country_id")
    )
    first_name = data.get("first_name", "").strip() or user.first_name.strip()
    last_name = data.get("last_name", "").strip() or user.last_name.strip()
    display_name = data.get("display_name", "").strip() or f"{first_name} {last_name}".strip()
    if len(display_name) < 2:
        raise ApiError("نام نمایشی را کامل کنید.")
    profile = SellerProfile(
        user=user,
        display_name=display_name,
        first_name=first_name,
        last_name=last_name,
        national_id=ascii_digits(data.get("national_id", "").strip()),
        professional_title=data.get("professional_title", "").strip(),
        bio=data.get("bio", "").strip(),
        industry=_industry(data.get("industry_id")),
        products_services=data.get("products_services", "").strip(),
        activity_license_number=data.get("activity_license_number", "").strip(),
        public_phone=data.get("public_phone", "").strip() or (user.phone or ""),
        public_email=data.get("public_email", "").strip(),
        activity_address=data.get("activity_address", "").strip(),
        postal_code=ascii_digits(data.get("postal_code", "").strip()),
        country=country,
        province=province,
        city=city,
        is_public=False,
        verification_status=VerificationStatus.DRAFT,
    )
    validate_individual_identifiers(profile)
    try:
        profile.full_clean()
        profile.save()
    except DjangoValidationError as exc:
        raise ApiError(_validation_message(exc)) from exc
    except IntegrityError as exc:
        raise ApiError(
            "کد ملی واردشده قبلاً استفاده شده است.",
            status_code=409,
            code="duplicate_identifier",
        ) from exc
    audit(user, "individual.create", profile)
    return profile


def update_individual(user: User, data: dict[str, Any]) -> SellerProfile:
    profile = SellerProfile.objects.filter(user=user).first()
    if profile is None:
        raise ApiError("پروفایل فردی پیدا نشد.", status_code=404)
    ensure_individual_editable(profile)
    previous = {field: getattr(profile, field) for field in _INDIVIDUAL_REVIEW_FIELDS}
    country, province, city = _location(
        data.get("province_id", profile.province_id),
        data.get("city_id", profile.city_id),
        data.get("country_id", profile.country_id),
    )
    if "first_name" in data:
        profile.first_name = data.get("first_name", "").strip()
    if "last_name" in data:
        profile.last_name = data.get("last_name", "").strip()
    display_name = data.get("display_name", "").strip()
    if display_name:
        profile.display_name = display_name
    elif profile.first_name or profile.last_name:
        profile.display_name = f"{profile.first_name} {profile.last_name}".strip()
    if "national_id" in data:
        profile.national_id = ascii_digits(data.get("national_id", "").strip())
    if "professional_title" in data:
        profile.professional_title = data.get("professional_title", "").strip()
    if "bio" in data:
        profile.bio = data.get("bio", "").strip()
    if "industry_id" in data:
        profile.industry = _industry(data.get("industry_id"))
    if "products_services" in data:
        profile.products_services = data.get("products_services", "").strip()
    if "activity_license_number" in data:
        profile.activity_license_number = data.get("activity_license_number", "").strip()
    if "public_phone" in data:
        profile.public_phone = data.get("public_phone", "").strip()
    if "public_email" in data:
        profile.public_email = data.get("public_email", "").strip()
    if "activity_address" in data:
        profile.activity_address = data.get("activity_address", "").strip()
    if "postal_code" in data:
        profile.postal_code = ascii_digits(data.get("postal_code", "").strip())
    profile.country = country
    profile.province = province
    profile.city = city
    if "is_public" in data:
        profile.is_public = bool(data.get("is_public", True))
    if profile.verification_status == VerificationStatus.VERIFIED and any(
        previous[field] != getattr(profile, field) for field in _INDIVIDUAL_REVIEW_FIELDS
    ):
        profile.verification_status = VerificationStatus.DRAFT
        profile.submitted_at = None
        profile.reviewed_at = None
        profile.reviewed_by = None
        profile.is_public = False
    elif profile.verification_status != VerificationStatus.VERIFIED:
        profile.is_public = False
    validate_individual_identifiers(profile)
    try:
        profile.full_clean()
        profile.save()
    except DjangoValidationError as exc:
        raise ApiError(_validation_message(exc)) from exc
    except IntegrityError as exc:
        raise ApiError(
            "کد ملی واردشده قبلاً استفاده شده است.",
            status_code=409,
            code="duplicate_identifier",
        ) from exc
    audit(user, "individual.update", profile)
    return profile


def set_individual_image(user: User, slot: str, upload: UploadedFile) -> SellerProfile:
    fields = {"profile": "profile_image", "cover": "cover_image"}
    field_name = fields.get(slot)
    if field_name is None:
        raise ApiError("محل تصویر معتبر نیست.")
    profile = SellerProfile.objects.filter(user=user).first()
    if profile is None:
        raise ApiError("پروفایل فردی پیدا نشد.", status_code=404)
    ensure_individual_editable(profile)
    _save_public_image(profile, field_name, upload)
    if profile.verification_status == VerificationStatus.VERIFIED:
        profile.verification_status = VerificationStatus.DRAFT
        profile.is_public = False
        profile.submitted_at = None
        profile.save(
            update_fields=["verification_status", "is_public", "submitted_at", "updated_at"]
        )
    audit(user, "individual.image", profile, slot=slot)
    return profile


def _save_public_image(instance: Any, field_name: str, upload: UploadedFile) -> None:
    try:
        validate_image_extension(upload)
        validate_image_size(upload)
    except DjangoValidationError as exc:
        raise ApiError("تصویر باید JPG، PNG یا WebP و حداکثر ۲ مگابایت باشد.") from exc
    getattr(instance, field_name).save(upload.name, upload, save=False)
    instance.save(update_fields=[field_name, "updated_at"])


def submit_individual(user: User) -> SellerProfile:
    profile = SellerProfile.objects.filter(user=user).first()
    if profile is None:
        raise ApiError("پروفایل فردی پیدا نشد.", status_code=404)
    if profile.verification_status == VerificationStatus.SUSPENDED:
        raise ApiError("پروفایل تعلیق‌شده با ارسال مجدد فعال نمی‌شود.", status_code=403)
    if profile.verification_status == VerificationStatus.PENDING:
        return profile
    profile = submit_individual_registration(user, profile)
    audit(user, "individual.submit", profile)
    return profile


def _apply_org_flags(org: Organization) -> None:
    status = org.verification_status
    if status == VerificationStatus.VERIFIED:
        org.is_verified = True
        org.is_active = True
    elif status == VerificationStatus.SUSPENDED:
        org.is_verified = False
        org.is_active = False
    else:
        org.is_verified = False
        org.is_active = False


@transaction.atomic
def create_organization(user: User, data: dict[str, Any]) -> Organization:
    # Serialize creations for this account. A persisted creation audit event,
    # rather than a Redis counter, represents one successful new registration.
    # Membership role changes cannot reset the quota.
    User.objects.select_for_update().get(pk=user.pk)
    now = timezone.now()
    window_seconds = max(
        1, int(getattr(settings, "BUSINESS_ORGANIZATION_CREATION_WINDOW_SECONDS", 3600))
    )
    limit = max(1, int(getattr(settings, "BUSINESS_ORGANIZATION_CREATION_LIMIT", 5)))
    recent = BusinessAuditLog.objects.filter(
        actor=user,
        action="organization.create",
        created_at__gte=now - timedelta(seconds=window_seconds),
    )
    country, province, city = _location(
        data.get("province_id"), data.get("city_id"), data.get("country_id")
    )
    org_type = data.get("organization_type") or OrganizationType.OTHER
    if org_type not in OrganizationType.values:
        raise ApiError("نوع شرکت معتبر نیست.")
    first_name = data.get("representative_first_name", "").strip()
    last_name = data.get("representative_last_name", "").strip()
    representative_name = (
        data.get("representative_name", "").strip() or f"{first_name} {last_name}".strip()
    )
    name = data.get("name", "").strip()
    if len(name) < 2:
        raise ApiError("نام رسمی شرکت باید دست‌کم ۲ نویسه باشد.")
    draft = (
        Organization.objects.filter(
            pk__in=OrganizationMember.objects.filter(
                user=user,
                role=MemberRole.OWNER,
                status=MembershipStatus.ACTIVE,
            ).values("organization_id"),
            name__iexact=name,
            organization_type=org_type,
            verification_status=VerificationStatus.DRAFT,
        )
        .order_by("created_at")
        .first()
    )
    supplied_national_id = ascii_digits(data.get("national_id", "").strip())
    supplied_registration_number = ascii_digits(data.get("registration_number", "").strip())
    if draft is not None and (
        not supplied_national_id or draft.national_id in {"", supplied_national_id}
    ) and (
        not supplied_registration_number
        or draft.registration_number in {"", supplied_registration_number}
    ):
        return draft
    if recent.count() >= limit:
        oldest = recent.order_by("created_at").values_list("created_at", flat=True).first()
        retry_after = max(
            1, ceil((oldest + timedelta(seconds=window_seconds) - now).total_seconds())
        )
        raise ApiError(
            "تعداد ثبت شرکت جدید در این بازه زیاد است. پس از پایان زمان انتظار دوباره تلاش کنید.",
            status_code=429,
            code="rate_limited",
            retry_after=retry_after,
        )
    org = Organization(
        name=name,
        english_name=data.get("english_name", "").strip(),
        organization_type=org_type,
        legal_entity_type=data.get("legal_entity_type", "").strip(),
        national_id=ascii_digits(data.get("national_id", "").strip()),
        registration_number=ascii_digits(data.get("registration_number", "").strip()),
        economic_code=ascii_digits(data.get("economic_code", "").strip()),
        ceo_name=data.get("ceo_name", "").strip() or representative_name,
        representative_name=representative_name,
        representative_first_name=first_name,
        representative_last_name=last_name,
        representative_identity_number=ascii_digits(
            data.get("representative_identity_number", "").strip()
        ),
        representative_position=data.get("representative_position", "").strip(),
        representative_relationship=data.get("representative_relationship", "").strip(),
        representative_phone=data.get("representative_phone", "").strip() or (user.phone or ""),
        activity_license_number=data.get("activity_license_number", "").strip(),
        products_services=data.get("products_services", "").strip(),
        industry=_industry(data.get("industry_id")),
        description=data.get("description", "").strip(),
        established_at=established_at_from_year(data.get("establishment_year")),
        country=country or Country.objects.filter(iso2="IR").first(),
        province=province,
        city=city,
        address=data.get("address", "").strip(),
        postal_code=ascii_digits(data.get("postal_code", "").strip()),
        phone=data.get("phone", "").strip(),
        mobile=data.get("mobile", "").strip(),
        email=data.get("email", "").strip(),
        website=data.get("website", "").strip(),
        whatsapp=data.get("whatsapp", "").strip(),
        telegram=data.get("telegram", "").strip(),
        instagram=data.get("instagram", "").strip(),
        verification_status=VerificationStatus.DRAFT,
        is_verified=False,
        is_active=False,
    )
    validate_company_identifiers(org)
    try:
        with transaction.atomic():
            org.full_clean()
            org.save()
            OrganizationMember.objects.create(
                organization=org,
                user=user,
                role=MemberRole.OWNER,
                status=MembershipStatus.ACTIVE,
                invitation_status=InvitationStatus.ACCEPTED,
            )
            sync_trade_members(org)
    except DjangoValidationError as exc:
        raise ApiError(_validation_message(exc)) from exc
    except IntegrityError as exc:
        raise ApiError(
            "شناسه ثبتی واردشده قبلاً استفاده شده است.",
            status_code=409,
            code="duplicate_identifier",
        ) from exc
    audit(user, "organization.create", org)
    return org


def owned_organizations(user: User) -> QuerySet[Organization]:
    ids = OrganizationMember.objects.filter(
        user=user,
        status=MembershipStatus.ACTIVE,
    ).values_list("organization_id", flat=True)
    return Organization.objects.filter(pk__in=ids).select_related("province", "city")


def get_owned_organization(
    user: User,
    organization_id: UUID,
) -> tuple[Organization, OrganizationMember]:
    membership = (
        OrganizationMember.objects.select_related(
            "organization",
            "organization__province",
            "organization__city",
            "organization__industry",
            "organization__country",
        )
        .filter(organization_id=organization_id, user=user, status=MembershipStatus.ACTIVE)
        .first()
    )
    if membership is None:
        raise ApiError("شرکت پیدا نشد.", status_code=404)
    return membership.organization, membership


def update_organization(user: User, organization_id: UUID, data: dict[str, Any]) -> Organization:
    org, membership = get_owned_organization(user, organization_id)
    if membership.role not in PROFILE_ROLES:
        raise ApiError("نقش شما اجازه ویرایش اطلاعات شرکت را نمی‌دهد.", status_code=403)
    ensure_org_editable(org)
    previous = {field: getattr(org, field) for field in _LEGAL_FIELDS}
    country, province, city = _location(
        data.get("province_id", org.province_id),
        data.get("city_id", org.city_id),
        data.get("country_id", org.country_id),
    )
    org_type = data.get("organization_type") or org.organization_type
    if org_type not in OrganizationType.values:
        raise ApiError("نوع شرکت معتبر نیست.")
    assignments = {
        "name": "name",
        "english_name": "english_name",
        "legal_entity_type": "legal_entity_type",
        "ceo_name": "ceo_name",
        "representative_name": "representative_name",
        "representative_first_name": "representative_first_name",
        "representative_last_name": "representative_last_name",
        "representative_position": "representative_position",
        "representative_relationship": "representative_relationship",
        "representative_phone": "representative_phone",
        "activity_license_number": "activity_license_number",
        "products_services": "products_services",
        "description": "description",
        "address": "address",
        "phone": "phone",
        "mobile": "mobile",
        "email": "email",
        "website": "website",
        "whatsapp": "whatsapp",
        "telegram": "telegram",
        "instagram": "instagram",
    }
    digit_fields = {
        "national_id",
        "registration_number",
        "economic_code",
        "representative_identity_number",
        "postal_code",
    }
    for source, field in assignments.items():
        if source in data and data[source] is not None:
            setattr(org, field, str(data[source]).strip())
    for field in digit_fields:
        if field in data and data[field] is not None:
            setattr(org, field, ascii_digits(str(data[field]).strip()))
    if "industry_id" in data:
        org.industry = _industry(data.get("industry_id"))
    if "establishment_year" in data:
        org.established_at = established_at_from_year(data.get("establishment_year"))
    org.organization_type = org_type
    org.country = country
    org.province = province
    org.city = city
    composed = f"{org.representative_first_name} {org.representative_last_name}".strip()
    if composed:
        org.representative_name = composed
        if not org.ceo_name:
            org.ceo_name = composed
    legal_changed = any(previous[field] != getattr(org, field) for field in _LEGAL_FIELDS)
    if legal_changed and org.verification_status == VerificationStatus.VERIFIED:
        org.verification_status = VerificationStatus.DRAFT
        org.submitted_at = None
        org.rejection_reason = ""
        org.reviewed_at = None
        org.reviewed_by = None
    _apply_org_flags(org)
    validate_company_identifiers(org)
    try:
        org.full_clean()
        org.save()
    except DjangoValidationError as exc:
        raise ApiError(_validation_message(exc)) from exc
    except IntegrityError as exc:
        raise ApiError(
            "شناسه ثبتی واردشده قبلاً استفاده شده است.",
            status_code=409,
            code="duplicate_identifier",
        ) from exc
    audit(user, "organization.update", org, legal_changed=legal_changed)
    return org


def set_organization_image(
    user: User,
    organization_id: UUID,
    slot: str,
    upload: UploadedFile,
) -> Organization:
    fields = {"logo": "logo", "cover": "cover_image"}
    field_name = fields.get(slot)
    if field_name is None:
        raise ApiError("محل تصویر معتبر نیست.")
    org, membership = get_owned_organization(user, organization_id)
    if membership.role not in PROFILE_ROLES:
        raise ApiError("نقش شما اجازه ویرایش تصاویر شرکت را نمی‌دهد.", status_code=403)
    ensure_org_editable(org)
    _save_public_image(org, field_name, upload)
    if org.verification_status == VerificationStatus.VERIFIED:
        org.verification_status = VerificationStatus.DRAFT
        org.submitted_at = None
        org.reviewed_at = None
        org.reviewed_by = None
        _apply_org_flags(org)
        org.save(
            update_fields=[
                "verification_status", "submitted_at", "reviewed_at", "reviewed_by",
                "is_verified", "is_active", "updated_at",
            ]
        )
    audit(user, "organization.image", org, slot=slot)
    return org


def submit_organization(user: User, organization_id: UUID) -> Organization:
    org, membership = get_owned_organization(user, organization_id)
    if membership.role not in VERIFICATION_ROLES:
        raise ApiError("فقط مالک یا مدیر می‌تواند درخواست تأیید بفرستد.", status_code=403)
    org = submit_company_registration(user, org)
    audit(user, "organization.submit", org)
    return org


def organization_registration_completion(user: User, organization_id: UUID) -> dict[str, Any]:
    org, membership = get_owned_organization(user, organization_id)
    if membership.role not in PROFILE_ROLES:
        raise ApiError("نقش شما اجازه مشاهده وضعیت ثبت را نمی‌دهد.", status_code=403)
    return company_completion(org)


def individual_registration_completion(user: User) -> dict[str, Any]:
    profile = SellerProfile.objects.filter(user=user).first()
    if profile is None:
        raise ApiError("پروفایل فردی پیدا نشد.", status_code=404)
    return individual_completion(profile)


@transaction.atomic
def staff_decide_organization(
    reviewer: User,
    organization: Organization,
    status: str,
    reason: str = "",
) -> None:
    if not reviewer.has_perm("organizations.moderate_organization"):
        raise DjangoValidationError("مجوز بررسی شرکت را ندارید.")
    if status not in {
        VerificationStatus.VERIFIED,
        VerificationStatus.REJECTED,
        VerificationStatus.SUSPENDED,
    }:
        raise DjangoValidationError("وضعیت بررسی معتبر نیست.")
    if status == VerificationStatus.REJECTED and not reason.strip():
        raise DjangoValidationError("دلیل رد الزامی است.")
    organization = Organization.objects.select_for_update().get(pk=organization.pk)
    if status == VerificationStatus.VERIFIED:
        if organization.verification_status != VerificationStatus.PENDING:
            raise DjangoValidationError("فقط درخواست در انتظار بررسی قابل تأیید است.")
        try:
            validate_company_identifiers(organization)
        except ApiError as exc:
            raise DjangoValidationError(str(exc)) from exc
        completion = company_completion(organization)
        if completion["missing"]:
            raise DjangoValidationError(
                "اطلاعات و مدارک الزامی ناقص است: " + ", ".join(completion["missing"])
            )
        if not required_company_documents(organization) <= approved_documents(organization):
            raise DjangoValidationError("مدارک لازم باید در مدیریت تأیید شوند.")
    elif (
        status == VerificationStatus.REJECTED
        and organization.verification_status != VerificationStatus.PENDING
    ):
        raise DjangoValidationError("فقط درخواست در انتظار بررسی قابل رد است.")
    organization.verification_status = status
    organization.rejection_reason = reason.strip() if status == VerificationStatus.REJECTED else ""
    organization.reviewed_at = timezone.now()
    organization.reviewed_by = reviewer
    _apply_org_flags(organization)
    organization.save()
    audit(reviewer, "organization.decision", organization, status=status)


@transaction.atomic
def staff_reopen_organization(reviewer: User, organization: Organization) -> None:
    """Reopen a suspended registration for correction and fresh review."""
    if not reviewer.has_perm("organizations.moderate_organization"):
        raise DjangoValidationError("مجوز بازگشایی شرکت را ندارید.")
    organization = Organization.objects.select_for_update().get(pk=organization.pk)
    if organization.verification_status != VerificationStatus.SUSPENDED:
        raise DjangoValidationError("فقط شرکت تعلیق‌شده قابل بازگشایی است.")
    organization.verification_status = VerificationStatus.REJECTED
    organization.rejection_reason = "برای فعال‌سازی دوباره، اطلاعات و مدارک را بررسی و ارسال کنید."
    organization.submitted_at = None
    organization.reviewed_at = timezone.now()
    organization.reviewed_by = reviewer
    _apply_org_flags(organization)
    organization.save()
    audit(reviewer, "organization.reopen_for_review", organization)


@transaction.atomic
def staff_decide_individual(
    reviewer: User,
    profile: SellerProfile,
    status: str,
    reason: str = "",
) -> None:
    if not reviewer.has_perm("services.moderate_sellerprofile"):
        raise DjangoValidationError("مجوز بررسی پروفایل فردی را ندارید.")
    if status not in {
        VerificationStatus.VERIFIED,
        VerificationStatus.REJECTED,
        VerificationStatus.SUSPENDED,
    }:
        raise DjangoValidationError("وضعیت بررسی معتبر نیست.")
    if status == VerificationStatus.REJECTED and not reason.strip():
        raise DjangoValidationError("دلیل رد الزامی است.")
    profile = SellerProfile.objects.select_for_update().get(pk=profile.pk)
    if status == VerificationStatus.VERIFIED:
        if profile.verification_status != VerificationStatus.PENDING:
            raise DjangoValidationError("فقط درخواست در انتظار بررسی قابل تأیید است.")
        try:
            validate_individual_identifiers(profile)
        except ApiError as exc:
            raise DjangoValidationError(str(exc)) from exc
        completion = individual_completion(profile)
        if completion["missing"]:
            raise DjangoValidationError(
                "اطلاعات و مدارک الزامی ناقص است: " + ", ".join(completion["missing"])
            )
        if not required_individual_documents(profile) <= approved_documents(profile):
            raise DjangoValidationError("مدارک لازم باید در مدیریت تأیید شوند.")
    elif (
        status == VerificationStatus.REJECTED
        and profile.verification_status != VerificationStatus.PENDING
    ):
        raise DjangoValidationError("فقط درخواست در انتظار بررسی قابل رد است.")
    profile.verification_status = status
    profile.rejection_reason = reason.strip() if status == VerificationStatus.REJECTED else ""
    profile.reviewed_at = timezone.now()
    profile.reviewed_by = reviewer
    profile.is_public = status == VerificationStatus.VERIFIED
    profile.save()
    audit(reviewer, "individual.decision", profile, status=status)


def _target_for_documents(user: User, kind: str, identity_id: str) -> tuple[Any, str]:
    if kind == "individual":
        profile = SellerProfile.objects.filter(user=user).first()
        if profile is None or (identity_id and identity_id != str(profile.pk)):
            raise ApiError("پروفایل فردی پیدا نشد.", status_code=404)
        return profile, str(profile.pk)
    if kind == "organization":
        org, membership = get_owned_organization(user, UUID(identity_id))
        if membership.role not in VERIFICATION_ROLES:
            raise ApiError("فقط مالک یا مدیر می‌تواند مدرک بارگذاری کند.", status_code=403)
        return org, str(org.pk)
    raise ApiError("نوع هویت معتبر نیست.")


def add_document(
    user: User,
    *,
    kind: str,
    identity_id: str,
    document_type: str,
    upload: UploadedFile,
) -> VerificationDocument:
    if document_type not in DocumentType.values:
        raise ApiError("نوع مدرک معتبر نیست.")
    try:
        target, object_id = _target_for_documents(user, kind, identity_id)
    except ValueError as exc:
        raise ApiError("شناسه شرکت معتبر نیست.") from exc
    if kind == "organization":
        ensure_org_editable(target)
    else:
        ensure_individual_editable(target)
    content_type = ContentType.objects.get_for_model(target)
    existing = VerificationDocument.objects.filter(content_type=content_type, object_id=object_id)
    replacement = existing.filter(document_type=document_type).first()
    if replacement is None and existing.count() >= _MAX_DOCUMENTS:
        raise ApiError("برای هر هویت حداکثر 10 مدرک می‌توان بارگذاری کرد.")
    validate_private_document(upload)
    if replacement is not None:
        replacement.file = upload
        replacement.review_status = DocumentReviewStatus.PENDING
        replacement.rejection_reason = ""
        replacement.uploaded_by = user
        replacement.save()
        _mark_document_change(target)
        audit(user, "document.replace", replacement, document_type=document_type)
        return replacement
    document = VerificationDocument(
        content_type=content_type,
        object_id=object_id,
        document_type=document_type,
        file=upload,
        uploaded_by=user,
    )
    document.save()
    _mark_document_change(target)
    audit(user, "document.upload", document, document_type=document_type)
    return document


def _mark_document_change(target: Organization | SellerProfile) -> None:
    if target.verification_status != VerificationStatus.VERIFIED:
        return
    target.verification_status = VerificationStatus.DRAFT
    target.submitted_at = None
    target.reviewed_at = None
    target.reviewed_by = None
    if isinstance(target, Organization):
        _apply_org_flags(target)
        target.save(
            update_fields=[
                "verification_status", "submitted_at", "reviewed_at", "reviewed_by",
                "is_verified", "is_active", "updated_at",
            ]
        )
    else:
        target.is_public = False
        target.save(
            update_fields=[
                "verification_status", "submitted_at", "reviewed_at", "reviewed_by",
                "is_public", "updated_at",
            ]
        )


def documents_for(user: User, kind: str, identity_id: str) -> QuerySet[VerificationDocument]:
    try:
        target, object_id = _target_for_documents(user, kind, identity_id)
    except ValueError as exc:
        raise ApiError("شناسه شرکت معتبر نیست.") from exc
    content_type = ContentType.objects.get_for_model(target)
    return VerificationDocument.objects.filter(content_type=content_type, object_id=object_id)


def document_for_user(user: User, document_id: int) -> VerificationDocument:
    document = VerificationDocument.objects.filter(pk=document_id).first()
    if document is None:
        raise ApiError("مدرک پیدا نشد.", status_code=404)
    if user.has_perm("organizations.view_verificationdocument") or user.has_perm(
        "organizations.moderate_organization"
    ):
        return document
    model = document.content_type.model_class()
    if model is SellerProfile:
        profile = SellerProfile.objects.filter(pk=document.object_id, user=user).first()
        if profile is None:
            raise ApiError("مدرک پیدا نشد.", status_code=404)
        return document
    if model is Organization:
        memberships = OrganizationMember.objects.filter(
            organization_id=document.object_id,
            user=user,
            status=MembershipStatus.ACTIVE,
        )
        memberships = memberships.filter(role__in=VERIFICATION_ROLES)
        if not memberships.exists():
            raise ApiError("مدرک پیدا نشد.", status_code=404)
        return document
    raise ApiError("مدرک پیدا نشد.", status_code=404)


def _guard_membership_change(
    actor_role: str,
    membership: OrganizationMember,
    role: str,
    status: str,
) -> None:
    if actor_role not in MEMBER_ADMIN_ROLES:
        raise ApiError("اجازه مدیریت اعضا را ندارید.", status_code=403)
    if actor_role == MemberRole.ADMIN and (
        membership.role == MemberRole.OWNER or role == MemberRole.OWNER
    ):
        raise ApiError("مدیر نمی‌تواند نقش مالک را تغییر دهد.", status_code=403)
    demoting_owner = role != MemberRole.OWNER or status != MembershipStatus.ACTIVE
    if membership.role == MemberRole.OWNER and demoting_owner:
        others = (
            membership.organization.memberships.filter(
                role=MemberRole.OWNER,
                status=MembershipStatus.ACTIVE,
            )
            .exclude(pk=membership.pk)
            .count()
        )
        if others == 0:
            raise ApiError("آخرین مالک فعال را نمی‌توان حذف یا تغییر نقش داد.")


def invite_member(actor: User, organization_id: UUID, email: str, phone: str) -> None:
    org, membership = get_owned_organization(actor, organization_id)
    if org.verification_status == VerificationStatus.SUSPENDED or not org.is_active:
        raise ApiError("عضویت شرکت تعلیق‌شده قابل تغییر نیست.", status_code=403)
    if membership.role not in MEMBER_ADMIN_ROLES:
        raise ApiError("اجازه دعوت عضو را ندارید.", status_code=403)
    found = None
    if email.strip():
        found = User.objects.filter(email__iexact=email.strip().lower(), is_active=True).first()
    elif phone.strip():
        found = User.objects.filter(phone=phone.strip(), is_active=True).first()
    else:
        raise ApiError("ایمیل یا شماره تلفن عضو را وارد کنید.")
    if found is None or found.pk == actor.pk:
        return
    existing = OrganizationMember.objects.filter(organization=org, user=found).first()
    if existing and existing.status == MembershipStatus.ACTIVE:
        raise ApiError("این کاربر از قبل عضو شرکت است.", status_code=409)
    if existing:
        existing.role = MemberRole.MEMBER
        existing.status = MembershipStatus.INVITED
        existing.invitation_status = InvitationStatus.PENDING
        existing.save()
        target = existing
    else:
        target = OrganizationMember.objects.create(
            organization=org,
            user=found,
            role=MemberRole.MEMBER,
            status=MembershipStatus.INVITED,
            invitation_status=InvitationStatus.PENDING,
        )
    audit(actor, "membership.invite", target, role=target.role)


def update_member(
    actor: User,
    organization_id: UUID,
    member_id: UUID,
    role: str,
    status: str,
) -> OrganizationMember:
    org, actor_membership = get_owned_organization(actor, organization_id)
    if org.verification_status == VerificationStatus.SUSPENDED or not org.is_active:
        raise ApiError("عضویت شرکت تعلیق‌شده قابل تغییر نیست.", status_code=403)
    if role not in MemberRole.values or status not in MembershipStatus.values:
        raise ApiError("نقش یا وضعیت عضویت معتبر نیست.")
    membership = OrganizationMember.objects.filter(pk=member_id, organization=org).first()
    if membership is None:
        raise ApiError("عضو پیدا نشد.", status_code=404)
    _guard_membership_change(actor_membership.role, membership, role, status)
    membership.role = role
    membership.status = status
    if status == MembershipStatus.ACTIVE:
        membership.invitation_status = InvitationStatus.ACCEPTED
    elif status == MembershipStatus.REMOVED:
        membership.invitation_status = InvitationStatus.NONE
    membership.save()
    sync_trade_members(org)
    audit(actor, "membership.update", membership, role=role, status=status)
    return membership


def respond_invite(user: User, member_id: UUID, *, accept: bool) -> OrganizationMember:
    membership = (
        OrganizationMember.objects.select_related("organization")
        .filter(pk=member_id, user=user, invitation_status=InvitationStatus.PENDING)
        .first()
    )
    if membership is None:
        raise ApiError("دعوت پیدا نشد.", status_code=404)
    if membership.organization.verification_status == VerificationStatus.SUSPENDED:
        raise ApiError("این شرکت تعلیق شده است.", status_code=403)
    if accept:
        membership.status = MembershipStatus.ACTIVE
        membership.invitation_status = InvitationStatus.ACCEPTED
    else:
        membership.status = MembershipStatus.REMOVED
        membership.invitation_status = InvitationStatus.DECLINED
    membership.save()
    sync_trade_members(membership.organization)
    audit(user, "membership.accept" if accept else "membership.decline", membership)
    return membership


def dashboard(user: User, identity: ActiveIdentity | None) -> dict[str, Any]:
    if identity is None:
        return {
            "kind": "",
            "id": "",
            "label": "",
            "role": None,
            "verification_status": "",
            "rejection_reason": "",
            "can_publish": False,
            "can_edit_profile": False,
            "can_submit_verification": False,
            "can_manage_members": False,
            "can_manage_trade": False,
            "listings_total": 0,
            "inquiries_new": 0,
            "opportunities_total": 0,
        }
    if identity.organization is not None:
        org = identity.organization
        from apps.transportation.models import TransportCompany

        transportation_company_id = (
            TransportCompany.objects.filter(organization=org, is_active=True)
            .values_list("pk", flat=True)
            .first()
        )
        listings = ProductListing.objects.filter(organization=org)
        inquiries = ProductInquiry.objects.filter(
            listing__organization=org,
            status=ProductInquiry.Status.NEW,
        )
        opportunities = TradeOpportunity.objects.filter(company=org)
        role = identity.role or ""
        return {
            "kind": "organization",
            "id": str(org.pk),
            "label": org.name,
            "role": role,
            "verification_status": org.verification_status,
            "rejection_reason": org.rejection_reason,
            "can_publish": role in PUBLISH_ROLES
            and org.verification_status != VerificationStatus.SUSPENDED,
            "can_edit_profile": role in PROFILE_ROLES,
            "can_submit_verification": role in VERIFICATION_ROLES
            and org.verification_status != VerificationStatus.SUSPENDED,
            "can_manage_members": role in MEMBER_ADMIN_ROLES
            and org.verification_status != VerificationStatus.SUSPENDED,
            "can_manage_trade": role in PUBLISH_ROLES and org.is_active,
            "transportation_company_id": transportation_company_id,
            "can_manage_transportation_gallery": bool(
                transportation_company_id
                and role in PROFILE_ROLES
                and org.is_active
                and org.verification_status != VerificationStatus.SUSPENDED
            ),
            "listings_total": listings.count(),
            "inquiries_new": inquiries.count(),
            "opportunities_total": opportunities.count(),
        }
    seller = identity.seller
    if seller is None:
        raise ApiError("پروفایل فردی پیدا نشد.", status_code=404)
    listings = ProductListing.objects.filter(seller=seller, organization__isnull=True)
    return {
        "kind": "individual",
        "id": str(seller.pk),
        "label": seller.display_name,
        "role": None,
        "verification_status": seller.verification_status,
        "rejection_reason": seller.rejection_reason,
        "can_publish": seller.verification_status != VerificationStatus.SUSPENDED,
        "can_edit_profile": True,
        "can_submit_verification": seller.verification_status != VerificationStatus.SUSPENDED,
        "can_manage_members": False,
        "can_manage_trade": False,
        "listings_total": listings.count(),
        "inquiries_new": ProductInquiry.objects.filter(
            listing__seller=seller,
            listing__organization__isnull=True,
            status=ProductInquiry.Status.NEW,
        ).count(),
        "opportunities_total": 0,
    }


def identity_listings(identity: ActiveIdentity, kind: str) -> QuerySet[ProductListing]:
    if kind and kind not in ProductListing.Kind.values:
        raise ApiError("نوع آگهی معتبر نیست.")
    if identity.organization is not None:
        queryset = ProductListing.objects.filter(organization=identity.organization)
    elif identity.seller is not None:
        queryset = ProductListing.objects.filter(seller=identity.seller, organization__isnull=True)
    else:
        queryset = ProductListing.objects.none()
    if kind:
        queryset = queryset.filter(listing_kind=kind)
    return queryset.order_by("-updated_at")


def _opportunity_message(exc: DjangoValidationError) -> str:
    return _validation_message(exc)


def create_opportunity(user: User, organization_id: UUID, data: dict[str, Any]) -> TradeOpportunity:
    org, membership = get_owned_organization(user, organization_id)
    if membership.role not in PUBLISH_ROLES:
        raise ApiError("نقش شما اجازه ثبت فرصت تجاری را نمی‌دهد.", status_code=403)
    if org.verification_status == VerificationStatus.SUSPENDED or not org.is_active:
        raise ApiError("شرکت تعلیق‌شده نمی‌تواند فرصت تجاری ثبت کند.", status_code=403)
    province = Province.objects.filter(
        pk=data["province_id"],
        country__iso2="IR",
        is_published=True,
    ).first()
    if province is None:
        raise ApiError("استان انتخاب‌شده معتبر نیست.")
    city = None
    if data.get("city_id"):
        city = City.objects.filter(pk=data["city_id"], province=province).first()
        if city is None:
            raise ApiError("شهر انتخاب‌شده با استان انتخابی مطابقت ندارد.")
    opportunity = TradeOpportunity(
        title=data["title"].strip(),
        province=province,
        city=city,
        opportunity_type=data["opportunity_type"],
        description=data["description"].strip(),
        target_market=data.get("target_market", "").strip(),
        company=org,
        source=data.get("source", "").strip() or "ثبت‌شده توسط شرکت در کارفنسا",
        valid_until=data.get("valid_until"),
        created_by=user,
        review_status=OpportunityReviewStatus.PENDING,
        is_published=False,
    )
    try:
        opportunity.full_clean()
        opportunity.save()
    except DjangoValidationError as exc:
        raise ApiError(_opportunity_message(exc)) from exc
    audit(user, "trade.create", opportunity)
    return opportunity


def company_opportunities(user: User, organization_id: UUID) -> QuerySet[TradeOpportunity]:
    org, _membership = get_owned_organization(user, organization_id)
    require_org_role(user, org, PUBLISH_ROLES | {"member"})
    return (
        TradeOpportunity.objects.filter(company=org)
        .select_related("province", "city")
        .order_by("-created_at")
    )


def _editable_opportunity(user: User, opportunity_id: int) -> TradeOpportunity:
    opportunity = (
        TradeOpportunity.objects.select_related("company")
        .filter(pk=opportunity_id, company__isnull=False)
        .first()
    )
    if opportunity is None or opportunity.company is None:
        raise ApiError("فرصت تجاری پیدا نشد.", status_code=404)
    require_org_role(user, opportunity.company, PUBLISH_ROLES)
    if opportunity.is_published:
        raise ApiError("فرصت منتشرشده را از این مسیر نمی‌توان تغییر داد.", status_code=403)
    return opportunity


def update_opportunity(user: User, opportunity_id: int, data: dict[str, Any]) -> TradeOpportunity:
    opportunity = _editable_opportunity(user, opportunity_id)
    opportunity.title = data["title"].strip()
    opportunity.description = data["description"].strip()
    opportunity.opportunity_type = data["opportunity_type"]
    opportunity.review_status = OpportunityReviewStatus.PENDING
    opportunity.rejection_reason = ""
    try:
        opportunity.full_clean()
        opportunity.save()
    except DjangoValidationError as exc:
        raise ApiError(_validation_message(exc)) from exc
    audit(user, "trade.update", opportunity)
    return opportunity


def delete_opportunity(user: User, opportunity_id: int) -> None:
    opportunity = _editable_opportunity(user, opportunity_id)
    audit(user, "trade.delete", opportunity)
    opportunity.delete()


def recent_audit(target: Any, limit: int = 20) -> QuerySet[BusinessAuditLog]:
    return BusinessAuditLog.objects.filter(
        target_type=target._meta.label,
        target_id=str(target.pk),
    )[:limit]
