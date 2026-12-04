import json
import re

import pytest
from django.contrib.auth import get_user_model
from django.core import mail
from django.core.cache import cache
from django.test import Client
from django.test.utils import override_settings

from apps.geography.models import City, Province


@pytest.mark.django_db
def test_registration_and_password_login_use_csrf_protected_sessions() -> None:
    client = Client(enforce_csrf_checks=True)
    registration = {
        "email": "user@example.com",
        "phone": "+989121234567",
        "password": "Qw9!sX4mN2#kL7pV",
    }

    rejected = client.post(
        "/api/v1/auth/register",
        data=json.dumps(registration),
        content_type="application/json",
    )
    assert rejected.status_code == 403

    csrf_response = client.get("/api/v1/auth/csrf")
    assert csrf_response.status_code == 200
    token = csrf_response.json()["message"]
    assert client.cookies["csrftoken"].value

    invalid_email = client.post(
        "/api/v1/auth/register",
        data=json.dumps({**registration, "email": "not-an-email"}),
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert invalid_email.status_code == 400

    registered = client.post(
        "/api/v1/auth/register",
        data=json.dumps(registration),
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert registered.status_code == 201
    user = get_user_model().objects.get(email=registration["email"])
    assert user.check_password(registration["password"])

    duplicate = client.post(
        "/api/v1/auth/register",
        data=json.dumps(registration),
        content_type="application/json",
        HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
    )
    assert duplicate.status_code == 409

    logged_in = client.post(
        "/api/v1/auth/password-login",
        data=json.dumps(
            {"email": registration["email"], "password": registration["password"]}
        ),
        content_type="application/json",
        HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
    )
    assert logged_in.status_code == 200
    assert logged_in.json() == {"email": registration["email"], "phone": "09121234567"}

    current_user = client.get("/api/v1/auth/me")
    assert current_user.status_code == 200
    profile_payload = current_user.json()
    assert {
        key: profile_payload[key]
        for key in ("email", "phone", "first_name", "last_name")
    } == {
        "email": registration["email"],
        "phone": "09121234567",
        "first_name": "",
        "last_name": "",
    }
    assert profile_payload["date_joined"]
    province = Province.objects.get(name_fa="تهران")
    city = City.objects.filter(province=province).first()
    assert city is not None
    cities_response = client.get(
        f"/api/v1/geography/cities/?province_id={province.pk}"
    )
    assert cities_response.status_code == 200
    assert cities_response.json()
    assert all(item["province_id"] == province.pk for item in cities_response.json())

    updated_profile = client.patch(
        "/api/v1/auth/me",
        data=json.dumps(
            {
                "first_name": "سارا",
                "last_name": "احمدی",
                "province_id": province.pk,
                "city_id": city.pk,
            }
        ),
        content_type="application/json",
        HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
    )
    assert updated_profile.status_code == 200
    assert updated_profile.json()["first_name"] == "سارا"
    assert updated_profile.json()["last_name"] == "احمدی"
    assert updated_profile.json()["province_id"] == province.pk
    assert updated_profile.json()["city_id"] == city.pk

    another_province = Province.objects.exclude(pk=province.pk).first()
    assert another_province is not None
    other_city = City.objects.filter(province=another_province).first()
    assert other_city is not None
    mismatched_location = client.patch(
        "/api/v1/auth/me",
        data=json.dumps(
            {
                "first_name": "سارا",
                "last_name": "احمدی",
                "province_id": province.pk,
                "city_id": other_city.pk,
            }
        ),
        content_type="application/json",
        HTTP_X_CSRFTOKEN=client.cookies["csrftoken"].value,
    )
    assert mismatched_location.status_code == 400


def _code_from_mail() -> str:
    match = re.search(r"\d{6}", mail.outbox[-1].body)
    assert match is not None
    return match.group(0)


@pytest.mark.django_db
def test_iranian_mobile_forms_have_one_account_identity() -> None:
    client = Client()
    password = "Qw9!sX4mN2#kL7pV"
    registered = client.post(
        "/api/v1/auth/register",
        data={"email": "digits@example.com", "phone": "۰۹۱۲٣٤٥٦٧٨٩", "password": password},
        content_type="application/json",
    )
    assert registered.status_code == 201, registered.content
    assert get_user_model().objects.get(email="digits@example.com").phone == "09123456789"
    duplicate = client.post(
        "/api/v1/auth/register",
        data={"email": "other-digits@example.com", "phone": "+989123456789", "password": password},
        content_type="application/json",
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["error"]["code"] == "phone_exists"


@pytest.mark.django_db
def test_email_codes_are_bounded_and_single_use() -> None:
    cache.clear()
    account = get_user_model().objects.create_user(
        email="bounded@example.com", phone="09121230001", password="Qw9!sX4mN2#kL7pV"
    )
    client = Client()
    requested = client.post(
        "/api/v1/auth/login", data={"email": account.email}, content_type="application/json"
    )
    assert requested.status_code == 200
    code = _code_from_mail()
    for _ in range(5):
        wrong = client.post(
            "/api/v1/auth/verify",
            data={"email": account.email, "code": "wrong"},
            content_type="application/json",
        )
        assert wrong.status_code == 400
    locked = client.post(
        "/api/v1/auth/verify",
        data={"email": account.email, "code": code},
        content_type="application/json",
    )
    assert locked.status_code == 400

    cache.clear()
    client.post(
        "/api/v1/auth/login", data={"email": account.email}, content_type="application/json"
    )
    code = _code_from_mail()
    verified = client.post(
        "/api/v1/auth/verify",
        data={"email": account.email, "code": code},
        content_type="application/json",
    )
    assert verified.status_code == 200
    reused = client.post(
        "/api/v1/auth/verify",
        data={"email": account.email, "code": code},
        content_type="application/json",
    )
    assert reused.status_code == 400


@pytest.mark.django_db
def test_password_reset_code_is_bounded() -> None:
    cache.clear()
    account = get_user_model().objects.create_user(
        email="reset-bounded@example.com", phone="09121230002", password="Qw9!sX4mN2#kL7pV"
    )
    client = Client()
    requested = client.post(
        "/api/v1/auth/password-reset",
        data={"email": account.email},
        content_type="application/json",
    )
    assert requested.status_code == 200
    code = _code_from_mail()
    for _ in range(5):
        wrong = client.post(
            "/api/v1/auth/password-reset/confirm",
            data={"email": account.email, "code": "wrong", "password": "Ab9!newLongPassword"},
            content_type="application/json",
        )
        assert wrong.status_code == 400
    locked = client.post(
        "/api/v1/auth/password-reset/confirm",
        data={"email": account.email, "code": code, "password": "Ab9!newLongPassword"},
        content_type="application/json",
    )
    assert locked.status_code == 400
    account.refresh_from_db()
    assert account.check_password("Qw9!sX4mN2#kL7pV")


@pytest.mark.django_db
@override_settings(PHONE_OTP_EMAIL_FALLBACK=False, SMS_WEBHOOK_URL="")
def test_phone_otp_requires_real_delivery_outside_development() -> None:
    cache.clear()
    mail.outbox.clear()
    client = Client()
    failed = client.post(
        "/api/v1/auth/phone/otp",
        data={"phone": "09121230003", "email": "hint@example.com"},
        content_type="application/json",
    )
    assert failed.status_code == 503
    assert failed.json()["error"]["code"] == "otp_delivery_unavailable"
    assert not mail.outbox


@pytest.mark.django_db
def test_phone_otp_cooldown_returns_retry_after() -> None:
    cache.clear()
    client = Client()
    payload = {"phone": "09121230004", "email": "phone-code@example.com"}
    first = client.post("/api/v1/auth/phone/otp", data=payload, content_type="application/json")
    assert first.status_code == 200
    limited = client.post("/api/v1/auth/phone/otp", data=payload, content_type="application/json")
    assert limited.status_code == 429
    assert limited["Retry-After"] == "60"


@pytest.mark.django_db
def test_password_change_requires_current_password_and_keeps_session() -> None:
    account = get_user_model().objects.create_user(
        email="change@example.com", phone="09121230005", password="Qw9!sX4mN2#kL7pV"
    )
    client = Client(enforce_csrf_checks=True)
    client.force_login(account)
    token = client.get("/api/v1/auth/csrf").json()["message"]
    payload = {"current_password": "wrong", "new_password": "Ab9!newLongPassword"}
    missing_csrf = client.post(
        "/api/v1/auth/password-change", data=payload, content_type="application/json"
    )
    assert missing_csrf.status_code == 403
    wrong = client.post(
        "/api/v1/auth/password-change",
        data=payload,
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert wrong.status_code == 400
    changed = client.post(
        "/api/v1/auth/password-change",
        data={**payload, "current_password": "Qw9!sX4mN2#kL7pV"},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert changed.status_code == 200
    assert client.get("/api/v1/auth/me").status_code == 200
    account.refresh_from_db()
    assert account.check_password("Ab9!newLongPassword")
