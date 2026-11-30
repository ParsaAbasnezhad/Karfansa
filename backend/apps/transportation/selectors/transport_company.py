import re
import unicodedata

from django.db.models import Count, Exists, F, OuterRef, Prefetch, Q, QuerySet, TextField, Value
from django.db.models.functions import Replace
from django.shortcuts import get_object_or_404

from apps.geography.models import Province
from apps.transportation.models import (
    ImageReviewStatus,
    TransportCompany,
    TransportCompanyImage,
    TransportMode,
    VehicleType,
)


def _public() -> QuerySet[TransportCompany]:
    return (
        TransportCompany.objects.filter(is_active=True, is_verified=True)
        .filter(
            Q(organization__isnull=True)
            | Q(
                organization__is_active=True,
                organization__verification_status__in=["verified", "pending_review", "rejected"],
            )
        )
        .select_related("province", "city")
        .prefetch_related("transport_types")
    )


def _normalise_search(value: str) -> str:
    value = unicodedata.normalize("NFKC", value).translate(
        str.maketrans({"ي": "ی", "ى": "ی", "ك": "ک", "\u200c": " ", "\u00a0": " "})
    )
    value = "".join(char for char in value if unicodedata.category(char) != "Mn")
    return re.sub(r"\s+", " ", value).strip()


def _normalised_field(field: str):
    expression = F(field)
    substitutions = [
        ("ي", "ی"),
        ("ى", "ی"),
        ("ك", "ک"),
        ("\u200c", " "),
        ("\u00a0", " "),
        ("\t", " "),
        ("\n", " "),
    ] + [("  ", " ")] * 4
    for old, new in substitutions:
        expression = Replace(expression, Value(old), Value(new), output_field=TextField())
    return expression


def list_public_transport_companies(
    *,
    search: str | None = None,
    province: str | None = None,
    city: str | None = None,
    transport_type: str | None = None,
    service_province: str | None = None,
    coverage: str | None = None,
    customs_services: bool | None = None,
    tracking_available: bool | None = None,
    insurance_available: bool | None = None,
    is_verified: bool | None = None,
    ordering: str | None = None,
) -> QuerySet[TransportCompany]:
    queryset = _public()
    if search:
        search = _normalise_search(search)
        if search:
            mode_match = (
                TransportMode.objects.filter(companies__pk=OuterRef("pk"))
                .annotate(search_text=_normalised_field("name_fa"))
                .filter(search_text__icontains=search)
            )
            vehicle_match = (
                VehicleType.objects.filter(companies__pk=OuterRef("pk"))
                .annotate(search_text=_normalised_field("name_fa"))
                .filter(search_text__icontains=search)
            )
            service_province_match = (
                Province.objects.filter(transport_companies__pk=OuterRef("pk"))
                .annotate(search_text=_normalised_field("name_fa"))
                .filter(search_text__icontains=search)
            )
            queryset = queryset.annotate(
                search_name=_normalised_field("name"),
                search_description=_normalised_field("description"),
                search_province=_normalised_field("province__name_fa"),
                search_city=_normalised_field("city__name_fa"),
                search_service_province=Exists(service_province_match),
                search_mode=Exists(mode_match),
                search_vehicle=Exists(vehicle_match),
            ).filter(
                Q(search_name__icontains=search)
                | Q(english_name__icontains=search)
                | Q(search_description__icontains=search)
                | Q(search_province__icontains=search)
                | Q(search_city__icontains=search)
                | Q(search_service_province=True)
                | Q(search_mode=True)
                | Q(search_vehicle=True)
            )
    if province:
        queryset = (
            queryset.filter(province_id=int(province))
            if province.isdigit()
            else queryset.filter(province__slug=province)
        )
    if city:
        queryset = (
            queryset.filter(city_id=int(city))
            if city.isdigit()
            else queryset.filter(city__slug=city)
        )
    if transport_type:
        queryset = queryset.filter(transport_types__code=transport_type)
    if service_province:
        queryset = queryset.filter(service_provinces__slug=service_province)
    if coverage == "international":
        queryset = queryset.filter(
            Q(origin_countries__isnull=False) | Q(destination_countries__isnull=False)
        )
    elif coverage == "domestic":
        queryset = queryset.filter(Q(service_provinces__isnull=False) | Q(province__isnull=False))
    for field, value in (
        ("customs_services", customs_services),
        ("tracking_available", tracking_available),
        ("insurance_available", insurance_available),
        ("is_verified", is_verified),
    ):
        if value is not None:
            queryset = queryset.filter(**{field: value})
    queryset = queryset.distinct()
    if ordering == "newest":
        return queryset.order_by("-created_at", "name", "id")
    return queryset.order_by("name", "id")


def list_homepage_transport_companies(
    *, transport_type: str | None = None
) -> QuerySet[TransportCompany]:
    """A small directory slice with the same publication rules as detail pages."""
    queryset = _public().only(
        "id",
        "slug",
        "name",
        "logo",
        "cover_image",
        "description",
        "is_verified",
        "tracking_available",
        "insurance_available",
        "customs_services",
        "province__slug",
        "province__name_fa",
        "city__id",
        "city__name_fa",
    )
    if transport_type:
        queryset = queryset.filter(transport_types__code=transport_type)
    return queryset.order_by("name", "id")[:8]


def homepage_transport_company_counts() -> dict[str, int]:
    counts = {"all": _public().count()}
    counts.update(dict(list_transport_modes().values_list("code", "company_count")))
    return counts


def get_public_transport_company(slug: str) -> TransportCompany:
    return get_object_or_404(
        _public()
        .select_related("country")
        .prefetch_related(
            "service_provinces",
            "origin_countries",
            "destination_countries",
            "vehicle_types",
            Prefetch(
                "gallery_images",
                queryset=TransportCompanyImage.objects.filter(
                    review_status=ImageReviewStatus.APPROVED
                ).only("id", "company_id", "alt_text", "sort_order"),
                to_attr="public_gallery_images",
            ),
        ),
        slug=slug,
    )


def list_transport_modes() -> QuerySet[TransportMode]:
    return TransportMode.objects.annotate(
        company_count=Count(
            "companies",
            filter=Q(companies__is_active=True)
            & Q(companies__is_verified=True)
            & (
                Q(companies__organization__isnull=True)
                | Q(
                    companies__organization__is_active=True,
                    companies__organization__verification_status__in=[
                        "verified",
                        "pending_review",
                        "rejected",
                    ],
                )
            ),
            distinct=True,
        )
    ).order_by("sort_order", "name_fa")
