# ruff: noqa: RUF001
"""Server-rendered public SEO responses; no crawler-specific branches."""

import json
import math
import re
from dataclasses import dataclass
from html import escape
from urllib.parse import urlsplit
from xml.etree import ElementTree as ET

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.http import (
    FileResponse,
    Http404,
    HttpResponse,
    HttpResponsePermanentRedirect,
    JsonResponse,
)
from django.utils import timezone
from django.utils.html import strip_tags

from apps.home.models import AboutPageContent
from apps.services.api import _public_listing_queryset

from .bundle import bundle_directory, load_bundle
from .catalog import STATIC_PAGES, Section, canonical, detail_path, public_individuals, sections

MAX_URLS = 10_000  # Conservative byte margin below the protocol's 50 MB / 50k limits.
SITEMAP_NS = "http://www.sitemaps.org/schemas/sitemap/0.9"
ET.register_namespace("", SITEMAP_NS)
VERIFICATION_NAME = re.compile(r"google[A-Za-z0-9_-]+\.html\Z")
VERIFICATION_TOKEN = re.compile(r"[A-Za-z0-9_-]{10,}\Z")
PRIVATE_PATHS = {
    "/account",
    "/account/inquiries",
    "/account/support",
    "/business",
    "/business/company/register",
    "/business/individual/register",
    "/business/transportation/register",
    "/login",
    "/join",
    "/search",
    "/support/track",
    "/register-company",
    "/register-individual",
    "/transport/register",
    "/services/dashboard",
    "/services/listings/new",
}
FILTERABLE_PATHS = {
    "/companies",
    "/individuals",
    "/transportation/companies",
    "/industries",
    "/provinces",
    "/services/listings",
    "/trade",
    "/analysis",
}


@dataclass
class Page:
    path: str
    title: str
    description: str
    image: str = ""
    schema: str = "WebPage"
    section: Section | None = None
    item: object | None = None
    noindex: bool = False
    meta_title: str = ""
    entries: list[tuple] | None = None

    def metadata(self) -> dict:
        if self.noindex:
            return {
                "title": "کارفنسا",
                "description": "",
                "canonical": "",
                "robots": "noindex, nofollow",
                "image": "",
                "ogType": "website",
                "jsonLd": {},
            }
        url = canonical(self.path)
        page_title = self.meta_title or self.title
        title = f"{page_title} | کارفنسا" if page_title != "کارفنسا" else page_title
        crumbs = [{"@type": "ListItem", "position": 1, "name": "کارفنسا", "item": canonical("/")}]
        if self.section:
            crumbs.append(
                {
                    "@type": "ListItem",
                    "position": 2,
                    "name": self.section.title,
                    "item": canonical(self.section.path),
                }
            )
        if self.item:
            crumbs.append({"@type": "ListItem", "position": 3, "name": self.title, "item": url})
        elif not self.section and self.path != "/":
            crumbs.append({"@type": "ListItem", "position": 2, "name": self.title, "item": url})
        image = self.image or canonical("/img/hero.jpg")
        graphs: list[dict] = [
            {
                "@type": "WebPage",
                "@id": f"{url}#webpage",
                "url": url,
                "name": title,
                "description": self.description,
                "inLanguage": "fa-IR",
            },
            {"@type": "BreadcrumbList", "itemListElement": crumbs},
        ]
        graphs[0]["primaryImageOfPage"] = {"@type": "ImageObject", "url": image}
        if self.path == "/":
            graphs += [
                {
                    "@type": "WebSite",
                    "@id": f"{url}#website",
                    "url": url,
                    "name": "کارفنسا",
                    "inLanguage": "fa-IR",
                },
                {
                    "@type": "Organization",
                    "@id": f"{url}#organization",
                    "name": "کارفنسا",
                    "url": url,
                },
            ]
        if self.entries is not None and self.section:
            graphs.append(
                {
                    "@type": "ItemList",
                    "itemListElement": [
                        {
                            "@type": "ListItem",
                            "position": index,
                            "name": str(name),
                            "url": canonical(detail_path(self.section, key)),
                        }
                        for index, (key, name) in enumerate(self.entries, 1)
                    ],
                }
            )
        if self.item and self.schema != "WebPage":
            entity = {
                "@type": self.schema,
                "name": self.title,
                "url": url,
                "description": self.description,
            }
            if self.image:
                entity["image"] = self.image
            if self.schema == "Article":
                published = getattr(self.item, "published_at", None)
                modified = getattr(self.item, "updated_at", None)
                author = getattr(self.item, "author", None)
                if published:
                    entity["datePublished"] = published.isoformat()
                if modified:
                    entity["dateModified"] = modified.isoformat()
                if author:
                    entity["author"] = {"@type": "Person", "name": author.full_name}
            graphs.append(entity)
        return {
            "title": title,
            "description": self.description,
            "canonical": url,
            "robots": "noindex, nofollow"
            if self.noindex or not settings.SEO_INDEXING_ENABLED
            else "index, follow",
            "image": image,
            "ogType": "article" if self.schema == "Article" else "website",
            "jsonLd": {"@context": "https://schema.org", "@graph": graphs},
        }


def _valid_origin() -> None:
    url = urlsplit(settings.SITE_URL)
    if (
        url.scheme != "https"
        or not url.hostname
        or url.username
        or url.password
        or url.path
        or url.query
        or url.fragment
    ):
        raise ImproperlyConfigured("SITE_URL must be an HTTPS origin without a path or credentials")


def _image_url(item: object, field: str | None) -> str:
    if not field:
        return ""
    image = getattr(item, field, None)
    if not image:
        return ""
    url = image.url
    if url.startswith("/media/"):
        return f"{settings.SITE_URL}{url}"
    if url.startswith(f"{settings.SITE_URL}/media/"):
        return url
    return ""


def _summary(value: str, fallback: str) -> str:
    clean = " ".join(strip_tags(value or "").split())
    return clean[:300] if clean else fallback


def resolve_page(path: str) -> Page:
    _valid_origin()
    if not path.startswith("/") or "//" in path or "?" in path or "#" in path:
        raise Http404
    if (
        path in PRIVATE_PATHS
        or re.fullmatch(r"/account/support/[^/]+", path)
        or re.fullmatch(r"/services/listings/[^/]+/edit", path)
    ):
        return Page(path, "کارفنسا", "", noindex=True)
    if path in STATIC_PAGES:
        title, desc = STATIC_PAGES[path]
        if path == "/about":
            content = AboutPageContent.objects.filter(pk=1).first()
            if content:
                title = content.hero_title
                desc = _summary(content.hero_intro, desc)
        return Page(path, title, desc)
    for section in sections().values():
        if path == section.path:
            queryset = section.queryset
            if section.name == "products":
                queryset = _public_listing_queryset().filter(published_at__lte=timezone.now())
            entries = list(
                queryset.order_by(section.key).values_list(section.key, section.title_field)[:40]
            )
            return Page(path, section.title, section.description, section=section, entries=entries)
        if path.startswith(section.path + "/") and section.queryset is not None:
            key = path[len(section.path) + 1 :]
            if not key or "/" in key:
                raise Http404
            try:
                item = section.queryset.get(**{section.key: key})
            except (section.queryset.model.DoesNotExist, ValueError):
                raise Http404 from None
            title = str(getattr(item, section.title_field))
            description = _summary(
                str(getattr(item, section.description_field, "")), f"معرفی {title} در کارفنسا."
            )
            if section.name == "analysis":
                meta_title = item.seo_title.strip()
                description = _summary(item.seo_description, description)
            else:
                meta_title = ""
            image = _image_url(item, section.image_field)
            if section.name in {"products", "services"}:
                first_image = next(iter(item.images.all()), None)
                image = _image_url(first_image, "image") if first_image else ""
            return Page(
                path,
                title,
                description,
                image,
                section.schema,
                section,
                item,
                meta_title=meta_title,
            )
    raise Http404


def _xml_response(root: ET.Element) -> HttpResponse:
    xml = ET.tostring(root, encoding="utf-8", xml_declaration=True)
    response = HttpResponse(xml, content_type="application/xml; charset=utf-8")
    response["Cache-Control"] = "no-store"
    return response


def sitemap_index(request):
    if not settings.SEO_INDEXING_ENABLED:
        raise Http404
    _valid_origin()
    root = ET.Element(f"{{{SITEMAP_NS}}}sitemapindex")
    paths = ["/sitemaps/pages.xml"]
    for section in sections().values():
        count = section.queryset.count() if section.queryset is not None else 0
        paths.extend(
            f"/sitemaps/{section.name}-{page}.xml"
            for page in range(1, math.ceil(count / MAX_URLS) + 1)
        )
    for path in paths:
        node = ET.SubElement(root, f"{{{SITEMAP_NS}}}sitemap")
        ET.SubElement(node, f"{{{SITEMAP_NS}}}loc").text = canonical(path)
    return _xml_response(root)


def sitemap_section(request, section: str):
    if not settings.SEO_INDEXING_ENABLED:
        raise Http404
    _valid_origin()
    root = ET.Element(f"{{{SITEMAP_NS}}}urlset")
    if section == "pages":
        paths = list(STATIC_PAGES)
        paths += [item.path for item in sections().values()]
        entries = [(path, None) for path in dict.fromkeys(paths)]
    else:
        match = re.fullmatch(r"([a-z]+)-([1-9][0-9]{0,5})", section)
        if not match or match.group(1) not in sections():
            raise Http404
        item = sections()[match.group(1)]
        page = int(match.group(2))
        if page > math.ceil(item.queryset.count() / MAX_URLS):
            raise Http404
        fields = [item.key] + ([item.lastmod] if item.lastmod else [])
        rows = item.queryset.order_by(item.key).values_list(*fields)[
            (page - 1) * MAX_URLS : page * MAX_URLS
        ]
        entries = [(detail_path(item, row[0]), row[1] if item.lastmod else None) for row in rows]
    for path, modified in entries:
        node = ET.SubElement(root, f"{{{SITEMAP_NS}}}url")
        ET.SubElement(node, f"{{{SITEMAP_NS}}}loc").text = canonical(path)
        if modified:
            ET.SubElement(node, f"{{{SITEMAP_NS}}}lastmod").text = (
                modified.date().isoformat() if hasattr(modified, "date") else modified.isoformat()
            )
    return _xml_response(root)


def robots_txt(request):
    _valid_origin()
    if not settings.SEO_INDEXING_ENABLED:
        body = "User-agent: *\nDisallow: /\n"
    else:
        body = (
            "User-agent: *\nAllow: /\nAllow: /assets/\nAllow: /icons/\n"
            "Allow: /favicon.svg\nDisallow: /admin/\nDisallow: /api/\n"
            "Disallow: /account/\nDisallow: /business/\nDisallow: /login\n"
            "Disallow: /join\nDisallow: /support/\nDisallow: /search\n"
            "Disallow: /register-\nDisallow: /services/dashboard\n"
            "Disallow: /services/listings/new\nDisallow: /_seo/\n"
            "Disallow: /*?*\n"
            f"Sitemap: {canonical('/sitemap.xml')}\n"
        )
    response = HttpResponse(body, content_type="text/plain; charset=utf-8")
    response["Cache-Control"] = "public, max-age=300"
    return response


def verification_file(request, filename: str):
    configured = settings.GOOGLE_VERIFICATION_FILE
    content = settings.GOOGLE_VERIFICATION_CONTENT
    if (
        not VERIFICATION_NAME.fullmatch(configured)
        or filename != configured
        or content != f"google-site-verification: {configured}"
    ):
        raise Http404
    response = HttpResponse(content + "\n", content_type="text/plain; charset=utf-8")
    response["Cache-Control"] = "public, max-age=300"
    return response


def seo_metadata(request):
    path = request.GET.get("path", "/")
    page = resolve_page(path)
    response = JsonResponse(page.metadata())
    response["Cache-Control"] = "no-store"
    return response


def _shell() -> str:
    return load_bundle().html


def frontend_asset(request, asset_path: str, prefix: str = "assets"):
    base = bundle_directory()
    if prefix == "assets" and asset_path in {
        "favicon.svg",
        "manifest.webmanifest",
        "offline.html",
        "offline.css",
        "offline.js",
        "sw.js",
        "KARFANSA — Logo.svg",
    }:
        prefix = ""
    if prefix == "assets" and re.fullmatch(r"workbox-[A-Za-z0-9_-]+\.js", asset_path):
        prefix = ""
    candidate = (base / prefix / asset_path).resolve()
    if not candidate.is_relative_to(base.resolve()) or not candidate.is_file():
        raise Http404
    response = FileResponse(candidate.open("rb"))
    response["Cache-Control"] = (
        "public, max-age=31536000, immutable" if prefix == "assets" else "public, max-age=3600"
    )
    return response


def _initial_content(page: Page) -> str:
    if page.noindex:
        return ""
    nav = (
        '<nav aria-label="بخش‌های عمومی">'
        '<a href="/companies">شرکت‌ها</a> '
        '<a href="/transportation/companies">حمل‌ونقل</a> '
        '<a href="/services/listings">محصولات و خدمات</a> '
        '<a href="/trade">فرصت‌های تجاری</a> '
        '<a href="/analysis">تحلیل‌ها</a> '
        '<a href="/industries">صنایع</a> '
        '<a href="/provinces">استان‌ها</a></nav>'
    )
    body = f"<h1>{escape(page.title)}</h1><p>{escape(page.description)}</p>"
    if page.section and page.item is None and page.entries is not None:
        rows = page.entries
        links = "".join(
            f'<li><a href="{escape(detail_path(page.section, key), quote=True)}">'
            f"{escape(str(title))}</a></li>"
            for key, title in rows
        )
        body += f"<ul>{links}</ul>"
    if page.item and page.section:
        source = getattr(
            page.item, "content" if page.schema == "Article" else page.section.description_field, ""
        )
        full_text = " ".join(strip_tags(str(source or "")).split())[:10_000]
        if full_text and full_text != page.description:
            body += f"<section><h2>معرفی</h2><p>{escape(full_text)}</p></section>"
    return f'<main lang="fa" dir="rtl">{nav}{body}</main>'


def _head(meta: dict) -> str:
    title = escape(meta["title"])
    description = escape(meta["description"], quote=True)
    url = escape(meta["canonical"], quote=True)
    image = escape(meta["image"], quote=True)
    tags = [
        f"<title>{title}</title>",
        f'<meta name="description" content="{description}">',
        f'<meta name="robots" content="{meta["robots"]}">',
        f'<meta property="og:title" content="{escape(meta["title"], quote=True)}">',
        f'<meta property="og:description" content="{description}">',
        f'<meta property="og:url" content="{url}">',
        f'<meta property="og:type" content="{meta["ogType"]}">',
        '<meta property="og:locale" content="fa_IR">',
        '<meta name="twitter:card" content="summary_large_image">',
    ]
    if url:
        tags.append(f'<link rel="canonical" href="{url}">')
    if image:
        tags += [
            f'<meta property="og:image" content="{image}">',
            f'<meta name="twitter:image" content="{image}">',
        ]
    if VERIFICATION_TOKEN.fullmatch(settings.GOOGLE_SITE_VERIFICATION):
        token = escape(settings.GOOGLE_SITE_VERIFICATION, quote=True)
        tags.append(f'<meta name="google-site-verification" content="{token}">')
    jsonld = json.dumps(meta["jsonLd"], ensure_ascii=False).replace("<", "\\u003c")
    if meta["jsonLd"]:
        tags.append(f'<script type="application/ld+json" id="seo-jsonld">{jsonld}</script>')
    return "\n".join(tags)


def seo_page(request, page_path: str = ""):
    path = "/" + page_path
    if path in {"/transportation", "/transport"}:
        return HttpResponsePermanentRedirect(canonical("/transportation/companies"))
    old_seller = re.fullmatch(r"/services/sellers/([0-9]+)/?", path)
    if old_seller:
        seller_id = old_seller.group(1)
        if not public_individuals().filter(pk=seller_id).exists():
            raise Http404
        return HttpResponsePermanentRedirect(canonical("/individuals/" + seller_id))
    if path != "/" and path.endswith("/"):
        canonical_path = path.rstrip("/")
        resolve_page(canonical_path)
        return HttpResponsePermanentRedirect(canonical(canonical_path))
    page = resolve_page(path)
    meta = page.metadata()
    if request.GET and path in FILTERABLE_PATHS:
        meta["robots"] = "noindex, follow"
    shell = _shell()
    shell = re.sub(
        r"<title>.*?</title>|<meta\s+name=[\"']description[\"'][^>]*>|<link\s+rel=[\"']canonical[\"'][^>]*>",
        "",
        shell,
        flags=re.I | re.S,
    )
    shell = shell.replace("</head>", _head(meta) + "</head>", 1)
    shell = shell.replace(
        '<div id="root"></div>', f'<div id="root">{_initial_content(page)}</div>', 1
    )
    response = HttpResponse(shell, status=200, content_type="text/html; charset=utf-8")
    response["Cache-Control"] = "no-store"
    response["X-Robots-Tag"] = meta["robots"]
    return response
