from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from apps.core.errors import ApiError
from apps.organizations.files import validate_private_document


def minimal_pdf() -> bytes:
    """A small, structurally valid PDF with an empty page tree."""
    document = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in (
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [] /Count 0 >>\nendobj\n",
    ):
        offsets.append(len(document))
        document.extend(obj)
    xref_offset = len(document)
    document.extend(b"xref\n0 3\n0000000000 65535 f \n")
    for offset in offsets[1:]:
        document.extend(f"{offset:010d} 00000 n \n".encode("ascii"))
    document.extend(
        f"trailer\n<< /Size 3 /Root 1 0 R >>\nstartxref\n{xref_offset}\n%%EOF\n".encode(
            "ascii"
        )
    )
    return bytes(document)


def test_private_document_accepts_valid_pdf_and_rewinds_upload() -> None:
    upload = SimpleUploadedFile("certificate.pdf", minimal_pdf(), content_type="application/pdf")
    validate_private_document(upload)
    assert upload.read(8) == b"%PDF-1.4"


@pytest.mark.parametrize(
    "name,body,mime",
    [
        ("certificate.pdf", b"%PDF-1.4", "application/pdf"),
        (
            "certificate.pdf",
            minimal_pdf().replace(b"/Root", b"/OpenAction /Root"),
            "application/pdf",
        ),
        ("certificate.pdf", b"MZ" + minimal_pdf(), "application/pdf"),
        ("identity.png", minimal_pdf(), "image/png"),
    ],
)
def test_private_document_rejects_malformed_or_active_content(
    name: str, body: bytes, mime: str
) -> None:
    upload = SimpleUploadedFile(name, body, content_type=mime)
    with pytest.raises(ApiError):
        validate_private_document(upload)
    assert upload.tell() == 0


def test_private_document_checks_decoded_image_content() -> None:
    buffer = BytesIO()
    Image.new("RGB", (16, 16), "navy").save(buffer, "PNG")
    upload = SimpleUploadedFile("identity.png", buffer.getvalue(), content_type="image/png")
    validate_private_document(upload)
    assert upload.tell() == 0

    disguised = SimpleUploadedFile("identity.jpg", buffer.getvalue(), content_type="image/jpeg")
    with pytest.raises(ApiError):
        validate_private_document(disguised)


def test_private_document_rejects_oversized_content_even_if_size_is_claimed_small() -> None:
    upload = SimpleUploadedFile(
        "certificate.pdf", b"%PDF-1.4\n" + b"x" * (5 * 1024 * 1024),
        content_type="application/pdf",
    )
    with pytest.raises(ApiError):
        validate_private_document(upload)
