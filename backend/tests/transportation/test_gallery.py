from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from threading import Barrier

import pytest
from django.core.files.storage import FileSystemStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import close_old_connections
from django.test import Client
from PIL import Image

from apps.accounts.models import User
from apps.core.errors import ApiError
from apps.core.verification import VerificationStatus
from apps.organizations.models import MemberRole, MembershipStatus, OrganizationMember
from apps.transportation.admin import TransportCompanyImageAdminForm
from apps.transportation.models import (
    ImageReviewStatus,
    TransportCompanyImage,
    TransportMode,
)
from apps.transportation.services import gallery
from tests.factories import make_organization, make_transport_company, province

pytestmark = pytest.mark.django_db


def make_upload(color: str = "navy") -> SimpleUploadedFile:
    stream = BytesIO()
    Image.new("RGB", (80, 60), color).save(stream, "PNG")
    return SimpleUploadedFile("fleet.png", stream.getvalue(), content_type="image/png")


@pytest.fixture
def private_storage(tmp_path, monkeypatch):
    storage = FileSystemStorage(location=tmp_path)
    monkeypatch.setattr(TransportCompanyImage._meta.get_field("image"), "storage", storage)
    return storage


def owner_client(company) -> tuple[Client, User]:
    user = User.objects.create_user(
        email=f"owner-{company.pk}@example.com", phone="09120001001", password="pass"
    )
    OrganizationMember.objects.create(
        organization=company.organization,
        user=user,
        role=MemberRole.OWNER,
        status=MembershipStatus.ACTIVE,
    )
    client = Client()
    client.force_login(user)
    response = client.post(
        "/api/v1/business/identity",
        data={"kind": "organization", "id": str(company.organization_id)},
        content_type="application/json",
    )
    assert response.status_code == 200
    return client, user


def linked_company():
    org = make_organization(verification_status=VerificationStatus.VERIFIED)
    return make_transport_company(
        organization=org, is_verified=True, registration_status="approved"
    )


def test_search_normalizes_persian_and_searches_location_description_and_mode(client: Client):
    road = TransportMode.objects.get(code="road")
    company = make_transport_company(
        name="شركت باربری كیش",
        description="خدمات حمل و نقل",
        province=province("tehran"),
        is_verified=True,
        registration_status="approved",
    )
    company.transport_types.add(road)
    for query in ("شرکت", "كیش", "حمل", "تهران", road.name_fa):
        response = client.get("/api/v1/transport-companies/", {"search": query})
        assert response.status_code == 200
        assert [item["id"] for item in response.json()["items"]] == [str(company.pk)]


def test_search_pagination_and_linked_publication_policy(client: Client):
    make_transport_company(name="الف", is_verified=True, registration_status="approved")
    make_transport_company(name="ب", is_verified=True, registration_status="approved")
    hidden = linked_company()
    hidden.organization.verification_status = VerificationStatus.SUSPENDED
    hidden.organization.save(update_fields=["verification_status"])
    response = client.get("/api/v1/transport-companies/", {"limit": 1, "offset": 1})
    assert response.status_code == 200
    assert response.json()["count"] == 2
    assert len(response.json()["items"]) == 1
    assert client.get(f"/api/v1/transport-companies/{hidden.slug}/").status_code == 404


def test_gallery_upload_moderation_and_public_file(client: Client, private_storage):
    company = linked_company()
    owner, user = owner_client(company)
    response = owner.post(
        "/api/v1/transport-companies/my-gallery/", {"upload": make_upload(), "alt_text": "کامیون"}
    )
    assert response.status_code == 201
    image_id = response.json()["id"]
    row = TransportCompanyImage.objects.get(pk=image_id)
    assert row.image.name.endswith(".webp")
    assert row.review_status == ImageReviewStatus.PENDING
    assert private_storage.exists(row.image.name)
    public = client.get(f"/api/v1/transport-companies/{company.slug}/").json()
    assert public["gallery_images"] == []
    assert (
        client.get(
            f"/api/v1/transport-companies/{company.slug}/gallery/{image_id}/file/"
        ).status_code
        == 404
    )

    reviewer = User.objects.create_user(
        email="reviewer@example.com", phone="09120001002", password="pass", is_staff=True
    )
    gallery.moderate_image(row, ImageReviewStatus.APPROVED, reviewer)
    public = client.get(f"/api/v1/transport-companies/{company.slug}/").json()
    assert len(public["gallery_images"]) == 1
    assert client.get(public["gallery_images"][0]["image"]).status_code == 200
    with pytest.raises(ApiError):
        gallery.moderate_image(row, ImageReviewStatus.REJECTED, user)


@pytest.mark.django_db(transaction=True)
def test_gallery_limit_replace_reorder_delete_and_cleanup(private_storage):
    company = linked_company()
    rows = [gallery.add_image(company, make_upload(), None) for _ in range(3)]
    assert [row.sort_order for row in rows] == [0, 1, 2]
    with pytest.raises(ApiError):
        gallery.add_image(company, make_upload(), None)
    gallery.reorder_images(company, [rows[2].pk, rows[0].pk, rows[1].pk], None)
    assert list(company.gallery_images.values_list("id", flat=True)) == [
        rows[2].pk,
        rows[0].pk,
        rows[1].pk,
    ]
    old_name = rows[0].image.name
    replaced = gallery.replace_image(rows[0], make_upload("red"), None)
    assert replaced.image.name != old_name
    assert not private_storage.exists(old_name)
    assert replaced.review_status == ImageReviewStatus.PENDING
    gallery.delete_image(replaced, None)
    assert not private_storage.exists(replaced.image.name)
    assert [row.sort_order for row in company.gallery_images.all()] == [0, 1]


@pytest.mark.parametrize(
    "upload",
    [
        SimpleUploadedFile("fleet.svg", b"<svg></svg>", content_type="image/svg+xml"),
        SimpleUploadedFile("fleet.png", b"corrupt", content_type="image/png"),
        SimpleUploadedFile(
            "fleet.png", b"x" * (gallery.MAX_UPLOAD_BYTES + 1), content_type="image/png"
        ),
    ],
)
def test_invalid_images_are_rejected(upload, private_storage):
    with pytest.raises(ApiError):
        gallery.prepare_image(upload)


def test_disguised_format_and_extreme_dimension_are_rejected(private_storage):
    png = make_upload()
    with pytest.raises(ApiError):
        gallery.prepare_image(SimpleUploadedFile("fleet.exe", png.read()))
    wide = BytesIO()
    Image.new("RGB", (gallery.MAX_SOURCE_DIMENSION + 1, 1)).save(wide, "PNG")
    with pytest.raises(ApiError):
        gallery.prepare_image(SimpleUploadedFile("wide.png", wide.getvalue()))


def test_admin_gallery_upload_uses_validated_webp_image(private_storage):
    company = make_transport_company()
    form = TransportCompanyImageAdminForm(
        data={"company": str(company.pk), "sort_order": 0, "review_status": "pending"},
        files={"image": make_upload()},
    )
    assert form.is_valid(), form.errors
    assert form.cleaned_data["image"].name == "gallery.webp"

    invalid = TransportCompanyImageAdminForm(
        data={"company": str(company.pk), "sort_order": 0, "review_status": "pending"},
        files={"image": SimpleUploadedFile("bad.png", b"not an image")},
    )
    assert not invalid.is_valid()
    assert "image" in invalid.errors


def test_failed_audit_rolls_back_upload_and_removes_private_file(private_storage, tmp_path):
    company = linked_company()

    def fail_audit(_row):
        raise RuntimeError("audit unavailable")

    with pytest.raises(RuntimeError, match="audit unavailable"):
        gallery.add_image(company, make_upload(), None, on_mutation=fail_audit)
    assert not company.gallery_images.exists()
    assert not list(tmp_path.rglob("*.webp"))


def test_cross_company_gallery_access_is_denied(private_storage):
    first = linked_company()
    second = linked_company()
    client, _user = owner_client(first)
    image = gallery.add_image(second, make_upload(), None)
    response = client.delete(f"/api/v1/transport-companies/my-gallery/{image.pk}/")
    assert response.status_code == 404
    assert TransportCompanyImage.objects.filter(pk=image.pk).exists()


def test_suspended_identity_cannot_manage_gallery(private_storage):
    company = linked_company()
    client, _user = owner_client(company)
    company.organization.verification_status = VerificationStatus.SUSPENDED
    company.organization.save(update_fields=["verification_status"])
    assert client.get("/api/v1/transport-companies/my-gallery/").status_code == 403
    assert (
        client.post(
            "/api/v1/transport-companies/my-gallery/", {"upload": make_upload()}
        ).status_code
        == 403
    )


@pytest.mark.django_db(transaction=True)
def test_concurrent_uploads_do_not_exceed_three(private_storage):
    company = linked_company()
    gallery.add_image(company, make_upload(), None)
    gallery.add_image(company, make_upload(), None)
    barrier = Barrier(2)

    def upload_one(_index):
        close_old_connections()
        barrier.wait(timeout=10)
        try:
            gallery.add_image(company, make_upload(), None)
            return "created"
        except ApiError as exc:
            assert exc.status_code == 409
            return "full"
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(upload_one, range(2)))
    assert sorted(results) == ["created", "full"]
    assert company.gallery_images.count() == 3
