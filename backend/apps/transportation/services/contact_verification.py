"""Bound contact challenges for the legal representative and official company email."""

import hashlib
import hmac
import secrets

from django.conf import settings
from django.core.cache import cache
from django.core.mail import send_mail
from django.db import transaction

from apps.accounts.phone import _matching_challenge, request_phone_otp
from apps.core.errors import ApiError
from apps.organizations.audit import audit
from apps.transportation.models import TransportCompany


def request_mobile(company: TransportCompany) -> None:
    phone = company.proposed_changes.get("representative_mobile", company.representative_mobile)
    if not phone:
        raise ApiError("شماره همراه نماینده را وارد کنید.")
    hint_email = company.proposed_changes.get("email", company.organization.email)
    request_phone_otp(phone, hint_email=hint_email if settings.PHONE_OTP_EMAIL_FALLBACK else "")


@transaction.atomic
def confirm_mobile(company: TransportCompany, actor: object, code: str) -> None:
    company = TransportCompany.objects.select_for_update().get(pk=company.pk)
    phone = company.proposed_changes.get("representative_mobile", company.representative_mobile)
    if not phone:
        raise ApiError("شماره همراه نماینده را وارد کنید.")
    _matching_challenge(phone, code)
    company.representative_mobile_verified = True
    company.save(update_fields=["representative_mobile_verified", "updated_at"])
    audit(actor, "transport.mobile_verified", company)


def _email_key(company: TransportCompany) -> str:
    return f"transport-email-verify:{company.pk}"


def request_email(company: TransportCompany) -> None:
    email = company.proposed_changes.get("email", company.organization.email).strip().lower()
    if not email:
        raise ApiError("ایمیل رسمی شرکت را وارد کنید.")
    throttle_key = f"transport-email-throttle:{company.pk}"
    if not cache.add(throttle_key, True, timeout=60):
        raise ApiError("کمی بعد دوباره تلاش کنید.", status_code=429, retry_after=60)
    code = f"{secrets.randbelow(1_000_000):06d}"
    digest = hashlib.sha256(f"{email}:{code}".encode()).hexdigest()
    cache.set(_email_key(company), (email, digest, 0), timeout=600)
    send_mail(
        "کد تأیید ایمیل شرکت در کارفنسا",
        f"کد تأیید ایمیل رسمی شرکت: {code}",
        settings.DEFAULT_FROM_EMAIL,
        [email],
    )


@transaction.atomic
def confirm_email(company: TransportCompany, actor: object, code: str) -> None:
    company = (
        TransportCompany.objects.select_for_update()
        .select_related("organization")
        .get(pk=company.pk)
    )
    email = company.proposed_changes.get("email", company.organization.email).strip().lower()
    payload = cache.get(_email_key(company))
    if not payload or payload[0] != email:
        raise ApiError("کد تأیید منقضی شده است.")
    expected, attempts = payload[1], payload[2]
    if attempts >= 5:
        cache.delete(_email_key(company))
        raise ApiError("تعداد تلاش بیش از حد مجاز است.", status_code=429, retry_after=600)
    supplied = hashlib.sha256(f"{email}:{code}".encode()).hexdigest()
    if not hmac.compare_digest(expected, supplied):
        cache.set(_email_key(company), (email, expected, attempts + 1), timeout=600)
        raise ApiError("کد تأیید معتبر نیست.")
    cache.delete(_email_key(company))
    company.official_email_verified = True
    company.save(update_fields=["official_email_verified", "updated_at"])
    audit(actor, "transport.email_verified", company)
