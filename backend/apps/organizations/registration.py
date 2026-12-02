"""Company and individual registration completeness and identifier rules."""

from __future__ import annotations

import re
from datetime import date
from typing import Any

from django.contrib.contenttypes.models import ContentType
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import User
from apps.core.errors import ApiError
from apps.core.verification import USER_SUBMIT_STATES, VerificationStatus
from apps.geography.models import Country
from apps.organizations.models import (
    DocumentReviewStatus,
    DocumentType,
    Organization,
    VerificationDocument,
)
from apps.services.models import SellerProfile

REPRESENTATIVE_RELATIONSHIPS = {"owner", "authorized_representative"}
LEGAL_ENTITY_TYPES = {
    "سهامی خاص",
    "سهامی عام",
    "با مسئولیت محدود",
    "تضامنی",
    "تعاونی",
    "مؤسسه غیرتجاری",
    "سایر",
}
PHONE_RE = re.compile(r"^\+?[0-9\s()-]{8,20}$")
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
REGISTRATION_RE = re.compile(r"^[A-Za-z0-9/-]{1,30}$")
PERSONAL_ID_RE = re.compile(r"^[A-Za-z0-9-]{8,20}$")

COMPANY_REQUIRED_DOCS = {DocumentType.REGISTRATION, DocumentType.IDENTITY}
INDIVIDUAL_REQUIRED_DOCS = {DocumentType.IDENTITY}


def ascii_digits(value: str) -> str:
    return value.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789"))


def normalize_phone(value: str) -> str:
    return re.sub(r"\D", "", ascii_digits(value or ""))


def ir_company_national_id_valid(value: str) -> bool:
    return bool(re.fullmatch(r"\d{11}", value)) and len(set(value)) > 1


def ir_personal_national_id_valid(value: str) -> bool:
    if not re.fullmatch(r"\d{10}", value) or len(set(value)) == 1:
        return False
    checksum = int(value[-1])
    total = sum(int(value[index]) * (10 - index) for index in range(9))
    remainder = total % 11
    if remainder < 2:
        return checksum == remainder
    return checksum == 11 - remainder


def _iso2(country: Country | None) -> str:
    return (country.iso2 if country else "IR").upper()


def validate_company_identifiers(org: Organization) -> None:
    national_id = ascii_digits(org.national_id or "")
    if national_id:
        org.national_id = national_id
        if _iso2(org.country) == "IR":
            if not ir_company_national_id_valid(national_id):
                raise ApiError("شناسه ملی شرکت معتبر نیست.")
        elif not re.fullmatch(r"[A-Za-z0-9-]{6,20}", national_id):
            raise ApiError("شناسه ثبت شرکت معتبر نیست.")
    if org.registration_number:
        org.registration_number = ascii_digits(org.registration_number)
        if not REGISTRATION_RE.fullmatch(org.registration_number):
            raise ApiError("شماره ثبت شرکت معتبر نیست.")
    identity = ascii_digits(org.representative_identity_number or "")
    if identity:
        org.representative_identity_number = identity
        if _iso2(org.country) == "IR":
            if not ir_personal_national_id_valid(identity):
                raise ApiError("کد ملی نماینده معتبر نیست.")
        elif not PERSONAL_ID_RE.fullmatch(identity):
            raise ApiError("شماره مدرک هویتی نماینده معتبر نیست.")
    if org.postal_code:
        org.postal_code = ascii_digits(org.postal_code)
        if _iso2(org.country) == "IR" and not re.fullmatch(r"\d{10}", org.postal_code):
            raise ApiError("کد پستی باید ۱۰ رقم باشد.")


def validate_individual_identifiers(profile: SellerProfile) -> None:
    national_id = ascii_digits(profile.national_id or "")
    if national_id:
        profile.national_id = national_id
        iso2 = _iso2(profile.country)
        if iso2 == "IR":
            if not ir_personal_national_id_valid(national_id):
                raise ApiError("کد ملی واردشده معتبر نیست.")
        elif not PERSONAL_ID_RE.fullmatch(national_id):
            raise ApiError("شماره مدرک هویتی معتبر نیست.")
    if profile.postal_code:
        profile.postal_code = ascii_digits(profile.postal_code)
        if _iso2(profile.country) == "IR" and not re.fullmatch(r"\d{10}", profile.postal_code):
            raise ApiError("کد پستی باید ۱۰ رقم باشد.")


def _present_docs(target: Organization | SellerProfile) -> set[str]:
    content_type = ContentType.objects.get_for_model(target)
    return set(
        VerificationDocument.objects.filter(content_type=content_type, object_id=str(target.pk))
        .exclude(review_status=DocumentReviewStatus.REJECTED)
        .values_list("document_type", flat=True)
    )


def approved_documents(target: Organization | SellerProfile) -> set[str]:
    content_type = ContentType.objects.get_for_model(target)
    return set(
        VerificationDocument.objects.filter(
            content_type=content_type,
            object_id=str(target.pk),
            review_status=DocumentReviewStatus.APPROVED,
        ).values_list("document_type", flat=True)
    )


def required_company_documents(org: Organization) -> set[str]:
    required = set(COMPANY_REQUIRED_DOCS)
    if org.representative_relationship == "authorized_representative":
        required.add(DocumentType.REPRESENTATIVE)
    if org.activity_license_number.strip():
        required.add(DocumentType.ACTIVITY_LICENSE)
    return required


def required_individual_documents(profile: SellerProfile) -> set[str]:
    required = set(INDIVIDUAL_REQUIRED_DOCS)
    if profile.activity_license_number.strip():
        required.add(DocumentType.ACTIVITY_LICENSE)
    return required


def _missing_label(value: Any) -> bool:
    if value is None:
        return True
    if isinstance(value, str):
        return not value.strip()
    return False


def company_completion(org: Organization) -> dict[str, Any]:
    required = {
        "name": org.name,
        "legal_entity_type": org.legal_entity_type,
        "national_id": org.national_id,
        "registration_number": org.registration_number,
        "description": org.description,
        "representative_first_name": org.representative_first_name,
        "representative_last_name": org.representative_last_name,
        "representative_identity_number": org.representative_identity_number,
        "representative_phone": org.representative_phone,
        "representative_position": org.representative_position,
        "representative_relationship": org.representative_relationship,
        "industry_id": org.industry_id,
        "products_services": org.products_services,
        "organization_type": org.organization_type,
        "country_id": org.country_id,
        "province_id": org.province_id,
        "city_id": org.city_id,
        "address": org.address,
        "phone": org.phone,
        "email": org.email,
        "established_at": org.established_at,
    }
    if _iso2(org.country) == "IR":
        required["postal_code"] = org.postal_code
    missing = [key for key, value in required.items() if _missing_label(value)]
    if org.representative_relationship and (
        org.representative_relationship not in REPRESENTATIVE_RELATIONSHIPS
    ):
        missing.append("representative_relationship")
    if org.legal_entity_type not in LEGAL_ENTITY_TYPES:
        missing.append("legal_entity_type")
    if org.national_id:
        national_id = ascii_digits(org.national_id)
        if (_iso2(org.country) == "IR" and not ir_company_national_id_valid(national_id)) or (
            _iso2(org.country) != "IR" and not re.fullmatch(r"[A-Za-z0-9-]{6,20}", national_id)
        ):
            missing.append("national_id")
    if org.registration_number and not REGISTRATION_RE.fullmatch(
        ascii_digits(org.registration_number)
    ):
        missing.append("registration_number")
    if org.representative_identity_number:
        representative_id = ascii_digits(org.representative_identity_number)
        if (
            _iso2(org.country) == "IR" and not ir_personal_national_id_valid(representative_id)
        ) or (_iso2(org.country) != "IR" and not PERSONAL_ID_RE.fullmatch(representative_id)):
            missing.append("representative_identity_number")
    if (
        org.postal_code
        and _iso2(org.country) == "IR"
        and not re.fullmatch(r"\d{10}", ascii_digits(org.postal_code))
    ):
        missing.append("postal_code")
    if org.phone and not PHONE_RE.fullmatch(org.phone):
        missing.append("phone")
    if org.representative_phone and not PHONE_RE.fullmatch(org.representative_phone):
        missing.append("representative_phone")
    if org.email and not EMAIL_RE.fullmatch(org.email):
        missing.append("email")
    present = _present_docs(org)
    for kind in sorted(required_company_documents(org) - present):
        missing.append(f"document_{kind}")
    total = len(required) + len(required_company_documents(org))
    filled = max(total - len(missing), 0)
    return {
        "percentage": int((filled / total) * 100) if total else 0,
        "missing": missing,
        "can_submit": not missing
        and org.verification_status in USER_SUBMIT_STATES | {VerificationStatus.VERIFIED},
    }


def individual_completion(profile: SellerProfile) -> dict[str, Any]:
    required = {
        "first_name": profile.first_name,
        "last_name": profile.last_name,
        "national_id": profile.national_id,
        "display_name": profile.display_name,
        "professional_title": profile.professional_title,
        "bio": profile.bio,
        "industry_id": profile.industry_id,
        "products_services": profile.products_services,
        "province_id": profile.province_id,
        "city_id": profile.city_id,
        "activity_address": profile.activity_address,
        "public_phone": profile.public_phone,
        "country_id": profile.country_id,
    }
    if _iso2(profile.country) == "IR":
        required["postal_code"] = profile.postal_code
    missing = [key for key, value in required.items() if _missing_label(value)]
    if profile.public_phone and not PHONE_RE.fullmatch(profile.public_phone):
        missing.append("public_phone")
    try:
        assert_verified_mobile(profile.user, profile.public_phone)
    except ApiError:
        missing.append("public_phone")
    if profile.public_email and not EMAIL_RE.fullmatch(profile.public_email):
        missing.append("public_email")
    if profile.national_id:
        identity = ascii_digits(profile.national_id)
        if (_iso2(profile.country) == "IR" and not ir_personal_national_id_valid(identity)) or (
            _iso2(profile.country) != "IR" and not PERSONAL_ID_RE.fullmatch(identity)
        ):
            missing.append("national_id")
    if (
        profile.postal_code
        and _iso2(profile.country) == "IR"
        and not re.fullmatch(r"\d{10}", ascii_digits(profile.postal_code))
    ):
        missing.append("postal_code")
    present = _present_docs(profile)
    for kind in sorted(required_individual_documents(profile) - present):
        missing.append(f"document_{kind}")
    total = len(required) + len(required_individual_documents(profile))
    filled = max(total - len(missing), 0)
    return {
        "percentage": int((filled / total) * 100) if total else 0,
        "missing": missing,
        "can_submit": not missing
        and profile.verification_status in USER_SUBMIT_STATES | {VerificationStatus.VERIFIED},
    }


def ensure_org_editable(org: Organization) -> None:
    if org.verification_status == VerificationStatus.PENDING:
        raise ApiError(
            "درخواست در حال بررسی است و تا اعلام نتیجه قابل ویرایش نیست.",
            status_code=409,
        )
    if org.verification_status == VerificationStatus.SUSPENDED:
        raise ApiError("شرکت تعلیق‌شده قابل ویرایش نیست.", status_code=403)


def ensure_individual_editable(profile: SellerProfile) -> None:
    if profile.verification_status == VerificationStatus.PENDING:
        raise ApiError(
            "درخواست در حال بررسی است و تا اعلام نتیجه قابل ویرایش نیست.",
            status_code=409,
        )
    if profile.verification_status == VerificationStatus.SUSPENDED:
        raise ApiError("پروفایل تعلیق‌شده قابل ویرایش نیست.", status_code=403)


def assert_verified_mobile(user: User, submitted: str) -> None:
    account_phone = normalize_phone(getattr(user, "phone", "") or "")
    submitted_phone = normalize_phone(submitted)
    if not account_phone or not submitted_phone or account_phone != submitted_phone:
        raise ApiError("شماره موبایل باید همان شماره تأییدشده حساب کاربری باشد.")


def established_at_from_year(value: Any) -> date | None:
    if value in (None, ""):
        return None
    year = int(ascii_digits(str(value)))
    if year < 1200 or year > 2100:
        raise ApiError("سال تأسیس معتبر نیست.")
    return date(year, 1, 1)


@transaction.atomic
def submit_company_registration(user: User, org: Organization) -> Organization:
    locked = Organization.objects.select_for_update().get(pk=org.pk)
    if locked.verification_status == VerificationStatus.PENDING:
        return locked
    if locked.verification_status == VerificationStatus.SUSPENDED:
        raise ApiError("شرکت تعلیق‌شده با ارسال مجدد فعال نمی‌شود.", status_code=403)
    if locked.verification_status not in USER_SUBMIT_STATES | {VerificationStatus.VERIFIED}:
        raise ApiError("این شرکت در وضعیت فعلی قابل ارسال نیست.")
    validate_company_identifiers(locked)
    assert_verified_mobile(user, locked.representative_phone)
    completion = company_completion(locked)
    if not completion["can_submit"]:
        raise ApiError("اطلاعات و مدارک الزامی هنوز کامل نیست.")
    locked.verification_status = VerificationStatus.PENDING
    locked.submitted_at = timezone.now()
    locked.rejection_reason = ""
    locked.reviewed_at = None
    locked.reviewed_by = None
    locked.is_verified = False
    locked.is_active = True
    locked.save()
    return locked


@transaction.atomic
def submit_individual_registration(user: User, profile: SellerProfile) -> SellerProfile:
    locked = SellerProfile.objects.select_for_update().get(pk=profile.pk)
    if locked.verification_status == VerificationStatus.PENDING:
        return locked
    if locked.verification_status == VerificationStatus.SUSPENDED:
        raise ApiError("پروفایل تعلیق‌شده با ارسال مجدد فعال نمی‌شود.", status_code=403)
    if locked.verification_status not in USER_SUBMIT_STATES | {VerificationStatus.VERIFIED}:
        raise ApiError("این پروفایل در وضعیت فعلی قابل ارسال نیست.")
    validate_individual_identifiers(locked)
    assert_verified_mobile(user, locked.public_phone)
    completion = individual_completion(locked)
    if not completion["can_submit"]:
        raise ApiError("اطلاعات و مدارک الزامی هنوز کامل نیست.")
    locked.verification_status = VerificationStatus.PENDING
    locked.submitted_at = timezone.now()
    locked.rejection_reason = ""
    locked.reviewed_at = None
    locked.reviewed_by = None
    locked.save()
    return locked
