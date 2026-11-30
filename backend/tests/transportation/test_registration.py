from io import BytesIO

import pytest
from django.conf import settings
from django.contrib.contenttypes.models import ContentType
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from PIL import Image

from apps.accounts.models import User
from apps.core.errors import ApiError
from apps.geography.models import Country
from apps.organizations.models import (
    DocumentReviewStatus,
    DocumentType,
    MemberRole,
    MembershipStatus,
    Organization,
    OrganizationMember,
    VerificationDocument,
)
from apps.transportation.models import (
    ImageReviewStatus,
    TransportCompanyImage,
    TransportMode,
    VehicleType,
)
from apps.transportation.services import registration
from tests.factories import make_organization, province

pytestmark = pytest.mark.django_db


def actor(org, role=MemberRole.OWNER):
    user = User.objects.create_user(
        email=f"transport-{org.pk}-{role}@example.com",
        phone=f"0912{User.objects.count():07d}",
        password="secret",
    )
    OrganizationMember.objects.create(
        organization=org,
        user=user,
        role=role,
        status=MembershipStatus.ACTIVE,
    )
    return user


def image_upload():
    buffer = BytesIO()
    Image.new("RGB", (80, 60), "blue").save(buffer, format="PNG")
    return SimpleUploadedFile("company.png", buffer.getvalue(), content_type="image/png")


def complete_profile(company, user):
    ir = Country.objects.get(iso2="IR")
    tehran = province("tehran")
    city = tehran.cities.first()
    road = TransportMode.objects.get(code="road")
    vehicle = VehicleType.objects.create(slug="registration-truck", name_fa="test truck", mode=road)
    registration.update_draft(
        company,
        user,
        {
            "name": "شرکت حمل آزمایشی",
            "english_name": "Test Carrier",
            "national_id": "12345678901",
            "registration_number": "123456",
            "legal_company_type": "private_joint_stock",
            "activity_license_number": "LIC-123",
            "description": "Transportation services",
            "establishment_year": 2020,
            "representative_first_name": "Ali",
            "representative_last_name": "Test",
            "representative_identity_number": "1234567890",
            "representative_mobile": "09120000000",
            "representative_position": "Director",
            "representative_relationship": "owner",
            "country_id": ir.pk,
            "province_id": tehran.pk,
            "city_id": city.pk,
            "address": "Full street address",
            "postal_code": "1234567890",
            "phone": "02112345678",
            "mobile": "09120000000",
            "email": "company@example.com",
            "transport_type_codes": [road.code],
            "vehicle_type_slugs": [vehicle.slug],
            "service_categories": ["freight"],
            "activity_scope": "domestic",
            "service_province_ids": [tehran.pk],
            "fleet_model": "owned",
            "fleet_capacity": "10 tons",
            "tracking_available": False,
            "insurance_available": False,
            "customs_services": False,
            "international_transportation": False,
            "warehousing_services": False,
        },
    )
    company.refresh_from_db()
    registration.set_media(company, user, "logo", image_upload())
    registration.set_media(company, user, "cover", image_upload())
    for slot in range(3):
        TransportCompanyImage.objects.create(
            company=company,
            image=f"transportation/gallery/test-{slot}.webp",
            sort_order=slot,
            review_status=ImageReviewStatus.PENDING,
        )
    content_type = ContentType.objects.get_for_model(Organization)
    for kind in registration.REQUIRED_DOCUMENTS:
        VerificationDocument.objects.create(
            content_type=content_type,
            object_id=str(company.organization_id),
            document_type=kind,
            file=f"verification/{kind}.pdf",
            uploaded_by=user,
            review_status=DocumentReviewStatus.APPROVED,
        )
    company.refresh_from_db()
    return company


def test_create_draft_save_resume_and_duplicate():
    org = make_organization()
    user = actor(org)
    company = registration.create_draft(org, user)
    assert company.organization_id == org.pk
    assert company.registration_status == "draft"
    assert company.slug
    registration.update_draft(company, user, {"activity_license_number": "123"})
    company.refresh_from_db()
    assert company.activity_license_number == "123"
    assert "logo" in registration.completion(company)["missing"]
    with pytest.raises(ApiError):
        registration.create_draft(org, user)


def test_draft_media_is_private_and_pending_application_is_locked():
    org = make_organization()
    user = actor(org)
    company = registration.create_draft(org, user)
    company = registration.set_media(company, user, "logo", image_upload())
    company.refresh_from_db()
    stored_name = company.proposed_logo.name
    try:
        assert not company.logo
        assert company.proposed_logo.storage.location == str(settings.PRIVATE_MEDIA_ROOT)
        company.registration_status = "pending_review"
        company.save(update_fields=["registration_status"])
        with pytest.raises(ApiError, match="در حال بررسی"):
            registration.update_draft(company, user, {"description": "change"})
        with pytest.raises(ApiError, match="در حال بررسی"):
            registration.set_media(company, user, "cover", image_upload())
        with pytest.raises(ApiError, match="در حال بررسی"):
            registration.delete_media(company, user, "logo")
    finally:
        company.proposed_logo.storage.delete(stored_name)


def test_submission_requires_media_documents_and_conditional_coverage():
    org = make_organization()
    user = actor(org)
    company = registration.create_draft(org, user)
    with pytest.raises(ApiError):
        registration.submit(company, user)
    company = complete_profile(company, user)
    result = registration.completion(company)
    assert result["can_submit"]
    registration.update_draft(
        company,
        user,
        {
            "activity_scope": "international",
            "service_province_ids": [],
        },
    )
    company.refresh_from_db()
    assert "origin_country_ids" in registration.completion(company)["missing"]
    assert "destination_country_ids" in registration.completion(company)["missing"]


def test_review_publication_sensitive_proposal_and_suspension(client: Client):
    org = make_organization()
    user = actor(org)
    company = complete_profile(registration.create_draft(org, user), user)
    assert client.get(f"/api/v1/transport-companies/{company.slug}/").status_code == 404
    registration.submit(company, user)
    reviewer = User.objects.create_superuser(
        email="transport-reviewer@example.com", phone="09129999999", password="secret"
    )
    company.representative_mobile_verified = True
    company.official_email_verified = True
    company.save(update_fields=["representative_mobile_verified", "official_email_verified"])
    registration.review(company, reviewer, "approved")
    company.refresh_from_db()
    assert company.is_verified
    assert client.get(f"/api/v1/transport-companies/{company.slug}/").status_code == 200
    old_name = company.name
    registration.update_draft(company, user, {"name": "نام جدید"})
    company.refresh_from_db()
    assert company.name == old_name
    assert company.proposed_changes["name"] == "نام جدید"
    assert client.get(f"/api/v1/transport-companies/{company.slug}/").json()["name"] == old_name
    registration.review(company, reviewer, "suspended", "compliance")
    assert client.get(f"/api/v1/transport-companies/{company.slug}/").status_code == 404


def test_cross_organization_profile_access_and_private_document(client: Client):
    own_org = make_organization()
    other_org = make_organization()
    user = actor(own_org)
    other_user = actor(other_org)
    own_company = registration.create_draft(own_org, user)
    company = registration.create_draft(other_org, other_user)
    content_type = ContentType.objects.get_for_model(Organization)
    private_document = VerificationDocument.objects.create(
        content_type=content_type,
        object_id=str(other_org.pk),
        document_type=DocumentType.OWNERSHIP_PROOF,
        file="verification/private-proof.pdf",
        uploaded_by=other_user,
    )
    client.force_login(user)
    client.post(
        "/api/v1/business/identity",
        data={"kind": "organization", "id": str(own_org.pk)},
        content_type="application/json",
    )
    assert client.get("/api/v1/transport-companies/my-profile/").json()["id"] == str(own_company.pk)
    switch = client.post(
        "/api/v1/business/identity",
        data={"kind": "organization", "id": str(other_org.pk)},
        content_type="application/json",
    )
    assert switch.status_code == 403
    assert client.get("/api/v1/transport-companies/my-profile/").json()["id"] == str(own_company.pk)
    assert client.get("/api/v1/transport-companies/my-profile/").status_code == 200
    assert company.organization_id == other_org.pk
    assert (
        client.get(
            f"/api/v1/transport-companies/my-profile/documents/{private_document.pk}/file/"
        ).status_code
        == 404
    )
