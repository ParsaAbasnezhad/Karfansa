import pytest
from django.core.exceptions import ValidationError
from django.db import IntegrityError
from django.test import Client

from apps.geography.models import (
    Country,
    Province,
    ProvinceCity,
    ProvinceIndustry,
    ProvinceStatistics,
)
from apps.organizations.models import Industry, IndustryCategory, Organization, Product


@pytest.mark.django_db
def test_iran_provinces_have_published_profiles_and_capitals() -> None:
    iran = Country.objects.get(iso2="IR")
    provinces = list(Province.objects.filter(country=iran).select_related("capital"))

    assert len(provinces) == 31
    assert all(province.is_published for province in provinces)
    assert all(province.capital is not None for province in provinces)
    assert all(province.capital.province_id == province.pk for province in provinces)
    assert all(
        province.population is None and province.area_sq_km is None for province in provinces
    )


@pytest.mark.django_db
def test_province_detail_exposes_city_directory_and_optional_statistics() -> None:
    province = Province.objects.get(slug="tehran")

    response = Client().get(f"/api/v1/geography/provinces/{province.slug}/")

    assert response.status_code == 200
    payload = response.json()
    assert payload["name_fa"] == "تهران"
    assert payload["capital"]["name_fa"] == "تهران"
    assert payload["population"] is None
    assert payload["area_sq_km"] is None
    assert payload["cities"]
    assert all(city["province_id"] == province.pk for city in payload["cities"])
    assert payload["statistics"] == []


@pytest.mark.django_db
def test_unpublished_province_profile_is_not_public() -> None:
    province = Province.objects.get(slug="tehran")
    province.is_published = False
    province.save(update_fields=["is_published"])

    response = Client().get(f"/api/v1/geography/provinces/{province.slug}/")

    assert response.status_code == 404


@pytest.mark.django_db
def test_province_city_slugs_are_unique_within_their_province() -> None:
    city = ProvinceCity.objects.filter(province__slug="tehran").first()
    assert city is not None

    with pytest.raises(IntegrityError):
        ProvinceCity.objects.create(
            province=city.province,
            name_fa="شهر تکراری",
            slug=city.slug,
        )


@pytest.mark.django_db
def test_published_province_industries_include_products_active_companies_and_sources() -> None:
    province = Province.objects.get(slug="tehran")
    city = ProvinceCity.objects.filter(province=province).first()
    assert city is not None
    industry = Industry.objects.create(
        name_fa="صنعت نمونه",
        slug="sample-industry",
        category=IndustryCategory.ENERGY,
        is_published=True,
    )
    product = Product.objects.create(name_fa="محصول نمونه", slug="sample-product")
    industry.products.add(product)
    Industry.objects.create(
        name_fa="صنعت پیش‌نویس",
        slug="draft-industry",
        category=IndustryCategory.ENERGY,
        is_published=False,
    )
    record = ProvinceIndustry.objects.create(
        province=province,
        industry=industry,
        activity_level=ProvinceIndustry.ActivityLevel.HIGH,
        production_capacity="12.5",
        production_capacity_unit="تن در سال",
        source="گزارش معتبر",
        source_url="https://example.com/report",
        updated_year=1404,
    )
    record.active_cities.add(city)
    Organization.objects.create(
        name="شرکت نمونه",
        slug="sample-company",
        province=province,
        industry=industry,
        is_active=True,
    )
    Organization.objects.create(
        name="شرکت غیرفعال",
        slug="inactive-company",
        province=province,
        industry=industry,
        is_active=False,
    )

    response = Client().get(
        "/api/v1/geography/industries/?province=tehran&category=energy"
    )

    assert response.status_code == 200
    payload = response.json()
    assert len(payload) == 1
    assert payload[0]["production_capacity"] == "12.5000"
    assert payload[0]["active_cities"][0]["id"] == city.pk
    assert [item["name_fa"] for item in payload[0]["products"]] == ["محصول نمونه"]
    assert [item["slug"] for item in payload[0]["companies"]] == ["sample-company"]
    assert payload[0]["source_url"] == "https://example.com/report"

    detail = Client().get(f"/api/v1/geography/provinces/{province.slug}/").json()
    assert len(detail["industries"]) == 1
    assert detail["industries"][0]["industry_slug"] == industry.slug


@pytest.mark.django_db
def test_published_industries_require_a_category() -> None:
    industry = Industry(
        name_fa="صنعت بدون دسته",
        slug="uncategorized-industry",
        is_published=True,
    )

    with pytest.raises(ValidationError) as exc_info:
        industry.full_clean()
    assert "category" in exc_info.value.message_dict


@pytest.mark.django_db
def test_production_capacity_requires_a_unit_source_and_update_year() -> None:
    province = Province.objects.get(slug="tehran")
    industry = Industry.objects.create(
        name_fa="صنعت ظرفیت‌دار",
        slug="capacity-industry",
        category=IndustryCategory.ENERGY,
        is_published=True,
    )

    record = ProvinceIndustry(
        province=province,
        industry=industry,
        production_capacity="12.5",
        production_capacity_unit="تن در سال",
        updated_year=1404,
    )

    with pytest.raises(ValidationError, match="منبع معتبر"):
        record.full_clean()
    with pytest.raises(IntegrityError):
        ProvinceIndustry.objects.create(
            province=province,
            industry=industry,
            production_capacity="12.5",
            production_capacity_unit="تن در سال",
            updated_year=1404,
        )


@pytest.mark.django_db
def test_public_province_statistics_are_verified_and_filterable() -> None:
    tehran = Province.objects.get(slug="tehran")
    alborz = Province.objects.get(slug="alborz")
    tehran_record = ProvinceStatistics.objects.create(
        province=tehran,
        indicator=ProvinceStatistics.Indicator.EXPORT_VALUE,
        category=ProvinceStatistics.Category.FOREIGN_TRADE,
        value="123.45",
        unit="میلیون دلار",
        statistical_year=1403,
        period=ProvinceStatistics.Period.ANNUAL,
        source="گمرک جمهوری اسلامی ایران",
        source_url="https://example.com/customs-report",
        validation_status=ProvinceStatistics.ValidationStatus.VALIDATED,
    )
    ProvinceStatistics.objects.create(
        province=alborz,
        indicator=ProvinceStatistics.Indicator.EXPORT_VALUE,
        category=ProvinceStatistics.Category.FOREIGN_TRADE,
        value="67.89",
        unit="میلیون دلار",
        statistical_year=1403,
        period=ProvinceStatistics.Period.ANNUAL,
        source="گمرک جمهوری اسلامی ایران",
        validation_status=ProvinceStatistics.ValidationStatus.VALIDATED,
    )
    ProvinceStatistics.objects.create(
        province=tehran,
        indicator=ProvinceStatistics.Indicator.EXPORT_VALUE,
        category=ProvinceStatistics.Category.FOREIGN_TRADE,
        value="999",
        item_label="در انتظار بررسی",
        unit="میلیون دلار",
        statistical_year=1403,
        period=ProvinceStatistics.Period.ANNUAL,
        source="منبع بررسی‌نشده",
    )

    response = Client().get(
        "/api/v1/geography/statistics/?indicator=export_value&year=1403&period=annual"
    )
    indicator_options = Client().get("/api/v1/geography/statistics/indicators/")
    invalid_filter = Client().get("/api/v1/geography/statistics/?indicator=unknown")
    detail = Client().get(f"/api/v1/geography/provinces/{tehran.slug}/").json()

    assert response.status_code == 200
    assert indicator_options.status_code == 200
    assert len(indicator_options.json()) == 12
    assert invalid_filter.status_code == 422
    records = response.json()
    assert {record["province_slug"] for record in records} == {"tehran", "alborz"}
    assert all(record["unit"] == "میلیون دلار" for record in records)
    assert len(detail["statistics"]) == 1
    assert detail["statistics"][0]["id"] == tehran_record.pk
    assert detail["statistics"][0]["source"] == "گمرک جمهوری اسلامی ایران"


@pytest.mark.django_db
def test_statistic_validation_requires_matching_category_and_period_number() -> None:
    province = Province.objects.get(slug="tehran")
    statistic = ProvinceStatistics(
        province=province,
        indicator=ProvinceStatistics.Indicator.INDUSTRIAL_PRODUCTION_GROWTH,
        category=ProvinceStatistics.Category.FOREIGN_TRADE,
        value="2.5",
        unit="درصد",
        statistical_year=1403,
        period=ProvinceStatistics.Period.QUARTERLY,
        period_number=5,
        source="مرکز آمار ایران",
        validation_status=ProvinceStatistics.ValidationStatus.VALIDATED,
    )

    with pytest.raises(ValidationError) as exc_info:
        statistic.full_clean()
    assert "category" in exc_info.value.message_dict
    assert "period_number" in exc_info.value.message_dict

@pytest.mark.django_db
def test_industry_profiles_directory_filters_search_and_pagination() -> None:
    bushehr = Province.objects.get(slug="bushehr")
    tehran = Province.objects.get(slug="tehran")
    petro = Industry.objects.create(
        name_fa="صنعت پتروشیمی",
        name_en="Petrochemical",
        slug="petrochemical",
        category=IndustryCategory.ENERGY,
        description="معرفی صنعت پتروشیمی",
        is_published=True,
    )
    product = Product.objects.create(name_fa="اتیلن", slug="ethylene")
    petro.products.add(product)
    draft = Industry.objects.create(
        name_fa="صنعت پیش‌نویس پتروشیمی",
        slug="draft-petro",
        category=IndustryCategory.ENERGY,
        is_published=False,
    )
    food = Industry.objects.create(
        name_fa="صنایع غذایی",
        slug="food-industry",
        category=IndustryCategory.FOOD,
        is_published=True,
    )
    ProvinceIndustry.objects.create(
        province=bushehr,
        industry=petro,
        competitive_advantage="دسترسی به آب‌های آزاد",
        activity_level=ProvinceIndustry.ActivityLevel.STRATEGIC,
    )
    ProvinceIndustry.objects.create(
        province=tehran,
        industry=food,
        activity_level=ProvinceIndustry.ActivityLevel.MEDIUM,
    )
    ProvinceIndustry.objects.create(
        province=bushehr,
        industry=draft,
        competitive_advantage="نباید دیده شود",
    )

    client = Client()
    categories = client.get("/api/v1/geography/industry-categories/")
    assert categories.status_code == 200
    assert any(item["value"] == "energy" for item in categories.json())

    directory = client.get(
        "/api/v1/geography/industry-profiles/?category=energy&province=bushehr&q=%D8%A7%D8%AA%DB%8C%D9%84%D9%86&limit=10&offset=0"
    )
    assert directory.status_code == 200
    payload = directory.json()
    assert payload["count"] == 1
    assert payload["items"][0]["slug"] == "petrochemical"
    assert payload["items"][0]["province_count"] == 1
    assert [item["name_fa"] for item in payload["items"][0]["products"]] == ["اتیلن"]
    assert payload["items"][0]["provinces"][0]["province_slug"] == "bushehr"

    detail = client.get("/api/v1/geography/industry-profiles/petrochemical/")
    assert detail.status_code == 200
    detail_payload = detail.json()
    assert detail_payload["name_fa"] == "صنعت پتروشیمی"
    assert len(detail_payload["province_activities"]) == 1
    activity = detail_payload["province_activities"][0]
    assert activity["competitive_advantage"] == "دسترسی به آب‌های آزاد"
    assert activity["province_slug"] == "bushehr"

    unpublished = client.get("/api/v1/geography/industry-profiles/draft-petro/")
    assert unpublished.status_code == 404

    province_detail = client.get("/api/v1/geography/provinces/bushehr/").json()
    assert [item["industry_slug"] for item in province_detail["industries"]] == ["petrochemical"]
    assert province_detail["industries"][0]["competitive_advantage"] == "دسترسی به آب‌های آزاد"


@pytest.mark.django_db
def test_province_industry_search_and_cache_invalidation_after_admin_update() -> None:
    from apps.geography.cache import get_cached, invalidate_geography_content_cache, make_cache_key

    bushehr = Province.objects.get(slug="bushehr")
    industry = Industry.objects.create(
        name_fa="پتروشیمی بوشهر",
        slug="bushehr-petro",
        category=IndustryCategory.ENERGY,
        is_published=True,
    )
    record = ProvinceIndustry.objects.create(
        province=bushehr,
        industry=industry,
        competitive_advantage="نزدیکی به عسلویه",
        description="ظرفیت صادراتی",
    )
    city = ProvinceCity.objects.filter(province=bushehr).first()
    assert city is not None
    record.active_cities.add(city)

    client = Client()
    first = client.get("/api/v1/geography/industries/?province=bushehr")
    assert first.status_code == 200
    assert len(first.json()) == 1
    assert first.json()[0]["competitive_advantage"] == "نزدیکی به عسلویه"
    cache_key = make_cache_key("geography:province_industries", "bushehr", "", "")
    assert get_cached(cache_key) is not None

    record.competitive_advantage = "مزیت به‌روزشده"
    record.save(update_fields=["competitive_advantage"])
    second = client.get("/api/v1/geography/industries/?province=bushehr")
    assert second.json()[0]["competitive_advantage"] == "مزیت به‌روزشده"

    industry.is_published = False
    industry.save(update_fields=["is_published"])
    hidden = client.get("/api/v1/geography/industries/?province=bushehr")
    assert hidden.json() == []
    assert client.get("/api/v1/geography/provinces/bushehr/").json()["industries"] == []

    invalidate_geography_content_cache()


@pytest.mark.django_db
def test_industry_profile_query_count_avoids_n_plus_one(django_assert_num_queries) -> None:
    from apps.geography.cache import invalidate_geography_content_cache

    bushehr = Province.objects.get(slug="bushehr")
    tehran = Province.objects.get(slug="tehran")
    for index in range(3):
        industry = Industry.objects.create(
            name_fa=f"صنعت آزمایشی {index}",
            slug=f"sample-industry-{index}",
            category=IndustryCategory.ENERGY,
            is_published=True,
        )
        product = Product.objects.create(
            name_fa=f"محصول {index}", slug=f"sample-product-{index}"
        )
        industry.products.add(product)
        ProvinceIndustry.objects.create(
            province=bushehr, industry=industry, activity_level="high"
        )
        ProvinceIndustry.objects.create(
            province=tehran, industry=industry, activity_level="medium"
        )

    client = Client()
    client.get("/api/v1/geography/industry-profiles/?limit=10&offset=0")
    invalidate_geography_content_cache()
    with django_assert_num_queries(7):
        response = client.get("/api/v1/geography/industry-profiles/?limit=10&offset=0")
    assert response.status_code == 200
    assert response.json()["count"] >= 3

