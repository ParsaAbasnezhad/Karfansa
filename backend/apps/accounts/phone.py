"""Mobile OTP shared by registration and login.

Production delivers to the phone through the configured SMS webhook. An explicit
development/test setting permits email delivery for local workflows only.
"""

import logging
import secrets

import requests
from django.conf import settings
from django.contrib.auth import password_validation
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.db import IntegrityError, transaction

from apps.accounts.models import User
from apps.accounts.normalization import normalize_phone, phone_aliases
from apps.accounts.otp import consume_challenge, digest_identifier, enforce_limit, issue_challenge
from apps.core.errors import ApiError

logger = logging.getLogger(__name__)

_INVALID = "کد واردشده معتبر نیست یا منقضی شده است."
_GENERIC_REGISTER = (
    "اگر اطلاعات معتبر باشد، حساب ساخته می‌شود. در غیر این صورت دوباره درخواست کد بدهید."
)


def _key(phone: str) -> str:
    return f"auth-phone-otp:{digest_identifier(phone)}"


def _deliver(phone: str, code: str, hint_email: str) -> None:
    delivered = False
    if settings.PHONE_OTP_EMAIL_FALLBACK:
        user = (
            User.objects.filter(phone__in=phone_aliases(phone), is_active=True)
            .only("email")
            .first()
        )
        recipient = user.email if user else hint_email.strip().lower()
        if recipient:
            send_mail(
                subject="کد تأیید کارفنسا",
                message=f"کد تأیید شما: {code}\nاین کد تا ۵ دقیقه معتبر است.",
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[recipient],
                fail_silently=False,
            )
            delivered = True
    webhook = settings.SMS_WEBHOOK_URL
    if webhook:
        try:
            response = requests.post(
                webhook,
                json={"to": phone, "text": f"کد تأیید کارفنسا: {code}"},
                timeout=5,
            )
            response.raise_for_status()
            delivered = True
        except requests.RequestException:
            logger.warning("Phone OTP webhook failed")
    if not delivered:
        raise ApiError(
            "ارسال کد پیامکی در حال حاضر ممکن نیست. کمی بعد دوباره تلاش کنید.",
            status_code=503,
            code="otp_delivery_unavailable",
        )


def request_phone_otp(phone: str, hint_email: str = "", *, ip_address: str = "") -> None:
    phone = normalize_phone(phone)
    if hint_email.strip():
        try:
            validate_email(hint_email.strip().lower())
        except ValidationError as exc:
            raise ApiError("نشانی ایمیل معتبر نیست.") from exc
    digest = digest_identifier(phone)
    if ip_address:
        enforce_limit(
            f"auth-otp-ip:{digest_identifier(ip_address)}",
            limit=settings.AUTH_OTP_IP_HOURLY_LIMIT,
            window=3600,
            message="تعداد درخواست‌های کد از این شبکه زیاد است. یک ساعت دیگر تلاش کنید.",
        )
    cooldown = settings.AUTH_OTP_SEND_COOLDOWN_SECONDS
    if not cache.add(f"auth-phone-throttle:{digest}", True, timeout=cooldown):
        raise ApiError(
            "کمی صبر کنید و دوباره درخواست کد بدهید.",
            status_code=429,
            code="rate_limited",
            retry_after=cooldown,
        )
    enforce_limit(
        f"auth-phone-hour:{digest}",
        limit=settings.AUTH_OTP_SEND_HOURLY_LIMIT,
        window=3600,
        message="تعداد درخواست کد زیاد است. یک ساعت دیگر دوباره تلاش کنید.",
    )
    code = f"{secrets.randbelow(1_000_000):06d}"
    _deliver(phone, code, hint_email)
    issue_challenge(_key(phone), code, ttl=settings.OTP_TTL_SECONDS)


def _matching_challenge(phone: str, code: str) -> None:
    consume_challenge(
        _key(normalize_phone(phone)),
        code,
        ttl=settings.OTP_TTL_SECONDS,
        invalid_message=_INVALID,
    )


def login_with_phone(phone: str, code: str) -> User:
    phone = normalize_phone(phone)
    _matching_challenge(phone, code)
    user = User.objects.filter(phone__in=phone_aliases(phone), is_active=True).first()
    if user is None:
        raise ApiError(_INVALID, status_code=400, code="invalid_code")
    return user


def register_with_phone(
    *,
    phone: str,
    code: str,
    email: str,
    password: str,
    first_name: str,
    last_name: str,
) -> User:
    phone = normalize_phone(phone)
    email = email.strip().lower()
    first_name = first_name.strip()
    last_name = last_name.strip()
    if not first_name or not last_name:
        raise ApiError("نام و نام خانوادگی را وارد کنید.")
    try:
        validate_email(email)
    except ValidationError as exc:
        raise ApiError("نشانی ایمیل معتبر نیست.") from exc
    candidate = User(email=email, phone=phone, first_name=first_name, last_name=last_name)
    try:
        password_validation.validate_password(password, user=candidate)
    except ValidationError as exc:
        raise ApiError("گذرواژه ضعیف است: " + " ".join(exc.messages)) from exc
    _matching_challenge(phone, code)
    phone_taken = User.objects.filter(phone__in=phone_aliases(phone)).exists()
    email_taken = User.objects.filter(email__iexact=email).exists()
    if phone_taken or email_taken:
        raise ApiError(_GENERIC_REGISTER, status_code=400, code="registration_unavailable")
    try:
        with transaction.atomic():
            user = User.objects.create_user(
                email=email,
                phone=phone,
                password=password,
                first_name=first_name,
                last_name=last_name,
            )
    except IntegrityError as exc:
        raise ApiError(_GENERIC_REGISTER, status_code=400, code="registration_unavailable") from exc
    return user
