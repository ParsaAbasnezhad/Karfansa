from django.conf import settings
from django.db import models

from apps.core.models import UUIDTimeStampedModel
from apps.core.storage import PrivateFileSystemStorage
from apps.core.uploads import UploadTo


class ImageReviewStatus(models.TextChoices):
    PENDING = "pending", "در انتظار بررسی"
    APPROVED = "approved", "تأییدشده"
    REJECTED = "rejected", "ردشده"


class TransportCompanyImage(UUIDTimeStampedModel):
    company = models.ForeignKey(
        "transportation.TransportCompany",
        on_delete=models.CASCADE,
        related_name="gallery_images",
    )
    image = models.ImageField(
        upload_to=UploadTo("transportation/gallery"),
        storage=PrivateFileSystemStorage(),
    )
    alt_text = models.CharField(max_length=160, blank=True)
    sort_order = models.PositiveSmallIntegerField()
    review_status = models.CharField(
        max_length=12,
        choices=ImageReviewStatus.choices,
        default=ImageReviewStatus.PENDING,
    )
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="transport_gallery_uploads",
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="transport_gallery_reviews",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["sort_order", "created_at", "id"]
        indexes = [
            models.Index(
                fields=["company", "review_status", "sort_order"], name="tc_image_public_idx"
            ),
        ]
        constraints = [
            models.CheckConstraint(
                condition=models.Q(sort_order__gte=0, sort_order__lte=2),
                name="tc_image_slot_range",
            ),
            models.UniqueConstraint(
                fields=["company", "sort_order"],
                name="tc_image_company_slot_unique",
                deferrable=models.Deferrable.DEFERRED,
            ),
        ]

    def __str__(self) -> str:
        return f"{self.company} · {self.sort_order + 1}"
