"""Reconcile structured DocumentAnalysis against CaseMemory without silently mutating confirmed facts."""

from __future__ import annotations

import re
from typing import Any

from app.documents.contracts import DocumentAnalysis
from app.schemas.models import CaseFact, CaseMemory, FactStatus, Provenance

PROPOSABLE_FIELD_KEYS = frozenset(
    {
        "amount",
        "document_date",
        "order_id",
        "invoice_number",
        "utr_reference",
        "fir_number",
        "gstin",
        "seller",
        "merchant",
        "vendor",
        "landlord",
        "lessor",
        "employer",
        "company",
        "police_station",
        "deadline",
    }
)


def _normalize_amount(raw: str) -> str | None:
    cleaned = re.sub(r"[^\d.]", "", raw or "")
    if not cleaned:
        return None
    try:
        val = float(cleaned)
        return str(int(val)) if val.is_integer() else f"{val:.2f}"
    except ValueError:
        return None


def _normalize_id(raw: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (raw or "").casefold())


def reconcile_document_with_memory(
    memory: CaseMemory,
    *,
    attachment_id: str,
    filename: str,
    mime_type: str,
    extraction_status: str,
    analysis: DocumentAnalysis,
) -> dict[str, Any]:
    """Update `memory.evidence`, flag contradictions against `memory.facts`, and build staged fact proposals."""
    analysis_status = (
        "unreadable"
        if analysis.quality_status == "unreadable"
        else "needs_review"
        if analysis.quality_status in {"blurry_or_cropped", "partially_legible"}
        else "analyzed"
    )

    evidence_record: dict[str, Any] = {
        "document_id": attachment_id,
        "document_name": filename,
        "mime_type": mime_type,
        "extraction_status": extraction_status,
        # Preserve legal evidentiary semantics: an uploaded file is not independent proof.
        "status": "private_document_unassessed",
        "analysis_status": analysis_status,
        "document_type": analysis.document_type,
        "title": analysis.title,
        "summary": analysis.summary,
        "quality_status": analysis.quality_status,
        "quality_notes": list(analysis.quality_notes),
        "checklist_tags": list(analysis.checklist_tags),
        "extracted_fields": [f.model_dump(mode="json") for f in analysis.extracted_fields[:16]],
        "visual_cues": [c.model_dump(mode="json") for c in analysis.visual_cues[:8]],
        "privacy_flags": [p.model_dump(mode="json") for p in analysis.privacy_flags[:8]],
        "missing_information": list(analysis.missing_information[:6]),
        "analysis_source": analysis.analysis_source,
        "provenance": {
            "source_type": "document",
            "source_id": attachment_id,
        },
        "may_support": list(analysis.may_support),
        "does_not_automatically_prove": [
            "The truth of every statement contained in the document"
        ],
        "preservation": "Original retained in private envelope-encrypted case storage",
    }

    replaced = False
    for idx, existing in enumerate(memory.evidence):
        if existing.get("document_id") == attachment_id:
            # Preserve any user correction provenance if re-analyzing after correction.
            if existing.get("correction_source"):
                evidence_record["correction_source"] = existing["correction_source"]
            memory.evidence[idx] = evidence_record
            replaced = True
            break
    if not replaced:
        memory.evidence.append(evidence_record)

    # 1. Detect contradictions between extracted document fields and existing CaseMemory facts.
    contradictions_added: list[dict[str, Any]] = []
    existing_conflict_keys = {
        (c.get("source_document_id"), c.get("field_key"))
        for c in memory.contradictions
        if isinstance(c, dict)
    }

    for field in analysis.extracted_fields:
        if field.confidence == "low":
            continue
        if field.key == "amount" and "amount" in memory.facts:
            mem_norm = _normalize_amount(memory.facts["amount"].value)
            doc_norm = _normalize_amount(field.value)
            if mem_norm and doc_norm and mem_norm != doc_norm:
                sig = (attachment_id, "amount")
                if sig not in existing_conflict_keys:
                    conflict = {
                        "description": (
                            f"Case notes list amount as {memory.facts['amount'].value}, "
                            f"while '{filename}' (page {field.page or 1}) shows {field.value}."
                        ),
                        "field_key": "amount",
                        "memory_value": memory.facts["amount"].value,
                        "document_value": field.value,
                        "source_document_id": attachment_id,
                        "resolved": False,
                    }
                    memory.contradictions.append(conflict)
                    contradictions_added.append(conflict)
                    existing_conflict_keys.add(sig)
        elif field.key in {"order_id", "invoice_number", "utr_reference"} and field.key in memory.facts:
            mem_id = _normalize_id(memory.facts[field.key].value)
            doc_id = _normalize_id(field.value)
            if mem_id and doc_id and mem_id != doc_id:
                sig = (attachment_id, field.key)
                if sig not in existing_conflict_keys:
                    conflict = {
                        "description": (
                            f"Case notes list {field.label} as {memory.facts[field.key].value}, "
                            f"while '{filename}' (page {field.page or 1}) shows {field.value}."
                        ),
                        "field_key": field.key,
                        "memory_value": memory.facts[field.key].value,
                        "document_value": field.value,
                        "source_document_id": attachment_id,
                        "resolved": False,
                    }
                    memory.contradictions.append(conflict)
                    contradictions_added.append(conflict)
                    existing_conflict_keys.add(sig)

    # 2. Build non-mutating staged fact proposals for novel high/medium-confidence fields.
    proposed_facts: dict[str, dict[str, Any]] = {}
    for field in analysis.extracted_fields:
        if field.confidence not in {"high", "medium"}:
            continue
        if field.key not in PROPOSABLE_FIELD_KEYS:
            continue
        if field.key in memory.facts or field.key in proposed_facts:
            continue
        fact = CaseFact(
            key=field.key,
            value=field.value,
            status=FactStatus.DOCUMENT,
            provenance=[
                Provenance(
                    source_type="document",
                    source_id=attachment_id,
                    page=field.page or 1,
                    span=field.verbatim_quote,
                )
            ],
        )
        proposed_facts[field.key] = fact.model_dump(mode="json")

    return {
        "evidence_record": evidence_record,
        "contradictions_added": contradictions_added,
        "proposed_facts": proposed_facts,
    }
