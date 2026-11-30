import re
import warnings
from io import BytesIO
from pathlib import Path

from django.core.files.uploadedfile import UploadedFile
from PIL import Image, UnidentifiedImageError

from apps.core.errors import ApiError

MAX_DOCUMENT_BYTES = 5 * 1024 * 1024
MAX_IMAGE_PIXELS = 40_000_000
MAX_IMAGE_DIMENSION = 12_000
_EXTENSIONS = {
    ".pdf": "application/pdf",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
}
_IMAGE_FORMATS = {
    ".jpg": "JPEG",
    ".jpeg": "JPEG",
    ".png": "PNG",
    ".webp": "WEBP",
}
_PDF_ACTIVE_CONTENT = re.compile(
    rb"/(?:JS|JavaScript|OpenAction|AA|Launch|EmbeddedFile|RichMedia|XFA)(?:\W|$)",
    re.IGNORECASE,
)


def validate_private_document(upload: UploadedFile) -> None:
    extension = Path(upload.name or "").suffix.lower()
    expected = _EXTENSIONS.get(extension)
    if expected is None:
        raise ApiError("فقط فایل PDF، JPG، PNG یا WebP پذیرفته می‌شود.")
    if upload.size is not None and upload.size > MAX_DOCUMENT_BYTES:
        raise ApiError("حجم فایل باید حداکثر 5 مگابایت باشد.")
    content_type = (upload.content_type or "").split(";")[0].strip().lower()
    if content_type and content_type != expected:
        raise ApiError("نوع فایل با پسوند آن هم‌خوان نیست.")
    try:
        raw = upload.read(MAX_DOCUMENT_BYTES + 1)
        if len(raw) > MAX_DOCUMENT_BYTES:
            raise ApiError("حجم فایل باید حداکثر 5 مگابایت باشد.")
        if extension == ".pdf":
            if not raw.startswith((b"%PDF-1.", b"%PDF-2.0")) or not raw.rstrip().endswith(b"%%EOF"):
                raise ApiError("پرونده PDF معتبر نیست.")
            if not (
                re.search(rb"\b\d+\s+\d+\s+obj\b", raw)
                and b"endobj" in raw
                and b"/Root" in raw
                and re.search(rb"startxref\s+\d+\s+%%EOF\s*$", raw)
            ):
                raise ApiError("ساختار پرونده PDF معتبر نیست.")
            if _PDF_ACTIVE_CONTENT.search(raw):
                raise ApiError("پرونده PDF دارای محتوای فعال غیرمجاز است.")
        else:
            with warnings.catch_warnings():
                warnings.simplefilter("error", Image.DecompressionBombWarning)
                with Image.open(BytesIO(raw)) as image:
                    if image.format != _IMAGE_FORMATS[extension]:
                        raise ApiError("محتوای تصویر با نوع فایل هم‌خوان نیست.")
                    width, height = image.size
                    if (
                        width < 1
                        or height < 1
                        or width > MAX_IMAGE_DIMENSION
                        or height > MAX_IMAGE_DIMENSION
                        or width * height > MAX_IMAGE_PIXELS
                    ):
                        raise ApiError("ابعاد تصویر بیش از حد مجاز است.")
                    image.verify()
                with Image.open(BytesIO(raw)) as image:
                    image.load()
    except ApiError:
        raise
    except (
        UnidentifiedImageError,
        OSError,
        ValueError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ) as exc:
        raise ApiError("فایل معتبر نیست یا آسیب دیده است.") from exc
    finally:
        upload.seek(0)
