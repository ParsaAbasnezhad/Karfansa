from django.db.models import QuerySet
from django.http import HttpRequest
from ninja import Query, Router
from ninja.errors import HttpError

from apps.organizations.models import Industry, IndustryCategory

from . import cache as geography_cache
from . import selectors
from .models import (
    Country,
    Province,
    ProvinceCity,
    ProvinceIndustry,
    ProvinceStatistics,
)
from .schemas import (
    CityOut,
    CountryOut,
    IndustryCategoryOut,
    IndustryProfileDetailOut,
    IndustryProfilePageOut,
    ProvinceDetailOut,
    ProvinceIndustryOut,
    ProvinceOut,
    ProvinceStatisticsOut,
    StatisticIndicatorOut,
)

router = Router()


def city_data(city: ProvinceCity) -> dict[str, object]:
    return {
        "id": city.pk,
        "province_id": city.province_id,
        "slug": city.slug,
        "name_fa": city.name_fa,
        "name_en": city.name_en,
        "population": city.population,
        "description": city.description,
        "is_county_center": city.is_county_center,
        "latitude": city.latitude,
        "longitude": city.longitude,
    }


def province_industry_data(item: ProvinceIndustry) -> dict[str, object]:
    industry = item.industry
    companies = (
        company
        for company in industry.organizations.all()
        if company.province_id == item.province_id
    )
    return {
        "id": item.pk,
        "province_id": item.province_id,
        "province_slug": item.province.slug,
        "province_name_fa": item.province.name_fa,
        "industry_id": industry.pk,
        "industry_slug": industry.slug,
        "industry_name_fa": industry.name_fa,
        "industry_name_en": industry.name_en,
        "category": industry.category,
        "category_display": industry.get_category_display() if industry.category else "",
        "industry_description": industry.description,
        "image": industry.image.url if industry.image else None,
        "description": item.description,
        "activity_level": item.activity_level,
        "activity_level_display": item.get_activity_level_display()
        if item.activity_level
        else "",
        "production_capacity": item.production_capacity,
        "production_capacity_unit": item.production_capacity_unit,
        "competitive_advantage": item.competitive_advantage,
        "source": item.source,
        "source_url": item.source_url,
        "updated_year": item.updated_year,
        "active_cities": [city_data(city) for city in item.active_cities.all()],
        "products": [
            {
                "id": product.pk,
                "slug": product.slug,
                "name_fa": product.name_fa,
                "name_en": product.name_en,
                "description": product.description,
            }
            for product in industry.products.all()
        ],
        "companies": [{"slug": company.slug, "name": company.name} for company in companies],
    }


def industry_profile_data(industry: Industry) -> dict[str, object]:
    province_rows = list(industry.province_industries.all())
    return {
        "id": industry.pk,
        "slug": industry.slug,
        "name_fa": industry.name_fa,
        "name_en": industry.name_en,
        "category": industry.category,
        "category_display": industry.get_category_display() if industry.category else "",
        "description": industry.description,
        "image": industry.image.url if industry.image else None,
        "products": [
            {
                "id": product.pk,
                "slug": product.slug,
                "name_fa": product.name_fa,
                "name_en": product.name_en,
                "description": product.description,
            }
            for product in industry.products.all()
        ],
        "provinces": [
            {
                "province_slug": row.province.slug,
                "province_name_fa": row.province.name_fa,
                "activity_level": row.activity_level,
                "activity_level_display": row.get_activity_level_display()
                if row.activity_level
                else "",
            }
            for row in province_rows
        ],
        "province_count": len(province_rows),
    }


def industry_profile_detail_data(industry: Industry) -> dict[str, object]:
    payload = industry_profile_data(industry)
    payload["province_activities"] = [
        province_industry_data(row) for row in industry.province_industries.all()
    ]
    return payload


def statistics_data(item: ProvinceStatistics) -> dict[str, object]:
    return {
        "id": item.pk,
        "province_slug": item.province.slug,
        "province_name_fa": item.province.name_fa,
        "indicator": item.indicator,
        "indicator_display": item.get_indicator_display(),
        "category": item.category,
        "category_display": item.get_category_display(),
        "value": item.value,
        "value_text": item.value_text,
        "item_label": item.item_label,
        "unit": item.unit,
        "statistical_year": item.statistical_year,
        "period": item.period,
        "period_display": item.get_period_display(),
        "period_number": item.period_number,
        "source": item.source,
        "source_url": item.source_url,
        "source_published_at": item.source_published_at,
        "collected_at": item.collected_at,
        "notes": item.notes,
    }


def province_detail_payload(province: Province) -> dict[str, object]:
    capital = province.capital
    return {
        "id": province.pk,
        "slug": province.slug,
        "name_fa": province.name_fa,
        "name_en": province.name_en,
        "is_published": province.is_published,
        "short_description": province.short_description,
        "description": province.description,
        "economic_description": province.economic_description,
        "area_sq_km": province.area_sq_km,
        "population": province.population,
        "latitude": province.latitude,
        "longitude": province.longitude,
        "featured_image": province.featured_image.url if province.featured_image else None,
        "map_image": province.map_image.url if province.map_image else None,
        "created_at": province.created_at,
        "updated_at": province.updated_at,
        "capital": city_data(capital) if capital else None,
        "cities": [city_data(city) for city in province.cities.all()],
        "industries": [
            province_industry_data(item) for item in province.province_industries.all()
        ],
        "statistics": [statistics_data(item) for item in province.statistics.all()],
    }


@router.get("/countries/", response=list[CountryOut], operation_id="geography_countries")
def countries(request: HttpRequest) -> QuerySet[Country]:
    return selectors.list_countries()


@router.get("/provinces/", response=list[ProvinceOut], operation_id="geography_provinces")
def provinces(request: HttpRequest, country: str | None = None) -> QuerySet[Province]:
    """Provinces, optionally filtered by country ISO code (for example ``?country=IR``)."""
    return selectors.list_provinces(country_iso2=country)


@router.get(
    "/industry-categories/",
    response=list[IndustryCategoryOut],
    operation_id="geography_industry_categories",
)
def industry_categories(request: HttpRequest) -> list[dict[str, str]]:
    cache_key = geography_cache.make_cache_key("geography:industry_categories")
    cached = geography_cache.get_cached(cache_key)
    if cached is not None:
        return cached
    payload = [{"value": value, "label": label} for value, label in IndustryCategory.choices]
    geography_cache.set_cached(cache_key, payload)
    return payload


@router.get(
    "/industry-profiles/",
    response=IndustryProfilePageOut,
    operation_id="geography_industry_profiles",
)
def industry_profiles(
    request: HttpRequest,
    q: str | None = None,
    category: str | None = None,
    province: str | None = None,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
) -> dict[str, object]:
    if category and category not in {value for value, _ in IndustryCategory.choices}:
        raise HttpError(422, "Invalid category filter")

    cache_key = geography_cache.make_cache_key(
        "geography:industry_profiles",
        q or "",
        category or "",
        province or "",
        limit,
        offset,
    )
    cached = geography_cache.get_cached(cache_key)
    if cached is not None:
        return cached

    queryset = selectors.list_published_industry_profiles(
        q=q, category=category, province_slug=province
    )
    total = queryset.count()
    items = [industry_profile_data(industry) for industry in queryset[offset : offset + limit]]
    payload = {"items": items, "count": total, "limit": limit, "offset": offset}
    geography_cache.set_cached(cache_key, payload)
    return payload


@router.get(
    "/industry-profiles/{slug}/",
    response=IndustryProfileDetailOut,
    operation_id="geography_industry_profile_detail",
)
def industry_profile_detail(request: HttpRequest, slug: str) -> dict[str, object]:
    cache_key = geography_cache.make_cache_key("geography:industry_profile", slug)
    cached = geography_cache.get_cached(cache_key)
    if cached is not None:
        return cached

    industry = selectors.get_published_industry_profile(slug=slug)
    payload = industry_profile_detail_data(industry)
    geography_cache.set_cached(cache_key, payload)
    return payload


@router.get(
    "/industries/",
    response=list[ProvinceIndustryOut],
    operation_id="geography_province_industries",
)
def province_industries(
    request: HttpRequest,
    province: str | None = None,
    category: str | None = None,
    q: str | None = None,
) -> list[dict[str, object]]:
    if category and category not in {value for value, _ in IndustryCategory.choices}:
        raise HttpError(422, "Invalid category filter")

    cache_key = geography_cache.make_cache_key(
        "geography:province_industries",
        province or "",
        category or "",
        q or "",
    )
    cached = geography_cache.get_cached(cache_key)
    if cached is not None:
        return cached

    items = selectors.list_published_province_industries(
        province_slug=province, category=category, q=q
    )
    payload = [province_industry_data(item) for item in items]
    geography_cache.set_cached(cache_key, payload)
    return payload


@router.get(
    "/statistics/indicators/",
    response=list[StatisticIndicatorOut],
    operation_id="geography_statistics_indicators",
)
def statistics_indicators(request: HttpRequest) -> list[dict[str, str]]:
    return [
        {
            "value": value,
            "label": label,
            "category": ProvinceStatistics.INDICATOR_CATEGORIES[value],
            "category_display": ProvinceStatistics.Category(
                ProvinceStatistics.INDICATOR_CATEGORIES[value]
            ).label,
        }
        for value, label in ProvinceStatistics.Indicator.choices
    ]


@router.get(
    "/statistics/",
    response=list[ProvinceStatisticsOut],
    operation_id="geography_statistics_list",
)
def statistics(
    request: HttpRequest,
    province: str | None = None,
    year: int | None = Query(None, ge=1),
    indicator: str | None = None,
    category: str | None = None,
    period: str | None = None,
    period_number: int | None = Query(None, ge=1, le=12),
) -> list[dict[str, object]]:
    filters = {
        "indicator": {value for value, _ in ProvinceStatistics.Indicator.choices},
        "category": {value for value, _ in ProvinceStatistics.Category.choices},
        "period": {value for value, _ in ProvinceStatistics.Period.choices},
    }
    for field, selected in (
        ("indicator", indicator),
        ("category", category),
        ("period", period),
    ):
        if selected and selected not in filters[field]:
            raise HttpError(422, f"Invalid {field} filter")
    items = selectors.list_public_statistics(
        province_slug=province,
        year=year,
        indicator=indicator,
        category=category,
        period=period,
        period_number=period_number,
    )
    return [statistics_data(item) for item in items]


@router.get(
    "/provinces/{slug}/",
    response=ProvinceDetailOut,
    operation_id="geography_province_detail",
)
def province_detail(request: HttpRequest, slug: str) -> dict[str, object]:
    cache_key = geography_cache.make_cache_key("geography:province_detail", slug)
    cached = geography_cache.get_cached(cache_key)
    if cached is not None:
        return cached

    province = selectors.get_published_province(slug=slug)
    payload = province_detail_payload(province)
    geography_cache.set_cached(cache_key, payload)
    return payload


@router.get("/cities/", response=list[CityOut], operation_id="geography_cities")
def cities(
    request: HttpRequest,
    province_id: int = Query(..., ge=1),
) -> QuerySet[ProvinceCity]:
    """Cities belonging to the selected province."""
    return selectors.list_cities(province_id=province_id)
