from django.db.models import Prefetch, Q, QuerySet
from django.shortcuts import get_object_or_404

from apps.organizations.models import Industry, Organization

from .models import (
    Country,
    Province,
    ProvinceCity,
    ProvinceIndustry,
    ProvinceStatistics,
)


def _published_province_industry_qs() -> QuerySet[ProvinceIndustry]:
    return ProvinceIndustry.objects.filter(
        province__is_published=True,
        industry__is_published=True,
        province__country__iso2="IR",
    )


def _industry_org_prefetch() -> Prefetch:
    return Prefetch(
        "industry__organizations",
        queryset=Organization.objects.filter(is_active=True).only(
            "slug", "name", "province_id", "industry_id"
        ),
    )


def _province_industry_prefetch_for_industry() -> Prefetch:
    return Prefetch(
        "province_industries",
        queryset=(
            ProvinceIndustry.objects.filter(
                province__is_published=True,
                province__country__iso2="IR",
            )
            .select_related("province", "industry")
            .prefetch_related("active_cities", "industry__products", _industry_org_prefetch())
            .order_by("province__name_fa")
        ),
    )


def list_countries() -> QuerySet[Country]:
    return Country.objects.all()


def list_provinces(*, country_iso2: str | None = None) -> QuerySet[Province]:
    queryset = Province.objects.all()
    if country_iso2:
        queryset = queryset.filter(country__iso2__iexact=country_iso2)
    return queryset


def list_cities(*, province_id: int) -> QuerySet[ProvinceCity]:
    return ProvinceCity.objects.filter(province_id=province_id)


def get_published_province(*, slug: str) -> Province:
    return get_object_or_404(
        Province.objects.select_related("country", "capital").prefetch_related(
            "cities",
            Prefetch(
                "province_industries",
                queryset=(
                    ProvinceIndustry.objects.filter(industry__is_published=True)
                    .select_related("province", "industry")
                    .prefetch_related(
                        "active_cities",
                        "industry__products",
                        Prefetch(
                            "industry__organizations",
                            queryset=Organization.objects.filter(is_active=True).only(
                                "slug", "name", "province_id", "industry_id"
                            ),
                        ),
                    )
                ),
            ),
            Prefetch(
                "statistics",
                queryset=ProvinceStatistics.objects.filter(
                    validation_status=ProvinceStatistics.ValidationStatus.VALIDATED
                ).select_related("province"),
            ),
        ),
        slug=slug,
        is_published=True,
    )


def list_published_province_industries(
    *,
    province_slug: str | None = None,
    category: str | None = None,
    q: str | None = None,
) -> QuerySet[ProvinceIndustry]:
    queryset = (
        _published_province_industry_qs()
        .select_related("province", "industry")
        .prefetch_related(
            "active_cities",
            "industry__products",
            Prefetch(
                "industry__organizations",
                queryset=Organization.objects.filter(is_active=True).only(
                    "slug", "name", "province_id", "industry_id"
                ),
            ),
        )
    )
    if province_slug:
        queryset = queryset.filter(province__slug=province_slug)
    if category:
        queryset = queryset.filter(industry__category=category)
    if q:
        term = q.strip()
        if term:
            queryset = queryset.filter(
                Q(industry__name_fa__icontains=term)
                | Q(industry__name_en__icontains=term)
                | Q(industry__products__name_fa__icontains=term)
                | Q(industry__products__name_en__icontains=term)
                | Q(province__name_fa__icontains=term)
                | Q(province__name_en__icontains=term)
                | Q(province__slug__icontains=term)
                | Q(description__icontains=term)
                | Q(competitive_advantage__icontains=term)
            ).distinct()
    return queryset


def list_published_industry_profiles(
    *,
    q: str | None = None,
    category: str | None = None,
    province_slug: str | None = None,
) -> QuerySet[Industry]:
    queryset = (
        Industry.objects.filter(is_published=True)
        .prefetch_related(
            "products",
            _province_industry_prefetch_for_industry(),
        )
        .order_by("name_fa")
    )
    if category:
        queryset = queryset.filter(category=category)
    if province_slug:
        queryset = queryset.filter(
            province_industries__province__slug=province_slug,
            province_industries__province__is_published=True,
            province_industries__province__country__iso2="IR",
        ).distinct()
    if q:
        term = q.strip()
        if term:
            queryset = queryset.filter(
                Q(name_fa__icontains=term)
                | Q(name_en__icontains=term)
                | Q(description__icontains=term)
                | Q(products__name_fa__icontains=term)
                | Q(products__name_en__icontains=term)
                | (
                    Q(province_industries__province__is_published=True)
                    & Q(province_industries__province__country__iso2="IR")
                    & (
                        Q(province_industries__province__name_fa__icontains=term)
                        | Q(province_industries__province__name_en__icontains=term)
                        | Q(province_industries__province__slug__icontains=term)
                    )
                )
            ).distinct()
    return queryset


def get_published_industry_profile(*, slug: str) -> Industry:
    return get_object_or_404(
        Industry.objects.filter(is_published=True).prefetch_related(
            "products",
            _province_industry_prefetch_for_industry(),
        ),
        slug=slug,
    )


def list_public_statistics(
    *,
    province_slug: str | None = None,
    year: int | None = None,
    indicator: str | None = None,
    category: str | None = None,
    period: str | None = None,
    period_number: int | None = None,
) -> QuerySet[ProvinceStatistics]:
    queryset = (
        ProvinceStatistics.objects.filter(
            province__is_published=True,
            province__country__iso2="IR",
            validation_status=ProvinceStatistics.ValidationStatus.VALIDATED,
        )
        .select_related("province")
        .order_by("indicator", "statistical_year", "period_number", "province__name_fa")
    )
    if province_slug:
        queryset = queryset.filter(province__slug=province_slug)
    if year is not None:
        queryset = queryset.filter(statistical_year=year)
    if indicator:
        queryset = queryset.filter(indicator=indicator)
    if category:
        queryset = queryset.filter(category=category)
    if period:
        queryset = queryset.filter(period=period)
    if period_number is not None:
        queryset = queryset.filter(period_number=period_number)
    return queryset
