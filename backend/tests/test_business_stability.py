"""Regression coverage for identity recovery and registration creation."""

from io import BytesIO

import pytest
from django.test import Client, override_settings
from PIL import Image

from apps.accounts.models import User
from apps.core.verification import VerificationStatus
from apps.organizations.access import SESSION_KEY
from apps.organizations.business import staff_reopen_organization
from apps.organizations.models import BusinessAuditLog, Organization
from apps.transportation.models import TransportCompany

pytestmark = pytest.mark.django_db


def account() -> User:
    return User.objects.create_user(
        email="stability-owner@example.com",
        phone="09123334445",
        password="T3st-password!stability",
    )


def test_stale_active_identity_recovers_without_blocking_registration(client: Client) -> None:
    user = account()
    client.force_login(user)
    session = client.session
    session[SESSION_KEY] = {"kind": "organization", "id": "00000000-0000-0000-0000-000000000001"}
    session.save()

    identities = client.get("/api/v1/business/identities")
    assert identities.status_code == 200
    assert identities.json()["active"] is None
    assert SESSION_KEY not in client.session
    created = client.post(
        "/api/v1/business/organizations",
        data={"name": "شرکت بازیابی", "organization_type": "trading"},
        content_type="application/json",
    )
    assert created.status_code == 201, created.content


@override_settings(BUSINESS_ORGANIZATION_CREATION_LIMIT=1)
def test_company_creation_quota_counts_only_persisted_new_drafts(client: Client) -> None:
    user = account()
    client.force_login(user)
    first = client.post(
        "/api/v1/business/organizations",
        data={"name": "شرکت نخست", "organization_type": "trading"},
        content_type="application/json",
    )
    assert first.status_code == 201, first.content
    patch = client.patch(
        f"/api/v1/business/organizations/{first.json()['id']}",
        data={"description": "پیش نویس ویرایش شد"},
        content_type="application/json",
    )
    assert patch.status_code == 200, patch.content
    repeated = client.post(
        "/api/v1/business/organizations",
        data={"name": "شرکت نخست", "organization_type": "trading"},
        content_type="application/json",
    )
    assert repeated.status_code == 201
    assert repeated.json()["id"] == first.json()["id"]
    limited = client.post(
        "/api/v1/business/organizations",
        data={"name": "شرکت دوم", "organization_type": "trading"},
        content_type="application/json",
    )
    assert limited.status_code == 429
    assert int(limited["Retry-After"]) > 0
    assert Organization.objects.count() == 1
    assert BusinessAuditLog.objects.filter(actor=user, action="organization.create").count() == 1


def test_transport_start_creates_one_draft_identity_and_allows_gallery(client: Client) -> None:
    user = account()
    client.force_login(user)
    started = client.post(
        "/api/v1/transport-companies/registration/",
        data={"name": "شرکت حمل آزمایشی"},
        content_type="application/json",
    )
    assert started.status_code == 201, started.content
    profile = started.json()
    organization = Organization.objects.get(pk=profile["organization_id"])
    assert organization.verification_status == VerificationStatus.DRAFT
    assert not organization.is_active
    assert organization.organization_type == "transportation"
    assert TransportCompany.objects.get(pk=profile["id"]).organization_id == organization.pk
    assert client.get("/api/v1/transport-companies/my-profile/").status_code == 200
    assert client.get("/api/v1/transport-companies/my-gallery/").status_code == 200
    saved = client.patch(
        "/api/v1/transport-companies/my-profile/",
        data={"activity_license_number": "LIC-123"},
        content_type="application/json",
    )
    assert saved.status_code == 200, saved.content

    buffer = BytesIO()
    Image.new("RGB", (80, 60), "blue").save(buffer, format="PNG")
    from django.core.files.uploadedfile import SimpleUploadedFile

    uploaded = client.post(
        "/api/v1/transport-companies/my-gallery/",
        data={
            "upload": SimpleUploadedFile(
                "gallery.png", buffer.getvalue(), content_type="image/png"
            ),
            "alt_text": "ناوگان آزمایشی",
        },
    )
    assert uploaded.status_code == 201, uploaded.content
    resumed = client.post(
        "/api/v1/transport-companies/registration/",
        data={"name": "شرکت حمل آزمایشی"},
        content_type="application/json",
    )
    assert resumed.status_code == 200, resumed.content
    assert resumed.json()["id"] == profile["id"]
    assert Organization.objects.count() == 1
    assert TransportCompany.objects.count() == 1


def test_suspension_stays_restricted_and_does_not_block_new_identity(client: Client) -> None:
    user = account()
    client.force_login(user)
    first = client.post(
        "/api/v1/transport-companies/registration/",
        data={"name": "شرکت تعلیق"},
        content_type="application/json",
    )
    assert first.status_code == 201
    organization = Organization.objects.get(pk=first.json()["organization_id"])
    organization.verification_status = VerificationStatus.SUSPENDED
    organization.is_active = False
    organization.save(update_fields=["verification_status", "is_active"])
    blocked = client.patch(
        "/api/v1/transport-companies/my-profile/",
        data={"description": "blocked"},
        content_type="application/json",
    )
    assert blocked.status_code == 403
    distinct = client.post(
        "/api/v1/transport-companies/registration/",
        data={"name": "شرکت مستقل"},
        content_type="application/json",
    )
    assert distinct.status_code == 201, distinct.content
    assert distinct.json()["organization_id"] != str(organization.pk)


def test_admin_reopens_suspension_for_resubmission() -> None:
    user = account()
    reviewer = User.objects.create_superuser(
        email="stability-reviewer@example.com",
        phone="09123334446",
        password="T3st-password!reviewer",
    )
    from apps.organizations.business import create_organization

    organization = create_organization(user, {"name": "شرکت بازگشایی"})
    organization.verification_status = VerificationStatus.SUSPENDED
    organization.save(update_fields=["verification_status"])
    staff_reopen_organization(reviewer, organization)
    organization.refresh_from_db()
    assert organization.verification_status == VerificationStatus.REJECTED
    assert not organization.is_active
    assert BusinessAuditLog.objects.filter(
        actor=reviewer, action="organization.reopen_for_review", target_id=str(organization.pk)
    ).exists()
