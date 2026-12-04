from datetime import datetime
from uuid import UUID

from ninja import Schema
from pydantic import Field


class TransportDraftIn(Schema):
    name: str | None = Field(None, max_length=200)
    english_name: str | None = Field(None, max_length=200)
    national_id: str | None = Field(None, max_length=20)
    registration_number: str | None = Field(None, max_length=30)
    legal_company_type: str | None = Field(None, max_length=80)
    activity_license_number: str | None = Field(None, max_length=80)
    license_number: str | None = Field(None, max_length=80)
    description: str | None = None
    establishment_year: int | None = Field(None, ge=1800, le=2100)
    representative_first_name: str | None = Field(None, max_length=100)
    representative_last_name: str | None = Field(None, max_length=100)
    representative_identity_number: str | None = Field(None, max_length=40)
    representative_mobile: str | None = Field(None, max_length=20)
    representative_position: str | None = Field(None, max_length=100)
    representative_relationship: str | None = Field(
        None, pattern="^(|owner|authorized_representative)$"
    )
    country_id: int | None = None
    province_id: int | None = None
    city_id: int | None = None
    address: str | None = None
    postal_code: str | None = Field(None, max_length=10)
    phone: str | None = Field(None, max_length=20)
    mobile: str | None = Field(None, max_length=20)
    email: str | None = Field(None, max_length=254)
    website: str | None = Field(None, max_length=200)
    whatsapp: str | None = Field(None, max_length=200)
    telegram: str | None = Field(None, max_length=200)
    instagram: str | None = Field(None, max_length=200)
    transport_type_codes: list[str] | None = Field(None, max_length=5)
    vehicle_type_slugs: list[str] | None = Field(None, max_length=100)
    service_province_ids: list[int] | None = Field(None, max_length=100)
    origin_country_ids: list[int] | None = Field(None, max_length=100)
    destination_country_ids: list[int] | None = Field(None, max_length=100)
    service_categories: list[str] | None = Field(None, max_length=7)
    activity_scope: str | None = Field(None, pattern="^(|domestic|international|both)$")
    fleet_model: str | None = Field(None, pattern="^(|owned|leased|contracted|mixed)$")
    fleet_capacity: str | None = Field(None, max_length=100)
    tracking_available: bool | None = None
    insurance_available: bool | None = None
    customs_services: bool | None = None
    international_transportation: bool | None = None
    warehousing_services: bool | None = None


class TransportStartIn(Schema):
    name: str = Field(min_length=2, max_length=200)


class TransportCompletionOut(Schema):
    percentage: int
    missing: list[str]
    can_submit: bool


class TransportProfileOut(TransportDraftIn):
    id: UUID
    organization_id: UUID
    slug: str
    registration_status: str
    status: str
    organization_type: str
    rejection_reason: str
    logo: str | None
    cover: str | None
    logo_url: str | None
    cover_url: str | None
    representative_mobile_verified: bool
    official_email_verified: bool
    completion: TransportCompletionOut


class TransportDocumentOut(Schema):
    id: int
    document_type: str
    review_status: str
    rejection_reason: str
    created_at: datetime


class VehicleLookupOut(Schema):
    slug: str
    name_fa: str
    name_en: str
    mode_code: str | None


class VerificationCodeIn(Schema):
    code: str = Field(min_length=4, max_length=10)
