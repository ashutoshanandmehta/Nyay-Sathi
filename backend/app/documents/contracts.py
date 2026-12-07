"""Strict structured contracts for the Nyay Sathi Document Intelligence Layer."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

DocumentType = Literal[
    "invoice_receipt",
    "upi_bank_statement",
    "whatsapp_or_chat_screenshot",
    "legal_notice",
    "agreement_contract",
    "fir_or_police_complaint",
    "employment_letter",
    "warranty_or_order_page",
    "government_id_or_notice",
    "photo_of_defect",
    "correspondence_email",
    "other",
]

QualityStatus = Literal[
    "legible",
    "partially_legible",
    "blurry_or_cropped",
    "unreadable",
]

FieldCategory = Literal[
    "party",
    "date",
    "amount",
    "reference_id",
    "clause",
    "address",
    "other",
]

VisualCueKind = Literal[
    "signature",
    "stamp_or_seal",
    "letterhead",
    "cropped_or_partial",
    "handwritten_notes",
    "redacted_area",
    "chat_bubbles",
    "defect_visible",
]

PrivacyFlagKind = Literal[
    "aadhaar",
    "pan",
    "bank_account",
    "card_number",
    "phone",
    "email",
]


class DocContract(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ExtractedField(DocContract):
    key: str = Field(min_length=1, max_length=80)
    label: str = Field(min_length=1, max_length=120)
    value: str = Field(min_length=1, max_length=500)
    category: FieldCategory = "other"
    page: int | None = Field(default=None, ge=1, le=500)
    verbatim_quote: str | None = Field(default=None, max_length=320)
    confidence: Literal["high", "medium", "low"] = "medium"


class VisualCue(DocContract):
    kind: VisualCueKind
    page: int = Field(default=1, ge=1, le=500)
    description: str = Field(min_length=2, max_length=240)


class PrivacyFlag(DocContract):
    kind: PrivacyFlagKind
    masked_sample: str = Field(min_length=2, max_length=64)
    page: int | None = Field(default=None, ge=1, le=500)
    advice: str = Field(min_length=4, max_length=240)


class VisionPageExtraction(DocContract):
    """Schema returned by a vision model reading a single uploaded image or scanned PDF page."""

    extracted_text: str = Field(default="", max_length=24000)
    layout_type: Literal[
        "document_page",
        "receipt_or_invoice",
        "chat_screenshot",
        "payment_screenshot",
        "table_or_statement",
        "handwritten_note",
        "photograph",
        "mixed",
    ] = "document_page"
    readability: QualityStatus = "legible"
    language_detected: Literal["en", "hi", "hinglish", "mixed", "unknown"] = "unknown"
    visual_cues: list[VisualCue] = Field(default_factory=list, max_length=8)
    missing_or_cut_off_note: str | None = Field(default=None, max_length=320)


class DocumentAnalysis(DocContract):
    """Structured case-document intelligence persisted alongside each uploaded attachment."""

    document_type: DocumentType = "other"
    title: str = Field(min_length=1, max_length=160)
    summary: str = Field(min_length=1, max_length=1200)
    language_detected: Literal["en", "hi", "hinglish", "mixed", "unknown"] = "unknown"
    quality_status: QualityStatus = "legible"
    quality_notes: list[str] = Field(default_factory=list, max_length=6)
    extracted_fields: list[ExtractedField] = Field(default_factory=list, max_length=24)
    visual_cues: list[VisualCue] = Field(default_factory=list, max_length=12)
    privacy_flags: list[PrivacyFlag] = Field(default_factory=list, max_length=12)
    may_support: list[str] = Field(default_factory=list, max_length=8)
    checklist_tags: list[str] = Field(default_factory=list, max_length=8)
    deadlines_or_dates: list[str] = Field(default_factory=list, max_length=8)
    key_clauses: list[str] = Field(default_factory=list, max_length=8)
    missing_information: list[str] = Field(default_factory=list, max_length=6)
    analysis_source: Literal["llm_vision", "llm_text", "deterministic"] = "deterministic"


class DocumentReadRequest(DocContract):
    """Parameters for the PrimaryAgent's on-demand `read_case_document` tool."""

    document_id: str = Field(min_length=4, max_length=100)
    query: str | None = Field(default=None, max_length=300)
    page_start: int | None = Field(default=None, ge=1, le=200)
    page_end: int | None = Field(default=None, ge=1, le=200)
    inspect_visual: bool = False
