# ruff: noqa: S314
import json
from datetime import timedelta
from xml.etree import ElementTree as ET

import pytest
from django.conf import settings as django_settings
from django.core.exceptions import ImproperlyConfigured
from django.test import override_settings
from django.utils import timezone

from apps.analysis.models import AnalysisReport
from apps.core.health import CheckResult
from apps.core.verification import VerificationStatus
from apps.seo.bundle import load_bundle
from apps.seo.checks import check_frontend_bundle
from apps.trade.models import TradeOpportunity
from tests.factories import make_organization, province

pytestmark = pytest.mark.django_db
NS = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}


def test_pytest_uses_isolated_settings_even_in_development_compose(pytestconfig):
    assert pytestconfig.getoption("ds") == "config.settings.test"
    assert django_settings.DEBUG is False
    assert django_settings.SEO_BUNDLE_REQUIRED is False


@pytest.fixture(autouse=True)
def seo_shell(settings, vite_bundle):
    settings.SEO_FRONTEND_INDEX_PATH = str(vite_bundle["index"])
    return vite_bundle


@pytest.fixture
def ready_dependencies(monkeypatch):
    monkeypatch.setattr("apps.core.health.check_database", lambda: CheckResult("database", ok=True))
    monkeypatch.setattr("apps.core.health.check_redis", lambda: CheckResult("redis", ok=True))


def report(slug: str, status: str = "published", published_at=None):
    return AnalysisReport.objects.create(
        title="گزارش واقعی",
        slug=slug,
        short_description="خلاصه گزارش",
        content="<p>محتوای منتشرشده گزارش</p>",
        report_type=AnalysisReport.ReportType.ECONOMIC,
        status=status,
        published_at=published_at,
    )


@override_settings(SEO_INDEXING_ENABLED=True, SITE_URL="https://karfansa.ir")
def test_sitemap_is_xml_and_filters_unpublished_content(client):
    public = make_organization(
        name="شرکت عمومی",
        slug="public-company",
        is_verified=True,
        verification_status=VerificationStatus.VERIFIED,
    )
    make_organization(name="پیش‌نویس", slug="draft-company")
    make_organization(
        name="تعلیق‌شده",
        slug="suspended-company",
        is_verified=True,
        verification_status=VerificationStatus.SUSPENDED,
    )
    live = report("published-report", published_at=timezone.now() - timedelta(days=1))
    report("draft-report", status="draft")
    report("future-report", status="scheduled", published_at=timezone.now() + timedelta(days=1))

    index = client.get("/sitemap.xml")
    assert index.status_code == 200
    assert index["Content-Type"].startswith("application/xml")
    robots = client.get("/robots.txt").content.decode()
    assert "Sitemap: https://karfansa.ir/sitemap.xml" in robots
    assert "Disallow: /admin/" in robots
    paths = [node.text for node in ET.fromstring(index.content).findall("s:sitemap/s:loc", NS)]
    assert "https://karfansa.ir/sitemaps/companies-1.xml" in paths
    assert "https://karfansa.ir/sitemaps/analysis-1.xml" in paths
    company_xml = client.get("/sitemaps/companies-1.xml")
    locations = [
        node.text for node in ET.fromstring(company_xml.content).findall("s:url/s:loc", NS)
    ]
    assert locations == [f"https://karfansa.ir/companies/{public.slug}"]
    analysis_xml = client.get("/sitemaps/analysis-1.xml")
    assert live.slug.encode() in analysis_xml.content
    assert b"draft-report" not in analysis_xml.content
    assert b"future-report" not in analysis_xml.content
    assert client.get("/analysis/draft-report").status_code == 404


@override_settings(SEO_INDEXING_ENABLED=True)
def test_expired_trade_is_absent_and_returns_real_404(client):
    item = TradeOpportunity.objects.create(
        title="فرصت منقضی",
        slug="expired-opportunity",
        province=province("tehran"),
        opportunity_type="export",
        description="اطلاعات فرصت",
        source="منبع",
        review_status="approved",
        is_published=True,
        published_at=timezone.now() - timedelta(days=10),
        valid_until=timezone.localdate() - timedelta(days=1),
    )
    assert item.pk
    assert b"expired-opportunity" not in client.get("/sitemap.xml").content
    assert client.get(f"/trade/{item.slug}").status_code == 404


@override_settings(SEO_INDEXING_ENABLED=True, SITE_URL="https://karfansa.ir")
def test_initial_html_has_unique_metadata_and_safe_jsonld(client):
    company = make_organization(
        name="<script>alert(1)</script> شرکت",
        slug="escaped-company",
        description="تولید تجهیزات صنعتی",
        is_verified=True,
        verification_status=VerificationStatus.VERIFIED,
    )
    response = client.get(f"/companies/{company.slug}", HTTP_HOST="testserver")
    html = response.content.decode()
    assert response.status_code == 200
    assert html.count('rel="canonical"') == 1
    assert html.count('name="description"') == 1
    assert 'href="https://karfansa.ir/companies/escaped-company"' in html
    assert "<script>alert(1)</script>" not in html
    assert "\\u003cscript>" in html
    assert "<h1>" in html
    script = html.split('<script type="application/ld+json" id="seo-jsonld">')[1].split(
        "</script>"
    )[0]
    data = json.loads(script)
    assert data["@context"] == "https://schema.org"
    assert any(node["@type"] == "Organization" for node in data["@graph"])


@override_settings(SEO_INDEXING_ENABLED=False)
def test_staging_robots_and_private_pages(client):
    assert "Disallow: /" in client.get("/robots.txt").content.decode()
    assert client.get("/sitemap.xml").status_code == 404
    response = client.get("/account/inquiries")
    assert response.status_code == 200
    assert response["X-Robots-Tag"] == "noindex, nofollow"
    assert b'rel="canonical"' not in response.content
    assert client.get("/unknown-page").status_code == 404
    assert client.get("/account/unknown-page").status_code == 404


@override_settings(
    GOOGLE_VERIFICATION_FILE="googleabc123.html",
    GOOGLE_VERIFICATION_CONTENT="google-site-verification: googleabc123.html",
    GOOGLE_SITE_VERIFICATION="ValidToken123456",
)
def test_google_file_and_meta_require_exact_configuration(client):
    file = client.get("/googleabc123.html")
    assert file.status_code == 200
    assert file.content == b"google-site-verification: googleabc123.html\n"
    assert client.get("/googleother.html").status_code == 404
    assert 'content="ValidToken123456"' in client.get("/").content.decode()


@override_settings(
    GOOGLE_VERIFICATION_FILE="googleabc123.html", GOOGLE_VERIFICATION_CONTENT="wrong"
)
def test_invalid_google_file_is_not_served(client):
    assert client.get("/googleabc123.html").status_code == 404


@override_settings(SEO_INDEXING_ENABLED=True)
def test_sitemap_changes_immediately_after_publication_change(client):
    company = make_organization(
        slug="changing-company",
        is_verified=True,
        verification_status=VerificationStatus.VERIFIED,
    )
    assert b"changing-company" in client.get("/sitemaps/companies-1.xml").content
    company.is_active = False
    company.save()
    assert client.get("/sitemaps/companies-1.xml").status_code == 404


@override_settings(SEO_INDEXING_ENABLED=True)
def test_list_html_has_itemlist_and_filtered_view_is_noindex(client):
    make_organization(
        slug="listed-company",
        is_verified=True,
        verification_status=VerificationStatus.VERIFIED,
    )
    response = client.get("/companies")
    html = response.content.decode()
    assert response.status_code == 200
    assert 'href="/companies/listed-company"' in html
    assert '"@type": "ItemList"' in html
    filtered = client.get("/companies?q=listed")
    assert filtered["X-Robots-Tag"] == "noindex, follow"
    assert 'href="https://karfansa.ir/companies"' in filtered.content.decode()


@override_settings(SEO_INDEXING_ENABLED=True, SEO_BUNDLE_REQUIRED=True, DEBUG=False)
def test_production_html_and_assets_share_one_valid_bundle(client, seo_shell, ready_dependencies):
    assert check_frontend_bundle() == []
    bundle = load_bundle()
    assert bundle.directory == seo_shell["index"].parent.resolve()
    readiness = client.get("/api/v1/health/ready/")
    assert readiness.status_code == 200
    assert readiness.json()["checks"]["seo_frontend_bundle"] == "ok"
    html = client.get("/").content.decode()
    assert html.count("<title>") == 1
    assert html.count('name="description"') == 1
    assert "/assets/index-TESTHASH1.js" in html
    assert "/assets/index-TESTHASH1.css" in html
    asset = client.get("/assets/index-TESTHASH1.js")
    assert asset.status_code == 200
    assert b"dataset.vite" in b"".join(asset.streaming_content)


@override_settings(SEO_BUNDLE_REQUIRED=True, DEBUG=False)
def test_production_missing_index_is_configuration_error(client, tmp_path, ready_dependencies):
    with override_settings(SEO_FRONTEND_INDEX_PATH=str(tmp_path / "missing" / "index.html")):
        with pytest.raises(ImproperlyConfigured, match="SEO frontend bundle is missing"):
            client.get("/")
        readiness = client.get("/api/v1/health/ready/")
        assert readiness.status_code == 503
        assert readiness.json()["checks"]["seo_frontend_bundle"] == "error"
        assert check_frontend_bundle()[0].id == "seo.E001"


@override_settings(SEO_BUNDLE_REQUIRED=True, DEBUG=False)
def test_production_missing_hashed_asset_is_configuration_error(
    client, seo_shell, ready_dependencies
):
    seo_shell["js"].unlink()
    with pytest.raises(ImproperlyConfigured, match="missing build asset"):
        client.get("/")
    readiness = client.get("/api/v1/health/ready/")
    assert readiness.status_code == 503
    assert readiness.json()["checks"]["seo_frontend_bundle"] == "error"


@override_settings(SEO_INDEXING_ENABLED=True)
def test_persian_slug_is_encoded_once_in_canonical_and_sitemap(client):
    item = report("گزارش-آزمون", published_at=timezone.now() - timedelta(days=1))
    response = client.get(f"/analysis/{item.slug}")
    assert response.status_code == 200
    assert "%25" not in response.content.decode()
    sitemap = client.get("/sitemaps/analysis-1.xml")
    assert b"%25" not in sitemap.content
    assert "گزارش" not in sitemap.content.decode()


@override_settings(SEO_INDEXING_ENABLED=True)
def test_analysis_editor_metadata_preserves_visible_article_title(client):
    item = report("editor-report", published_at=timezone.now() - timedelta(days=1))
    item.seo_title = "تحلیل اقتصاد ایران"
    item.seo_description = "خلاصه اختصاصی گزارش"
    item.save()
    html = client.get(f"/analysis/{item.slug}").content.decode()
    assert "<title>تحلیل اقتصاد ایران | کارفنسا</title>" in html
    assert "<h1>گزارش واقعی</h1>" in html
    assert 'property="og:type" content="article"' in html
    assert "خلاصه اختصاصی گزارش" in html
