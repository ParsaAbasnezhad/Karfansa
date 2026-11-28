import json
from io import BytesIO

import pytest
from django.contrib.auth import get_user_model
from django.core.files.storage import FileSystemStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from PIL import Image

from apps.management.models import AdminAuditEvent
from apps.transportation.models import TransportCompany, TransportCompanyImage


def _admin_client(email: str, phone: str) -> tuple[Client, str]:
    password = "strong-test-administrator-password"
    get_user_model().objects.create_superuser(email=email, phone=phone, password=password)
    client = Client(enforce_csrf_checks=True)
    csrf_response = client.get("/api/v1/management/auth/csrf", secure=True, HTTP_HOST="localhost")
    assert csrf_response.status_code == 200
    token = csrf_response.json()["csrf_token"]
    response = client.post(
        "/api/v1/management/auth/login",
        data=json.dumps({"email": email, "password": password}),
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token, HTTP_REFERER="https://localhost/",
        secure=True, HTTP_HOST="localhost",
    )
    assert response.status_code == 200
    return client, token


def _png() -> SimpleUploadedFile:
    output = BytesIO()
    Image.new("RGB", (24, 16), "navy").save(output, "PNG")
    return SimpleUploadedFile("fleet.png", output.getvalue(), content_type="image/png")


def _post(client: Client, path: str, token: str, data: dict):
    return client.post(
        path, data=data, secure=True, HTTP_HOST="localhost",
        HTTP_X_CSRFTOKEN=token, HTTP_REFERER="https://localhost/",
    )


@pytest.mark.django_db
def test_management_gallery_is_private_scoped_moderated_and_audited(tmp_path, monkeypatch):
    monkeypatch.setattr(
        TransportCompanyImage._meta.get_field("image"),
        "storage", FileSystemStorage(location=tmp_path),
    )
    first = TransportCompany.objects.create(name="حمل و نقل یک")
    second = TransportCompany.objects.create(name="حمل و نقل دو")
    uploader, token = _admin_client("transport-admin-1@example.test", "+989120000321")
    reviewer, reviewer_token = _admin_client("transport-admin-2@example.test", "+989120000322")
    base = f"/api/v1/management/resources/transportation.transportcompany/{first.pk}/gallery"

    upload = _post(uploader, base, token, {"upload": _png(), "alt_text": "کامیون شرکت"})
    assert upload.status_code == 201
    image_id = upload.json()["id"]
    assert upload.json()["review_status"] == "pending"
    assert AdminAuditEvent.objects.filter(action="transportation.gallery.upload", target_id=image_id).exists()

    listing = uploader.get(base, secure=True, HTTP_HOST="localhost")
    assert listing.status_code == 200
    assert len(listing.json()["items"]) == 1
    company_list = "/api/v1/management/resources/transportation.transportcompany"
    with_images = uploader.get(company_list, {"has_gallery": "true"}, secure=True, HTTP_HOST="localhost")
    without_images = uploader.get(company_list, {"has_gallery": "false"}, secure=True, HTTP_HOST="localhost")
    assert with_images.status_code == 200
    assert [item["id"] for item in with_images.json()["items"]] == [str(first.pk)]
    assert without_images.status_code == 200
    assert [item["id"] for item in without_images.json()["items"]] == [str(second.pk)]
    preview = uploader.get(f"{base}/{image_id}/file", secure=True, HTTP_HOST="localhost")
    assert preview.status_code == 200
    assert preview["Content-Type"] == "image/webp"
    assert "no-store" in preview["Cache-Control"]
    assert uploader.get(
        f"/api/v1/management/resources/transportation.transportcompany/{second.pk}/gallery/{image_id}/file",
        secure=True, HTTP_HOST="localhost",
    ).status_code == 404
    assert uploader.get(
        f"/api/v1/transport-companies/{first.slug}/gallery/{image_id}/file/",
        secure=True, HTTP_HOST="localhost",
    ).status_code == 404

    own_review = uploader.post(
        f"{base}/{image_id}/moderate",
        data=json.dumps({"status": "approved"}), content_type="application/json",
        secure=True, HTTP_HOST="localhost", HTTP_X_CSRFTOKEN=token,
        HTTP_REFERER="https://localhost/",
    )
    assert own_review.status_code == 403
    approved = reviewer.post(
        f"{base}/{image_id}/moderate",
        data=json.dumps({"status": "approved"}), content_type="application/json",
        secure=True, HTTP_HOST="localhost", HTTP_X_CSRFTOKEN=reviewer_token,
        HTTP_REFERER="https://localhost/",
    )
    assert approved.status_code == 200
    assert approved.json()["review_status"] == "approved"
    assert AdminAuditEvent.objects.filter(action="transportation.gallery.approved", target_id=image_id).exists()


@pytest.mark.django_db
def test_management_gallery_requires_explicit_image_permission():
    from apps.management.models import AdminProfile

    company = TransportCompany.objects.create(name="حمل و نقل بدون دسترسی")
    user = get_user_model().objects.create_user(
        email="transport-limited@example.test", phone="+989120000323",
        password="strong-test-administrator-password", is_staff=True,
    )
    AdminProfile.objects.create(user=user, individual_actions=[
        "transportation.transportcompany.view",
        "transportation.transportcompany.view_sensitive",
    ])
    client = Client(enforce_csrf_checks=True)
    csrf = client.get("/api/v1/management/auth/csrf", secure=True, HTTP_HOST="localhost").json()["csrf_token"]
    login = client.post(
        "/api/v1/management/auth/login",
        data=json.dumps({"email": user.email, "password": "strong-test-administrator-password"}),
        content_type="application/json", secure=True, HTTP_HOST="localhost",
        HTTP_X_CSRFTOKEN=csrf, HTTP_REFERER="https://localhost/",
    )
    assert login.status_code == 200
    response = client.get(
        f"/api/v1/management/resources/transportation.transportcompany/{company.pk}/gallery",
        secure=True, HTTP_HOST="localhost",
    )
    assert response.status_code == 403
