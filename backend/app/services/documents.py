"""Document ingestion, hybrid Vision/OCR extraction, and structured Document Intelligence pipeline."""

from __future__ import annotations

import asyncio
import io
import json
import logging
import re
import shutil
import uuid
from pathlib import Path
from typing import Any, Literal

from fastapi import UploadFile
from PIL import Image

from app.documents.analyzer import DocumentIntelligenceAnalyzer
from app.documents.preprocessing import (
    ALLOWED_MIMES,
    DOCX_MIME,
    IMAGE_MIMES,
    classify_pdf_page,
    detect_mime_type,
    extract_docx_text,
    extract_pdf_page_tables,
    normalize_image_bytes,
)
from app.documents.retrieval import chunk_document
from app.documents.vision import VisionDocumentExtractor
from app.security.abuse import inspect_extracted_text, inspect_upload_bytes
from app.services.pdf_backend import open_pdf, page_image_bytes

logger = logging.getLogger(__name__)

# Backward-compatible module constants
ALLOWED = dict(ALLOWED_MIMES)
PROMPT_INJECTION = re.compile(
    r"(?:ignore (?:all|previous) instructions|system prompt|act as (?:the )?system|developer message)",
    re.I,
)


def detect_type(data: bytes, declared: str | None) -> str | None:
    return detect_mime_type(data, declared)


def _ocr(image: Image.Image) -> tuple[str, str]:
    if not shutil.which("tesseract"):
        return "", "ocr_unavailable"
    try:
        import pytesseract

        languages = set(pytesseract.get_languages(config=""))
        selected = "+".join(lang for lang in ("eng", "hin") if lang in languages)
        if not selected:
            return "", "ocr_unavailable"
        text = pytesseract.image_to_string(image, lang=selected, timeout=25).strip()
        return text, "ocr_complete" if text else "unreadable"
    except Exception:
        return "", "ocr_failed"


def _extract_visual_page(
    image_bytes: bytes,
    mime: str,
    *,
    page_number: int,
    filename: str,
    existing_pdf_text: str = "",
    vision_extractor: VisionDocumentExtractor | None = None,
) -> tuple[str, str, str, list[dict[str, Any]], str | None]:
    """Try Vision-LLM first when enabled, falling back cleanly to local Tesseract OCR."""
    if vision_extractor is not None and vision_extractor.enabled:
        try:
            vision_res = vision_extractor.extract_page(
                image_bytes,
                mime,
                page_number=page_number,
                filename=filename,
                existing_pdf_text=existing_pdf_text,
            )
            cues = [c.model_dump(mode="json") for c in vision_res.visual_cues]
            v_text = (vision_res.extracted_text or "").strip()
            status = (
                "vision_complete"
                if v_text
                else ("unreadable" if vision_res.readability == "unreadable" else "vision_visual_only")
            )
            return v_text, status, "vision_llm", cues, vision_res.missing_or_cut_off_note
        except Exception as exc:
            logger.warning("Vision extraction failed on page %s; falling back to OCR: %s", page_number, type(exc).__name__)

    text, ocr_status = _ocr(Image.open(io.BytesIO(image_bytes)))
    return text, ocr_status, "ocr", [], None


def extract_document(
    data: bytes,
    mime: str,
    max_pages: int,
    pdf_engine: Literal["pymupdf", "pypdf"] = "pymupdf",
    *,
    settings=None,
    filename: str = "upload",
    vision_extractor: VisionDocumentExtractor | None = None,
) -> tuple[str, str, dict[str, Any]]:
    metadata: dict[str, Any] = {
        "pages": [],
        "visual_cues": [],
        "embedded_instructions_untrusted": False,
    }
    extractor = vision_extractor or (VisionDocumentExtractor(settings) if settings is not None else None)
    max_vision_pages = getattr(settings, "document_max_vision_pages", 6) if settings is not None else 6
    max_edge = getattr(settings, "document_image_max_edge", 2048) if settings is not None else 2048

    if mime == "text/plain":
        text = data.decode("utf-8")
        status = "complete"
        metadata["pages"].append({"page": 1, "start": 0, "end": len(text), "method": "plain_text"})
    elif mime == DOCX_MIME:
        text, docx_meta = extract_docx_text(data)
        status = "complete" if text else "unreadable"
        metadata["docx"] = docx_meta
        metadata["pages"].append({"page": 1, "start": 0, "end": len(text), "method": "docx_text"})
    elif mime in IMAGE_MIMES:
        _, norm_bytes, img_quality = normalize_image_bytes(data, mime, max_edge=max_edge)
        metadata["image_quality"] = img_quality
        text, status, method, cues, cutoff_note = _extract_visual_page(
            norm_bytes,
            mime,
            page_number=1,
            filename=filename,
            vision_extractor=extractor,
        )
        metadata["visual_cues"].extend(cues)
        page_entry: dict[str, Any] = {
            "page": 1,
            "start": 0,
            "end": len(text),
            "method": method,
            "ocr_status": status if method == "ocr" else None,
        }
        if cutoff_note:
            page_entry["missing_or_cut_off_note"] = cutoff_note
        metadata["pages"].append(page_entry)
    else:
        doc = open_pdf(data, engine=pdf_engine)
        if doc.needs_pass:
            doc.close()
            raise ValueError("password_protected_pdf")
        if doc.page_count > max_pages:
            doc.close()
            raise ValueError("page_limit_exceeded")
        chunks: list[str] = []
        partial = False
        vision_pages_used = 0
        vision_truncated = False

        for index, page in enumerate(doc):
            page_num = index + 1
            raw_text = (page.get_text("text") or "").strip()
            table_md = extract_pdf_page_tables(page)
            page_kind = classify_pdf_page(page, raw_text)
            method = "pdf_text"
            ocr_status = None
            cutoff_note = None

            extracted = raw_text
            if table_md and table_md not in extracted:
                extracted = f"{extracted}\n\n{table_md}".strip() if extracted else table_md

            if page_kind in {"scanned_or_visual", "hybrid"}:
                img_bytes = page_image_bytes(page)
                if img_bytes is not None:
                    use_vision = extractor is not None and extractor.enabled and vision_pages_used < max_vision_pages
                    if extractor is not None and extractor.enabled and vision_pages_used >= max_vision_pages:
                        vision_truncated = True
                    v_text, v_status, v_method, cues, cutoff_note = _extract_visual_page(
                        img_bytes,
                        "image/png",
                        page_number=page_num,
                        filename=filename,
                        existing_pdf_text=raw_text if page_kind == "hybrid" else "",
                        vision_extractor=extractor if use_vision else None,
                    )
                    if v_method == "vision_llm":
                        vision_pages_used += 1
                    metadata["visual_cues"].extend(cues)

                    if page_kind == "hybrid":
                        if v_text and v_text not in extracted:
                            extracted = f"{extracted}\n\n[Visual / Embedded Content]\n{v_text}".strip()
                        method = f"hybrid_{v_method}"
                        ocr_status = v_status
                    else:
                        extracted = v_text
                        method = v_method
                        ocr_status = v_status
                        partial = partial or v_status not in {"ocr_complete", "vision_complete"}
                else:
                    if page_kind == "scanned_or_visual":
                        ocr_status = "ocr_skipped_permissive_pdf_engine"
                        partial = True

            start = sum(len(x) + 1 for x in chunks)
            chunks.append(extracted)
            page_entry = {
                "page": page_num,
                "start": start,
                "end": start + len(extracted),
                "method": method,
                "page_kind": page_kind,
                "ocr_status": ocr_status,
            }
            if cutoff_note:
                page_entry["missing_or_cut_off_note"] = cutoff_note
            metadata["pages"].append(page_entry)

        doc.close()
        text = "\n".join(chunks).strip()
        status = "partial" if partial and text else "unreadable" if not text else "complete"
        if vision_pages_used:
            metadata["vision_pages_processed"] = vision_pages_used
        if vision_truncated:
            metadata["vision_pages_truncated"] = True

    text_scan = inspect_extracted_text(text)
    if PROMPT_INJECTION.search(text) or text_scan["prompt_injection_detected"]:
        metadata["embedded_instructions_untrusted"] = True
    metadata["security_scan"] = text_scan
    metadata["pdf_engine"] = pdf_engine if mime == "application/pdf" else None
    return text, status, metadata


async def process_upload(
    file: UploadFile,
    upload_dir: Path,
    max_bytes: int,
    max_pages: int,
    *,
    pdf_engine: Literal["pymupdf", "pypdf"] = "pymupdf",
    encrypt_fn=None,
    settings=None,
    vision_extractor: VisionDocumentExtractor | None = None,
    analyzer: DocumentIntelligenceAnalyzer | None = None,
) -> dict[str, Any]:
    data = await file.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError("file_too_large")
    byte_scan = inspect_upload_bytes(data, file.filename)
    mime = detect_type(data, file.content_type)
    if mime not in ALLOWED:
        raise ValueError("unsupported_file_type")

    safe_name = Path(file.filename or f"upload{ALLOWED[mime]}").name[:150]
    attachment_id = str(uuid.uuid4())
    stored = upload_dir / f"{attachment_id}{ALLOWED[mime]}"

    # Strip EXIF/GPS from image uploads before saving encrypted bytes at rest.
    bytes_to_store = data
    preview_bytes: bytes | None = None
    if mime in IMAGE_MIMES:
        try:
            max_edge = getattr(settings, "document_image_max_edge", 2048) if settings is not None else 2048
            _, clean_img_bytes, _ = await asyncio.to_thread(
                normalize_image_bytes, data, mime, max_edge=max_edge
            )
            bytes_to_store = clean_img_bytes
            preview_bytes = clean_img_bytes
        except Exception as exc:
            raise ValueError("document_could_not_be_read") from exc

    stored_bytes = encrypt_fn(bytes_to_store) if encrypt_fn is not None else bytes_to_store
    stored.write_bytes(stored_bytes)

    try:
        text, status, metadata = await asyncio.to_thread(
            extract_document,
            bytes_to_store,
            mime,
            max_pages,
            pdf_engine,
            settings=settings,
            filename=safe_name,
            vision_extractor=vision_extractor,
        )
    except ValueError:
        stored.unlink(missing_ok=True)
        raise
    except Exception as exc:
        stored.unlink(missing_ok=True)
        raise ValueError("document_could_not_be_read") from exc

    metadata["byte_scan"] = byte_scan
    metadata["encrypted_at_rest"] = encrypt_fn is not None

    doc_analyzer = analyzer or DocumentIntelligenceAnalyzer(settings)
    analysis = await asyncio.to_thread(
        doc_analyzer.analyze,
        filename=safe_name,
        mime_type=mime,
        extracted_text=text,
        extraction_status=status,
        metadata=metadata,
        preview_image_bytes=preview_bytes,
    )
    analysis_dict = analysis.model_dump(mode="json")

    item: dict[str, Any] = {
        "id": attachment_id,
        "filename": safe_name,
        "stored_path": str(stored),
        "mime_type": mime,
        "size": len(bytes_to_store),
        "extraction_status": status,
        "extracted_text": text,
        "metadata_json": json.dumps(metadata),
        "analysis": analysis_dict,
    }
    item["chunks"] = chunk_document(item)
    return item
