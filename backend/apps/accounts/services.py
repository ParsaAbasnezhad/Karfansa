import secrets

from django.conf import settings
from django.contrib.auth import authenticate, password_validation
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.core.validators import validate_email
from django.db import IntegrityError, transaction

from apps.accounts.models import User
from apps.accounts.normalization import normalize_phone, phone_aliases
from apps.accounts.otp import (
    consume_challenge,
    digest_identifier,
    enforce_limit,
    issue_challenge,
)
from apps.core.errors import ApiError


def register_user(*, email: str, phone: str, password: str) -> User:
    email = email.strip().lower()
    phone = normalize_phone(phone)
    if not all((email, phone, password)):
        raise ApiError("ایمیل، تلفن و گذرواژه الزامی هستند.")
    try:
        validate_email(email)
    except ValidationError as exc:
        raise ApiError("نشانی ایمیل معتبر نیست.") from exc
    if User.objects.filter(email__iexact=email).exists():
        raise ApiError("این ایمیل قبلاً ثبت شده است.", status_code=409, code="email_exists")
    if User.objects.filter(phone__in=phone_aliases(phone)).exists():
        raise ApiError("این شمارهٔ تلفن قبلاً ثبت شده است.", status_code=409, code="phone_exists")
    candidate = User(email=email, phone=phone)
    try:
        password_validation.validate_password(password, user=candidate)
    except ValidationError as exc:
        raise ApiError("گذرواژه ضعیف است: " + " ".join(exc.messages)) from exc
    try:
        with transaction.atomic():
            return User.objects.create_user(email=email, phone=phone, password=password)
    except IntegrityError as exc:
        if User.objects.filter(email__iexact=email).exists():
            raise ApiError(
                "این ایمیل قبلاً ثبت شده است.", status_code=409, code="email_exists"
            ) from exc
        if User.objects.filter(phone__in=phone_aliases(phone)).exists():
            raise ApiError(
                "این شمارهٔ تلفن قبلاً ثبت شده است.", status_code=409, code="phone_exists"
            ) from exc
        raise


def password_login(email: str, password: str, *, ip_address: str = "") -> User:
    email = email.strip().lower()
    if ip_address:
        enforce_limit(
            f"auth-password-ip:{digest_identifier(ip_address)}",
            limit=settings.AUTH_PASSWORD_LOGIN_IP_MAX_ATTEMPTS,
            window=900,
            message="تعداد تلاش‌های ورود از این شبکه زیاد است. ۱۵ دقیقه دیگر تلاش کنید.",
        )
    throttle_key = f"auth-password-throttle:{digest_identifier(email)}"
    enforce_limit(
        throttle_key,
        limit=settings.AUTH_PASSWORD_LOGIN_MAX_ATTEMPTS,
        window=900,
        message="تعداد تلاش‌ها زیاد است. ۱۵ دقیقه دیگر دوباره تلاش کنید.",
    )
    user = authenticate(username=email, password=password)
    if user is None:
        raise ApiError("ایمیل یا گذرواژه نادرست است.", status_code=401, code="invalid_credentials")
    cache.delete(throttle_key)
    return user


def _reserve_email_otp(email: str, purpose: str, ip_address: str) -> None:
    window = 3600
    if ip_address:
        enforce_limit(
            f"auth-otp-ip:{digest_identifier(ip_address)}",
            limit=settings.AUTH_OTP_IP_HOURLY_LIMIT,
            window=window,
            message="تعداد درخواست‌های کد از این شبکه زیاد است. یک ساعت دیگر تلاش کنید.",
        )
    identity = digest_identifier(email)
    cooldown = settings.AUTH_OTP_SEND_COOLDOWN_SECONDS
    if not cache.add(f"auth-{purpose}-cooldown:{identity}", True, timeout=cooldown):
        raise ApiError(
            "کمی صبر کنید و دوباره درخواست کد بدهید.",
            status_code=429,
            code="rate_limited",
            retry_after=cooldown,
        )
    enforce_limit(
        f"auth-{purpose}-hour:{identity}",
        limit=settings.AUTH_OTP_SEND_HOURLY_LIMIT,
        window=window,
        message="تعداد درخواست‌های کد زیاد است. یک ساعت دیگر تلاش کنید.",
    )


def send_password_reset(email: str, *, ip_address: str = "") -> None:
    email = email.strip().lower()
    _reserve_email_otp(email, "password-reset", ip_address)
    user = User.objects.filter(email__iexact=email, is_active=True).first()
    if user is None:
        return
    code = f"{secrets.randbelow(1_000_000):06d}"
    send_mail(
        subject="بازیابی گذرواژهٔ کارفنسا",
        message=f"کد بازیابی گذرواژه شما: {code}\nاین کد تا ۱۰ دقیقه معتبر است.",
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
        fail_silently=False,
    )
    issue_challenge(f"auth-password-reset:{digest_identifier(email)}", code, ttl=600)


def reset_password(email: str, code: str, password: str) -> User:
    email = email.strip().lower()
    user = User.objects.filter(email__iexact=email, is_active=True).first()
    if user is None:
        raise ApiError(
            "کد بازیابی معتبر نیست یا منقضی شده است.", status_code=400, code="invalid_code"
        )
    try:
        password_validation.validate_password(password, user=user)
    except ValidationError as exc:
        raise ApiError("گذرواژه ضعیف است: " + " ".join(exc.messages)) from exc
    consume_challenge(
        f"auth-password-reset:{digest_identifier(email)}",
        code,
        ttl=600,
        invalid_message="کد بازیابی معتبر نیست یا منقضی شده است.",
    )
    user.set_password(password)
    user.save(update_fields=["password"])
    cache.delete(f"auth-password-throttle:{digest_identifier(email)}")
    return user


def send_login_code(email: str, *, ip_address: str = "") -> None:
    email = email.strip().lower()
    _reserve_email_otp(email, "login", ip_address)
    user = User.objects.filter(email__iexact=email, is_active=True).first()
    if user is None:
        # Keep the response indistinguishable for existing and unknown email addresses.
        return
    code = f"{secrets.randbelow(1_000_000):06d}"
    send_mail(
        subject="کد ورود کارفنسا",
        message=f"کد یک‌بارمصرف ورود شما: {code}\nاین کد تا ۵ دقیقه معتبر است.",
        from_email=settings.DEFAULT_FROM_EMAIL,
        recipient_list=[user.email],
        fail_silently=False,
    )
    issue_challenge(
        f"auth-otp:{digest_identifier(email)}", code, ttl=settings.OTP_TTL_SECONDS
    )


def verify_login_code(email: str, code: str) -> User:
    email = email.strip().lower()
    consume_challenge(
        f"auth-otp:{digest_identifier(email)}",
        code,
        ttl=settings.OTP_TTL_SECONDS,
        invalid_message="کد واردشده معتبر نیست یا منقضی شده است.",
    )
    user = User.objects.filter(email__iexact=email, is_active=True).first()
    if user is None:
        raise ApiError(
            "کد واردشده معتبر نیست یا منقضی شده است.", status_code=400, code="invalid_code"
        )
    return user


def change_password(user: User, current_password: str, new_password: str) -> None:
    if not user.check_password(current_password):
        raise ApiError("گذرواژه فعلی نادرست است.", code="invalid_credentials")
    if current_password == new_password:
        raise ApiError("گذرواژه تازه باید با گذرواژه فعلی متفاوت باشد.")
    try:
        password_validation.validate_password(new_password, user=user)
    except ValidationError as exc:
        raise ApiError("گذرواژه ضعیف است: " + " ".join(exc.messages)) from exc
    user.set_password(new_password)
    user.save(update_fields=["password"])
