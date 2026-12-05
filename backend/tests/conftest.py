"""Shared test artifacts that must not depend on a frontend build."""

import pytest


@pytest.fixture
def vite_bundle(tmp_path):
    """Create a small but complete Vite-shaped index and matching hashed assets."""
    dist = tmp_path / "dist"
    assets = dist / "assets"
    assets.mkdir(parents=True)
    script = assets / "index-TESTHASH1.js"
    stylesheet = assets / "index-TESTHASH1.css"
    script.write_text("document.documentElement.dataset.vite='yes'", encoding="utf-8")
    stylesheet.write_text("body{direction:rtl}", encoding="utf-8")
    index = dist / "index.html"
    index.write_text(
        '<!doctype html><html lang="fa" dir="rtl"><head><meta charset="UTF-8">'
        '<meta name="description" content="Old">'
        '<link rel="stylesheet" href="/assets/index-TESTHASH1.css">'
        '<title>Old</title></head><body><div id="root"></div>'
        '<script type="module" src="/assets/index-TESTHASH1.js"></script></body></html>',
        encoding="utf-8",
    )
    return {"index": index, "js": script, "css": stylesheet}
