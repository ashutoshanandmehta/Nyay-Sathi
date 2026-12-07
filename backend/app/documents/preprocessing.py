"""Format validation, safe DOCX inspection, image normalization, quality checks, and PDF page triage."""

from __future__ import annotations

import io
import zipfile
from typing import Any, Literal

from PIL import Image, ImageFilter, ImageOps, ImageStat

ALLOWED_MIMES: dict[str, str] = {
    "application/pdf": ".pdf",
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "text/plain": ".txt",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
}

IMAGE_MIMES = frozenset({"image/png", "image/jpeg", "image/webp"})
DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"

MAX_DOCX_ENTRIES = 250
MAX_DOCX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024
FORBIDDEN_DOCX_ENTRIES = ("vbaproject.bin", ".exe", ".dll", ".js", ".ps1", ".bat", ".sh")


def is_safe_docx_zip(data: bytes) -> bool:
    """Return True only if bytes are a valid, macro-free, zip-bomb-safe OOXML .docx archive."""
    if not data.startswith(b"PK\x03\x04"):
        return False
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            infos = zf.infolist()
            if not infos or len(infos) > MAX_DOCX_ENTRIES:
                return False
            names: set[str] = set()
            total_uncompressed = 0
            for info in infos:
                name = info.filename
                if name.startswith("/") or ".." in name.replace("\\", "/").split("/"):
                    return False
                lowered = name.lower()
                if any(bad in lowered for bad in FORBIDDEN_DOCX_ENTRIES):
                    return False
                total_uncompressed += max(0, info.file_size)
                if total_uncompressed > MAX_DOCX_UNCOMPRESSED_BYTES:
                    return False
                names.add(name)
            return "[Content_Types].xml" in names and "word/document.xml" in names
    except Exception:
        return False


def detect_mime_type(data: bytes, declared: str | None) -> str | None:
    """Magic-byte MIME detection with strict OOXML .docx verification."""
    if data.startswith(b"%PDF-"):
        return "application/pdf"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"PK\x03\x04") and is_safe_docx_zip(data):
        return DOCX_MIME
    if declared == "text/plain":
        try:
            data.decode("utf-8")
            return "text/plain"
        except UnicodeDecodeError:
            return None
    return None


def normalize_image_bytes(
    data: bytes,
    mime: str,
    *,
    max_edge: int = 2048,
) -> tuple[Image.Image, bytes, dict[str, Any]]:
    """Auto-orient via EXIF, strip EXIF/GPS metadata, downscale oversized photos, and compute quality metrics."""
    with Image.open(io.BytesIO(data)) as raw_img:
        exif_present = bool(raw_img.getexif())
        oriented = ImageOps.exif_transpose(raw_img)
        rgb = oriented.convert("RGB")
        orig_w, orig_h = rgb.size

        resized = False
        if max(orig_w, orig_h) > max_edge:
            rgb.thumbnail((max_edge, max_edge), Image.Resampling.LANCZOS)
            resized = True

        quality = assess_image_quality(rgb, orig_w=orig_w, orig_h=orig_h)
        quality["exif_stripped"] = exif_present
        quality["resized"] = resized
        quality["normalized_size"] = {"width": rgb.size[0], "height": rgb.size[1]}

        out = io.BytesIO()
        if mime == "image/jpeg":
            rgb.save(out, format="JPEG", quality=88, optimize=True)
        elif mime == "image/webp":
            rgb.save(out, format="WEBP", quality=88)
        else:
            rgb.save(out, format="PNG", optimize=True)
        clean_bytes = out.getvalue()
        return rgb.copy(), clean_bytes, quality


def assess_image_quality(
    image: Image.Image,
    *,
    orig_w: int | None = None,
    orig_h: int | None = None,
) -> dict[str, Any]:
    """Deterministic image legibility diagnostics (resolution, contrast, sharpness, brightness)."""
    width, height = image.size
    eff_w = orig_w or width
    eff_h = orig_h or height
    gray = image.convert("L")
    stat = ImageStat.Stat(gray)
    mean_brightness = float(stat.mean[0]) if stat.mean else 0.0
    contrast_std = float(stat.stddev[0]) if stat.stddev else 0.0

    # Fast edge-variance sharpness proxy without OpenCV/SciPy.
    edges = gray.filter(ImageFilter.FIND_EDGES)
    edge_stat = ImageStat.Stat(edges)
    sharpness = float(edge_stat.stddev[0]) if edge_stat.stddev else 0.0

    warnings: list[str] = []
    if min(eff_w, eff_h) < 300:
        warnings.append(
            f"Low image resolution ({eff_w}x{eff_h}px); fine print or dates may be hard to read."
        )
    if contrast_std < 12.0:
        warnings.append("Image has very low contrast or appears nearly blank.")
    if mean_brightness < 35.0:
        warnings.append("Image appears very dark; retake in brighter light if text is missed.")
    elif mean_brightness > 248.0 and contrast_std < 18.0:
        warnings.append("Image appears overexposed or washed out.")
    if sharpness < 10.0 and min(eff_w, eff_h) >= 200 and contrast_std >= 12.0:
        warnings.append("Image may be blurry or out of focus; verify extracted numbers and dates.")

    status: Literal["legible", "partially_legible", "blurry_or_cropped", "unreadable"] = "legible"
    if contrast_std < 8.0 and sharpness < 5.0:
        status = "unreadable"
    elif len(warnings) >= 2 or (min(eff_w, eff_h) < 200) or (sharpness < 8.0 and contrast_std < 20.0):
        status = "blurry_or_cropped"
    elif warnings:
        status = "partially_legible"

    return {
        "width": eff_w,
        "height": eff_h,
        "mean_brightness": round(mean_brightness, 2),
        "contrast_std": round(contrast_std, 2),
        "sharpness_score": round(sharpness, 2),
        "quality_status": status,
        "warnings": warnings,
    }


def extract_docx_text(data: bytes) -> tuple[str, dict[str, Any]]:
    """Extract headings, paragraphs, and Markdown tables from a validated .docx file."""
    from docx import Document

    doc = Document(io.BytesIO(data))
    sections: list[str] = []
    table_count = 0

    # Walk body elements in document order so paragraphs and tables keep their natural flow.
    body = doc.element.body
    para_map = {p._element: p for p in doc.paragraphs}
    table_map = {t._element: t for t in doc.tables}

    for child in body.iterchildren():
        if child in para_map:
            para = para_map[child]
            text = para.text.strip()
            if not text:
                continue
            style_name = (para.style.name or "").lower() if para.style else ""
            if style_name.startswith("heading"):
                sections.append(f"## {text}")
            else:
                sections.append(text)
        elif child in table_map:
            table = table_map[child]
            rows_md: list[str] = []
            for row in table.rows:
                cells = [cell.text.strip().replace("\n", " ") for cell in row.cells]
                if any(cells):
                    rows_md.append("| " + " | ".join(cells) + " |")
            if rows_md:
                table_count += 1
                if len(rows_md) >= 2:
                    col_count = max(1, len(table.rows[0].cells))
                    sep = "| " + " | ".join(["---"] * col_count) + " |"
                    rows_md.insert(1, sep)
                sections.append("\n".join(rows_md))

    full_text = "\n\n".join(sections).strip()
    meta = {
        "paragraph_count": len(doc.paragraphs),
        "table_count": table_count,
    }
    return full_text, meta


def extract_pdf_page_tables(page) -> str:
    """Extract structured Markdown tables from a PyMuPDF page when supported."""
    if not hasattr(page, "find_tables"):
        return ""
    try:
        finder = page.find_tables()
        tables = getattr(finder, "tables", None) or []
    except Exception:
        return ""
    rendered: list[str] = []
    for table in tables[:6]:
        try:
            rows = table.extract() or []
        except Exception:
            continue
        cleaned_rows: list[list[str]] = []
        for row in rows:
            cells = [str(cell or "").strip().replace("\n", " ") for cell in row]
            if any(cells):
                cleaned_rows.append(cells)
        if len(cleaned_rows) < 2:
            continue
        width = max(len(r) for r in cleaned_rows)
        md_lines = [
            "| " + " | ".join(r + [""] * (width - len(r))) + " |"
            for r in cleaned_rows
        ]
        md_lines.insert(1, "| " + " | ".join(["---"] * width) + " |")
        rendered.append("\n".join(md_lines))
    return "\n\n".join(rendered)


def classify_pdf_page(page, extracted_text: str) -> Literal["digital_text", "scanned_or_visual", "hybrid"]:
    """Decide whether a PDF page needs native text only, visual extraction, or both (hybrid)."""
    text_len = len((extracted_text or "").strip())
    image_count = 0
    if hasattr(page, "get_images"):
        try:
            image_count = len(page.get_images(full=False))
        except Exception:
            image_count = 0

    if text_len < 20:
        return "scanned_or_visual"
    # Hybrid page: short header/footer text paired with embedded receipt/screenshot/stamp images.
    if image_count > 0 and text_len < 350:
        return "hybrid"
    return "digital_text"
