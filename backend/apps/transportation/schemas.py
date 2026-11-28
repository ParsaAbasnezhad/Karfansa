from uuid import UUID

from ninja import Schema
from pydantic import Field

from apps.geography.schemas import CityRef, CountryOut, ProvinceOut, ProvinceRef
from apps.transportation.models import TransportCompany


class TransportModeOut(Schema):
    code: str
    name_fa: str
    name_en: str
    company_count: int = 0


class VehicleTypeOut(Schema):
    slug: str
    name_fa: str
    name_en: str


class TransportCompanyFilters(Schema):
    search: str | None = Field(default=None, max_length=120)
    province: str | None = Field(default=None, max_length=80, pattern=r"^[a-zA-Z0-9_-]+$")
    city: str | None = Field(default=None, max_length=80, pattern=r"^[a-zA-Z0-9_-]+$")
    transport_type: str | None = Field(default=None, max_length=80, pattern=r"^[a-zA-Z0-9_-]+$")
    service_province: str | None = Field(default=None, max_length=80, pattern=r"^[a-zA-Z0-9_-]+$")
    coverage: str | None = Field(default=None, pattern=r"^(domestic|international)$")
    customs_services: bool | None = None
    tracking_available: bool | None = None
    insurance_available: bool | None = None
    is_verified: bool | None = None
    ordering: str | None = Field(default=None, pattern=r"^(newest|name)$")


class TransportCompanyImageOut(Schema):
    id: UUID
    image: str
    alt_text: str
    sort_order: int


class ManagedTransportCompanyImageOut(TransportCompanyImageOut):
    review_status: str


class ManagedGalleryOut(Schema):
    company_id: UUID
    can_manage: bool
    images: list[ManagedTransportCompanyImageOut]


class ImageDescriptionIn(Schema):
    alt_text: str = Field(default="", max_length=160)


class ImageOrderIn(Schema):
    image_ids: list[UUID] = Field(min_length=0, max_length=3)


class TransportCompanyListOut(Schema):
    id: UUID
    slug: str
    name: str
    english_name: str
    logo: str | None
    province: ProvinceRef | None
    city: CityRef | None
    transport_types: list[TransportModeOut]
    description: str
    cover_image: str | None
    tracking_available: bool
    insurance_available: bool
    customs_services: bool
    is_verified: bool
    fleet_capacity: str

    @staticmethod
    def resolve_cover_image(obj: TransportCompany) -> str | None:
        return obj.cover_image.url if obj.cover_image else None

    @staticmethod
    def resolve_logo(obj: TransportCompany) -> str | None:
        return obj.logo.url if obj.logo else None


class TransportCompanyDetailOut(TransportCompanyListOut):
    gallery_images: list[TransportCompanyImageOut]
    vehicle_types: list[VehicleTypeOut]
    service_provinces: list[ProvinceOut]
    origin_countries: list[CountryOut]
    destination_countries: list[CountryOut]
    address: str
    phone: str
    mobile: str
    email: str
    website: str
    whatsapp: str
    telegram: str
    instagram: str

    @staticmethod
    def resolve_gallery_images(obj: TransportCompany) -> list[dict[str, object]]:
        return [
            {
                "id": row.pk,
                "image": f"/api/v1/transport-companies/{obj.slug}/gallery/{row.pk}/file/",
                "alt_text": row.alt_text,
                "sort_order": row.sort_order,
            }
            for row in obj.public_gallery_images
        ]

    @staticmethod
    def resolve_cover_image(obj: TransportCompany) -> str | None:
        return obj.cover_image.url if obj.cover_image else None
