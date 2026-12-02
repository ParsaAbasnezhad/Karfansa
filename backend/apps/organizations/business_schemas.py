from datetime import date, datetime
from uuid import UUID

from ninja import Schema
from pydantic import Field


class IdentityOut(Schema):
    kind: str
    id: str
    label: str
    role: str | None
    verification_status: str
    is_active_context: bool


class IdentitiesOut(Schema):
    identities: list[IdentityOut]
    active: IdentityOut | None


class SwitchIn(Schema):
    kind: str
    id: str = ""


class IndividualIn(Schema):
    display_name: str = Field(default="", max_length=120)
    first_name: str = Field(default="", max_length=80)
    last_name: str = Field(default="", max_length=80)
    national_id: str = Field(default="", max_length=20)
    professional_title: str = Field(default="", max_length=120)
    bio: str = Field(default="", max_length=1500)
    industry_id: int | None = None
    products_services: str = ""
    activity_license_number: str = Field(default="", max_length=80)
    province_id: int | None = None
    city_id: int | None = None
    country_id: int | None = None
    public_phone: str = Field(default="", max_length=20)
    public_email: str = ""
    activity_address: str = ""
    postal_code: str = Field(default="", max_length=10)
    is_public: bool = True


class IndividualOut(Schema):
    id: int
    display_name: str
    first_name: str
    last_name: str
    national_id: str
    professional_title: str
    bio: str
    industry_id: int | None
    industry_name: str | None
    products_services: str
    activity_license_number: str
    province_id: int | None
    city_id: int | None
    country_id: int | None
    province_name: str | None
    city_name: str | None
    public_phone: str
    public_email: str
    activity_address: str
    postal_code: str
    is_public: bool
    verification_status: str
    rejection_reason: str
    profile_image: str | None = None


class OrganizationIn(Schema):
    name: str = Field(default="", max_length=200)
    english_name: str = ""
    organization_type: str = "other"
    legal_entity_type: str = ""
    national_id: str = ""
    registration_number: str = ""
    economic_code: str = ""
    establishment_year: int | None = None
    ceo_name: str = ""
    representative_name: str = ""
    representative_first_name: str = ""
    representative_last_name: str = ""
    representative_identity_number: str = ""
    representative_position: str = ""
    representative_relationship: str = ""
    representative_phone: str = ""
    activity_license_number: str = ""
    products_services: str = ""
    industry_id: int | None = None
    description: str = ""
    country_id: int | None = None
    province_id: int | None = None
    city_id: int | None = None
    address: str = ""
    postal_code: str = ""
    phone: str = ""
    mobile: str = ""
    email: str = ""
    website: str = ""
    whatsapp: str = ""
    telegram: str = ""
    instagram: str = ""


class OrganizationOut(Schema):
    id: UUID
    name: str
    english_name: str = ""
    slug: str
    organization_type: str
    legal_entity_type: str
    national_id: str
    registration_number: str
    economic_code: str
    establishment_year: int | None
    ceo_name: str
    representative_name: str
    representative_first_name: str
    representative_last_name: str
    representative_identity_number: str
    representative_position: str
    representative_relationship: str
    representative_phone: str
    activity_license_number: str
    products_services: str
    industry_id: int | None
    industry_name: str | None
    description: str
    country_id: int | None
    province_id: int | None
    city_id: int | None
    province_name: str | None
    city_name: str | None
    address: str
    postal_code: str
    phone: str
    mobile: str
    email: str
    website: str
    whatsapp: str
    telegram: str
    instagram: str
    verification_status: str
    rejection_reason: str
    is_verified: bool
    is_active: bool
    role: str | None = None
    logo_url: str | None = None
    cover_url: str | None = None


class RegistrationCompletionOut(Schema):
    percentage: int
    missing: list[str]
    can_submit: bool


class DocumentOut(Schema):
    id: int
    document_type: str
    review_status: str
    rejection_reason: str
    created_at: datetime


class MemberOut(Schema):
    id: UUID
    user_id: int
    display_name: str
    role: str
    status: str
    invitation_status: str
    created_at: datetime


class InviteIn(Schema):
    email: str = ""
    phone: str = ""


class MemberUpdateIn(Schema):
    role: str
    status: str


class DashboardOut(Schema):
    kind: str
    id: str
    label: str
    role: str | None
    verification_status: str
    rejection_reason: str
    can_publish: bool
    can_edit_profile: bool
    can_submit_verification: bool
    can_manage_members: bool
    can_manage_trade: bool
    listings_total: int
    inquiries_new: int
    opportunities_total: int
    transportation_company_id: UUID | None = None
    can_manage_transportation_gallery: bool = False


class OpportunityIn(Schema):
    title: str = Field(min_length=3, max_length=250)
    province_id: int
    city_id: int | None = None
    opportunity_type: str
    description: str = Field(min_length=10)
    target_market: str = ""
    source: str = ""
    valid_until: date | None = None


class OpportunityUpdateIn(Schema):
    title: str = Field(min_length=3, max_length=250)
    opportunity_type: str
    description: str = Field(min_length=10)


class OpportunityOut(Schema):
    id: int
    title: str
    slug: str
    opportunity_type: str
    description: str
    review_status: str
    rejection_reason: str
    is_published: bool
    province_name: str
    valid_until: date | None


class MessageOut(Schema):
    message: str
