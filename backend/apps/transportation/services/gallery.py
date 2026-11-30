"""Private, moderated transportation gallery mutations.

All writes lock the parent company row, so concurrent additions cannot exceed
three images. The caller must authorize the actor before invoking a mutation.
"""

import warnings
from collections.abc import Callable
from io import BytesIO
from pathlib import Path
from uuid import UUID

from django.core.files.base import ContentFile
from django.core.files.uploadedfile import UploadedFile
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageOps, UnidentifiedImageError

from apps.accounts.models import User
from apps.core.errors import ApiError
from apps.organizations.audit import audit
from apps.transportation.models import ImageReviewStatus, TransportCompany, TransportCompanyImage

MAX_UPLOAD_BYTES = 5 * 1024 * 1024
MAX_SOURCE_PIXELS = 40_000_000
MAX_SOURCE_DIMENSION = 12_000
MAX_OUTPUT_DIMENSION = 1600
MAX_IMAGES = 3
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}
EXTENSION_FORMATS = {
    ".jpg": "JPEG",
    ".jpeg": "JPEG",
    ".png": "PNG",
    ".webp": "WEBP",
}


def prepare_image(upload: UploadedFile) -> ContentFile:
    expected_format = EXTENSION_FORMATS.get(Path(upload.name or "").suffix.lower())
    if expected_format is None:
        raise ApiError("فقط تصویر JPEG، PNG یا WebP پذیرفته می‌شود.")
    if upload.size is not None and upload.size > MAX_UPLOAD_BYTES:
        raise ApiError("حجم هر تصویر باید حداکثر 5 مگابایت باشد.")
    raw = upload.read(MAX_UPLOAD_BYTES + 1)
    if len(raw) > MAX_UPLOAD_BYTES:
        raise ApiError("حجم هر تصویر باید حداکثر 5 مگابایت باشد.")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            probe = Image.open(BytesIO(raw))
            if probe.format not in ALLOWED_FORMATS or probe.format != expected_format:
                raise ApiError("فقط تصویر JPEG، PNG یا WebP پذیرفته می‌شود.")
            width, height = probe.size
            if (
                width < 1
                or height < 1
                or width > MAX_SOURCE_DIMENSION
                or height > MAX_SOURCE_DIMENSION
                or width * height > MAX_SOURCE_PIXELS
            ):
                raise ApiError("ابعاد تصویر بیش از حد مجاز است.")
            probe.verify()
            source = Image.open(BytesIO(raw))
            source.load()
            oriented = ImageOps.exif_transpose(source)
            if oriented.mode in {"RGBA", "LA"} or "transparency" in oriented.info:
                canvas = Image.new("RGB", oriented.size, "white")
                canvas.paste(
                    oriented.convert("RGBA"), mask=oriented.convert("RGBA").getchannel("A")
                )
                oriented = canvas
            else:
                oriented = oriented.convert("RGB")
            oriented.thumbnail(
                (MAX_OUTPUT_DIMENSION, MAX_OUTPUT_DIMENSION), Image.Resampling.LANCZOS
            )
            output = BytesIO()
            oriented.save(output, "WEBP", quality=82, method=5)
    except ApiError:
        raise
    except (
        UnidentifiedImageError,
        OSError,
        ValueError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as exc:
        raise ApiError("فایل تصویر معتبر نیست یا آسیب دیده است.") from exc
    return ContentFile(output.getvalue(), name="gallery.webp")


def _lock_company(company: TransportCompany) -> TransportCompany:
    return TransportCompany.objects.select_for_update().get(pk=company.pk)


def _ensure_editable(company: TransportCompany) -> None:
    if company.registration_status == "pending_review":
        raise ApiError(
            "درخواست در حال بررسی است و تا اعلام نتیجه قابل ویرایش نیست.", status_code=409
        )


def _alt_text(value: str) -> str:
    result = " ".join(value.split())
    if len(result) > 160:
        raise ApiError("توضیح تصویر باید حداکثر ۱۶۰ نویسه باشد.")
    return result


def _cleanup_when_unreferenced(name: str, image: TransportCompanyImage) -> None:
    if (
        name.startswith("transportation/gallery/")
        and not TransportCompanyImage.objects.filter(image=name).exists()
    ):
        image.image.storage.delete(name)


def _save_file(row: TransportCompanyImage, prepared: ContentFile) -> str:
    previous_name = row.image.name
    try:
        row.image.save(prepared.name, prepared, save=False)
        return row.image.name
    except Exception:
        if row.image.name and row.image.name != previous_name:
            _cleanup_when_unreferenced(row.image.name, row)
        raise


def add_image(
    company: TransportCompany,
    upload: UploadedFile,
    actor: User | None,
    alt_text: str = "",
    on_mutation: Callable[[TransportCompanyImage], None] | None = None,
) -> TransportCompanyImage:
    prepared = prepare_image(upload)
    alt_text = _alt_text(alt_text)
    name = ""
    try:
        with transaction.atomic():
            company = _lock_company(company)
            _ensure_editable(company)
            rows = list(company.gallery_images.only("sort_order"))
            if len(rows) >= MAX_IMAGES:
                raise ApiError("حداکثر سه تصویر برای این شرکت مجاز است.", status_code=409)
            occupied = {row.sort_order for row in rows}
            slot = next(slot for slot in range(MAX_IMAGES) if slot not in occupied)
            row = TransportCompanyImage(
                company=company,
                alt_text=alt_text,
                sort_order=slot,
                uploaded_by=actor,
                review_status=ImageReviewStatus.PENDING,
            )
            name = _save_file(row, prepared)
            row.save()
            audit(actor, "transport_gallery.create", row, company_id=str(company.pk))
            if on_mutation is not None:
                on_mutation(row)
            return row
    except Exception:
        if name:
            _cleanup_when_unreferenced(name, row)
        raise


def replace_image(
    image: TransportCompanyImage,
    upload: UploadedFile,
    actor: User | None,
    alt_text: str | None = None,
    on_mutation: Callable[[TransportCompanyImage], None] | None = None,
) -> TransportCompanyImage:
    prepared = prepare_image(upload)
    new_name = ""
    try:
        with transaction.atomic():
            company = _lock_company(image.company)
            _ensure_editable(company)
            row = TransportCompanyImage.objects.select_for_update().get(pk=image.pk)
            old_name = row.image.name
            if alt_text is not None:
                row.alt_text = _alt_text(alt_text)
            new_name = _save_file(row, prepared)
            row.review_status = ImageReviewStatus.PENDING
            row.reviewed_by = None
            row.reviewed_at = None
            row.uploaded_by = actor
            row.save()
            audit(actor, "transport_gallery.replace", row)
            if on_mutation is not None:
                on_mutation(row)
            transaction.on_commit(lambda: _cleanup_when_unreferenced(old_name, row))
            return row
    except Exception:
        if new_name:
            _cleanup_when_unreferenced(new_name, row)
        raise


def update_alt_text(
    image: TransportCompanyImage,
    alt_text: str,
    actor: User | None,
    on_mutation: Callable[[TransportCompanyImage], None] | None = None,
) -> TransportCompanyImage:
    with transaction.atomic():
        company = _lock_company(image.company)
        _ensure_editable(company)
        row = TransportCompanyImage.objects.select_for_update().get(pk=image.pk)
        row.alt_text = _alt_text(alt_text)
        row.save(update_fields=["alt_text", "updated_at"])
        audit(actor, "transport_gallery.describe", row)
        if on_mutation is not None:
            on_mutation(row)
        return row


def reorder_images(
    company: TransportCompany,
    image_ids: list[UUID],
    actor: User | None,
    on_mutation: Callable[[TransportCompany], None] | None = None,
) -> list[TransportCompanyImage]:
    with transaction.atomic():
        company = _lock_company(company)
        _ensure_editable(company)
        rows = list(company.gallery_images.select_for_update())
        if len(image_ids) != len(rows) or set(image_ids) != {row.pk for row in rows}:
            raise ApiError("ترتیب تصاویر معتبر نیست.")
        by_id = {row.pk: row for row in rows}
        ordered = [by_id[image_id] for image_id in image_ids]
        for position, row in enumerate(ordered):
            row.sort_order = position
        TransportCompanyImage.objects.bulk_update(ordered, ["sort_order"])
        audit(actor, "transport_gallery.reorder", company)
        if on_mutation is not None:
            on_mutation(company)
        return ordered


def delete_image(
    image: TransportCompanyImage,
    actor: User | None,
    on_mutation: Callable[[TransportCompanyImage], None] | None = None,
) -> None:
    with transaction.atomic():
        company = _lock_company(image.company)
        _ensure_editable(company)
        row = TransportCompanyImage.objects.select_for_update().get(pk=image.pk)
        old_name = row.image.name
        company = row.company
        audit(actor, "transport_gallery.delete", row)
        if on_mutation is not None:
            on_mutation(row)
        row.delete()
        remaining = list(company.gallery_images.order_by("sort_order", "id"))
        for position, item in enumerate(remaining):
            item.sort_order = position
        TransportCompanyImage.objects.bulk_update(remaining, ["sort_order"])
        transaction.on_commit(lambda: _cleanup_when_unreferenced(old_name, row))


def moderate_image(
    image: TransportCompanyImage,
    status: str,
    actor: User,
    on_mutation: Callable[[TransportCompanyImage], None] | None = None,
) -> TransportCompanyImage:
    if status not in {ImageReviewStatus.APPROVED, ImageReviewStatus.REJECTED}:
        raise ApiError("وضعیت بررسی تصویر معتبر نیست.")
    with transaction.atomic():
        _lock_company(image.company)
        row = TransportCompanyImage.objects.select_for_update().get(pk=image.pk)
        if row.uploaded_by_id == actor.pk:
            raise ApiError("بارگذار نمی‌تواند تصویر خود را تأیید یا رد کند.", status_code=403)
        row.review_status = status
        row.reviewed_by = actor
        row.reviewed_at = timezone.now()
        row.save(update_fields=["review_status", "reviewed_by", "reviewed_at", "updated_at"])
        audit(actor, "transport_gallery.moderate", row, status=status)
        if on_mutation is not None:
            on_mutation(row)
        return row
