"""Prepared Lawyer & Legal-Aid Escalation Bundle without hidden model reasoning."""

from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import Any

from app.agent.blocks import LIBERTY_RE
from app.answers.evidence import strip_citation_markers
from app.schemas.models import CaseMemory, FactStatus

# Case notes are written as "User reports that ..."; a lawyer reads about "the client".
REPORT_PREFIX_RE = re.compile(
    r"^\s*(?:the\s+)?user\s+(?:reports|reported|says|said|states|stated|mentions|mentioned)"
    r"(?:\s+that)?\s+",
    re.I,
)
USER_RE = re.compile(r"\b(?:the\s+)?user(?='s\b|\b)", re.I)


def formal_text(text: str) -> str:
    """Third-person wording for a lawyer: no "User reports", "the client" for the user."""
    text = strip_citation_markers(str(text or "")).strip()
    text = REPORT_PREFIX_RE.sub("", text)
    text = USER_RE.sub("the client", text)
    text = re.sub(r"\.{2,}$", ".", text)
    return text[:1].upper() + text[1:] if text else text


def _unique(items) -> list[str]:
    seen: dict[str, None] = {}
    for item in items:
        text = formal_text(item)
        if text and text.casefold() not in {k.casefold() for k in seen}:
            seen[text] = None
    return list(seen)


def _date(value: Any) -> str:
    match = re.match(r"\d{4}-\d{2}-\d{2}", str(value or ""))
    return match.group(0) if match else "Date not stated"


def build_escalation_bundle(
    *,
    conversation: dict[str, Any],
    memory: CaseMemory,
    summary: str,
    messages: list[dict[str, Any]],
    attachments: list[dict[str, Any]],
    drafts: list[dict[str, Any]],
    safety_messages: list[dict[str, Any]],
    user_actions: list[dict[str, Any]],
    submission_steps: list[dict[str, Any]],
) -> dict[str, Any]:
    """Assemble an auditable handoff package for a licensed advocate or legal-aid clinic.

    Strictly excludes raw prompts, hidden chain-of-thought, and encrypted reasoning tokens.
    """
    # Each reason names what actually happened in this case, not a catch-all category.
    reasons: list[str] = []
    case_text = " ".join(
        [*(f.value for f in memory.facts.values()), *(str(e.get("description", "")) for e in memory.events)]
        + [e.description for e in memory.journey.events]
    )
    # The domain label can be wrong ("other_legal" for an arrest); the facts decide.
    if memory.domain == "criminal" or LIBERTY_RE.search(case_text):
        reasons.append(
            "Criminal matter: personal liberty may be at stake (arrest, custody or bail)."
        )
    if safety_messages:
        reasons.append("Safety guidance was shown during this conversation.")
    for item in memory.urgent_matters[:3]:
        if item.get("reason"):
            reasons.append(f"Urgent: {item['reason']}")
    if memory.contradictions:
        reasons.append("Material factual contradictions require human verification against originals.")
    if len(memory.unknowns) + len(memory.questions_for_legal_review) >= 2:
        reasons.append("Multiple unresolved factual or legal applicability questions remain open.")

    assistant_msgs = [
        m for m in messages if m.get("role") == "assistant" and m.get("status") == "complete"
    ]
    partial_turns = [
        m for m in assistant_msgs if (m.get("metadata") or {}).get("publication_status") == "partial"
    ]
    if partial_turns:
        reasons.append(
            "At least one legal question had partial source verification and benefits from counsel review."
        )

    consistent_facts: list[dict[str, Any]] = []
    uncertain_facts: list[dict[str, Any]] = []
    for key, item in memory.facts.items():
        status_val = item.status.value if isinstance(item.status, FactStatus) else str(item.status)
        entry = {
            "key": key,
            "value": item.value,
            "status": status_val,
            "provenance": [p.model_dump(mode="json") for p in item.provenance],
            "previous_values": item.previous_values,
        }
        if status_val in {"unknown", "assistant_inference"} or item.previous_values:
            uncertain_facts.append(entry)
        else:
            consistent_facts.append(entry)

    chronology: list[dict[str, Any]] = []
    for ev in memory.journey.events:
        chronology.append(
            {
                "timestamp": ev.occurred_at or ev.recorded_at,
                "kind": ev.event_type.value,
                "actor": ev.recipient or "user_reported",
                "channel": ev.channel,
                "summary": ev.description,
                "status": ev.evidence_status,
                "grounding": "reported_by_user",
            }
        )
    for raw_ev in memory.events:
        chronology.append(
            {
                "timestamp": raw_ev.get("date") or "",
                "kind": "reported_event",
                "actor": "user_reported",
                "channel": None,
                "summary": raw_ev.get("description", ""),
                "status": "user_reported",
                "grounding": "reported_by_user",
            }
        )
    for act in user_actions:
        chronology.append(
            {
                "timestamp": act.get("occurred_at") or act.get("updated_at"),
                "kind": "user_tracked_action",
                "actor": "user",
                "channel": None,
                "summary": f"{act['title']} ({act['status']})"
                + (f" — {act['notes']}" if act.get("notes") else ""),
                "status": act["status"],
                "grounding": "reported_by_user",
            }
        )
    # The same event can arrive from the journey and from case notes: keep one, dated if possible.
    merged: dict[str, dict[str, Any]] = {}
    for item in chronology:
        item["summary"] = formal_text(item["summary"])
        item["date"] = _date(item.get("timestamp"))
        key = re.sub(r"\W+", " ", item["summary"]).strip().casefold()
        if key and (key not in merged or merged[key]["date"] == "Date not stated"):
            merged[key] = item
    chronology = sorted(merged.values(), key=lambda item: str(item.get("timestamp") or ""))

    evidence_index = []
    for a in attachments:
        analysis = a.get("analysis") if isinstance(a.get("analysis"), dict) else None
        entry = {
            "attachment_id": a["id"],
            "filename": a["filename"],
            "mime_type": a["mime_type"],
            "size_bytes": a["size"],
            "extraction_status": a["extraction_status"],
            "consent_status": a.get("consent_status", "consented"),
            "uploaded_at": a["created_at"],
        }
        if analysis:
            entry["document_type"] = analysis.get("document_type", "other")
            entry["summary"] = analysis.get("summary", "")
            entry["quality_status"] = analysis.get("quality_status", "legible")
            entry["checklist_tags"] = analysis.get("checklist_tags", [])
            entry["extracted_fields"] = [
                {"label": f.get("label"), "value": f.get("value"), "page": f.get("page")}
                for f in (analysis.get("extracted_fields") or [])[:8]
            ]
        evidence_index.append(entry)

    # Three different kinds of open point, kept apart so a lawyer reads each for what it is.
    # The assistant's own clarifying questions to the user are not included: they are
    # addressed to the user ("If you can share the FIR...") and their gaps appear as facts.
    recent = [msg.get("metadata") or {} for msg in assistant_msgs[-3:]]
    questions_for_counsel = _unique(
        [
            *memory.questions_for_legal_review,
            *memory.legal_issues_for_review,
            *(issue for meta in recent for issue in meta.get("legal_issues") or []),
        ]
    )
    facts_to_establish = _unique(
        [
            *memory.unknowns,
            *(issue for meta in recent for issue in meta.get("factual_issues") or []),
        ]
    )
    not_confirmed = _unique(
        blk.get("content")
        for meta in recent
        for blk in meta.get("resolution_blocks") or []
        if blk.get("block_type") == "limitation"
    )

    published_sources: dict[str, dict[str, Any]] = {}
    structured_findings: list[dict[str, Any]] = []
    for msg in assistant_msgs[-5:]:
        meta = msg.get("metadata") or {}
        for src in meta.get("sources") or []:
            pid = src.get("passage_id") or src.get("source_id")
            if pid and pid not in published_sources:
                published_sources[pid] = {
                    "source_id": src.get("source_id"),
                    "passage_id": src.get("passage_id"),
                    "title": src.get("title"),
                    "locator": src.get("locator"),
                    "canonical_url": src.get("canonical_url"),
                    "verification_status": src.get("verification_status"),
                    "effective_date": src.get("effective_date"),
                    "limitations": src.get("limitations"),
                }
        for blk in meta.get("resolution_blocks") or []:
            if blk.get("block_type") in {"direct_answer", "recommended_route", "alternatives"}:
                structured_findings.append(
                    {
                        "message_id": msg["id"],
                        "block_type": blk["block_type"],
                        "title": blk["title"],
                        "content": blk["content"],
                        "grounding": blk["grounding"],
                        "source_ids": blk.get("source_ids", []),
                    }
                )

    prepared_drafts = [
        {
            "draft_id": d["id"],
            "title": d["title"],
            "version": d["version"],
            "status": d["status"],
            "case_version": d["case_version"],
            "content": d["content"],
            "updated_at": d["updated_at"],
        }
        for d in drafts
    ]

    return {
        "bundle_version": "escalation-bundle-v2",
        "generated_at": datetime.now(UTC).isoformat(),
        "conversation_id": conversation["id"],
        "case_title": conversation["title"],
        "language": conversation["language"],
        "domain": memory.domain,
        "case_version": memory.version,
        "escalation_recommended": bool(reasons),
        "escalation_reasons": reasons
        or ["Requested by the client for legal review."],
        # The stored summary is written for the model ("Domain: ..."); the formal brief
        # (app/escalation/brief.py) writes the one a lawyer reads.
        "executive_summary": "",
        "chronology": chronology,
        "facts_partition": {
            "reported_and_consistent": consistent_facts,
            "uncertain_or_disputed": uncertain_facts,
            "contradictions": list(memory.contradictions),
        },
        "stated_facts": [
            f"{f['key'].replace('_', ' ').capitalize()}: {formal_text(f['value'])}"
            + (" (unconfirmed)" if f in uncertain_facts else "")
            for f in consistent_facts + uncertain_facts
        ],
        "writing": "plain",
        "evidence_index": evidence_index,
        "questions_for_counsel": questions_for_counsel[:10],
        "facts_to_establish": facts_to_establish[:10],
        "not_confirmed": not_confirmed[:6],
        "generated_drafts": prepared_drafts,
        "source_backed_analysis": {
            "findings": structured_findings[-8:],
            "verified_sources": list(published_sources.values()),
            "contains_hidden_model_reasoning": False,
        },
        "submission_trail": submission_steps,
        "autonomy_notice": (
            "Nyay Saathi prepares analysis and drafts only. No filing, signature, payment, "
            "or legal representation has been performed on the client's behalf."
        ),
    }
