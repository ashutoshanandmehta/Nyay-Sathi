# 02 — Expanded Corpus Inventory

- **Generated:** `2026-12-07T10:25:00Z` (local dry-run; production Supabase untouched awaiting approval)
- **Target Corpus Size:** ~5,000 high-quality records
- **Actual Validated & Deduplicated Records:** **5,087** (`data/legal_rag/corpus_records.jsonl`)
- **Duplicates Removed (SHA-256 content hash):** `18`
- **Verified Official Legal Assistance Authorities:** **56** (`data/legal_rag/authorities_directory.json`)
- **Multilingual / Regional Vocabulary Expressions:** **271** (`data/legal_rag/vocabulary_200.json`)
- **Bilingual (English + Hindi) Complaint Templates:** **26** (`data/legal_rag/templates_26.json`)
- **Registered Official Sources:** **91** (`data/legal_rag/source_register.json`)

---

## 1. Before-vs-After Growth Summary

| Metric | Production Before (`nyay_legal_passages`) | Repository Before (679 records) | Expanded Corpus (Ready for Upsert) |
|---|---:|---:|---:|
| Total searchable legal knowledge records | 50 (49 approved, 1 pending) | 679 (86 garbled Hindi OCR, 1 dup) | **5,087** (0 garbled, 0 dupes) |
| Verified legal authorities / helplines | 10 (all expired `2026-11-14`) | 0 structured | **56** (freshly verified `2026-12-07`, valid to `2027-06-07`) |
| Multilingual / regional phrase mappings | 0 | 0 | **271** (Hindi, English, Hinglish, Romanized, Bhojpuri, Awadhi, Maithili) |
| Structured 12-field citizen playbooks | 0 | 0 | **221** |
| Landmark judicial precedent excerpts | 0 | 0 | **384** (335 newly curated SC/Allahabad HC/Patna HC + 49 preserved) |
| Bilingual complaint templates | 0 | 0 | **26** |
| False `human_reviewed` / `editor_approved` claims | 6 provisions + 28 docs with `reviewed_by = NULL` | 15 propositions (`editor_approved`) | **0** (enforced by DB `CHECK` constraint) |

---

## 2. Breakdown by Knowledge Type

| Knowledge Type | Record Count | Share |
|---|---:|---:|
| `statute` | 4,169 | 81.95% |
| `judgment` | 384 | 7.55% |
| `playbook` | 221 | 4.34% |
| `rule` | 166 | 3.26% |
| `definition` | 74 | 1.45% |
| `proposition` | 29 | 0.57% |
| `complaint_template` | 26 | 0.51% |
| `notification` | 13 | 0.26% |
| `scheme` | 5 | 0.10% |
| **Total** | **5,087** | **100.00%** |

---

## 3. Breakdown by Legal Domain

| Domain | Record Count | Priority Tier | Key Coverage Highlights |
|---|---:|---|---|
| `police_criminal` | 1,212 | P0 | BNS 2023 (294), BNSS 2023 (571), BSA 2023 (149), historical IPC/CrPC/IEA transition mappings, PCA 1988, FIR/Zero FIR, arrest & bail safeguards |
| `land_property` | 814 | P0 | UP Revenue Code 2006 (221), Registration Act (114), Limitation Act (116), TPA (111), Specific Relief (44), HSA/ISA, Bihar Mutation (28) & BLDR (19), Khatauni/Jamabandi/Medbandi |
| `labour_wages` | 596 | P0 | Code on Social Security (233), Industrial Relations Code (137), Code on Wages (82), POSH Act (34), EPF/Gratuity/Minimum Wage UP & Bihar VDA frameworks |
| `family_vulnerable` | 488 | P0 | RPwD Act (112), Special Marriage (51), POCSO (42), PWDVA (40), Senior Citizens (33), HMA (29), SC/ST PoA (23), PCR (20), HMGA/GWA, Dowry Prohibition, Muslim Women 2019 |
| `consumer_protection` | 487 | P0 | Preserved valid Consumer Protection Act 2019, E-Commerce Rules 2020, Mediation Regulations, NCH 1915, e-Jagriti (`e-jagriti.gov.in`), coaching/builder/healthcare playbooks |
| `government_welfare` | 310 | P0 | NFSA 2013, MGNREGA, RTE 2009, UP Janhit Guarantee (12), Bihar RTPS (15), Bihar Public Grievance (16), PM-KISAN, PMAY, Ayushman Bharat (incl. 70+), NSAP pensions, Aadhaar |
| `civil_contracts` | 279 | P1 | Negotiable Instruments Act S.138 (139), Indian Contract Act (105), priority CPC 1908 civil recovery & injunction provisions |
| `legal_aid_adr` | 217 | P1 | Mediation Act 2023 (70), Legal Services Authorities Act 1987 (40), preserved NALSA FAQs, DLSA/Tele-Law/Lok Adalat playbooks |
| `electricity_utilities` | 211 | P1 | Electricity Act 2003 (201) + Electricity (Rights of Consumers) Rules 2020 + UPPCL/NBPDCL/SBPDCL 1912 & CGRF/Ombudsman procedures |
| `banking_cyber_fraud` | 201 | P0 | IT Act 2000 (94), CICRA 2005 (46), 7 RBI official circulars/directions (Unauthorised Banking/PPI, Failed Tx TAT, Integrated Ombudsman, Digital Lending, Recovery Agents, Cards), I4C 1930 |
| `tenancy_rera` | 118 | P1 | RERA 2016 (100), UP Urban Premises Tenancy Act 2021, Bihar Buildings Lease/Rent Control Act 1982, security deposit & eviction playbooks |
| `rti_governance` | 64 | P1 | RTI Act 2005 (40), First Appeal/SIC/CIC escalation, Gram Panchayat social audit & CPGRAMS |
| `motor_accident` | 54 | P1 | Motor Vehicles Act 1988 (41), MACT claims, hit-and-run compensation, cashless treatment & third-party insurance |
| `constitutional_rights` | 36 | P0 | Articles 14, 15, 19, 21, 22, 32, 39A, 226 landmark SC constitutional safeguards & adult autonomy precedents |
| **Total** | **5,087** | | |

---

## 4. Breakdown by Jurisdiction & Review Status

### Jurisdiction
| Jurisdiction | Record Count | Share |
|---|---:|---:|
| `India` (Central / Pan-India) | 4,707 | 92.53% |
| `Uttar Pradesh` | 278 | 5.46% |
| `Bihar` | 102 | 2.01% |

### Honest Review Status (Zero Fabricated Claims)
| `review_status` | Record Count | Meaning |
|---|---:|---|
| `source_verified_unreviewed` | 4,477 | Directly extracted from verified official government PDF/HTML or reconciled from valid consumer/NALSA repository passages; not yet signed off by a qualified advocate |
| `ai_structured_unreviewed` | 610 | Structured playbooks, judicial summaries, complaint templates, and curated synthesis derived from official sources; awaiting qualified advocate sign-off |
| `human_reviewed` | **0** | Reserved strictly for advocate-reviewed records with non-null `reviewed_by` and `reviewed_at` (enforced via PostgreSQL `CHECK` constraint) |

---

## 5. Reconciliation of Pre-Existing 679 Repository Records

- `data/sources/ingested_passages.json` (607 records):
  - **514 preserved** as clean consumer law / NALSA records (`source_verified_unreviewed`).
  - **93 dropped**: 86 garbled KrutiDev/font-encoded Hindi PDF extractions (`>20%` corrupted glyph ratio), 6 ultra-short stubs, and 1 exact duplicate navigation header.
- `data/sources/consumer_passages.json` (14 records): **14 preserved** (`source_verified_unreviewed`).
- `data/knowledge/certified_propositions_v1.json` (15 records): **15 preserved**, transparently relabeled from unsubstantiated `editor_approved` to `source_verified_unreviewed` with audit note in `structured_data.prior_unverified_claim`.
- `data/knowledge/official_law_packs_v1.json` (43 source metadata manifests): Superseded by the 91-source official `data/legal_rag/source_register.json` with verified DSpace 7 / official URLs and SHA-256 hashes.
