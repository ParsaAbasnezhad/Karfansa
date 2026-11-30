from typing import Any

from django.conf import settings
from django.db import models

from apps.core.models import UUIDTimeStampedModel
from apps.core.slugs import build_unique_slug
from apps.core.storage import PrivateFileSystemStorage
from apps.core.uploads import UploadTo
from apps.core.validators import (
    validate_digits,
    validate_image_extension,
    validate_image_size,
    validate_phone,
)
from apps.geography.models import City, Country, Province

from ..validators import validate_instagram_contact, validate_telegram_contact
from .lookups import TransportMode, VehicleType


class TransportCompany(UUIDTimeStampedModel):
    """Transportation activity profile attached to a legal Organization when claimed."""

    name = models.CharField(max_length=200)
    english_name = models.CharField(max_length=200, blank=True)
    slug = models.SlugField(unique=True, blank=True)
    logo = models.ImageField(
        upload_to=UploadTo("transportation/logos"),
        blank=True,
        validators=[validate_image_extension, validate_image_size],
    )
    cover_image = models.ImageField(
        upload_to=UploadTo("transportation/covers"),
        blank=True,
        validators=[validate_image_extension, validate_image_size],
    )
    proposed_logo = models.ImageField(
        upload_to=UploadTo("transportation/proposed/logos"),
        storage=PrivateFileSystemStorage(),
        blank=True,
    )
    proposed_cover = models.ImageField(
        upload_to=UploadTo("transportation/proposed/covers"),
        storage=PrivateFileSystemStorage(),
        blank=True,
    )
    national_id = models.CharField(max_length=20, blank=True, validators=[validate_digits])
    registration_number = models.CharField(max_length=30, blank=True)
    description = models.TextField(blank=True)
    # An explicit, staff-managed bridge to the existing business identity system.
    # Legacy directory entries remain unlinked and retain their public URLs.
    organization = models.OneToOneField(
        "organizations.Organization",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="transport_company",
    )
    registration_status = models.CharField(
        max_length=20,
        choices=[
            ("draft", "پیش‌نویس"),
            ("pending_review", "در انتظار بررسی"),
            ("approved", "تأییدشده"),
            ("rejected", "ردشده"),
            ("suspended", "تعلیق‌شده"),
        ],
        default="draft",
        db_index=True,
    )
    rejection_reason = models.CharField(max_length=500, blank=True)
    submitted_at = models.DateTimeField(null=True, blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="reviewed_transport_companies",
    )
    proposed_changes = models.JSONField(default=dict, blank=True)
    activity_license_number = models.CharField(max_length=80, blank=True)
    representative_first_name = models.CharField(max_length=100, blank=True)
    representative_last_name = models.CharField(max_length=100, blank=True)
    representative_identity_number = models.CharField(max_length=40, blank=True)
    representative_mobile = models.CharField(max_length=20, blank=True)
    representative_mobile_verified = models.BooleanField(default=False)
    representative_position = models.CharField(max_length=100, blank=True)
    representative_relationship = models.CharField(max_length=30, blank=True)
    official_email_verified = models.BooleanField(default=False)
    activity_scope = models.CharField(max_length=20, blank=True)
    service_categories = models.JSONField(default=list, blank=True)
    fleet_model = models.CharField(max_length=20, blank=True)
    international_transportation = models.BooleanField(null=True, blank=True)
    warehousing_services = models.BooleanField(null=True, blank=True)

    transport_types = models.ManyToManyField(TransportMode, blank=True, related_name="companies")
    vehicle_types = models.ManyToManyField(VehicleType, blank=True, related_name="companies")
    service_provinces = models.ManyToManyField(
        Province, blank=True, related_name="transport_companies"
    )
    origin_countries = models.ManyToManyField(
        Country, blank=True, related_name="transport_origin_companies"
    )
    destination_countries = models.ManyToManyField(
        Country, blank=True, related_name="transport_destination_companies"
    )
    fleet_capacity = models.CharField(max_length=100, blank=True)
    tracking_available = models.BooleanField(null=True, blank=True, default=None)
    insurance_available = models.BooleanField(null=True, blank=True, default=None)
    customs_services = models.BooleanField(null=True, blank=True, default=None)

    country = models.ForeignKey(
        Country, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    province = models.ForeignKey(
        Province, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    city = models.ForeignKey(
        City, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    address = models.TextField(blank=True)

    phone = models.CharField(max_length=20, blank=True, validators=[validate_phone])
    mobile = models.CharField(max_length=20, blank=True, validators=[validate_phone])
    email = models.EmailField(blank=True)
    website = models.URLField(blank=True)
    whatsapp = models.URLField(blank=True)
    telegram = models.CharField(max_length=255, blank=True, validators=[validate_telegram_contact])
    instagram = models.CharField(
        max_length=255, blank=True, validators=[validate_instagram_contact]
    )

    # Set by platform staff only (never by the company itself).
    is_verified = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]
        permissions = [("moderate_transportcompany", "Can moderate transportation registrations")]
        verbose_name = "شرکت حمل‌ونقل"
        verbose_name_plural = "شرکت‌های حمل‌ونقل"
        constraints = [
            models.UniqueConstraint(
                fields=["national_id"],
                condition=~models.Q(national_id=""),
                name="transportation_national_id_unique",
            ),
        ]
        indexes = [
            models.Index(fields=["is_active", "is_verified"], name="tc_active_verified_idx"),
            models.Index(fields=["name"], name="tc_name_idx"),
            models.Index(fields=["is_active", "name", "id"], name="tc_directory_order_idx"),
        ]

    def __str__(self) -> str:
        return self.name

    def save(self, *args: Any, **kwargs: Any) -> None:
        if not self.slug:
            self.slug = build_unique_slug(
                TransportCompany, self.english_name, self.name, fallback="transport"
            )
        super().save(*args, **kwargs)


class TransportReviewEvent(models.Model):
    company = models.ForeignKey(
        TransportCompany, on_delete=models.CASCADE, related_name="review_events"
    )
    from_status = models.CharField(max_length=20)
    to_status = models.CharField(max_length=20)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    reason = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["company", "-created_at"], name="tc_review_history_idx")]

    def __str__(self) -> str:
        return f"{self.company} {self.from_status} -> {self.to_status}"
