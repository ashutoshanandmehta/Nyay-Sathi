"""Nyay Sathi — Local Free-Tier Legal RAG Ingestion Pipeline (Section 12).

11-Step Local Pipeline (runs strictly locally; NEVER inside Edge Functions):
  1. Download official documents (India Code PDFs, NCRB PDFs, RBI HTML) into
     `data/legal_rag/originals/` (gitignored).
  2. Record official source metadata, HTTP status, and SHA-256 hashes.
  3. Extract text locally using PyMuPDF (fitz) / stdlib HTMLParser with
     garbled-OCR detection (rejecting non-Unicode KrutiDev gibberish).
  4. Split statutes by Section/Rule/Clause and notifications by logical block.
  5. Preserve provisos, explanations, illustrations, exceptions, and definitions.
  6. Deduplicate globally by normalized text hash while preserving clean
     existing consumer/NALSA passages.
  7. Assign verified domain, subdomain, jurisdiction, effective dates, and honest
     review_status (never claiming human review without verified reviewer).
  8. Optionally generate batched embeddings (`--embed-mode openai --approve-cost`)
     skipping unchanged `content_hash` records via local cache.
  9. Validate every record against schema constraints & <100 MB storage budget.
 10. Optionally upsert incrementally into Supabase (`--upsert-supabase --approve-migration`).
 11. Emit `ingestion_report.json` and `failed_ingestion_report.json`.
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import os
import re
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

import fitz  # PyMuPDF
import httpx

ROOT = Path(__file__).resolve().parents[2]
RAG_DIR = ROOT / "data" / "legal_rag"
ORIGINALS_DIR = RAG_DIR / "originals"
SOURCE_REGISTER_PATH = RAG_DIR / "source_register.json"
CORPUS_OUT_PATH = RAG_DIR / "corpus_records.jsonl"
INGESTION_REPORT_PATH = RAG_DIR / "ingestion_report.json"
FAILED_REPORT_PATH = RAG_DIR / "failed_ingestion_report.json"
EMBED_CACHE_PATH = RAG_DIR / "embeddings_cache.jsonl"

VERIFIED_AT = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
OPENAI_EMBED_PRICE_PER_1M = 0.02  # text-embedding-3-small ($0.02 / 1M tokens)
MAX_STORAGE_BUDGET_MB = 100.0
SAFE_STOP_STORAGE_MB = 90.0

VALID_DOMAINS = {
    "land_property", "police_criminal", "family_vulnerable", "labour_wages",
    "government_welfare", "banking_cyber_fraud", "consumer_protection",
    "civil_contracts", "tenancy_rera", "rti_governance",
    "electricity_utilities", "motor_accident", "legal_aid_adr",
    "constitutional_rights",
}

GARBLED_HINDI_RE = re.compile(r"(परर|अजध|जियम|संिभव|दक |िब तक|उपिोक्ता|िायालय|अधिननयम|प्रानिकरण)")


class _HTMLTextExtractor(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self._skip = False
        self._chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag in ("script", "style", "nav", "header", "footer", "noscript"):
            self._skip = True
        elif tag in ("p", "div", "tr", "li", "br", "h1", "h2", "h3", "h4"):
            self._chunks.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style", "nav", "header", "footer", "noscript"):
            self._skip = False

    def handle_data(self, data: str) -> None:
        if not self._skip:
            self._chunks.append(data)

    def get_text(self) -> str:
        raw = html.unescape("".join(self._chunks))
        raw = re.sub(r"[ \t]+", " ", raw)
        raw = re.sub(r"\n{3,}", "\n\n", raw)
        return raw.strip()


def norm_hash(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", (text or "").strip().lower())
    return hashlib.sha256(cleaned.encode("utf-8")).hexdigest()


def is_garbled_text(text: str) -> bool:
    if not text or len(text.strip()) < 40:
        return True
    if GARBLED_HINDI_RE.search(text):
        return True
    # Reject pages that are mostly replacement chars or control noise
    bad_chars = sum(1 for c in text if c == "\ufffd" or (ord(c) < 32 and c not in "\n\t\r"))
    if bad_chars / max(1, len(text)) > 0.03:
        return True
    alnum = sum(1 for c in text if c.isalnum() or "\u0900" <= c <= "\u097f")
    if alnum / max(1, len(text)) < 0.35:
        return True
    return False


def download_source(src: dict, force: bool = False) -> dict:
    """Step 1 & 2: Download official PDF/HTML locally and compute SHA-256."""
    sid = src["source_id"]
    fmt = src.get("fetch_format", "pdf")
    ext = "pdf" if fmt == "pdf" else "html"
    ORIGINALS_DIR.mkdir(parents=True, exist_ok=True)
    local_path = ORIGINALS_DIR / f"{sid}.{ext}"

    if local_path.exists() and local_path.stat().st_size > 1000 and not force:
        data = local_path.read_bytes()
        return {
            "source_id": sid,
            "ok": True,
            "cached": True,
            "path": str(local_path),
            "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest(),
            "http_status": 200,
        }

    url = src["official_url"]
    try:
        with httpx.Client(
            timeout=30.0,
            follow_redirects=True,
            headers={"User-Agent": "NyaySathiLegalIngest/2.0 (Educational/Public-Interest Legal RAG)"},
        ) as client:
            resp = client.get(url)
            if resp.status_code != 200:
                return {
                    "source_id": sid,
                    "ok": False,
                    "url": url,
                    "http_status": resp.status_code,
                    "error": f"HTTP {resp.status_code}",
                }
            data = resp.content
            if fmt == "pdf" and not data[:5].startswith(b"%PDF-"):
                return {
                    "source_id": sid,
                    "ok": False,
                    "url": url,
                    "http_status": resp.status_code,
                    "error": f"Expected PDF header, got {data[:30]!r}",
                }
            local_path.write_bytes(data)
            return {
                "source_id": sid,
                "ok": True,
                "cached": False,
                "path": str(local_path),
                "bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
                "http_status": 200,
            }
    except Exception as exc:
        return {
            "source_id": sid,
            "ok": False,
            "url": url,
            "http_status": None,
            "error": str(exc),
        }


def extract_pdf_text(pdf_path: Path, max_pages: int = 450) -> tuple[str, int, int]:
    """Step 3: Local text extraction using PyMuPDF (fitz)."""
    doc = fitz.open(str(pdf_path))
    total_pages = len(doc)
    pages_text: list[str] = []
    non_empty_pages = 0
    for idx in range(min(total_pages, max_pages)):
        txt = doc[idx].get_text("text") or ""
        # Strip NCRB / IndiaCode watermark & page-number headers
        txt = re.sub(r"(?m)^\s*P\s*a\s*g\s*e\s*\|\s*\d+\s*$", "", txt)
        txt = re.sub(r"(?m)^\s*IndiaCode\s*$", "", txt)
        txt = re.sub(r"[ \t]+\n", "\n", txt)
        if len(txt.strip()) >= 80:
            non_empty_pages += 1
            pages_text.append(txt)
    doc.close()
    return "\n".join(pages_text), total_pages, non_empty_pages


def extract_exceptions_and_provisos(text: str) -> list[str]:
    """Step 5: Identify provisos, explanations, and exceptions inside section text."""
    found: list[str] = []
    for pat in (
        r"(Provided\s+that[^.\n]{20,260}\.)",
        r"(Explanation(?:\s+\d+)?\.?[\u2014\-: ]+[^.\n]{20,260}\.)",
        r"(Exception(?:\s+\d+)?\.?[\u2014\-: ]+[^.\n]{20,260}\.)",
    ):
        for m in re.finditer(pat, text, flags=re.IGNORECASE):
            s = re.sub(r"\s+", " ", m.group(1)).strip()
            if s not in found and len(found) < 4:
                found.append(s)
    return found


def make_plain_summary(act_title: str, locator: str, body: str) -> str:
    clean = re.sub(r"\s+", " ", body).strip()
    snippet = clean[:280].rsplit(" ", 1)[0] if len(clean) > 280 else clean
    return f"{act_title} ({locator}): {snippet}"


def split_act_into_sections(text: str, src: dict) -> list[dict]:
    """Step 4 & 5: Split statutory PDF text into clean Section chunks preserving provisos & definitions."""
    # Skip Arrangement of Sections / TOC when body starts with "BE it enacted" or "CHAPTER I" or "1. Short title"
    start_idx = 0
    body_markers = [
        r"\bBE it enacted by Parliament",
        r"\bBE it enacted by the Legislature",
        r"\n1\.\s+Short title",
        r"\n\[1\.\s+Short title",
    ]
    matches = []
    for bm in body_markers:
        for m in re.finditer(bm, text, flags=re.IGNORECASE):
            matches.append(m.start())
    if matches:
        # Use the last "1. Short title" or first "BE it enacted" after TOC
        be_matches = [m.start() for m in re.finditer(r"BE it enacted", text, flags=re.IGNORECASE)]
        if be_matches:
            start_idx = be_matches[0]
        else:
            start_idx = matches[-1]
    body = text[start_idx:]

    # Section header regexes:
    # 1) NCRB heading_above layout (BNS, BNSS, BSA): Heading line followed by "\n173. (1) ..." or "\n197. Every..."
    sid = src["source_id"]
    if sid in ("bns-2023", "bnss-2023", "bsa-2023"):
        sec_re = re.compile(
            r"(?m)^([A-Z][^\n]{3,140}\.)\s*\n\s*(\d{1,3}[A-Z]{0,2})\.\s+",
        )
        raw_hits = list(sec_re.finditer(body))
        hits = [(m.group(2).strip(), m.group(1).strip(" .—:-"), m.start()) for m in raw_hits]
    else:
        # 2) India Code / State Gazette inline heading layout: "\n12. Heading.—" or "\n12. (1) ..."
        sec_re = re.compile(
            r"(?m)^(?:\s*\[?\s*)(\d{1,3}[A-Z]{0,2})\.\s+([A-Z\(][^\n]{2,150})",
        )
        raw_hits = list(sec_re.finditer(body))
        hits = [(m.group(1).strip(), m.group(2).strip(" .—:-"), m.start()) for m in raw_hits]

    priority = set(src["priority_sections"]) if src.get("priority_sections") else None
    # For high-utility Acts where we want broader citizen coverage up to ~5,000 total records,
    # include all clean sections for UP Revenue Code, Transfer of Property, Contract, Registration,
    # Limitation, NI Act, IT Act, RERA, Electricity, Social Security, IR Code, RPwD, BNS, BNSS, BSA.
    if sid in (
        "up-revenue-code-2006", "transfer-of-property-act-1882", "indian-contract-act-1872",
        "registration-act-1908", "limitation-act-1963", "ni-act-1881", "it-act-2000",
        "rera-2016", "electricity-act-2003", "rpwd-act-2016", "bsa-2023",
        "bns-2023", "bnss-2023", "industrial-relations-code-2020", "code-on-social-security-2020",
        "aadhaar-act-2016", "mediation-act-2023", "epf-mp-act-1952", "cicra-2005",
    ):
        priority = None

    records: list[dict] = []
    seen_sec_nums: set[str] = set()

    for i, (sec_num, heading_raw, pos) in enumerate(hits):
        heading = re.sub(r"\s+", " ", heading_raw).split(".—")[0].strip(" .—:-")
        if priority is not None and sec_num not in priority:
            continue
        end = hits[i + 1][2] if i + 1 < len(hits) else min(len(body), pos + 6000)
        chunk = body[pos:end].strip()
        chunk = re.sub(r"[ \t]+", " ", chunk)
        chunk = re.sub(r"\n{3,}", "\n\n", chunk)

        # Skip TOC one-liners / repealed stubs
        if len(chunk) < 110 or is_garbled_text(chunk):
            continue
        if sec_num in seen_sec_nums:
            continue
        seen_sec_nums.add(sec_num)

        # Split overly long sections (>2400 chars) cleanly on sub-section or paragraph boundaries
        sub_chunks: list[str] = []
        if len(chunk) <= 2400:
            sub_chunks.append(chunk)
        else:
            paras = [p.strip() for p in re.split(r"\n\s*\n|(?=\n\(\d+\)\s)", chunk) if p.strip()]
            buf = ""
            for p in paras:
                if len(buf) + len(p) + 2 <= 2100:
                    buf = (buf + "\n" + p).strip()
                else:
                    if len(buf) >= 120:
                        sub_chunks.append(buf)
                    buf = p[:2100]
            if len(buf) >= 120:
                sub_chunks.append(buf)
            sub_chunks = sub_chunks[:4]  # Cap massive schedule/definition sections at 4 focused chunks

        ktype = "definition" if sec_num in ("2", "3") and "definition" in heading.lower() else "statute"
        for part_idx, sc_text in enumerate(sub_chunks):
            part_suffix = f"-p{part_idx + 1}" if len(sub_chunks) > 1 else ""
            locator = f"Section {sec_num}" + (f" (Part {part_idx + 1})" if len(sub_chunks) > 1 else "")
            rid = f"act-{src['source_id']}-s{sec_num.lower()}{part_suffix}"
            title = f"{src['document_title']} — Section {sec_num}: {heading[:100]}"
            exceptions = extract_exceptions_and_provisos(sc_text)
            kw = [
                src["document_title"].lower(),
                f"section {sec_num}".lower(),
                src["jurisdiction"].lower(),
                src["domain"].replace("_", " "),
            ]
            # Extract prominent nouns from heading
            for w in re.findall(r"[a-zA-Z]{4,}", heading.lower()):
                if w not in ("with", "from", "that", "this", "under", "other", "certain", "shall", "power", "court"):
                    kw.append(w)

            records.append({
                "record_id": rid[:160],
                "source_id": src["source_id"],
                "knowledge_type": ktype,
                "domain": src["domain"],
                "subdomain": src["source_id"].replace("-", "_"),
                "jurisdiction": src["jurisdiction"],
                "act_name": src["document_title"],
                "section_locator": locator,
                "title": title,
                "original_text": sc_text,
                "plain_summary": make_plain_summary(src["document_title"], locator, sc_text),
                "keywords": list(dict.fromkeys(kw))[:16],
                "regional_synonyms": [],
                "applicability_conditions": (
                    f"Applies in {src['jurisdiction']}. "
                    + (f"Effective from {src['effective_from']}. " if src.get("effective_from") else "")
                    + (f"Repealed/superseded after {src['effective_until']}; applies to pre-cutoff incidents/pending proceedings only." if src.get("effective_until") else "Verify latest state/central amendments.")
                ),
                "exceptions": exceptions,
                "related_record_ids": [],
                "structured_data": {
                    "section_number": sec_num,
                    "handle_url": src.get("handle_url", src["official_url"]),
                },
                "effective_from": src.get("effective_from"),
                "effective_until": src.get("effective_until"),
                "date_independent": False if (src.get("effective_from") or src.get("effective_until")) else True,
                "is_active": src.get("is_active", True),
                "review_status": "source_verified_unreviewed",
                "last_verified_at": VERIFIED_AT,
                "content_hash": norm_hash(sc_text),
                "corpus_version": "v2.0",
            })

    # Fallback paragraph chunking if an Act PDF has non-standard numbering (e.g., scanned/state layout)
    if len(records) < 3 and len(body) >= 400:
        paras = [p.strip() for p in re.split(r"\n{2,}", body) if len(p.strip()) >= 140 and not is_garbled_text(p)]
        buf = ""
        chunk_idx = 0
        for p in paras:
            if len(buf) + len(p) + 2 <= 1600:
                buf = (buf + "\n\n" + p).strip()
            else:
                if len(buf) >= 150:
                    chunk_idx += 1
                    rid = f"act-{src['source_id']}-c{chunk_idx}"
                    records.append({
                        "record_id": rid[:160],
                        "source_id": src["source_id"],
                        "knowledge_type": "statute",
                        "domain": src["domain"],
                        "subdomain": src["source_id"].replace("-", "_"),
                        "jurisdiction": src["jurisdiction"],
                        "act_name": src["document_title"],
                        "section_locator": f"Passage {chunk_idx}",
                        "title": f"{src['document_title']} — Excerpt {chunk_idx}",
                        "original_text": buf,
                        "plain_summary": make_plain_summary(src["document_title"], f"Excerpt {chunk_idx}", buf),
                        "keywords": [src["document_title"].lower(), src["jurisdiction"].lower(), src["domain"].replace("_", " ")],
                        "regional_synonyms": [],
                        "applicability_conditions": f"Applies in {src['jurisdiction']}. Extracted from official PDF.",
                        "exceptions": extract_exceptions_and_provisos(buf),
                        "related_record_ids": [],
                        "structured_data": {},
                        "effective_from": src.get("effective_from"),
                        "effective_until": src.get("effective_until"),
                        "date_independent": False if src.get("effective_from") else True,
                        "is_active": src.get("is_active", True),
                        "review_status": "source_verified_unreviewed",
                        "last_verified_at": VERIFIED_AT,
                        "content_hash": norm_hash(buf),
                        "corpus_version": "v2.0",
                    })
                buf = p[:1600]
                if chunk_idx >= 35:
                    break

    return records


def split_rbi_html(html_path: Path, src: dict) -> list[dict]:
    """Extract clean operational clauses from official RBI HTML circulars."""
    parser = _HTMLTextExtractor()
    parser.feed(html_path.read_text(errors="ignore"))
    text = parser.get_text()
    # Focus on body after RBI notification header
    m = re.search(r"(Dear Sir|Madam|All Scheduled|RESERVE BANK OF INDIA|Press Release|Guidelines on|Customer Protection)", text)
    if m:
        text = text[m.start():]
    paras = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n{2,}", text)]
    paras = [p for p in paras if len(p) >= 100 and "skip to main content" not in p.lower() and "copyright" not in p.lower()]

    records: list[dict] = []
    buf = ""
    idx = 0
    for p in paras:
        if len(buf) + len(p) + 2 <= 1600:
            buf = (buf + "\n\n" + p).strip()
        else:
            if len(buf) >= 140:
                idx += 1
                records.append({
                    "record_id": f"rbi-{src['source_id']}-c{idx}",
                    "source_id": src["source_id"],
                    "knowledge_type": "notification",
                    "domain": "banking_cyber_fraud",
                    "subdomain": src["source_id"].replace("-", "_"),
                    "jurisdiction": "India",
                    "act_name": src["document_title"],
                    "section_locator": f"Clause/Para Block {idx}",
                    "title": f"{src['document_title'][:95]} — Part {idx}",
                    "original_text": buf,
                    "plain_summary": make_plain_summary(src["document_title"][:80], f"Part {idx}", buf),
                    "keywords": ["rbi", "banking", "circular", src["source_id"].replace("-", " ")],
                    "regional_synonyms": ["आरबीआई नियम", "बैंक शिकायत"],
                    "applicability_conditions": f"RBI regulated entities across India (effective {src.get('effective_from')}).",
                    "exceptions": extract_exceptions_and_provisos(buf),
                    "related_record_ids": [],
                    "structured_data": {},
                    "effective_from": src.get("effective_from"),
                    "effective_until": None,
                    "date_independent": False,
                    "is_active": True,
                    "review_status": "source_verified_unreviewed",
                    "last_verified_at": VERIFIED_AT,
                    "content_hash": norm_hash(buf),
                    "corpus_version": "v2.0",
                })
            buf = p[:1600]
            if idx >= 18:
                break
    if len(buf) >= 140 and idx < 18:
        idx += 1
        records.append({
            "record_id": f"rbi-{src['source_id']}-c{idx}",
            "source_id": src["source_id"],
            "knowledge_type": "notification",
            "domain": "banking_cyber_fraud",
            "subdomain": src["source_id"].replace("-", "_"),
            "jurisdiction": "India",
            "act_name": src["document_title"],
            "section_locator": f"Clause/Para Block {idx}",
            "title": f"{src['document_title'][:95]} — Part {idx}",
            "original_text": buf,
            "plain_summary": make_plain_summary(src["document_title"][:80], f"Part {idx}", buf),
            "keywords": ["rbi", "banking", "circular", src["source_id"].replace("-", " ")],
            "regional_synonyms": ["आरबीआई नियम", "बैंक शिकायत"],
            "applicability_conditions": f"RBI regulated entities across India (effective {src.get('effective_from')}).",
            "exceptions": extract_exceptions_and_provisos(buf),
            "related_record_ids": [],
            "structured_data": {},
            "effective_from": src.get("effective_from"),
            "effective_until": None,
            "date_independent": False,
            "is_active": True,
            "review_status": "source_verified_unreviewed",
            "last_verified_at": VERIFIED_AT,
            "content_hash": norm_hash(buf),
            "corpus_version": "v2.0",
        })
    return records


def load_preserved_repo_records(valid_source_ids: set[str]) -> tuple[list[dict], dict]:
    """Preserve clean valid Consumer Law & NALSA records from existing repository (Section 2)."""
    preserved: list[dict] = []
    stats = {"ingested_kept": 0, "ingested_dropped_garbled_or_short": 0, "consumer_kept": 0, "propositions_kept_relabeled": 0}

    # 1. data/sources/ingested_passages.json (607 total; filter out 86 garbled Hindi OCR & nav boilerplate)
    ing_path = ROOT / "data" / "sources" / "ingested_passages.json"
    if ing_path.exists():
        for p in json.loads(ing_path.read_text()):
            txt = (p.get("text") or "").strip()
            sid = p.get("source_id", "")
            if sid not in valid_source_ids:
                sid = "doca-consumer-unit-ejagriti" if "nch" not in sid else "nch-about"
            if len(txt) < 100 or is_garbled_text(txt) or "skip to main content" in txt.lower() or "भारत सरकार government of india उपभोक्ता मामले" in txt.lower():
                stats["ingested_dropped_garbled_or_short"] += 1
                continue
            dom = "legal_aid_adr" if "nalsa" in sid else "consumer_protection"
            ktype = "judgment" if sid == "sc-experion-sushma-2022" else ("rule" if "rule" in sid or "reg" in sid else "statute")
            preserved.append({
                "record_id": f"pres-{p['passage_id']}"[:160],
                "source_id": sid,
                "knowledge_type": ktype,
                "domain": dom,
                "subdomain": sid.replace("-", "_"),
                "jurisdiction": p.get("jurisdiction") or "India",
                "act_name": p.get("title") or sid,
                "section_locator": p.get("locator") or "Excerpt",
                "title": f"{p.get('title', 'Consumer Law')} — {p.get('locator', '')}"[:180],
                "original_text": txt[:2400],
                "plain_summary": make_plain_summary(p.get("title", "Consumer Law"), p.get("locator", ""), txt[:2400]),
                "keywords": [dom.replace("_", " "), "consumer protection", sid.replace("-", " ")],
                "regional_synonyms": ["उपभोक्ता संरक्षण"] if dom == "consumer_protection" else ["मुफ्त कानूनी सहायता"],
                "applicability_conditions": "Preserved verified passage from existing Nyay Sathi consumer/NALSA repository.",
                "exceptions": extract_exceptions_and_provisos(txt[:2400]),
                "related_record_ids": [],
                "structured_data": {"legacy_passage_id": p["passage_id"]},
                "effective_from": "2020-07-20" if dom == "consumer_protection" else None,
                "effective_until": None,
                "date_independent": dom != "consumer_protection",
                "is_active": True,
                "review_status": "source_verified_unreviewed",
                "last_verified_at": VERIFIED_AT,
                "content_hash": norm_hash(txt[:2400]),
                "corpus_version": "v2.0",
            })
            stats["ingested_kept"] += 1

    # 2. data/sources/consumer_passages.json (14 curated consumer records)
    cp_path = ROOT / "data" / "sources" / "consumer_passages.json"
    if cp_path.exists():
        for p in json.loads(cp_path.read_text()):
            txt = (p.get("text") or "").strip()
            sid = p.get("source_id", "india-code-cpa-2019")
            if sid not in valid_source_ids:
                sid = "india-code-cpa-2019"
            preserved.append({
                "record_id": f"pres-cp-{p['passage_id']}"[:160],
                "source_id": sid,
                "knowledge_type": "proposition",
                "domain": "consumer_protection",
                "subdomain": "consumer_core",
                "jurisdiction": "India",
                "act_name": p.get("title") or "Consumer Protection Act, 2019",
                "section_locator": p.get("locator") or "Core Provision",
                "title": f"{p.get('title', '')} — {p.get('locator', '')}"[:180],
                "original_text": txt,
                "plain_summary": make_plain_summary(p.get("title", ""), p.get("locator", ""), txt),
                "keywords": ["consumer protection", "cpa 2019", "refund", "nch", "e-jagriti"],
                "regional_synonyms": ["उपभोक्ता अधिकार"],
                "applicability_conditions": "Preserved valid consumer protection record.",
                "exceptions": [],
                "related_record_ids": [],
                "structured_data": {"legacy_passage_id": p["passage_id"]},
                "effective_from": "2020-07-20",
                "effective_until": None,
                "date_independent": False,
                "is_active": True,
                "review_status": "source_verified_unreviewed",
                "last_verified_at": VERIFIED_AT,
                "content_hash": norm_hash(txt),
                "corpus_version": "v2.0",
            })
            stats["consumer_kept"] += 1

    # 3. data/knowledge/certified_propositions_v1.json (15 records — HONESTLY relabeled!)
    prop_path = ROOT / "data" / "knowledge" / "certified_propositions_v1.json"
    domain_map = {
        "constitutional_urgent": "constitutional_rights",
        "criminal": "police_criminal",
        "cyber_fraud": "banking_cyber_fraud",
        "consumer": "consumer_protection",
        "employment": "labour_wages",
    }
    if prop_path.exists():
        for p in json.loads(prop_path.read_text()):
            if p["proposition_id"] == "prop-consumer-ecommerce-grievance-r4":
                # Quarantined 2026-12-07: Act PDF was assigned to a Rules
                # paraphrase with unverified escalation advice. Keep history;
                # use the separately ingested original Rules pages instead.
                continue
            dom = domain_map.get(p.get("domain", ""), "constitutional_rights")
            sid = "src-sc-precedents-v2" if "shafin" in p["proposition_id"] or "nandakumar" in p["proposition_id"] or "madras" in p["proposition_id"] else (
                "prevention-of-corruption-act-1988" if "pca-1988" in p["proposition_id"] else (
                    "bnss-2023" if "fir" in p["proposition_id"] or "erss" in p["proposition_id"] else (
                        "src-cybercrime-i4c" if "cyber" in p["proposition_id"] else (
                            "rbi-unauthorised-banking-2017" if "rbi" in p["proposition_id"] else (
                                "code-on-wages-2019" if "wages" in p["proposition_id"] else "india-code-cpa-2019"
                            )
                        )
                    )
                )
            )
            if sid not in valid_source_ids:
                sid = "src-playbooks-v2"
            txt = f"{p.get('proposition_text', '')}\n\nSource Extract: {p.get('exact_passage', '')}".strip()
            preserved.append({
                "record_id": f"pres-prop-{p['proposition_id']}"[:160],
                "source_id": sid,
                "knowledge_type": "proposition",
                "domain": dom,
                "subdomain": "urgent_verified_proposition",
                "jurisdiction": p.get("jurisdiction") or "India",
                "act_name": p.get("source_title") or "",
                "section_locator": p.get("locator") or "",
                "title": f"{p.get('source_title', '')} — {p.get('locator', '')}"[:180],
                "original_text": txt,
                "plain_summary": p.get("proposition_text", "")[:320],
                "keywords": p.get("keywords") or [],
                "regional_synonyms": [],
                "applicability_conditions": "; ".join(p.get("factual_conditions") or []) or "Verify exact dates and jurisdiction.",
                "exceptions": (p.get("exceptions") or []) + ["Downgraded from legacy 'editor_approved' label during v2 audit — pending qualified Indian advocate review."],
                "related_record_ids": [],
                "structured_data": {
                    "legacy_proposition_id": p["proposition_id"],
                    "prior_unverified_claim": p.get("human_review_status"),
                    "judicial_treatment_status": p.get("judicial_treatment_status"),
                },
                "effective_from": None,
                "effective_until": None,
                "date_independent": True,
                "is_active": True,
                "review_status": "source_verified_unreviewed",  # HONEST!
                "last_verified_at": VERIFIED_AT,
                "content_hash": norm_hash(txt),
                "corpus_version": "v2.0",
            })
            stats["propositions_kept_relabeled"] += 1

    return preserved, stats


def estimate_storage_and_cost(records: list[dict], authorities: list[dict], vocab: list[dict], sources: list[dict], dims: int = 384) -> dict:
    """Estimate PostgreSQL table + index footprint (<100 MB budget) and OpenAI embedding cost."""
    total_text_bytes = sum(
        len(r["original_text"].encode("utf-8"))
        + len(r["plain_summary"].encode("utf-8"))
        + len(r["title"].encode("utf-8"))
        + len(json.dumps(r.get("structured_data", {})).encode("utf-8"))
        for r in records
    )
    n = len(records)
    # Postgres overhead: ~350B row metadata + TOAST/text + vector(dims) (dims*4 bytes) + tsvector (~0.45x text)
    vector_bytes = n * (dims * 4 + 16)
    tsvector_bytes = int(total_text_bytes * 0.45)
    gin_index_bytes = int(tsvector_bytes * 1.35)
    btree_indexes_bytes = n * 420
    heap_bytes = int(total_text_bytes * 1.15) + n * 400 + vector_bytes + tsvector_bytes
    other_tables_bytes = (
        len(json.dumps(authorities).encode("utf-8")) * 3
        + len(json.dumps(vocab).encode("utf-8")) * 5
        + len(json.dumps(sources).encode("utf-8")) * 3
        + 512 * 1024  # public_retrieval_cache baseline
    )
    total_est_bytes = heap_bytes + gin_index_bytes + btree_indexes_bytes + other_tables_bytes
    total_est_mb = round(total_est_bytes / (1024 * 1024), 2)

    # Estimate embedding tokens (~4 chars per token for English + ~2 chars for Devanagari; conservative 3.5 chars/token)
    embed_chars = sum(
        len(f"{r['title']}\n{r['act_name']} {r['section_locator']}\n{r['plain_summary']}\n{r['original_text'][:1800]}")
        for r in records
    )
    est_tokens = int(embed_chars / 3.5)
    est_cost_usd = round((est_tokens / 1_000_000) * OPENAI_EMBED_PRICE_PER_1M, 4)

    return {
        "record_count": n,
        "embedding_dimensions": dims,
        "raw_text_mb": round(total_text_bytes / (1024 * 1024), 2),
        "vector_column_mb": round(vector_bytes / (1024 * 1024), 2),
        "gin_and_btree_indexes_mb": round((gin_index_bytes + btree_indexes_bytes) / (1024 * 1024), 2),
        "projected_total_rag_footprint_mb": total_est_mb,
        "within_100mb_budget": total_est_mb < MAX_STORAGE_BUDGET_MB,
        "estimated_embedding_tokens": est_tokens,
        "estimated_openai_cost_usd_384d": est_cost_usd,
        "estimated_openai_cost_inr_approx": round(est_cost_usd * 85.0, 2),
    }


def validate_records(records: list[dict], valid_source_ids: set[str]) -> list[str]:
    """Step 9: Strict pre-upsert schema & legal honesty validation."""
    errors: list[str] = []
    seen_ids: set[str] = set()
    for i, r in enumerate(records):
        rid = r.get("record_id", "")
        if not rid or len(rid) < 3 or len(rid) > 160:
            errors.append(f"Row {i}: invalid record_id {rid!r}")
        if rid in seen_ids:
            errors.append(f"Row {i}: duplicate record_id {rid!r}")
        seen_ids.add(rid)
        if r.get("source_id") not in valid_source_ids:
            errors.append(f"Row {i} ({rid}): unknown source_id {r.get('source_id')!r}")
        if r.get("domain") not in VALID_DOMAINS:
            errors.append(f"Row {i} ({rid}): invalid domain {r.get('domain')!r}")
        if len((r.get("original_text") or "").strip()) < 20:
            errors.append(f"Row {i} ({rid}): original_text too short")
        if r.get("review_status") == "human_reviewed" and not r.get("reviewed_by"):
            errors.append(f"Row {i} ({rid}): FALSE human_reviewed claim without reviewed_by!")
    return errors


def generate_openai_embeddings(records: list[dict], dimensions: int, approve_cost: bool) -> dict:
    """Step 8: Batched OpenAI embedding generation with local cache & explicit cost gate."""
    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("OPENAI_API_KEY is not set in environment.")
    if not approve_cost:
        raise RuntimeError("Refusing paid OpenAI embedding call without explicit --approve-cost flag.")

    # Load existing embedding cache keyed by (content_hash, dimensions)
    cache: dict[str, list[float]] = {}
    if EMBED_CACHE_PATH.exists():
        for line in EMBED_CACHE_PATH.read_text().splitlines():
            if not line.strip():
                continue
            obj = json.loads(line)
            if obj.get("dims") == dimensions:
                cache[obj["content_hash"]] = obj["embedding"]

    to_embed: list[dict] = []
    skipped = 0
    for r in records:
        if r["content_hash"] in cache:
            r["embedding"] = cache[r["content_hash"]]
            skipped += 1
        else:
            to_embed.append(r)

    import openai
    client = openai.OpenAI(api_key=api_key)
    batch_size = 100
    tokens_used = 0

    with EMBED_CACHE_PATH.open("a", encoding="utf-8") as cf:
        for start in range(0, len(to_embed), batch_size):
            batch = to_embed[start:start + batch_size]
            inputs = [
                f"{r['title']}\n{r['act_name']} {r['section_locator']}\n{r['plain_summary']}\n{r['original_text'][:1800]}"
                for r in batch
            ]
            resp = client.embeddings.create(
                model="text-embedding-3-small",
                input=inputs,
                dimensions=dimensions,
                encoding_format="float",
            )
            tokens_used += getattr(resp.usage, "total_tokens", 0)
            for rec, item in zip(batch, resp.data):
                vec = item.embedding
                rec["embedding"] = vec
                cache[rec["content_hash"]] = vec
                cf.write(json.dumps({"content_hash": rec["content_hash"], "dims": dimensions, "embedding": vec}) + "\n")

    return {
        "embedded_new": len(to_embed),
        "reused_cached": skipped,
        "actual_tokens_used": tokens_used,
        "actual_cost_usd": round((tokens_used / 1_000_000) * OPENAI_EMBED_PRICE_PER_1M, 5),
    }


def upsert_to_supabase(
    sources: list[dict],
    records: list[dict],
    authorities: list[dict],
    vocab: list[dict],
    approve_migration: bool,
) -> dict:
    """Step 10: Safe, idempotent incremental upsert into Supabase via REST API."""
    if not approve_migration:
        raise RuntimeError("Refusing live Supabase upsert without explicit --approve-migration flag.")
    sb_url = os.environ.get("SUPABASE_URL", "").rstrip("/")
    sb_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not sb_url or not sb_key:
        raise RuntimeError("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set for upsert.")

    headers = {
        "apikey": sb_key,
        "Authorization": f"Bearer {sb_key}",
        "Content-Type": "application/json",
        "Prefer": "resolution=merge-duplicates,return=minimal",
    }

    def post_batches(table: str, rows: list[dict], on_conflict: str, batch_sz: int = 100) -> int:
        count = 0
        with httpx.Client(timeout=45.0) as client:
            for i in range(0, len(rows), batch_sz):
                chunk = rows[i:i + batch_sz]
                r = client.post(
                    f"{sb_url}/rest/v1/{table}?on_conflict={on_conflict}",
                    headers=headers,
                    json=chunk,
                )
                if r.status_code not in (200, 201, 204):
                    raise RuntimeError(f"Upsert failed on {table} batch {i}: HTTP {r.status_code} {r.text[:400]}")
                count += len(chunk)
        return count

    src_rows = [
        {
            "source_id": s["source_id"],
            "document_title": s["document_title"],
            "official_url": s["official_url"],
            "issuing_authority": s["issuing_authority"],
            "document_type": s["document_type"],
            "jurisdiction": s["jurisdiction"],
            "authority_tier": s.get("authority_tier", 2),
            "document_hash": s.get("document_hash"),
            "version": s.get("version", "v2.0"),
            "last_verified_at": s.get("last_verified_at", VERIFIED_AT),
            "ingestion_status": s.get("ingestion_status", "verified"),
            "notes": s.get("notes", ""),
            "metadata": s.get("metadata", {}),
        }
        for s in sources
    ]
    n_src = post_batches("legal_sources", src_rows, "source_id", 100)
    n_auth = post_batches("legal_authorities", authorities, "authority_id", 100)
    n_voc = post_batches("legal_vocabulary", vocab, "vocab_id", 100)

    know_rows = []
    for r in records:
        row = {
            k: r[k]
            for k in (
                "record_id", "source_id", "knowledge_type", "domain", "subdomain",
                "jurisdiction", "act_name", "section_locator", "title", "original_text",
                "plain_summary", "keywords", "regional_synonyms", "applicability_conditions",
                "exceptions", "related_record_ids", "structured_data", "effective_from",
                "effective_until", "date_independent", "is_active", "review_status",
                "last_verified_at", "content_hash", "corpus_version",
            )
        }
        if r.get("embedding"):
            row["embedding"] = "[" + ",".join(f"{x:.6f}" for x in r["embedding"]) + "]"
            row["embedding_model"] = "text-embedding-3-small"
            row["embedding_version"] = f"openai:text-embedding-3-small:dimensions={len(r['embedding'])}:v1"
        know_rows.append(row)

    n_know = post_batches("legal_knowledge", know_rows, "record_id", 50)
    return {
        "legal_sources_upserted": n_src,
        "legal_authorities_upserted": n_auth,
        "legal_vocabulary_upserted": n_voc,
        "legal_knowledge_upserted": n_know,
    }


def main() -> None:
    ap = argparse.ArgumentParser(description="Nyay Sathi Free-Tier Local Legal RAG Ingestion Pipeline")
    ap.add_argument("--force-download", action="store_true", help="Re-download cached official PDFs/HTML")
    ap.add_argument("--embed-mode", choices=["none", "openai"], default="none")
    ap.add_argument("--dimensions", type=int, default=384, choices=[384, 768])
    ap.add_argument("--approve-cost", action="store_true", help="Explicit approval for paid OpenAI embedding API calls")
    ap.add_argument("--upsert-supabase", action="store_true", help="Upsert validated records into live Supabase")
    ap.add_argument("--approve-migration", action="store_true", help="Explicit approval for live Supabase writes")
    ap.add_argument("--target-cap", type=int, default=5200, help="Soft upper cap on total knowledge records")
    args = ap.parse_args()

    t0 = time.perf_counter()
    sources: list[dict] = json.loads(SOURCE_REGISTER_PATH.read_text())
    valid_source_ids = {s["source_id"] for s in sources}

    # Step 1 & 2: Download official PDFs and RBI HTML circulars in parallel
    downloadable = [s for s in sources if s.get("fetch_format") in ("pdf", "html")]
    print(f"[1/6] Downloading/verifying {len(downloadable)} official government sources locally...")
    dl_results: dict[str, dict] = {}
    with ThreadPoolExecutor(max_workers=8) as ex:
        for res in ex.map(lambda s: download_source(s, args.force_download), downloadable):
            dl_results[res["source_id"]] = res

    failed_sources: list[dict] = []
    extracted_records: list[dict] = []
    source_stats: dict[str, dict] = {}

    # Step 3, 4, 5: Extract & split locally
    print("[2/6] Extracting text & splitting statutes/circulars by section (preserving provisos & definitions)...")
    for s in sources:
        sid = s["source_id"]
        fmt = s.get("fetch_format")
        if fmt not in ("pdf", "html"):
            s["ingestion_status"] = "verified"
            continue
        dl = dl_results.get(sid, {"ok": False, "error": "missing download result"})
        if not dl.get("ok"):
            s["ingestion_status"] = "failed"
            s["notes"] = dl.get("error", "download failed")
            failed_sources.append({
                "source_id": sid,
                "document_title": s["document_title"],
                "official_url": s["official_url"],
                "stage": "download",
                "error": dl.get("error"),
                "http_status": dl.get("http_status"),
            })
            continue

        s["document_hash"] = dl["sha256"]
        fpath = Path(dl["path"])
        try:
            if fmt == "pdf":
                text, total_pages, non_empty = extract_pdf_text(fpath)
                if non_empty == 0 or len(text.strip()) < 200:
                    s["ingestion_status"] = "failed"
                    s["notes"] = f"Image-only/scanned PDF ({total_pages} pages, {non_empty} text pages)"
                    failed_sources.append({
                        "source_id": sid,
                        "document_title": s["document_title"],
                        "official_url": s["official_url"],
                        "stage": "text_extraction",
                        "error": s["notes"],
                        "sha256": dl["sha256"],
                    })
                    continue
                recs = split_act_into_sections(text, s)
            else:
                recs = split_rbi_html(fpath, s)

            if not recs:
                s["ingestion_status"] = "failed"
                s["notes"] = "Extracted 0 valid clean sections after garbled-OCR filtering"
                failed_sources.append({
                    "source_id": sid,
                    "document_title": s["document_title"],
                    "official_url": s["official_url"],
                    "stage": "section_splitting",
                    "error": s["notes"],
                    "sha256": dl["sha256"],
                })
                continue

            s["ingestion_status"] = "verified"
            extracted_records.extend(recs)
            source_stats[sid] = {"records": len(recs), "bytes": dl["bytes"], "sha256": dl["sha256"][:16]}
        except Exception as exc:
            s["ingestion_status"] = "failed"
            s["notes"] = str(exc)
            failed_sources.append({
                "source_id": sid,
                "document_title": s["document_title"],
                "official_url": s["official_url"],
                "stage": "extraction_exception",
                "error": str(exc),
            })

    # Step 6: Merge preserved repo consumer/NALSA records + curated playbooks, precedents, templates, supplemental
    print("[3/6] Merging preserved consumer/NALSA records + playbooks + precedents + templates + supplemental...")
    preserved_recs, pres_stats = load_preserved_repo_records(valid_source_ids)

    curated_recs: list[dict] = []
    for fname in ("playbooks_120.json", "precedents_220.json", "templates_26.json", "supplemental_provisions.json"):
        p = RAG_DIR / fname
        if p.exists():
            curated_recs.extend(json.loads(p.read_text()))

    authorities: list[dict] = json.loads((RAG_DIR / "authorities_directory.json").read_text())
    vocab: list[dict] = json.loads((RAG_DIR / "vocabulary_200.json").read_text())

    # Prioritize curated high-value records + freshly extracted statutes + preserved consumer/NALSA records
    combined_raw = curated_recs + extracted_records + preserved_recs

    # Deduplicate globally by content_hash and record_id
    deduped: list[dict] = []
    seen_hashes: set[str] = set()
    seen_rids: set[str] = set()
    dupes_removed = 0
    for r in combined_raw:
        h = r["content_hash"]
        rid = r["record_id"]
        if h in seen_hashes or rid in seen_rids:
            dupes_removed += 1
            continue
        seen_hashes.add(h)
        seen_rids.add(rid)
        deduped.append(r)
        if len(deduped) >= args.target_cap:
            break

    # Step 9: Validate
    print(f"[4/6] Validating {len(deduped)} deduplicated records...")
    val_errors = validate_records(deduped, valid_source_ids)
    if val_errors:
        raise RuntimeError(f"Validation failed ({len(val_errors)} errors): {val_errors[:5]}")

    # Storage & Cost Estimates (384d vs 768d comparison)
    est_384 = estimate_storage_and_cost(deduped, authorities, vocab, sources, dims=384)
    est_768 = estimate_storage_and_cost(deduped, authorities, vocab, sources, dims=768)

    # Step 8: Optional cost-gated embeddings
    embed_report: dict[str, Any] = {"mode": args.embed_mode, "executed": False}
    if args.embed_mode == "openai":
        print(f"[5/6] Generating OpenAI text-embedding-3-small ({args.dimensions}d) embeddings...")
        embed_report = {"mode": "openai", "executed": True, **generate_openai_embeddings(deduped, args.dimensions, args.approve_cost)}
    else:
        print("[5/6] Skipping paid embeddings (--embed-mode none; zero API cost incurred).")

    # Step 10: Optional approval-gated Supabase upsert
    upsert_report: dict[str, Any] = {"executed": False}
    if args.upsert_supabase:
        if est_384["projected_total_rag_footprint_mb"] >= SAFE_STOP_STORAGE_MB:
            raise RuntimeError(f"Projected footprint {est_384['projected_total_rag_footprint_mb']} MB exceeds safety cutoff {SAFE_STOP_STORAGE_MB} MB!")
        print("[6/6] Upserting into Supabase...")
        upsert_report = {"executed": True, **upsert_to_supabase(sources, deduped, authorities, vocab, args.approve_migration)}
    else:
        print("[6/6] Writing local corpus JSONL & reports (dry-run; production Supabase untouched).")

    # Save updated source_register (with hashes & ingestion_status) + corpus JSONL + reports
    SOURCE_REGISTER_PATH.write_text(json.dumps(sources, indent=2, ensure_ascii=False))
    with CORPUS_OUT_PATH.open("w", encoding="utf-8") as outf:
        for r in deduped:
            # Exclude huge float arrays from git-tracked JSONL (cached separately in gitignored embeddings_cache.jsonl)
            row_copy = {k: v for k, v in r.items() if k != "embedding"}
            outf.write(json.dumps(row_copy, ensure_ascii=False) + "\n")

    report = {
        "generated_at": VERIFIED_AT,
        "elapsed_seconds": round(time.perf_counter() - t0, 2),
        "total_sources_registered": len(sources),
        "sources_downloaded_ok": sum(1 for v in dl_results.values() if v.get("ok")),
        "sources_failed": len(failed_sources),
        "total_knowledge_records": len(deduped),
        "duplicates_removed": dupes_removed,
        "preserved_repo_stats": pres_stats,
        "counts_by_knowledge_type": dict(Counter(r["knowledge_type"] for r in deduped)),
        "counts_by_domain": dict(Counter(r["domain"] for r in deduped)),
        "counts_by_jurisdiction": dict(Counter(r["jurisdiction"] for r in deduped)),
        "counts_by_review_status": dict(Counter(r["review_status"] for r in deduped)),
        "authorities_count": len(authorities),
        "vocabulary_count": len(vocab),
        "storage_and_cost_384d": est_384,
        "storage_and_cost_768d": est_768,
        "embedding_run": embed_report,
        "supabase_upsert": upsert_report,
        "per_source_extracted_counts": source_stats,
    }
    INGESTION_REPORT_PATH.write_text(json.dumps(report, indent=2, ensure_ascii=False))
    FAILED_REPORT_PATH.write_text(json.dumps(failed_sources, indent=2, ensure_ascii=False))

    print("\n=== INGESTION SUMMARY ===")
    print(f"Total knowledge records : {report['total_knowledge_records']} (dupes removed: {dupes_removed})")
    print(f"By type                 : {report['counts_by_knowledge_type']}")
    print(f"By domain               : {report['counts_by_domain']}")
    print(f"By jurisdiction         : {report['counts_by_jurisdiction']}")
    print(f"By review_status        : {report['counts_by_review_status']}")
    print(f"Authorities / Vocab     : {len(authorities)} / {len(vocab)}")
    print(f"Failed sources          : {len(failed_sources)}")
    print(f"Projected 384d DB size  : {est_384['projected_total_rag_footprint_mb']} MB (budget < 100 MB)")
    print(f"Projected 768d DB size  : {est_768['projected_total_rag_footprint_mb']} MB")
    print(f"Est. OpenAI embed cost  : ${est_384['estimated_openai_cost_usd_384d']} (~₹{est_384['estimated_openai_cost_inr_approx']}) for {est_384['estimated_embedding_tokens']:,} tokens")


if __name__ == "__main__":
    main()
