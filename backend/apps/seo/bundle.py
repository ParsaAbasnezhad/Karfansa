"""Read the Vite shell and verify that its referenced files share one bundle."""

import re
from dataclasses import dataclass
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured

HASHED_ASSET = re.compile(r"^/assets/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8,}\.(?:js|css)$")
ROOT_MARKUP = '<div id="root"></div>'


@dataclass(frozen=True)
class FrontendBundle:
    directory: Path
    html: str
    assets: tuple[str, ...]


class _References(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.assets: list[str] = []
        self.module_scripts: list[str] = []

    def handle_starttag(self, tag: str, attributes: list[tuple[str, str | None]]) -> None:
        attrs = dict(attributes)
        if tag == "script" and attrs.get("type") == "module":
            source = attrs.get("src") or ""
            self.module_scripts.append(source)
            self.assets.append(source)
        elif tag == "link" and attrs.get("rel") in {"stylesheet", "modulepreload"}:
            self.assets.append(attrs.get("href") or "")


def index_path() -> Path:
    configured = settings.SEO_FRONTEND_INDEX_PATH
    return Path(configured) if configured else settings.BASE_DIR / "frontend_dist" / "index.html"


def bundle_directory() -> Path:
    return index_path().parent


def load_bundle() -> FrontendBundle:
    index = index_path()
    if not index.is_file():
        raise ImproperlyConfigured(
            "SEO frontend bundle is missing: SEO_FRONTEND_INDEX_PATH must point to "
            "Vite dist/index.html"
        )
    try:
        html = index.read_text(encoding="utf-8")
    except (OSError, UnicodeError) as error:
        raise ImproperlyConfigured("SEO frontend index.html is unreadable") from error
    if ROOT_MARKUP not in html or "</head>" not in html:
        raise ImproperlyConfigured("SEO frontend index.html lacks the Vite root or head")
    parser = _References()
    parser.feed(html)
    if not parser.module_scripts:
        raise ImproperlyConfigured("SEO frontend index.html lacks a Vite module script")
    directory = index.parent.resolve()
    for reference in parser.assets:
        parsed = urlsplit(reference)
        if parsed.query or parsed.fragment or not HASHED_ASSET.fullmatch(parsed.path):
            raise ImproperlyConfigured(
                "SEO frontend index.html has a non-versioned asset reference"
            )
        asset = (directory / parsed.path.lstrip("/")).resolve()
        if not asset.is_relative_to(directory) or not asset.is_file():
            raise ImproperlyConfigured("SEO frontend index.html references a missing build asset")
    return FrontendBundle(directory, html, tuple(parser.assets))
