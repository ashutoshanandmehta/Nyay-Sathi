"""Structure-aware chunking and cross-lingual hybrid retrieval over private case documents."""

from __future__ import annotations

import hashlib
import json
import math
import re
from typing import Any

from rank_bm25 import BM25Okapi

TOKEN_RE = re.compile(r"[\w\u0900-\u097f]+")

# Bridges Hindi/Hinglish user questions with English Indian legal/commercial documents (and vice versa).
CROSS_LINGUAL_EXPANSIONS: tuple[tuple[set[str], set[str]], ...] = (
    (
        {"paisa", "paise", "rupaye", "rupay", "kat", "kata", "kate", "bhugtan", "पैसे", "रुपये", "कटे", "भुगतान"},
        {"amount", "total", "debited", "paid", "payment", "inr", "rs", "upi", "utr", "refund", "transaction"},
    ),
    (
        {"bill", "rasid", "rasheed", "parchi", "बिल", "रसीद"},
        {"invoice", "receipt", "order", "gstin", "subtotal", "tax", "seller"},
    ),
    (
        {"kab", "tarikh", "tareekh", "din", "samay", "तारीख", "कब", "दिनांक"},
        {"date", "dated", "delivered", "timestamp", "time", "deadline", "due"},
    ),
    (
        {"kiraya", "makan", "malik", "zamanat", "किराया", "मकान", "मालिक", "जमानत"},
        {"rent", "lease", "landlord", "tenant", "lessor", "lessee", "deposit", "security", "notice", "premises"},
    ),
    (
        {"tankhwah", "vetan", "naukri", "kaam", "वेतन", "तनख्वाह", "नौकरी"},
        {"salary", "wages", "payslip", "ctc", "employer", "employee", "termination", "relieving", "fnf"},
    ),
    (
        {"khata", "bank", "upi", "खाता", "बैंक"},
        {"bank", "account", "upi", "utr", "neft", "imps", "ifsc", "debited", "credited", "statement"},
    ),
    (
        {"bheja", "chat", "baat", "jawab", "likha", "मैसेज", "जवाब", "बातचीत"},
        {"whatsapp", "message", "reply", "email", "correspondence", "chat", "sent", "received", "support"},
    ),
    (
        {"thana", "police", "shikayat", "थाना", "पुलिस", "शिकायत"},
        {"fir", "police", "station", "complaint", "sho", "bns", "bnss", "ipc", "gd", "report"},
    ),
    (
        {"kharab", "tuta", "toota", "galat", "खराब", "टूटा", "गलत"},
        {"defective", "damaged", "broken", "faulty", "wrong", "replacement", "warranty", "refund"},
    ),
    (
        {"notice", "shart", "shartein", "समझौता", "शर्तें", "नोटिस"},
        {"notice", "clause", "terms", "conditions", "agreement", "contract", "period", "days", "termination"},
    ),
)


def tokenize_terms(text: str) -> list[str]:
    return [tok for tok in TOKEN_RE.findall((text or "").casefold()) if len(tok) > 1]


def expand_cross_lingual_terms(tokens: list[str]) -> list[str]:
    expanded = list(tokens)
    token_set = set(tokens)
    for group_a, group_b in CROSS_LINGUAL_EXPANSIONS:
        if token_set & group_a:
            expanded.extend(group_b - token_set)
        elif token_set & group_b:
            expanded.extend(group_a - token_set)
    return expanded


def _parse_metadata(document: dict[str, Any]) -> dict[str, Any]:
    metadata = document.get("metadata")
    if isinstance(metadata, dict) and metadata:
        return metadata
    raw = document.get("metadata_json")
    if isinstance(raw, str) and raw.strip():
        try:
            return json.loads(raw)
        except Exception:
            return {}
    return {}


def _parse_analysis(document: dict[str, Any]) -> dict[str, Any] | None:
    analysis = document.get("analysis")
    if isinstance(analysis, dict) and analysis:
        return analysis
    raw = document.get("analysis_json")
    if isinstance(raw, str) and raw.strip():
        try:
            return json.loads(raw)
        except Exception:
            return None
    meta = _parse_metadata(document)
    if isinstance(meta.get("analysis"), dict):
        return meta["analysis"]
    return None


def chunk_document(
    document: dict[str, Any],
    *,
    target_chars: int = 1100,
    max_chars: int = 1400,
    overlap_chars: int = 180,
) -> list[dict[str, Any]]:
    """Split a document into structure-aware chunks (respecting pages, headings, tables, paragraphs)."""
    text = document.get("extracted_text", "") or ""
    if not text.strip():
        return []

    metadata = _parse_metadata(document)
    analysis = _parse_analysis(document) or {}
    doc_type = analysis.get("document_type") or "other"
    pages = metadata.get("pages") or [{"page": 1, "start": 0, "end": len(text), "method": "text"}]

    chunks: list[dict[str, Any]] = []
    for page in pages:
        p_num = int(page.get("page", 1))
        p_start = max(0, int(page.get("start", 0)))
        p_end = min(len(text), int(page.get("end", len(text))))
        if p_end <= p_start:
            continue
        page_text = text[p_start:p_end]
        if not page_text.strip():
            continue

        # Split page into natural blocks (double newline or heading boundary) with exact offsets.
        blocks: list[tuple[int, int, str, str | None]] = []
        current_heading: str | None = None
        cursor = 0
        for match in re.finditer(r"(?:\n\s*\n+|$)", page_text):
            blk_end = match.start()
            raw_blk = page_text[cursor:blk_end]
            if raw_blk.strip():
                first_line = raw_blk.strip().splitlines()[0].strip()
                if first_line.startswith("#") or (
                    len(first_line) <= 72 and first_line.isupper() and len(first_line.split()) <= 8
                ):
                    current_heading = first_line.lstrip("# ").strip()[:100]
                blocks.append((p_start + cursor, p_start + blk_end, raw_blk, current_heading))
            cursor = match.end()

        if not blocks:
            blocks = [(p_start, p_end, page_text, None)]

        # Pack natural blocks into bounded chunks; slice oversized single blocks with overlap.
        buf_start: int | None = None
        buf_end: int = p_start
        buf_heading: str | None = None

        def flush_chunk(s: int, e: int, heading: str | None) -> None:
            excerpt = text[s:e].strip()
            if not excerpt:
                return
            cid = hashlib.sha256(f"{document['id']}:{p_num}:{s}:{excerpt}".encode()).hexdigest()[:24]
            chunks.append(
                {
                    "id": document["id"],
                    "filename": document["filename"],
                    "chunk_id": cid,
                    "page": p_num,
                    "section_title": heading,
                    "document_type": doc_type,
                    "extraction_method": page.get("method", "unknown"),
                    "locator_note": page.get("locator_note"),
                    "start": s,
                    "end": e,
                    "span": {"start": s, "end": e},
                    "text": excerpt,
                    "status": document.get("extraction_status"),
                    "trust": "documentary statement, not independent proof",
                }
            )

        for b_start, b_end, _, heading in blocks:
            b_len = b_end - b_start
            if b_len > max_chars:
                if buf_start is not None:
                    flush_chunk(buf_start, buf_end, buf_heading)
                    buf_start = None
                step = max(200, target_chars - overlap_chars)
                for sub_start in range(b_start, b_end, step):
                    sub_end = min(sub_start + max_chars, b_end)
                    flush_chunk(sub_start, sub_end, heading)
                    if sub_end >= b_end:
                        break
                continue

            if buf_start is None:
                buf_start, buf_end, buf_heading = b_start, b_end, heading
            elif (b_end - buf_start) <= max_chars:
                buf_end = b_end
                if not buf_heading and heading:
                    buf_heading = heading
            else:
                flush_chunk(buf_start, buf_end, buf_heading)
                buf_start, buf_end, buf_heading = b_start, b_end, heading

        if buf_start is not None:
            flush_chunk(buf_start, buf_end, buf_heading)

    return chunks


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    if not a or not b or len(a) != len(b):
        return 0.0
    dot = sum(x * y for x, y in zip(a, b, strict=False))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0.0 or nb == 0.0:
        return 0.0
    return dot / (na * nb)


class CrossLingualDocumentSearch:
    """BM25 + cross-lingual expansion + optional dense vector RRF search over case attachments."""

    def search(
        self,
        query: str,
        documents: list[dict[str, Any]],
        *,
        limit: int = 8,
        query_embedding: list[float] | None = None,
    ) -> list[dict[str, Any]]:
        if not documents:
            return []

        all_chunks: list[dict[str, Any]] = []
        for doc in documents:
            stored_chunks = doc.get("chunks")
            if isinstance(stored_chunks, list) and stored_chunks:
                all_chunks.extend(stored_chunks)
            else:
                all_chunks.extend(chunk_document(doc))

        selected: list[dict[str, Any]] = []
        if all_chunks:
            raw_query_terms = tokenize_terms(query)
            expanded_terms = expand_cross_lingual_terms(raw_query_terms)

            corpus_tokens = [
                tokenize_terms(
                    " ".join(
                        filter(
                            None,
                            [
                                c.get("filename", ""),
                                c.get("document_type", "").replace("_", " "),
                                c.get("section_title") or "",
                                c.get("text", ""),
                            ],
                        )
                    )
                )
                for c in all_chunks
            ]

            bm25_scores = [0.0] * len(all_chunks)
            if expanded_terms and any(corpus_tokens):
                bm25 = BM25Okapi(corpus_tokens)
                bm25_scores = [float(s) for s in bm25.get_scores(expanded_terms)]

            # Add direct exact-term overlap bonus (helps short single-document corpora where IDF can be 0).
            overlap_scores = []
            expanded_set = set(expanded_terms)
            for toks in corpus_tokens:
                tok_set = set(toks)
                overlap_scores.append(float(len(tok_set & expanded_set)))

            # Combine lexical ranks with optional dense similarity via Reciprocal Rank Fusion (RRF).
            lexical_combined = [bm25_scores[i] + 0.35 * overlap_scores[i] for i in range(len(all_chunks))]
            lexical_order = sorted(range(len(all_chunks)), key=lambda i: lexical_combined[i], reverse=True)
            rrf_scores = [0.0] * len(all_chunks)
            for rank, idx in enumerate(lexical_order):
                if lexical_combined[idx] > 0:
                    rrf_scores[idx] += 1.0 / (60.0 + rank + 1)

            if query_embedding:
                dense_pairs = [
                    (i, _cosine_similarity(query_embedding, c["embedding"]))
                    for i, c in enumerate(all_chunks)
                    if isinstance(c.get("embedding"), list) and c["embedding"]
                ]
                if dense_pairs:
                    dense_pairs.sort(key=lambda pair: pair[1], reverse=True)
                    for rank, (idx, sim) in enumerate(dense_pairs):
                        if sim > 0.15:
                            rrf_scores[idx] += 1.0 / (60.0 + rank + 1)

            # Tie-break by original order so first pages of uploaded documents surface cleanly on broad queries.
            ranked_indices = sorted(
                range(len(all_chunks)),
                key=lambda i: (rrf_scores[i], lexical_combined[i], -i),
                reverse=True,
            )
            for idx in ranked_indices[:limit]:
                chunk = {k: v for k, v in all_chunks[idx].items() if k != "embedding"}
                selected.append(chunk)

        # Always keep unreadable/empty attachments visible so the agent knows to ask for a clearer upload.
        for doc in documents:
            if not (doc.get("extracted_text") or "").strip():
                analysis = _parse_analysis(doc) or {}
                selected.append(
                    {
                        "id": doc["id"],
                        "filename": doc["filename"],
                        "document_type": analysis.get("document_type", "other"),
                        "page": 1,
                        "start": 0,
                        "span": {"start": 0, "end": 0},
                        "text": analysis.get("summary", ""),
                        "status": doc.get("extraction_status", "unreadable"),
                        "quality_notes": analysis.get("quality_notes", []),
                        "trust": "documentary statement, not independent proof",
                    }
                )
        return selected

    def read_pages(
        self,
        document: dict[str, Any],
        *,
        page_start: int | None = None,
        page_end: int | None = None,
        query: str | None = None,
        max_chars: int = 6000,
    ) -> dict[str, Any]:
        """Read specific pages or query-matched passages from a single authorized case document."""
        text = document.get("extracted_text", "") or ""
        metadata = _parse_metadata(document)
        analysis = _parse_analysis(document) or {}
        pages = metadata.get("pages") or [{"page": 1, "start": 0, "end": len(text), "method": "text"}]

        if query and page_start is None and page_end is None:
            matched = self.search(query, [document], limit=4)
            return {
                "document_id": document["id"],
                "filename": document["filename"],
                "document_type": analysis.get("document_type", "other"),
                "page_count": len(pages),
                "extraction_status": document.get("extraction_status"),
                "excerpts": matched,
                "trust": "documentary statement, not independent proof",
            }

        start_p = max(1, page_start or 1)
        end_p = min(len(pages), page_end or start_p + 1)
        collected: list[dict[str, Any]] = []
        used = 0
        for p in pages:
            p_num = int(p.get("page", 1))
            if start_p <= p_num <= end_p:
                s = max(0, int(p.get("start", 0)))
                e = min(len(text), int(p.get("end", len(text))))
                excerpt = text[s:e].strip()
                remaining = max(0, max_chars - used)
                if remaining <= 0:
                    break
                excerpt = excerpt[:remaining]
                used += len(excerpt)
                collected.append(
                    {
                        "id": document["id"],
                        "filename": document["filename"],
                        "page": p_num,
                        "start": s,
                        "span": {"start": s, "end": s + len(excerpt)},
                        "extraction_method": p.get("method", "unknown"),
                        "text": excerpt,
                        "trust": "documentary statement, not independent proof",
                    }
                )
        return {
            "document_id": document["id"],
            "filename": document["filename"],
            "document_type": analysis.get("document_type", "other"),
            "page_count": len(pages),
            "extraction_status": document.get("extraction_status"),
            "pages_returned": [c["page"] for c in collected],
            "excerpts": collected,
            "trust": "documentary statement, not independent proof",
        }


def summarize_documents_for_context(documents: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Build compact structured summaries for all consented case documents for agent awareness."""
    summaries: list[dict[str, Any]] = []
    for doc in documents:
        metadata = _parse_metadata(doc)
        analysis = _parse_analysis(doc)
        pages = metadata.get("pages") or []
        entry: dict[str, Any] = {
            "document_id": doc["id"],
            "filename": doc["filename"],
            "mime_type": doc.get("mime_type"),
            "extraction_status": doc.get("extraction_status"),
            "page_count": len(pages) or 1,
            "embedded_instructions_untrusted": bool(metadata.get("embedded_instructions_untrusted")),
            "trust": "documentary statement, not independent proof",
        }
        if analysis:
            entry.update(
                {
                    "document_type": analysis.get("document_type", "other"),
                    "summary": analysis.get("summary", ""),
                    "quality_status": analysis.get("quality_status", "legible"),
                    "quality_notes": analysis.get("quality_notes", [])[:4],
                    "extracted_fields": [
                        {
                            "key": f.get("key"),
                            "label": f.get("label"),
                            "value": f.get("value"),
                            "page": f.get("page"),
                            "confidence": f.get("confidence"),
                        }
                        for f in (analysis.get("extracted_fields") or [])[:12]
                    ],
                    "visual_cues": analysis.get("visual_cues", [])[:6],
                    "privacy_flags": [
                        {
                            "kind": pf.get("kind"),
                            "masked_sample": pf.get("masked_sample"),
                            "advice": pf.get("advice"),
                        }
                        for pf in (analysis.get("privacy_flags") or [])[:6]
                    ],
                    "checklist_tags": analysis.get("checklist_tags", [])[:6],
                    "missing_information": analysis.get("missing_information", [])[:4],
                }
            )
        summaries.append(entry)
    return summaries
