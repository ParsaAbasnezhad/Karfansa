"""The inventory reports legacy records without making ownership claims."""

import csv
from io import StringIO

import pytest
from django.core.management import call_command

from tests.factories import make_organization, make_transport_company

pytestmark = pytest.mark.django_db


def test_report_legacy_transport_companies_is_read_only() -> None:
    legacy = make_transport_company(
        name="Legacy Carrier",
        english_name="Legacy Carrier",
        is_active=True,
        is_verified=False,
        logo="transportation/logos/existing.webp",
    )
    formula_name = make_transport_company(name="=HYPERLINK(\"https://example.com\")")
    linked = make_transport_company(
        name="Linked Carrier",
        organization=make_organization(),
    )
    output = StringIO()
    errors = StringIO()

    call_command("report_legacy_transport_companies", stdout=output, stderr=errors)

    rows = list(csv.DictReader(StringIO(output.getvalue())))
    assert len(rows) == 2
    by_id = {row["id"]: row for row in rows}
    assert by_id[str(legacy.pk)] == {
        "id": str(legacy.pk),
        "slug": legacy.slug,
        "name": "Legacy Carrier",
        "registration_status": "draft",
        "is_active": "1",
        "is_verified": "0",
        "has_logo": "1",
        "has_cover": "0",
        "gallery_count": "0",
    }
    assert by_id[str(formula_name.pk)]["name"].startswith("'=")
    assert "Unlinked transportation companies: 2" in errors.getvalue()
    legacy.refresh_from_db()
    linked.refresh_from_db()
    assert legacy.organization_id is None
    assert linked.organization_id is not None
