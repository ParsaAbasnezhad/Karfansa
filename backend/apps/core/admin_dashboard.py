from collections import defaultdict
from datetime import date, datetime, time
from typing import Any

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import connection
from django.db.models import Count, Model, Q, QuerySet
from django.db.models.functions import TruncMonth
from django.http import HttpRequest
from django.urls import reverse
from django.utils import timezone

from apps.advertising.models import Advertisement
from apps.analysis.models import AnalysisReport
from apps.management.models import AdminAuditEvent
from apps.organizations.models import IndustryCategory, Organization, VerificationDocument
from apps.services.models import ProductInquiry, ProductListing, SellerProfile
from apps.support.models import SupportTicket, TicketStatus
from apps.trade.models import OpportunityReviewStatus, TradeOpportunity
from apps.transportation.models import TransportCompany

_CACHE_KEY = "admin:dashboard:analytics:v2"
_CACHE_TIMEOUT = 300
_HEALTH_CACHE_KEY = "admin:dashboard:health:v1"
_HEALTH_CACHE_TIMEOUT = 30


def _month_range() -> tuple[list[date], datetime]:
    today = timezone.localdate()
    current_month = today.year * 12 + today.month - 1
    start_index = current_month - 11
    start = date(start_index // 12, start_index % 12 + 1, 1)
    months = [
        date((start_index + offset) // 12, (start_index + offset) % 12 + 1, 1)
        for offset in range(12)
    ]
    return months, timezone.make_aware(datetime.combine(start, time.min))


def _monthly_counts(queryset: QuerySet[Model], field: str, start: datetime) -> dict[date, int]:
    rows = (
        queryset.filter(**{f"{field}__gte": start})
        .annotate(month=TruncMonth(field))
        .values("month")
        .annotate(total=Count("pk"))
        .order_by("month")
    )
    return {row["month"].date(): row["total"] for row in rows if row["month"]}


def _safe_reverse(view_name: str, query: str = "") -> str:
    try:
        url = reverse(f"admin:{view_name}")
    except Exception:
        return "#"
    return f"{url}?{query}" if query else url


def _probe_health() -> dict[str, Any]:
    cached = cache.get(_HEALTH_CACHE_KEY)
    if cached is not None:
        return cached

    health: dict[str, Any] = {
        "backend": {"label": "Backend", "ok": True, "detail": "در دسترس"},
        "postgres": {"label": "PostgreSQL", "ok": False, "detail": "خطا"},
        "redis": {"label": "Redis", "ok": False, "detail": "خطا"},
        "celery": {"label": "Celery", "ok": False, "detail": "نامشخص"},
    }

    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()
        health["postgres"] = {"label": "PostgreSQL", "ok": True, "detail": "متصل"}
    except Exception as exc:  # noqa: BLE001 — surface probe status only
        health["postgres"] = {"label": "PostgreSQL", "ok": False, "detail": str(exc)[:80]}

    try:
        cache.set("admin:dashboard:health:ping", "1", timeout=5)
        ok = cache.get("admin:dashboard:health:ping") == "1"
        health["redis"] = {
            "label": "Redis",
            "ok": ok,
            "detail": "متصل" if ok else "بدون پاسخ",
        }
    except Exception as exc:  # noqa: BLE001
        health["redis"] = {"label": "Redis", "ok": False, "detail": str(exc)[:80]}

    try:
        from django.conf import settings

        broker = getattr(settings, "CELERY_BROKER_URL", "") or getattr(
            settings, "REDIS_URL", ""
        )
        health["celery"] = {
            "label": "Celery",
            "ok": bool(broker),
            "detail": "پیکربندی‌شده" if broker else "بدون broker",
        }
    except Exception as exc:  # noqa: BLE001
        health["celery"] = {"label": "Celery", "ok": False, "detail": str(exc)[:80]}

    cache.set(_HEALTH_CACHE_KEY, health, timeout=_HEALTH_CACHE_TIMEOUT)
    return health


def _build_dashboard() -> dict[str, Any]:
    User = get_user_model()
    months, start = _month_range()
    product_counts = ProductListing.objects.filter(
        listing_kind=ProductListing.Kind.PRODUCT
    ).aggregate(
        total=Count("pk"),
        pending=Count("pk", filter=Q(status=ProductListing.Status.PENDING_REVIEW)),
        approved=Count("pk", filter=Q(status=ProductListing.Status.APPROVED)),
        rejected=Count("pk", filter=Q(status=ProductListing.Status.REJECTED)),
    )
    service_count = ProductListing.objects.filter(
        listing_kind=ProductListing.Kind.SERVICE
    ).count()
    trade_counts = TradeOpportunity.objects.aggregate(
        total=Count("pk"),
        pending=Count("pk", filter=Q(review_status=OpportunityReviewStatus.PENDING)),
    )
    org_pending = Organization.objects.filter(verification_status="pending_review").count()
    seller_pending = SellerProfile.objects.filter(verification_status="pending_review").count()
    docs_pending = VerificationDocument.objects.filter(review_status="pending").count()
    support_open = SupportTicket.objects.filter(
        status__in=[TicketStatus.OPEN, TicketStatus.IN_PROGRESS]
    ).count()
    analysis_published = AnalysisReport.objects.filter(
        status=AnalysisReport.Status.PUBLISHED
    ).count()
    ads_active = Advertisement.objects.filter(status="published").count()
    transport_count = TransportCompany.objects.count()

    cards = [
        ("کل کاربران", User.objects.count(), "accounts_user_changelist", ""),
        (
            "شرکت‌های ثبت‌شده",
            Organization.objects.count(),
            "organizations_organization_changelist",
            "",
        ),
        (
            "اشخاص حقیقی",
            SellerProfile.objects.count(),
            "services_sellerprofile_changelist",
            "",
        ),
        (
            "محصولات",
            product_counts["total"],
            "services_productlisting_changelist",
            "listing_kind__exact=product",
        ),
        (
            "خدمات",
            service_count,
            "services_productlisting_changelist",
            "listing_kind__exact=service",
        ),
        (
            "شرکت‌های حمل‌ونقل",
            transport_count,
            "transportation_transportcompany_changelist",
            "",
        ),
        ("فرصت‌های تجاری", trade_counts["total"], "trade_tradeopportunity_changelist", ""),
        (
            "در انتظار احراز هویت",
            org_pending + seller_pending + docs_pending,
            "organizations_organization_changelist",
            "verification_status__exact=pending_review",
        ),
        (
            "در انتظار بررسی محتوا",
            product_counts["pending"] + trade_counts["pending"],
            "services_productlisting_changelist",
            "status__exact=pending_review",
        ),
        (
            "درخواست‌های مشتریان",
            ProductInquiry.objects.count(),
            "services_productinquiry_changelist",
            "",
        ),
        (
            "تیکت‌های پشتیبانی باز",
            support_open,
            "support_supportticket_changelist",
            "status__exact=open",
        ),
        (
            "گزارش‌های منتشرشده",
            analysis_published,
            "analysis_analysisreport_changelist",
            "status__exact=published",
        ),
        (
            "تبلیغات منتشرشده",
            ads_active,
            "advertising_advertisement_changelist",
            "status__exact=published",
        ),
    ]
    cards_data = [
        {
            "label": label,
            "value": value,
            "url": _safe_reverse(view_name, query),
        }
        for label, value, view_name, query in cards
    ]

    labels = [month.strftime("%Y-%m") for month in months]
    users = _monthly_counts(User.objects.all(), "date_joined", start)
    companies = _monthly_counts(Organization.objects.all(), "created_at", start)
    publications = _monthly_counts(
        AnalysisReport.objects.filter(published_at__isnull=False),
        "published_at",
        start,
    )

    product_status = (
        ProductListing.objects.filter(listing_kind=ProductListing.Kind.PRODUCT)
        .values("status")
        .annotate(total=Count("pk"))
    )
    statuses = {row["status"]: row["total"] for row in product_status}

    verification_rows = Organization.objects.values("verification_status").annotate(
        total=Count("pk")
    )
    verification = {row["verification_status"]: row["total"] for row in verification_rows}

    opportunities_by_category = TradeOpportunity.objects.values("industry__category").annotate(
        total=Count("pk")
    )
    opportunity_totals = {
        row["industry__category"]: row["total"] for row in opportunities_by_category
    }

    review_totals: dict[tuple[date, str], int] = defaultdict(int)
    product_reviews = (
        ProductListing.objects.filter(
            reviewed_at__gte=start,
            status__in=[ProductListing.Status.APPROVED, ProductListing.Status.REJECTED],
        )
        .annotate(month=TruncMonth("reviewed_at"))
        .values("month", "status")
        .annotate(total=Count("pk"))
    )
    trade_reviews = (
        TradeOpportunity.objects.filter(
            last_reviewed_at__gte=start,
            review_status__in=[
                OpportunityReviewStatus.APPROVED,
                OpportunityReviewStatus.REJECTED,
            ],
        )
        .annotate(month=TruncMonth("last_reviewed_at"))
        .values("month", "review_status")
        .annotate(total=Count("pk"))
    )
    for row in product_reviews:
        if row["month"]:
            review_totals[(row["month"].date(), row["status"])] += row["total"]
    for row in trade_reviews:
        if row["month"]:
            review_totals[(row["month"].date(), row["review_status"])] += row["total"]

    province_totals: dict[str, int] = defaultdict(int)
    organization_provinces = (
        Organization.objects.filter(province__isnull=False)
        .values("province__name_fa")
        .annotate(total=Count("pk"))
    )
    individual_provinces = (
        SellerProfile.objects.filter(province__isnull=False)
        .values("province__name_fa")
        .annotate(total=Count("pk"))
    )
    for row in (*organization_provinces, *individual_provinces):
        province_totals[row["province__name_fa"]] += row["total"]
    top_provinces = sorted(province_totals.items(), key=lambda item: (-item[1], item[0]))[:8]

    recent_activity = list(
        AdminAuditEvent.objects.select_related("actor")
        .order_by("-created_at", "-id")[:12]
        .values(
            "created_at",
            "action",
            "result",
            "target_app",
            "target_model",
            "target_id",
            "actor__email",
        )
    )
    for row in recent_activity:
        created = row.get("created_at")
        if created is not None:
            row["created_at"] = timezone.localtime(created).strftime("%Y-%m-%d %H:%M")

    quick_actions = [
        {
            "label": "بررسی شرکت‌های در انتظار",
            "url": _safe_reverse(
                "organizations_organization_changelist",
                "verification_status__exact=pending_review",
            ),
        },
        {
            "label": "بررسی محصولات در انتظار",
            "url": _safe_reverse(
                "services_productlisting_changelist",
                "status__exact=pending_review",
            ),
        },
        {
            "label": "فرصت‌های در انتظار",
            "url": _safe_reverse(
                "trade_tradeopportunity_changelist",
                "review_status__exact=pending",
            ),
        },
        {
            "label": "تیکت‌های باز پشتیبانی",
            "url": _safe_reverse("support_supportticket_changelist", "status__exact=open"),
        },
        {
            "label": "رویدادهای ممیزی",
            "url": _safe_reverse("management_adminauditevent_changelist"),
        },
    ]

    return {
        "cards": cards_data,
        "service_count": service_count,
        "health": list(_probe_health().values()),
        "quick_actions": quick_actions,
        "recent_activity": recent_activity,
        "charts": {
            "users": {"labels": labels, "values": [users.get(month, 0) for month in months]},
            "companies": {
                "labels": labels,
                "values": [companies.get(month, 0) for month in months],
            },
            "publications": {
                "labels": labels,
                "values": [publications.get(month, 0) for month in months],
            },
            "product_status": {
                "labels": [label for value, label in ProductListing.Status.choices],
                "values": [
                    statuses.get(value, 0) for value, _label in ProductListing.Status.choices
                ],
            },
            "verification": {
                "labels": list(verification.keys()) or ["بدون داده"],
                "values": list(verification.values()) or [0],
            },
            "opportunity_categories": {
                "labels": [
                    *(label for _value, label in IndustryCategory.choices),
                    "بدون دسته‌بندی",
                ],
                "values": [
                    *(
                        opportunity_totals.get(value, 0)
                        for value, _label in IndustryCategory.choices
                    ),
                    opportunity_totals.get(None, 0),
                ],
            },
            "reviews": {
                "labels": labels,
                "approved": [
                    review_totals[(month, OpportunityReviewStatus.APPROVED)] for month in months
                ],
                "rejected": [
                    review_totals[(month, OpportunityReviewStatus.REJECTED)] for month in months
                ],
            },
            "provinces": {
                "labels": [item[0] for item in top_provinces],
                "values": [item[1] for item in top_provinces],
            },
        },
    }


def dashboard_callback(
    request: HttpRequest,
    context: dict[str, Any],
) -> dict[str, Any]:
    User = get_user_model()
    if not request.user.is_authenticated or not request.user.is_staff:
        context["admin_analytics"] = None
        return context

    # Superusers always see the full dashboard; staff need view access on core models.
    dashboard_models = (
        User,
        Organization,
        SellerProfile,
        ProductListing,
        TradeOpportunity,
        ProductInquiry,
    )
    if not request.user.is_superuser and not all(
        request.user.has_perm(f"{model._meta.app_label}.view_{model._meta.model_name}")
        for model in dashboard_models
    ):
        context["admin_analytics"] = None
        return context

    context["admin_analytics"] = cache.get_or_set(
        _CACHE_KEY,
        _build_dashboard,
        timeout=_CACHE_TIMEOUT,
    )
    return context
