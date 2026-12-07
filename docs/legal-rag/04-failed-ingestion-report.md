# 04 — Failed-Ingestion Report

- **Generated:** `2026-12-07T10:25:00Z`
- **Machine-Readable Source:** `data/legal_rag/failed_ingestion_report.json`
- **Total Downloadable Sources Attempted:** `63`
- **Successfully Downloaded & Text-Extracted:** `60`
- **Failed Text Extraction (Honestly Logged):** `3`
- **Honesty Policy:** No failed source is reported as ingested. All 3 failed PDFs remain explicitly logged with HTTP-verified SHA-256 checksums, root cause, and operational coverage notes.

---

## 1. Failed Sources Table

| # | Source ID | Document Title | Official URL | Stage | Root Cause | Downloaded SHA-256 | Operational Coverage / Mitigation |
|---:|---|---|---|---|---|---|---|
| 1 | `payment-of-wages-1936` | The Payment of Wages Act, 1936, 4 of 1936 (Rep., Act 29 of 2019) | https://indiacode.gov.in/server/api/core/bitstreams/b25ef0c3-0f47-4eb7-9179-c44290662ea6/content | `text_extraction` | Image-only / scanned PDF (12 pages, 0 extractable text pages) | `df7e22193986c6fdcba9c0d4aa41dc7e61362d9dc0f925b82b08301be2dbac18` | Substantive wage deduction & timely payment law fully ingested from **Code on Wages, 2019** (`code-on-wages-2019`, 82 sections) + labour playbooks (`unpaid salary`, `contractor withholding wages`) |
| 2 | `minimum-wages-1948` | The Minimum Wages Act, 1948, 11 of 1948 (Rep., Act 29 of 2019) | https://indiacode.gov.in/server/api/core/bitstreams/d88d0249-1299-4c63-8ef4-3754b9f5b127/content | `text_extraction` | Image-only / scanned PDF (10 pages, 0 extractable text pages) | `bd2b03367df0a973d6487fedca5f8a65a21a1b256d520c57c4081f2f7da46885` | Covered via **Code on Wages, 2019** (82 sections) + curated UP & Bihar Minimum Wages / VDA framework records in `supplemental_provisions.json` + labour playbooks |
| 3 | `employees-compensation-1923` | The Employee's Compensation Act, 1923, 8 of 1923 (Rep., Act 36 of 2020) | https://indiacode.gov.in/server/api/core/bitstreams/a449b506-f291-419f-ac76-99d957fef7a6/content | `text_extraction` | Image-only / scanned PDF (32 pages, 0 extractable text pages) | `2043c53b5555862452ff8addccfbdc9f2a6f7a731aa0f5be8ff27acfc64e1343` | Substantive workplace injury compensation provisions fully ingested from **Code on Social Security, 2020** (`code-on-social-security-2020`, 233 sections, Chapter VII) + workplace injury playbook |

---

## 2. Partial Extraction & Quality Guardrail Notes

1. **Garbled Legacy Hindi PDF OCR (`data/sources/ingested_passages.json`):**
   - `93` legacy passages (86 KrutiDev font-corrupted Hindi strings + 6 empty/short fragments + 1 exact duplicate header) were automatically quarantined and excluded from the expanded corpus so corrupt glyphs never pollute `search_tsv` or LLM context.
2. **State Act Partial PDF (`up-tenancy-act-2021`):**
   - Official India Code PDF (`867,260 bytes`, SHA-256 `6424ab44b95be4dc...`) contains selectable text for Section 1 (short title, extent, and municipal applicability) while subsequent pages are scanned gazette images. The pipeline extracted Section 1 cleanly (1 verified record) and supplemented operational deposit-cap, rent-authority, and eviction rules via verified curated records in `supplemental_provisions.json` and tenancy playbooks.
3. **Why OCR Was Not Blindly Run on Legacy Scanned PDFs:**
   - All 3 failed PDFs are **repealed pre-2019 labour statutes** whose operative replacements (`code-on-wages-2019`, `code-on-social-security-2020`) are already cleanly text-extracted from official India Code PDFs. Running local Tesseract OCR on 54 scanned pages can be added as an optional future step if historical section-by-section text of 1923/1936/1948 is ever required for pre-commencement transitional disputes.
