import pytest
from django.core.exceptions import ValidationError
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client

from apps.accounts.models import User
from apps.core.verification import VerificationStatus
from apps.geography.models import Country
from apps.organizations.business import staff_decide_individual, staff_decide_organization
from apps.organizations.models import DocumentReviewStatus, Organization, VerificationDocument
from apps.services.models import SellerProfile
from tests.factories import make_industry, province
from tests.organizations.test_document_validation import minimal_pdf

pytestmark = pytest.mark.django_db


def account(email: str, phone: str) -> User:
    return User.objects.create_user(
        email=email,
        phone=phone,
        password="T3st-password!for-registration",
        first_name="مینا",
        last_name="آزمون",
    )


def pdf_upload(name: str) -> SimpleUploadedFile:
    return SimpleUploadedFile(name, minimal_pdf(), content_type="application/pdf")


def test_registration_endpoints_reject_incomplete_direct_submissions(client: Client) -> None:
    owner = account("incomplete-registration@example.com", "09120004440")
    client.force_login(owner)
    individual = client.post(
        "/api/v1/business/individual",
        data={"display_name": "فعال فردی"},
        content_type="application/json",
    )
    assert individual.status_code == 201
    response = client.post("/api/v1/business/individual/submit")
    assert response.status_code == 400
    assert SellerProfile.objects.get(user=owner).verification_status == VerificationStatus.DRAFT

    company = client.post(
        "/api/v1/business/organizations",
        data={"name": "شرکت ناقص"},
        content_type="application/json",
    )
    assert company.status_code == 201
    response = client.post(f"/api/v1/business/organizations/{company.json()['id']}/submit")
    assert response.status_code == 400
    assert (
        Organization.objects.get(pk=company.json()["id"]).verification_status
        == VerificationStatus.DRAFT
    )


def test_complete_individual_can_be_rejected_corrected_resubmitted_and_approved(
    client: Client,
) -> None:
    owner = account("individual-registration@example.com", "09120004441")
    client.force_login(owner)
    industry = make_industry(is_published=True)
    tehran = province("tehran")
    city = tehran.cities.first()
    iran = Country.objects.get(iso2="IR")
    payload = {
        "display_name": "کارگاه مینا",
        "first_name": owner.first_name,
        "last_name": owner.last_name,
        "national_id": "0012345679",
        "professional_title": "تولیدکننده",
        "bio": "تولید محصولات غذایی باکیفیت.",
        "industry_id": industry.pk,
        "products_services": "محصولات کشاورزی بسته‌بندی‌شده",
        "country_id": iran.pk,
        "province_id": tehran.pk,
        "city_id": city.pk,
        "public_phone": owner.phone,
        "activity_address": "تهران، خیابان نمونه، پلاک ۱",
        "postal_code": "1234567890",
    }
    created = client.post(
        "/api/v1/business/individual",
        data=payload,
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    profile = SellerProfile.objects.get(user=owner)
    document = client.post(
        "/api/v1/business/documents",
        {
            "kind": "individual",
            "identity_id": str(profile.pk),
            "document_type": "identity",
            "upload": pdf_upload("individual-id.pdf"),
        },
    )
    assert document.status_code == 201, document.content
    completion = client.get("/api/v1/business/individual/completion")
    assert completion.status_code == 200
    assert completion.json()["can_submit"] is True
    submitted = client.post("/api/v1/business/individual/submit")
    assert submitted.status_code == 200, submitted.content
    assert submitted.json()["verification_status"] == VerificationStatus.PENDING

    reviewer = User.objects.create_superuser(
        email="registration-reviewer@example.com",
        phone="09120004449",
        password="T3st-password!for-review",
    )
    with pytest.raises(ValidationError, match="مدارک"):
        staff_decide_individual(reviewer, profile, VerificationStatus.VERIFIED)
    staff_decide_individual(
        reviewer, profile, VerificationStatus.REJECTED, "مدرک هویتی را واضح‌تر بارگذاری کنید."
    )
    corrected = {**payload, "bio": "تولید و بسته‌بندی محصولات غذایی باکیفیت."}
    update = client.patch(
        "/api/v1/business/individual",
        data=corrected,
        content_type="application/json",
    )
    assert update.status_code == 200, update.content
    resubmitted = client.post("/api/v1/business/individual/submit")
    assert resubmitted.status_code == 200, resubmitted.content
    assert resubmitted.json()["verification_status"] == VerificationStatus.PENDING
    document_row = VerificationDocument.objects.get(pk=document.json()["id"])
    document_row.review_status = DocumentReviewStatus.APPROVED
    document_row.reviewer = reviewer
    document_row.save(update_fields=["review_status", "reviewer"])
    staff_decide_individual(reviewer, profile, VerificationStatus.VERIFIED)
    profile.refresh_from_db()
    assert profile.verification_status == VerificationStatus.VERIFIED
    assert profile.is_public


def test_complete_company_submission_requires_documents_and_reuses_verified_phone(
    client: Client,
) -> None:
    owner = account("company-registration@example.com", "09120004442")
    client.force_login(owner)
    industry = make_industry(is_published=True)
    tehran = province("tehran")
    city = tehran.cities.first()
    iran = Country.objects.get(iso2="IR")
    created = client.post(
        "/api/v1/business/organizations",
        data={"name": "شرکت نمونه حقوقی", "organization_type": "trading"},
        content_type="application/json",
    )
    assert created.status_code == 201, created.content
    company_id = created.json()["id"]
    payload = {
        "name": "شرکت نمونه حقوقی",
        "legal_entity_type": "سهامی خاص",
        "national_id": "12345678901",
        "registration_number": "123456",
        "establishment_year": 2020,
        "description": "معرفی کامل شرکت برای فعالیت اقتصادی.",
        "representative_first_name": owner.first_name,
        "representative_last_name": owner.last_name,
        "representative_identity_number": "0012345679",
        "representative_phone": owner.phone,
        "representative_position": "مدیرعامل",
        "representative_relationship": "owner",
        "industry_id": industry.pk,
        "products_services": "تولید و عرضه محصولات غذایی",
        "organization_type": "trading",
        "country_id": iran.pk,
        "province_id": tehran.pk,
        "city_id": city.pk,
        "address": "تهران، خیابان نمونه، پلاک ۲",
        "postal_code": "1234567890",
        "phone": "02112345678",
        "email": "office@example.com",
    }
    updated = client.patch(
        f"/api/v1/business/organizations/{company_id}",
        data=payload,
        content_type="application/json",
    )
    assert updated.status_code == 200, updated.content
    assert client.post(f"/api/v1/business/organizations/{company_id}/submit").status_code == 400
    for kind in ("registration", "identity"):
        uploaded = client.post(
            "/api/v1/business/documents",
            {
                "kind": "organization",
                "identity_id": company_id,
                "document_type": kind,
                "upload": pdf_upload(f"{kind}.pdf"),
            },
        )
        assert uploaded.status_code == 201, uploaded.content
    completion = client.get(f"/api/v1/business/organizations/{company_id}/completion")
    assert completion.status_code == 200
    assert completion.json()["can_submit"] is True
    wrong_phone_payload = {**payload, "representative_phone": "09120009999"}
    wrong_phone = client.patch(
        f"/api/v1/business/organizations/{company_id}",
        data=wrong_phone_payload,
        content_type="application/json",
    )
    assert wrong_phone.status_code == 200
    blocked = client.post(f"/api/v1/business/organizations/{company_id}/submit")
    assert blocked.status_code == 400
    restored_phone = client.patch(
        f"/api/v1/business/organizations/{company_id}",
        data=payload,
        content_type="application/json",
    )
    assert restored_phone.status_code == 200
    submitted = client.post(f"/api/v1/business/organizations/{company_id}/submit")
    assert submitted.status_code == 200, submitted.content
    assert submitted.json()["verification_status"] == VerificationStatus.PENDING
    reviewer = User.objects.create_superuser(
        email="company-registration-reviewer@example.com",
        phone="09120004448",
        password="T3st-password!for-review",
    )
    with pytest.raises(ValidationError, match="مدارک"):
        staff_decide_organization(
            reviewer, Organization.objects.get(pk=company_id), VerificationStatus.VERIFIED
        )
    staff_decide_organization(
        reviewer,
        Organization.objects.get(pk=company_id),
        VerificationStatus.REJECTED,
        "اطلاعات تماس را اصلاح کنید.",
    )
    corrected = {**payload, "description": "معرفی تکمیل‌شده شرکت و دامنه فعالیت آن."}
    update = client.patch(
        f"/api/v1/business/organizations/{company_id}",
        data=corrected,
        content_type="application/json",
    )
    assert update.status_code == 200, update.content
    resubmitted = client.post(f"/api/v1/business/organizations/{company_id}/submit")
    assert resubmitted.status_code == 200, resubmitted.content
    assert resubmitted.json()["verification_status"] == VerificationStatus.PENDING
    for row in VerificationDocument.objects.filter(object_id=company_id):
        row.review_status = DocumentReviewStatus.APPROVED
        row.reviewer = reviewer
        row.save(update_fields=["review_status", "reviewer"])
    staff_decide_organization(
        reviewer,
        Organization.objects.get(pk=company_id),
        VerificationStatus.VERIFIED,
    )
    approved_company = Organization.objects.get(pk=company_id)
    assert approved_company.verification_status == VerificationStatus.VERIFIED
    assert approved_company.is_active
