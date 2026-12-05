# ruff: noqa: RUF001
"""Public, canonical content selection shared by HTML and XML responses."""

from dataclasses import dataclass
from urllib.parse import quote

from django.conf import settings
from django.db.models import Q, QuerySet
from django.utils import timezone

from apps.analysis.selectors import public_reports
from apps.core.verification import VerificationStatus
from apps.geography.models import Province
from apps.organizations.models import Industry, Organization
from apps.services.api import _public_listing_queryset
from apps.services.models import ProductListing, SellerProfile
from apps.trade.selectors import public_opportunities
from apps.transportation.models import TransportCompany


@dataclass(frozen=True)
class Section:
    name: str
    path: str
    title: str
    description: str
    queryset: QuerySet | None = None
    key: str = "slug"
    lastmod: str | None = None
    title_field: str = "title"
    description_field: str = "description"
    image_field: str | None = None
    schema: str = "WebPage"


def public_companies():
    return Organization.objects.filter(
        is_active=True, is_verified=True, verification_status=VerificationStatus.VERIFIED
    )


def public_transport():
    return TransportCompany.objects.filter(
        is_active=True, is_verified=True, registration_status="approved"
    ).filter(
        Q(organization__isnull=True)
        | Q(
            organization__is_active=True,
            organization__is_verified=True,
            organization__verification_status=VerificationStatus.VERIFIED,
        )
    )


def public_individuals():
    return SellerProfile.objects.filter(
        is_public=True, verification_status=VerificationStatus.VERIFIED
    )


def sections() -> dict[str, Section]:
    listings = _public_listing_queryset().filter(published_at__lte=timezone.now())
    return {
        "companies": Section(
            "companies",
            "/companies",
            "شرکت‌ها",
            "معرفی شرکت‌های تأییدشده در کارفنسا.",
            public_companies(),
            lastmod="updated_at",
            title_field="name",
            image_field="cover_image",
            schema="Organization",
        ),
        "individuals": Section(
            "individuals",
            "/individuals",
            "فعالان اقتصادی",
            "پروفایل فعالان اقتصادی تأییدشده در کارفنسا.",
            public_individuals(),
            key="pk",
            lastmod="updated_at",
            title_field="display_name",
            description_field="bio",
            image_field="cover_image",
            schema="Person",
        ),
        "transportation": Section(
            "transportation",
            "/transportation/companies",
            "شرکت‌های حمل‌ونقل",
            "شرکت‌های حمل‌ونقل تأییدشده در کارفنسا.",
            public_transport(),
            lastmod="updated_at",
            title_field="name",
            image_field="cover_image",
            schema="Organization",
        ),
        "industries": Section(
            "industries",
            "/industries",
            "صنایع",
            "معرفی صنایع و فعالیت‌های اقتصادی.",
            Industry.objects.filter(is_published=True),
            title_field="name_fa",
            image_field="image",
        ),
        "provinces": Section(
            "provinces",
            "/provinces",
            "استان‌ها",
            "معرفی استان‌ها و ظرفیت‌های اقتصادی آن‌ها.",
            Province.objects.filter(is_published=True),
            lastmod="updated_at",
            title_field="name_fa",
            description_field="short_description",
            image_field="featured_image",
        ),
        "products": Section(
            "products",
            "/services/listings",
            "محصولات و خدمات",
            "محصولات و خدمات منتشرشده فعالان اقتصادی.",
            listings.filter(listing_kind=ProductListing.Kind.PRODUCT),
            lastmod="updated_at",
            title_field="title",
            schema="Product",
        ),
        "services": Section(
            "services",
            "/services/listings",
            "محصولات و خدمات",
            "خدمات منتشرشده فعالان اقتصادی.",
            listings.filter(listing_kind=ProductListing.Kind.SERVICE),
            lastmod="updated_at",
            title_field="title",
            schema="Service",
        ),
        "trade": Section(
            "trade",
            "/trade",
            "فرصت‌های تجاری",
            "فرصت‌های تجاری فعال و تأییدشده.",
            public_opportunities().filter(published_at__lte=timezone.now()),
            lastmod="updated_at",
            title_field="title",
        ),
        "analysis": Section(
            "analysis",
            "/analysis",
            "تحلیل و گزارش",
            "گزارش‌های تحلیلی منتشرشده کارفنسا.",
            public_reports(),
            lastmod="updated_at",
            title_field="title",
            description_field="short_description",
            image_field="cover_image",
            schema="Article",
        ),
    }


STATIC_PAGES = {
    "/": ("کارفنسا", "بازار محصولات، خدمات و فرصت‌های تجاری ایران."),
    "/about": ("درباره ما", "درباره کارفنسا و خدمات آن برای فعالان اقتصادی."),
    "/contact": ("تماس با ما", "راه‌های ارتباط با کارفنسا."),
    "/services": ("بازار محصولات و خدمات", "محصولات و خدمات فعالان اقتصادی در کارفنسا."),
}


def canonical(path: str) -> str:
    return f"{settings.SITE_URL}{quote(path, safe='/%')}"


def detail_path(section: Section, key: object) -> str:
    return f"{section.path}/{quote(str(key), safe='')}"
