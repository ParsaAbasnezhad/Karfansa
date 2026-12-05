from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path, re_path
from django.views.generic import RedirectView

from apps.seo.views import (
    frontend_asset,
    robots_txt,
    seo_metadata,
    seo_page,
    sitemap_index,
    sitemap_section,
    verification_file,
)
from config.api import api

urlpatterns = [
    path("robots.txt", robots_txt, name="robots-txt"),
    path("sitemap.xml", sitemap_index, name="sitemap-index"),
    path("sitemaps/<slug:section>.xml", sitemap_section, name="sitemap-section"),
    path("_seo/", seo_metadata, name="seo-metadata"),
    path("assets/<path:asset_path>", frontend_asset, name="frontend-assets"),
    path("icons/<path:asset_path>", frontend_asset, {"prefix": "icons"}, name="frontend-icons"),
    path("img/<path:asset_path>", frontend_asset, {"prefix": "img"}, name="frontend-images"),
    path(
        "KARFANSA — Logo.svg",
        frontend_asset,
        {"asset_path": "KARFANSA — Logo.svg"},
        name="frontend-logo",
    ),
    re_path(
        r"^(?P<asset_path>favicon\.svg|manifest\.webmanifest|offline\.(?:html|css|js)|sw\.js|workbox-[A-Za-z0-9_-]+\.js)$",
        frontend_asset,
        name="frontend-public-asset",
    ),
    re_path(
        r"^(?P<filename>google[A-Za-z0-9_-]+\.html)$",
        verification_file,
        name="google-verification-file",
    ),
    path("admin/", admin.site.urls),
    path("api/v1/", api.urls),
    path("advertising/", include("apps.advertising.urls")),
    path("geography/", include("apps.geography.urls")),
    path(
        "news/",
        RedirectView.as_view(url="https://karfansa.news.ir/", permanent=True),
        name="legacy-news-redirect",
    ),
    path(
        "news",
        RedirectView.as_view(url="https://karfansa.news.ir/", permanent=True),
        name="legacy-news-no-slash-redirect",
    ),
    path("organizations/", include("apps.organizations.urls")),
    path("transportation/", include("apps.transportation.urls")),
]

# In production, route public SPA paths here so crawlers and link previews receive
# the same visible page data and metadata before JavaScript runs.
urlpatterns += [
    path("", seo_page, name="seo-home"),
    path("<path:page_path>", seo_page, name="seo-page"),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
