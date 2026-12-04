"""Transportation registration rules. Organization owns legal data; this profile owns operations."""

from __future__ import annotations

import re
from datetime import date
from io import BytesIO
from typing import Any

from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.db import IntegrityError, transaction
from django.utils import timezone
from PIL import Image

from apps.accounts.models import User
from apps.core.errors import ApiError
from apps.geography.models import City, Country, Province
from apps.organizations.audit import audit
from apps.organizations.models import (
    DocumentReviewStatus,
    DocumentType,
    MemberRole,
    MembershipStatus,
    Organization,
    OrganizationType,
    VerificationDocument,
)
from apps.transportation.models import (
    ImageReviewStatus,
    TransportCompany,
    TransportMode,
    TransportReviewEvent,
    VehicleType,
)
from apps.transportation.services.gallery import prepare_image

STATUSES = {"draft", "pending_review", "approved", "rejected", "suspended"}
SERVICE_CATEGORIES = {
    "freight",
    "express",
    "bulk",
    "container",
    "cold_chain",
    "heavy_lift",
    "hazardous",
}
SCOPE = {"domestic", "international", "both"}
FLEET_MODELS = {"owned", "leased", "contracted", "mixed"}
PROFILE_FIELDS = {
    "activity_license_number",
    "representative_first_name",
    "representative_last_name",
    "representative_identity_number",
    "representative_mobile",
    "representative_position",
    "representative_relationship",
    "activity_scope",
    "fleet_model",
    "fleet_capacity",
    "tracking_available",
    "insurance_available",
    "customs_services",
    "international_transportation",
    "warehousing_services",
    "service_categories",
}
ORG_FIELDS = {
    "name",
    "english_name",
    "national_id",
    "registration_number",
    "description",
    "address",
    "postal_code",
    "phone",
    "mobile",
    "email",
    "website",
    "whatsapp",
    "telegram",
    "instagram",
}
LIST_FIELDS = {
    "transport_type_codes",
    "vehicle_type_slugs",
    "service_province_ids",
    "origin_country_ids",
    "destination_country_ids",
}
REQUIRED_DOCUMENTS = {
    DocumentType.REGISTRATION,
    DocumentType.TRANSPORT_LICENSE,
    DocumentType.IDENTITY,
    DocumentType.OWNERSHIP_PROOF,
}


def _change_status(company: TransportCompany, status: str, actor: Any, reason: str = "") -> None:
    previous = company.registration_status
    if previous != status:
        company.registration_status = status
        TransportReviewEvent.objects.create(
            company=company, from_status=previous, to_status=status, actor=actor, reason=reason
        )


def _ensure_editable(company: TransportCompany) -> None:
    if company.registration_status == "pending_review":
        raise ApiError(
            "درخواست در حال بررسی است و تا اعلام نتیجه قابل ویرایش نیست.", status_code=409
        )


def _ir_national_id_valid(value: str) -> bool:
    # Legal-entity identifiers differ from personal national codes. Validate the
    # registry format here; staff verify authenticity against the submitted proof.
    return bool(re.fullmatch(r"\d{11}", value)) and len(set(value)) > 1


def _ascii_digits(value: str) -> str:
    return value.translate(
        str.maketrans(
            "۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩",
            "01234567890123456789",
        )
    )


def _validate_identifiers(org: Organization) -> None:
    if org.national_id:
        if org.country and org.country.iso2 == "IR":
            if not _ir_national_id_valid(org.national_id):
                raise ApiError("شناسه ملی شرکت معتبر نیست.")
        elif not re.fullmatch(r"[A-Za-z0-9-]{6,20}", org.national_id):
            raise ApiError("شناسه ثبت شرکت معتبر نیست.")
    if org.registration_number and not re.fullmatch(
        r"[A-Za-z0-9/-]{1,30}", org.registration_number
    ):
        raise ApiError("شماره ثبت شرکت معتبر نیست.")


def _validate_location(org: Organization) -> None:
    if org.province_id and org.country_id and org.province.country_id != org.country_id:
        raise ApiError("استان با کشور انتخاب‌شده مطابقت ندارد.")
    if org.city_id and (not org.province_id or org.city.province_id != org.province_id):
        raise ApiError("شهر با استان انتخاب‌شده مطابقت ندارد.")


def _resolve_ids(model: Any, values: list[Any], field: str) -> list[Any]:
    if len(values) != len(set(values)) or len(values) > 100:
        raise ApiError(f"{field} معتبر نیست.")
    rows = list(model.objects.filter(pk__in=values))
    if len(rows) != len(values):
        raise ApiError(f"{field} معتبر نیست.")
    return rows


def _apply_data(company: TransportCompany, org: Organization, data: dict[str, Any]) -> None:
    for field in ORG_FIELDS:
        if field in data:
            value = data[field]
            if isinstance(value, str):
                value = value.strip()
            if field == "email":
                value = value.lower()
                if value != org.email:
                    company.official_email_verified = False
            if field in {"national_id", "registration_number", "postal_code"}:
                value = _ascii_digits(value)
            if field in {"phone", "mobile"}:
                value = re.sub(r"[\s\-()]", "", _ascii_digits(value))
            setattr(org, field, value)
    if "legal_company_type" in data:
        org.legal_entity_type = data["legal_company_type"].strip()
    if "establishment_year" in data:
        year = data["establishment_year"]
        org.established_at = date(year, 1, 1) if year else None
    for field in PROFILE_FIELDS:
        if field in data:
            value = data[field]
            if isinstance(value, str):
                value = value.strip()
            if field == "representative_mobile" and value != company.representative_mobile:
                company.representative_mobile_verified = False
            if field in {"representative_mobile", "representative_identity_number"}:
                value = _ascii_digits(value)
            if field == "representative_mobile":
                value = re.sub(r"[\s\-()]", "", value)
            setattr(company, field, value)
    for key, model, relation, lookup in (
        ("transport_type_codes", TransportMode, "transport_types", "code"),
        ("vehicle_type_slugs", VehicleType, "vehicle_types", "slug"),
        ("service_province_ids", Province, "service_provinces", "pk"),
        ("origin_country_ids", Country, "origin_countries", "pk"),
        ("destination_country_ids", Country, "destination_countries", "pk"),
    ):
        if key in data:
            values = data[key]
            if len(values) != len(set(values)) or len(values) > 100:
                raise ApiError(f"{key} معتبر نیست.")
            rows = list(model.objects.filter(**{f"{lookup}__in": values}))
            if len(rows) != len(values):
                raise ApiError(f"{key} معتبر نیست.")
            getattr(company, relation).set(rows)
    for key, model, attr in (
        ("country_id", Country, "country"),
        ("province_id", Province, "province"),
        ("city_id", City, "city"),
    ):
        if key in data:
            value = data[key]
            setattr(org, attr, model.objects.filter(pk=value).first() if value else None)
            if value and getattr(org, attr) is None:
                raise ApiError(f"{key} معتبر نیست.")
    _validate_location(org)
    _validate_identifiers(org)
    if company.activity_scope and company.activity_scope not in SCOPE:
        raise ApiError("محدوده فعالیت معتبر نیست.")
    if company.fleet_model and company.fleet_model not in FLEET_MODELS:
        raise ApiError("مدل ناوگان معتبر نیست.")
    if (
        not isinstance(company.service_categories, list)
        or not set(company.service_categories) <= SERVICE_CATEGORIES
    ):
        raise ApiError("دسته خدمات معتبر نیست.")
    if company.representative_relationship and company.representative_relationship not in {
        "owner",
        "authorized_representative",
    }:
        raise ApiError("نسبت نماینده با شرکت معتبر نیست.")
    if company.representative_identity_number and not re.fullmatch(
        r"[A-Za-z0-9-]{6,40}", company.representative_identity_number
    ):
        raise ApiError("شماره مدرک هویتی نماینده معتبر نیست.")
    if company.representative_mobile and not re.fullmatch(
        r"\+?[0-9]{8,20}", company.representative_mobile
    ):
        raise ApiError("شماره همراه نماینده معتبر نیست.")
    selected_modes = set(company.transport_types.values_list("code", flat=True))
    if any(
        row.mode_id and row.mode.code not in selected_modes
        for row in company.vehicle_types.select_related("mode")
    ):
        raise ApiError("نوع وسیله یا تجهیزات با خدمات انتخابی مطابقت ندارد.")
    org.full_clean()
    company.name = org.name
    company.english_name = org.english_name
    company.national_id = org.national_id
    company.registration_number = org.registration_number
    company.description = org.description
    company.country = org.country
    company.province = org.province
    company.city = org.city
    company.address = org.address
    company.phone = org.phone
    company.mobile = org.mobile
    company.email = org.email
    company.website = org.website
    company.whatsapp = org.whatsapp
    company.telegram = org.telegram
    company.instagram = org.instagram
    company.full_clean()


@transaction.atomic
def start_registration(actor: User, name: str) -> tuple[TransportCompany, bool]:
    """Create a transport identity and profile together, or resume the same draft."""
    from apps.organizations.business import create_organization

    name = name.strip()
    if len(name) < 2:
        raise ApiError("نام رسمی شرکت باید دست‌کم ۲ نویسه باشد.")
    User.objects.select_for_update().get(pk=actor.pk)
    owned = Organization.objects.filter(
        memberships__user=actor,
        memberships__role=MemberRole.OWNER,
        memberships__status=MembershipStatus.ACTIVE,
        name__iexact=name,
        organization_type=OrganizationType.TRANSPORTATION,
    ).order_by("created_at")
    for organization in owned.select_related("transport_company"):
        if organization.verification_status == "suspended":
            raise ApiError("این شرکت تعلیق شده است و ثبت دوباره آن مجاز نیست.", status_code=403)
        try:
            profile = organization.transport_company
        except TransportCompany.DoesNotExist:
            return create_draft(organization, actor), True
        if profile.registration_status == "suspended":
            raise ApiError("پروفایل حمل‌ونقل این شرکت تعلیق شده است.", status_code=403)
        return profile, False
    organization = create_organization(
        actor, {"name": name, "organization_type": OrganizationType.TRANSPORTATION}
    )
    return create_draft(organization, actor), True


@transaction.atomic
def create_draft(org: Organization, actor: Any) -> TransportCompany:
    org = Organization.objects.select_for_update().get(pk=org.pk)
    if org.verification_status == "suspended" or (
        org.verification_status == "verified" and not org.is_active
    ):
        raise ApiError("شرکت تعلیق‌شده قابل ثبت نیست.", status_code=403)
    if TransportCompany.objects.filter(organization=org).exists():
        raise ApiError("پروفایل حمل‌ونقل این شرکت قبلاً ثبت شده است.", status_code=409)
    company = TransportCompany.objects.create(
        organization=org,
        name=org.name,
        english_name=org.english_name,
        registration_status="draft",
        is_verified=False,
    )
    audit(actor, "transport.create", company)
    return company


@transaction.atomic
def update_draft(company: TransportCompany, actor: Any, data: dict[str, Any]) -> TransportCompany:
    company = TransportCompany.objects.select_for_update().get(pk=company.pk)
    org = Organization.objects.select_for_update().get(pk=company.organization_id)
    if "license_number" in data:
        data["activity_license_number"] = data.pop("license_number")
    if company.registration_status == "suspended" or org.verification_status == "suspended" or (
        org.verification_status == "verified" and not org.is_active
    ):
        raise ApiError("پروفایل تعلیق‌شده قابل ویرایش نیست.", status_code=403)
    if org.verification_status == "pending_review":
        raise ApiError("اطلاعات حقوقی شرکت در حال بررسی است.", status_code=409)
    _ensure_editable(company)
    unknown = set(data) - (
        ORG_FIELDS
        | PROFILE_FIELDS
        | LIST_FIELDS
        | {"country_id", "province_id", "city_id", "legal_company_type", "establishment_year"}
    )
    if unknown:
        raise ApiError("فیلد نامعتبر در درخواست وجود دارد.")
    if company.is_verified:
        # The approved public record is immutable until a reviewer accepts the proposal.
        candidate = {**company.proposed_changes, **data}
        company.proposed_changes = candidate
        fields = ["proposed_changes", "updated_at"]
        if (
            "representative_mobile" in data
            and data["representative_mobile"] != company.representative_mobile
        ):
            company.representative_mobile_verified = False
            fields.append("representative_mobile_verified")
        if "email" in data and data["email"].strip().lower() != org.email:
            company.official_email_verified = False
            fields.append("official_email_verified")
        company.save(update_fields=fields)
        audit(actor, "transport.propose", company, fields=list(data))
        return company
    if org.is_verified:
        legal_keys = ORG_FIELDS | {
            "country_id",
            "province_id",
            "city_id",
            "legal_company_type",
            "establishment_year",
        }
        legal = {key: data.pop(key) for key in list(data) if key in legal_keys}
        if legal:
            company.proposed_changes = {**company.proposed_changes, **legal}
            if "email" in legal and legal["email"].strip().lower() != org.email:
                company.official_email_verified = False
    try:
        _apply_data(company, org, data)
        org.save()
        company.save()
    except ValidationError as exc:
        raise ApiError(" ".join(exc.messages) if hasattr(exc, "messages") else str(exc)) from exc
    except IntegrityError as exc:
        raise ApiError("شناسه ملی یا شماره ثبت قبلاً استفاده شده است.", status_code=409) from exc
    audit(actor, "transport.update", company, fields=list(data))
    return company


def documents(company: TransportCompany):
    ct = ContentType.objects.get_for_model(Organization)
    return VerificationDocument.objects.filter(
        content_type=ct, object_id=str(company.organization_id)
    )


def completion(company: TransportCompany) -> dict[str, Any]:
    org = company.organization
    proposal = company.proposed_changes

    def value(key: str, fallback: Any) -> Any:
        return proposal.get(key, fallback)

    required = {
        "name": value("name", org.name),
        "english_name": value("english_name", org.english_name),
        "national_id": value("national_id", org.national_id),
        "registration_number": value("registration_number", org.registration_number),
        "legal_company_type": value("legal_company_type", org.legal_entity_type),
        "license_number": value("activity_license_number", company.activity_license_number),
        "description": value("description", org.description),
        "establishment_year": value("establishment_year", org.established_at),
        "representative_first_name": value(
            "representative_first_name", company.representative_first_name
        ),
        "representative_last_name": value(
            "representative_last_name", company.representative_last_name
        ),
        "representative_identity_number": value(
            "representative_identity_number", company.representative_identity_number
        ),
        "representative_mobile": value("representative_mobile", company.representative_mobile),
        "representative_position": value(
            "representative_position", company.representative_position
        ),
        "representative_relationship": value(
            "representative_relationship", company.representative_relationship
        ),
        "country_id": value("country_id", org.country_id),
        "province_id": value("province_id", org.province_id),
        "city_id": value("city_id", org.city_id),
        "address": value("address", org.address),
        "phone": value("phone", org.phone),
        "mobile": value("mobile", org.mobile),
        "email": value("email", org.email),
        "transport_type_codes": value(
            "transport_type_codes", list(company.transport_types.values_list("code", flat=True))
        ),
        "service_categories": value("service_categories", company.service_categories),
        "activity_scope": value("activity_scope", company.activity_scope),
        "fleet_model": value("fleet_model", company.fleet_model),
        "fleet_capacity": value("fleet_capacity", company.fleet_capacity),
        "vehicle_type_slugs": value(
            "vehicle_type_slugs", list(company.vehicle_types.values_list("slug", flat=True))
        ),
        "tracking_available": value("tracking_available", company.tracking_available),
        "insurance_available": value("insurance_available", company.insurance_available),
        "customs_services": value("customs_services", company.customs_services),
        "international_transportation": value(
            "international_transportation", company.international_transportation
        ),
        "warehousing_services": value("warehousing_services", company.warehousing_services),
        "logo": bool(company.proposed_logo or (company.logo and not proposal.get("remove_logo"))),
        "cover": bool(
            company.proposed_cover or (company.cover_image and not proposal.get("remove_cover"))
        ),
        "gallery": company.gallery_images.exclude(review_status=ImageReviewStatus.REJECTED).count()
        >= 3,
    }
    missing = [
        key
        for key, item in required.items()
        if item is None
        or item == ""
        or item == []
        or (item is False and key in {"logo", "cover", "gallery"})
    ]
    scope = required["activity_scope"]
    if scope in {"domestic", "both"} and not value(
        "service_province_ids", list(company.service_provinces.values_list("pk", flat=True))
    ):
        missing.append("service_province_ids")
    if scope in {"international", "both"}:
        if not value(
            "origin_country_ids", list(company.origin_countries.values_list("pk", flat=True))
        ):
            missing.append("origin_country_ids")
        if not value(
            "destination_country_ids",
            list(company.destination_countries.values_list("pk", flat=True)),
        ):
            missing.append("destination_country_ids")
    if org.country and org.country.iso2 == "IR" and not value("postal_code", org.postal_code):
        missing.append("postal_code")
    present_docs = set(
        documents(company)
        .exclude(review_status=DocumentReviewStatus.REJECTED)
        .values_list("document_type", flat=True)
    )
    for kind in sorted(REQUIRED_DOCUMENTS - present_docs):
        missing.append(f"document_{kind}")
    # Explicit None is required for optional capabilities; False is a valid answer.
    total = (
        len(required) + len(REQUIRED_DOCUMENTS) + (3 if scope in {"international", "both"} else 1)
    )
    return {
        "percentage": max(0, round(100 * (total - len(missing)) / total)),
        "missing": missing,
        "can_submit": not missing,
    }


@transaction.atomic
def submit(company: TransportCompany, actor: Any) -> TransportCompany:
    company = (
        TransportCompany.objects.select_for_update(of=("self",))
        .select_related("organization")
        .get(pk=company.pk)
    )
    org = Organization.objects.select_for_update().get(pk=company.organization_id)
    if org.verification_status == "suspended" or (
        org.verification_status == "verified" and not org.is_active
    ):
        raise ApiError("شرکت تعلیق‌شده یا غیرفعال قابل ارسال نیست.", status_code=403)
    if company.registration_status == "suspended":
        raise ApiError("شرکت تعلیق‌شده قابل ارسال نیست.", status_code=403)
    if company.registration_status == "pending_review":
        return company
    has_media_change = bool(company.proposed_logo or company.proposed_cover)
    has_gallery_change = company.gallery_images.filter(
        review_status=ImageReviewStatus.PENDING
    ).exists()
    has_document_change = (
        documents(company).filter(review_status=DocumentReviewStatus.PENDING).exists()
    )
    if company.registration_status == "approved" and not (
        company.proposed_changes or has_media_change or has_gallery_change or has_document_change
    ):
        raise ApiError("تغییر جدیدی برای بررسی وجود ندارد.")
    result = completion(company)
    if not result["can_submit"]:
        raise ApiError("اطلاعات و مدارک ثبت‌نام کامل نیست: " + ", ".join(result["missing"]))
    _change_status(company, "pending_review", actor)
    company.submitted_at = timezone.now()
    company.rejection_reason = ""
    company.save(
        update_fields=["registration_status", "submitted_at", "rejection_reason", "updated_at"]
    )
    audit(actor, "transport.submit", company)
    return company


@transaction.atomic
def review(
    company: TransportCompany, reviewer: Any, status: str, reason: str = ""
) -> TransportCompany:
    if not reviewer.has_perm("transportation.moderate_transportcompany"):
        raise ValidationError("مجوز بررسی شرکت حمل‌ونقل را ندارید.")
    company = (
        TransportCompany.objects.select_for_update(of=("self",))
        .select_related("organization")
        .get(pk=company.pk)
    )
    if status not in {"approved", "rejected", "suspended"}:
        raise ValidationError("وضعیت بررسی معتبر نیست.")
    if status == "rejected" and not reason.strip():
        raise ValidationError("دلیل رد الزامی است.")
    if status == "approved":
        if company.registration_status != "pending_review":
            raise ValidationError("فقط درخواست در انتظار بررسی قابل تأیید است.")
        result = completion(company)
        if not result["can_submit"]:
            raise ValidationError("ثبت‌نام ناقص است: " + ", ".join(result["missing"]))
        if not company.representative_mobile_verified or not company.official_email_verified:
            raise ValidationError("شماره همراه نماینده و ایمیل رسمی باید تأیید شوند.")
        if (
            set(
                documents(company)
                .filter(review_status=DocumentReviewStatus.APPROVED)
                .values_list("document_type", flat=True)
            )
            < REQUIRED_DOCUMENTS
        ):
            raise ValidationError("مدارک لازم باید تأیید شوند.")
        org = Organization.objects.select_for_update().get(pk=company.organization_id)
        if org.verification_status == "suspended":
            raise ValidationError("ابتدا تعلیق هویت حقوقی شرکت را بررسی و بازگشایی کنید.")
        if org.verification_status != "verified":
            if not reviewer.has_perm("organizations.moderate_organization"):
                raise ValidationError("مجوز تأیید هویت حقوقی شرکت را ندارید.")
            org.verification_status = "verified"
            org.is_verified = True
            org.is_active = True
            org.rejection_reason = ""
            org.reviewed_by = reviewer
            org.reviewed_at = timezone.now()
            org.save(
                update_fields=[
                    "verification_status",
                    "is_verified",
                    "is_active",
                    "rejection_reason",
                    "reviewed_by",
                    "reviewed_at",
                    "updated_at",
                ]
            )
        proposed_changes = dict(company.proposed_changes)
        if proposed_changes:
            try:
                mobile_verified = company.representative_mobile_verified
                email_verified = company.official_email_verified
                _apply_data(company, org, proposed_changes)
                company.representative_mobile_verified = mobile_verified
                company.official_email_verified = email_verified
                org.save()
            except (ValidationError, ApiError) as exc:
                raise ValidationError(str(exc)) from exc
            company.proposed_changes = {}
        for slot, public in (("logo", "logo"), ("cover", "cover_image")):
            if proposed_changes.get(f"remove_{slot}"):
                field = getattr(company, public)
                old_name = field.name
                setattr(company, public, "")
                if old_name:
                    transaction.on_commit(
                        lambda name=old_name, storage=field.storage: storage.delete(name)
                    )
        for proposed, public in (("proposed_logo", "logo"), ("proposed_cover", "cover_image")):
            pending = getattr(company, proposed)
            if pending:
                old_name = getattr(company, public).name
                storage = getattr(company, public).storage
                content = ContentFile(pending.open("rb").read(), name="approved.webp")
                getattr(company, public).save("approved.webp", content, save=False)
                pending.delete(save=False)
                if old_name:
                    transaction.on_commit(
                        lambda name=old_name, storage=storage: storage.delete(name)
                    )
        company.gallery_images.filter(review_status=ImageReviewStatus.PENDING).update(
            review_status=ImageReviewStatus.APPROVED,
            reviewed_by=reviewer,
            reviewed_at=timezone.now(),
        )
        company.is_verified = True
        company.is_active = True
    elif status == "rejected" and company.registration_status != "pending_review":
        raise ValidationError("فقط درخواست در انتظار بررسی قابل رد است.")
    elif status == "suspended":
        company.is_active = False
        company.is_verified = False
    elif not company.is_verified:
        company.is_active = True
    _change_status(company, status, reviewer, reason)
    company.rejection_reason = reason.strip() if status == "rejected" else ""
    company.reviewed_at = timezone.now()
    company.reviewed_by = reviewer
    company.save()
    audit(reviewer, "transport.review", company, status=status, reason=reason)
    return company


@transaction.atomic
def set_media(company: TransportCompany, actor: Any, slot: str, upload: Any) -> TransportCompany:
    if slot not in {"logo", "cover"}:
        raise ApiError("نوع تصویر معتبر نیست.")
    company = TransportCompany.objects.select_for_update().get(pk=company.pk)
    if company.registration_status == "suspended":
        raise ApiError("شرکت تعلیق‌شده قابل ویرایش نیست.", status_code=403)
    _ensure_editable(company)
    prepared = prepare_image(upload)
    with Image.open(prepared) as image:
        image.thumbnail((512, 512) if slot == "logo" else (1600, 600), Image.Resampling.LANCZOS)
        output = BytesIO()
        image.save(output, "WEBP", quality=82, method=5)
    target = "proposed_logo" if slot == "logo" else "proposed_cover"
    current = getattr(company, target)
    old_name = current.name
    current.save("image.webp", ContentFile(output.getvalue()), save=False)
    if company.is_verified:
        proposal = dict(company.proposed_changes)
        proposal.pop(f"remove_{slot}", None)
        company.proposed_changes = proposal
        company.save(update_fields=[target, "proposed_changes", "updated_at"])
    else:
        company.save(update_fields=[target, "updated_at"])
    if old_name:
        transaction.on_commit(lambda: current.storage.delete(old_name))
    audit(actor, "transport.media", company, slot=slot)
    return company


@transaction.atomic
def delete_media(company: TransportCompany, actor: Any, slot: str) -> TransportCompany:
    if slot not in {"logo", "cover"}:
        raise ApiError("نوع تصویر معتبر نیست.")
    company = TransportCompany.objects.select_for_update().get(pk=company.pk)
    if company.registration_status == "suspended":
        raise ApiError("شرکت تعلیق‌شده قابل ویرایش نیست.", status_code=403)
    _ensure_editable(company)
    if company.is_verified:
        proposal = dict(company.proposed_changes)
        proposal[f"remove_{slot}"] = True
        company.proposed_changes = proposal
        private_field = getattr(company, f"proposed_{slot}")
        old_name = private_field.name
        setattr(company, f"proposed_{slot}", "")
        company.save(update_fields=["proposed_changes", f"proposed_{slot}", "updated_at"])
        if old_name:
            transaction.on_commit(
                lambda name=old_name, storage=private_field.storage: storage.delete(name)
            )
    else:
        target = "logo" if slot == "logo" else "cover_image"
        private_target = "proposed_logo" if slot == "logo" else "proposed_cover"
        public_field = getattr(company, target)
        private_field = getattr(company, private_target)
        old_names = (
            (public_field.name, public_field.storage),
            (private_field.name, private_field.storage),
        )
        setattr(company, target, "")
        setattr(company, private_target, "")
        company.save(update_fields=[target, private_target, "updated_at"])
        for name, storage in old_names:
            if name:
                transaction.on_commit(lambda name=name, storage=storage: storage.delete(name))
    audit(actor, "transport.media_delete", company, slot=slot)
    return company
