"""Nyay Sathi Document Intelligence Layer."""

from app.documents.analyzer import DocumentIntelligenceAnalyzer, analyze_deterministic, detect_privacy_flags
from app.documents.contracts import (
    DocumentAnalysis,
    DocumentReadRequest,
    DocumentType,
    ExtractedField,
    PrivacyFlag,
    QualityStatus,
    VisionPageExtraction,
    VisualCue,
)
from app.documents.preprocessing import (
    ALLOWED_MIMES,
    DOCX_MIME,
    IMAGE_MIMES,
    assess_image_quality,
    classify_pdf_page,
    detect_mime_type,
    extract_docx_text,
    extract_pdf_page_tables,
    is_safe_docx_zip,
    normalize_image_bytes,
)
from app.documents.reconciliation import reconcile_document_with_memory
from app.documents.retrieval import (
    CrossLingualDocumentSearch,
    chunk_document,
    summarize_documents_for_context,
)
from app.documents.vision import VisionDocumentExtractor, image_to_data_url

__all__ = [
    "ALLOWED_MIMES",
    "DOCX_MIME",
    "IMAGE_MIMES",
    "CrossLingualDocumentSearch",
    "DocumentAnalysis",
    "DocumentIntelligenceAnalyzer",
    "DocumentReadRequest",
    "DocumentType",
    "ExtractedField",
    "PrivacyFlag",
    "QualityStatus",
    "VisionDocumentExtractor",
    "VisionPageExtraction",
    "VisualCue",
    "analyze_deterministic",
    "assess_image_quality",
    "chunk_document",
    "classify_pdf_page",
    "detect_mime_type",
    "detect_privacy_flags",
    "extract_docx_text",
    "extract_pdf_page_tables",
    "image_to_data_url",
    "is_safe_docx_zip",
    "normalize_image_bytes",
    "reconcile_document_with_memory",
    "summarize_documents_for_context",
]
