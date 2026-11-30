import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError, connection, transaction
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.urls import reverse

from apps.accounts.models import User
from apps.core.verification import VerificationStatus
from apps.geography.models import City, Country
from apps.transportation.models import TransportMode, VehicleType
from tests.factories import make_organization, make_transport_company, province

pytestmark = pytest.mark.django_db


def test_transport_modes_are_seeded_in_order(client: Client) -> None:
    response = client.get("/api/v1/transport-companies/transport-types/")

    assert response.status_code == 200
    assert [m["code"] for m in response.json()] == [
        "road",
        "sea",
        "air",
        "rail",
        "multimodal",
        "warehouse",
        "international",
        "customs",
        "urban",
    ]
    assert all("company_count" in item for item in response.json())


def test_national_id_is_unique_only_when_filled() -> None:
    make_transport_company(national_id="")
    make_transport_company(national_id="")
    make_transport_company(national_id="20202020202")

    with pytest.raises(IntegrityError), transaction.atomic():
        make_transport_company(national_id="20202020202")


def test_filters_use_real_relations_and_do_not_duplicate_rows(client: Client) -> None:
    road, sea = TransportMode.objects.get(code="road"), TransportMode.objects.get(code="sea")
    both = make_transport_company(name="هر دو", customs_services=True)
    both.transport_types.set([road, sea])
    both.service_provinces.set([province("tehran"), province("fars")])
    only_sea = make_transport_company(name="فقط دریا")
    only_sea.transport_types.set([sea])
    make_transport_company(name="غیرفعال", is_active=False).transport_types.set([road])

    def names(query: str) -> list[str]:
        return [
            i["name"] for i in client.get(f"/api/v1/transport-companies/{query}").json()["items"]
        ]

    assert names("?transport_type=road") == ["هر دو"]
    assert sorted(names("?transport_type=sea")) == ["فقط دریا", "هر دو"]
    assert names("?service_province=fars") == ["هر دو"]
    assert names("?customs_services=true") == ["هر دو"]
    # A company matching two provinces of the filter must still appear exactly once.
    assert names("?search=هر") == ["هر دو"]


def test_city_and_coverage_filters(client: Client) -> None:
    iran = Country.objects.get(iso2="IR")
    tehran = province("tehran")
    local = make_transport_company(name="داخلی", province=tehran)
    local.service_provinces.set([tehran])
    abroad = make_transport_company(name="بین‌المللی")
    abroad.origin_countries.set([iran])

    def names(query: str) -> list[str]:
        return [
            i["name"] for i in client.get(f"/api/v1/transport-companies/{query}").json()["items"]
        ]

    assert names("?coverage=domestic") == ["داخلی"]
    assert names("?coverage=international") == ["بین‌المللی"]
    assert names(f"?province={tehran.pk}") == ["داخلی"]


def test_detail_includes_coverage_vehicles_and_countries(client: Client) -> None:
    iran = Country.objects.get(iso2="IR")
    carrier = make_transport_company(
        name="الف", english_name="Alpha Freight", fleet_capacity="۵۰ کامیون"
    )
    carrier.service_provinces.set([province("yazd")])
    carrier.origin_countries.set([iran])
    carrier.vehicle_types.set([VehicleType.objects.create(slug="truck", name_fa="کامیون")])

    body = client.get("/api/v1/transport-companies/alpha-freight/").json()

    assert body["service_provinces"][0]["slug"] == "yazd"
    assert body["origin_countries"][0]["iso2"] == "IR"
    assert body["vehicle_types"][0]["slug"] == "truck"
    assert body["fleet_capacity"] == "۵۰ کامیون"


def test_transport_companies_never_appear_in_the_companies_list(client: Client) -> None:
    make_transport_company(name="حمل")
    make_organization(name="شرکت")

    companies = client.get("/api/v1/organizations/").json()["items"]

    assert [c["name"] for c in companies] == ["شرکت"]


def test_public_detail_omits_registration_identifiers(client: Client) -> None:
    make_transport_company(
        name="الف",
        english_name="private-ids",
        national_id="30303030303",
        registration_number="9988",
    )

    body = client.get("/api/v1/transport-companies/private-ids/").json()

    assert "national_id" not in body
    assert "registration_number" not in body


def test_social_contact_fields_accept_profiles_and_reject_unsafe_values() -> None:
    company = make_transport_company(
        name="الف",
        english_name="social-contact-validation",
        telegram="@alpha_freight",
        instagram="alpha.freight",
    )
    company.full_clean()

    company.telegram = "javascript:alert(1)"
    with pytest.raises(ValidationError):
        company.full_clean()

    company.telegram = "https://example.com/alpha_freight"
    with pytest.raises(ValidationError):
        company.full_clean()

    company.telegram = "@alpha_freight"
    company.instagram = "https://instagram.com/alpha.freight/"
    company.full_clean()

    company.instagram = "http://www.instagram.com/alpha.freight/"
    with pytest.raises(ValidationError):
        company.full_clean()


def test_public_detail_includes_registered_contact_channels(client: Client) -> None:
    make_transport_company(
        name="الف",
        english_name="public-contact",
        phone="+982112345678",
        email="contact@example.com",
        telegram="@alpha_freight",
        instagram="alpha.freight",
    )

    body = client.get("/api/v1/transport-companies/public-contact/").json()

    assert body["phone"] == "+982112345678"
    assert body["email"] == "contact@example.com"
    assert body["telegram"] == "@alpha_freight"
    assert body["instagram"] == "alpha.freight"


def test_unknown_or_inactive_transport_company_is_404(client: Client) -> None:
    make_transport_company(name="x", english_name="hidden-carrier", is_active=False)

    assert client.get("/api/v1/transport-companies/hidden-carrier/").status_code == 404


def test_homepage_companies_are_public_limited_and_compact(client: Client) -> None:
    road = TransportMode.objects.get(code="road")
    tehran = province("tehran")
    city = City.objects.create(province=tehran, name_fa="Tehran", slug="tehran")
    for index in range(10):
        company = make_transport_company(
            name=f"Carrier {index:02}",
            description="A" * 300,
            is_verified=index < 9,
            province=tehran,
            city=city,
        )
        company.transport_types.add(road)
    make_transport_company(name="Inactive", is_active=False).transport_types.add(road)
    draft_org = make_organization(verification_status=VerificationStatus.DRAFT)
    make_transport_company(name="Draft linked", organization=draft_org).transport_types.add(road)
    verified_org = make_organization(verification_status=VerificationStatus.VERIFIED)
    make_transport_company(name="Verified linked", organization=verified_org).transport_types.add(
        road
    )

    with CaptureQueriesContext(connection) as queries:
        response = client.get("/api/v1/transport-companies/homepage/?transport_type=road")

    assert response.status_code == 200
    body = response.json()
    assert len(body["items"]) == 8
    assert body["counts"]["all"] == 10
    assert body["counts"]["road"] == 10
    assert all(len(item["description"]) <= 180 for item in body["items"])
    assert body["items"][0]["is_verified"] is True
    assert body["items"][0]["province"]["slug"] == "tehran"
    assert body["items"][0]["city"]["name_fa"] == "Tehran"
    assert all("national_id" not in item for item in body["items"])
    assert all(
        "company_count" not in mode for item in body["items"] for mode in item["transport_types"]
    )
    assert len(queries) <= 4


def test_homepage_reflects_native_admin_company_edit(client: Client) -> None:
    company = make_transport_company(name="Original", is_verified=True)
    homepage = "/api/v1/transport-companies/homepage/"
    assert client.get(homepage).json()["items"][0]["name"] == "Original"

    admin_user = User.objects.create_user(
        email="transport-admin@example.com",
        phone="09120000998",
        is_staff=True,
        is_superuser=True,
    )
    client.force_login(admin_user)
    change_url = reverse("admin:transportation_transportcompany_change", args=[company.pk])
    response = client.post(
        change_url,
        {
            "name": "Updated in admin",
            "slug": company.slug,
            "description": "Unreviewed admin edit",
            "is_active": "on",
            "is_verified": "on",
            "gallery_images-TOTAL_FORMS": "0",
            "gallery_images-INITIAL_FORMS": "0",
            "gallery_images-MIN_NUM_FORMS": "0",
            "gallery_images-MAX_NUM_FORMS": "1000",
            "review_events-TOTAL_FORMS": "0",
            "review_events-INITIAL_FORMS": "0",
            "review_events-MIN_NUM_FORMS": "0",
            "review_events-MAX_NUM_FORMS": "1000",
            "_save": "Save",
        },
    )
    assert response.status_code == 302
    company.refresh_from_db()
    assert company.name == "Original"
    assert company.description == ""
    card = client.get(homepage).json()["items"][0]
    assert card["name"] == "Original"
    assert card["is_verified"] is True

    response = client.post(
        change_url,
        {
            "name": "Updated in admin",
            "slug": company.slug,
            "description": "Unreviewed admin edit",
            "is_verified": "on",
            "gallery_images-TOTAL_FORMS": "0",
            "gallery_images-INITIAL_FORMS": "0",
            "gallery_images-MIN_NUM_FORMS": "0",
            "gallery_images-MAX_NUM_FORMS": "1000",
            "review_events-TOTAL_FORMS": "0",
            "review_events-INITIAL_FORMS": "0",
            "review_events-MIN_NUM_FORMS": "0",
            "review_events-MAX_NUM_FORMS": "1000",
            "_save": "Save",
        },
    )
    assert response.status_code == 302
    company.refresh_from_db()
    assert company.name == "Original"
    assert company.description == ""
    assert client.get(homepage).json()["items"][0]["name"] == "Original"
