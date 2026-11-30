"""Inventory legacy transportation entries without assigning or editing them."""

import csv

from django.core.management.base import BaseCommand
from django.db.models import Count

from apps.transportation.models import TransportCompany


def _safe_csv_text(value: str) -> str:
    """Keep an untrusted company name inert when staff open the CSV in a spreadsheet."""
    return "'" + value if value.lstrip().startswith(("=", "+", "-", "@")) else value


class Command(BaseCommand):
    help = (
        "Report unlinked transportation companies for staff-led legal ownership "
        "and registration remediation. This command never changes records."
    )

    def handle(self, *args: object, **options: object) -> None:
        queryset = (
            TransportCompany.objects.filter(organization__isnull=True)
            .annotate(gallery_count=Count("gallery_images"))
            .order_by("id")
            .values_list(
                "id",
                "slug",
                "name",
                "registration_status",
                "is_active",
                "is_verified",
                "logo",
                "cover_image",
                "gallery_count",
            )
        )
        writer = csv.writer(self.stdout, lineterminator="\n")
        writer.writerow(
            (
                "id",
                "slug",
                "name",
                "registration_status",
                "is_active",
                "is_verified",
                "has_logo",
                "has_cover",
                "gallery_count",
            )
        )
        count = 0
        for row in queryset.iterator():
            company_id, slug, name, status, active, verified, logo, cover, gallery_count = row
            writer.writerow(
                (
                    company_id,
                    slug,
                    _safe_csv_text(name),
                    status,
                    int(active),
                    int(verified),
                    int(bool(logo)),
                    int(bool(cover)),
                    gallery_count,
                )
            )
            count += 1
        self.stderr.write(f"Unlinked transportation companies: {count}")
