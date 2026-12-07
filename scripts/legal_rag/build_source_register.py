"""Build the verified official Source Register for Nyay Sathi Legal RAG Expansion.

Combines:
  - 50+ verified Central, Uttar Pradesh, and Bihar Act PDFs from India Code (indiacode.gov.in)
  - NCRB official PDFs for BNS 2023, BNSS 2023, BSA 2023
  - DoCA official Consumer Protection Act 2019 & Rules PDFs
  - RBI official Banking, Payment, Digital Lending, Recovery Agent, Ombudsman notifications
  - Official scheme, land record, cybercrime, labour, welfare, and court sources

Priority section filters are declared per Act so large statutes ingest frequently
applicable citizen sections first rather than dumping hundreds of administrative clauses.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT_PATH = ROOT / "data" / "legal_rag" / "source_register.json"

VERIFIED_AT = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

# Curated priority section numbers for very large Acts (prevent indiscriminate dumping
# while ensuring high-frequency citizen provisions, definitions, remedies, and exceptions).
PRIORITY_SECTIONS: dict[str, list[str] | None] = {
    # Massive Acts: targeted priority sections
    "indian-succession-act-1925": [
        "2", "5", "29", "30", "32", "33", "37", "59", "61", "63", "70", "74", "82",
        "105", "118", "211", "212", "213", "217", "218", "222", "270", "276", "278",
        "295", "307", "370", "371", "372", "373", "381", "383",
    ],
    "transfer-of-property-act-1882": [
        "3", "5", "6", "7", "8", "10", "11", "13", "14", "41", "43", "44", "52", "53",
        "53A", "54", "55", "58", "59", "60", "67", "68", "105", "106", "107", "108",
        "111", "114", "116", "117", "122", "123", "126", "130",
    ],
    "registration-act-1908": [
        "2", "17", "18", "19", "21", "23", "25", "28", "32", "32A", "34", "35",
        "47", "48", "49", "50", "51", "57", "60", "71", "72", "73", "77", "82",
    ],
    "limitation-act-1963": [
        "2", "3", "4", "5", "6", "7", "9", "12", "14", "15", "17", "18", "19", "21",
        "22", "25", "27", "29",
    ],
    "up-revenue-code-2006": [
        "4", "11", "12", "13", "20", "21", "22", "24", "25", "26", "27", "30", "31",
        "32", "33", "34", "35", "36", "38", "39", "40", "65", "66", "67", "67A",
        "74", "75", "76", "77", "80", "81", "88", "89", "90", "98", "104", "105",
        "107", "108", "109", "110", "114", "116", "117", "134", "136", "144", "145",
        "146", "206", "207", "208", "209", "210", "211", "212", "225", "229",
    ],
    "bns-2023": [
        "1", "2", "3", "4", "14", "34", "35", "36", "37", "38", "45", "61", "63", "64",
        "69", "70", "74", "75", "76", "77", "78", "79", "80", "82", "85", "86", "100",
        "101", "103", "105", "106", "108", "109", "110", "114", "115", "116", "117",
        "118", "121", "125", "126", "127", "130", "131", "132", "137", "140", "143",
        "189", "190", "191", "194", "196", "201", "217", "221", "223", "226", "270",
        "281", "294", "296", "303", "304", "305", "306", "308", "309", "310", "314",
        "316", "317", "318", "319", "324", "326", "329", "330", "331", "332", "336",
        "337", "338", "340", "351", "352", "353", "356", "358",
    ],
    "bnss-2023": [
        "1", "2", "35", "36", "37", "38", "39", "40", "41", "42", "43", "46", "47",
        "48", "49", "50", "51", "53", "57", "58", "60", "63", "70", "72", "84", "94",
        "105", "106", "107", "125", "126", "127", "129", "144", "145", "146", "147",
        "152", "163", "164", "165", "166", "173", "174", "175", "176", "179", "180",
        "181", "183", "184", "187", "190", "193", "194", "196", "210", "218", "223",
        "225", "227", "230", "251", "340", "341", "346", "357", "359", "395", "396",
        "397", "398", "413", "438", "442", "478", "479", "480", "481", "482", "483",
        "484", "497", "514", "528", "531",
    ],
    "bsa-2023": [
        "1", "2", "3", "4", "6", "15", "22", "23", "24", "26", "39", "45", "56", "57",
        "58", "59", "60", "61", "62", "63", "64", "65", "85", "94", "104", "105",
        "108", "109", "117", "118", "119", "120", "121", "122", "132", "140", "170",
    ],
    "ipc-1860": [
        "34", "120B", "141", "147", "166", "166A", "279", "294", "302", "304A", "304B",
        "306", "307", "323", "324", "325", "326", "341", "342", "354", "354A", "354D",
        "375", "376", "379", "380", "383", "384", "390", "392", "405", "406", "409",
        "415", "420", "425", "427", "441", "447", "448", "452", "463", "465", "467",
        "468", "471", "498A", "499", "500", "503", "504", "506", "509",
    ],
    "iea-1872": [
        "3", "24", "25", "26", "27", "32", "45", "61", "62", "63", "65", "65A", "65B",
        "91", "92", "101", "102", "106", "113A", "113B", "114", "114A", "115",
    ],
    "code-on-social-security-2020": [
        "1", "2", "14", "15", "16", "17", "18", "28", "29", "32", "37", "39", "45",
        "53", "54", "55", "56", "57", "59", "60", "62", "65", "66", "73", "74", "75",
        "76", "77", "78", "81", "82", "109", "110", "111", "112", "113", "114", "133",
        "134", "142", "164",
    ],
    "industrial-relations-code-2020": [
        "1", "2", "3", "4", "28", "29", "30", "32", "35", "38", "44", "45", "53", "54",
        "62", "64", "65", "67", "68", "69", "70", "71", "72", "73", "75", "77", "78",
        "79", "80", "82", "84", "86", "104",
    ],
    "indian-contract-act-1872": [
        "2", "10", "11", "13", "14", "15", "16", "17", "18", "19", "19A", "20", "23",
        "24", "25", "27", "28", "29", "30", "32", "37", "39", "55", "56", "62", "65",
        "68", "70", "72", "73", "74", "75", "124", "125", "126", "128", "148", "151",
        "172", "176", "182", "188", "211", "226", "238",
    ],
    "ni-act-1881": [
        "4", "5", "6", "13", "15", "118", "138", "139", "140", "141", "142", "142A",
        "143", "143A", "144", "145", "147", "148",
    ],
    "it-act-2000": [
        "1", "2", "3", "3A", "4", "5", "10A", "43", "43A", "46", "65", "66", "66B",
        "66C", "66D", "66E", "66F", "67", "67A", "67B", "69", "69A", "70B", "72",
        "72A", "75", "79", "81", "85",
    ],
    "electricity-act-2003": [
        "2", "42", "43", "44", "45", "46", "47", "50", "53", "55", "56", "57", "58",
        "62", "126", "127", "135", "138", "145", "151", "152", "153", "154", "161",
        "173", "175",
    ],
    "motor-vehicles-act-1988": [
        "2", "3", "4", "39", "129", "130", "134", "134A", "140", "145", "146", "147",
        "149", "150", "158", "159", "160", "161", "162", "163", "164", "164A", "164B",
        "165", "166", "167", "168", "169", "170", "171", "173", "174", "184", "185",
        "194D", "196",
    ],
    "rera-2016": [
        "2", "3", "4", "5", "11", "12", "13", "14", "15", "16", "17", "18", "19",
        "20", "31", "34", "35", "36", "37", "38", "40", "43", "44", "58", "59", "60",
        "61", "63", "71", "72", "79", "88", "89",
    ],
    "rpwd-act-2016": [
        "2", "3", "4", "5", "6", "7", "8", "12", "13", "16", "17", "19", "20", "21",
        "23", "24", "25", "27", "31", "32", "34", "37", "40", "44", "45", "56", "57",
        "58", "59", "74", "75", "79", "80", "82", "89", "91", "92",
    ],
    "employees-compensation-1923": [
        "2", "3", "4", "4A", "5", "8", "10", "10A", "12", "19", "20", "22", "30",
    ],
    "epf-mp-act-1952": [
        "1", "2", "5", "6", "6A", "6C", "7A", "7B", "7I", "7Q", "8", "8B", "10", "11",
        "12", "14", "14B", "16", "17",
    ],
    "cicra-2005": [
        "2", "14", "15", "17", "18", "19", "20", "21", "22", "23", "24", "25",
    ],
    "hindu-marriage-act-1955": None,          # ~30 sections: ingest operative sections
    "special-marriage-act-1954": None,        # ~51 sections
    "hindu-succession-act-1956": None,        # ~30 sections
    "specific-relief-act-1963": None,         # ~44 sections
    "pwdva-2005": None,                       # ~37 sections
    "dowry-prohibition-act-1961": None,       # ~10 sections
    "hindu-minority-guardianship-1956": None, # ~13 sections
    "guardians-and-wards-1890": [
        "4", "7", "8", "9", "12", "17", "19", "24", "25", "27", "29", "39", "47",
    ],
    "pocso-act-2012": None,                   # ~46 sections
    "sc-st-poa-act-1989": None,               # ~23 sections
    "protection-of-civil-rights-1955": None,  # ~17 sections
    "senior-citizens-act-2007": None,         # ~32 sections
    "muslim-women-marriage-2019": None,       # ~8 sections
    "prevention-of-corruption-act-1988": None,# ~31 sections
    "code-on-wages-2019": None,               # ~69 sections
    "posh-act-2013": None,                    # ~30 sections
    "payment-of-gratuity-1972": None,         # ~15 sections
    "payment-of-wages-1936": None,            # ~26 sections
    "minimum-wages-1948": None,               # ~31 sections
    "nfsa-2013": None,                        # ~45 sections
    "mgnrega-2005": None,                     # ~34 sections
    "rte-act-2009": None,                     # ~38 sections
    "aadhaar-act-2016": [
        "1", "2", "3", "4", "7", "8", "28", "29", "30", "31", "32", "33", "34",
        "37", "38", "40", "41", "47", "54",
    ],
    "births-deaths-act-1969": None,           # ~32 sections
    "up-janhit-guarantee-2011": None,
    "bihar-rtps-act-2011": None,
    "bihar-public-grievance-2015": None,
    "bihar-land-mutation-act-2011": None,
    "bihar-land-disputes-resolution-act-2009": None,
    "up-moneylending-1976": None,
    "up-tenancy-act-2021": None,
    "rti-act-2005": None,                     # ~31 sections
    "mediation-act-2023": [
        "1", "2", "3", "4", "5", "6", "7", "15", "18", "19", "20", "21", "22",
        "27", "28", "30", "43", "44",
    ],
    "lsa-act-1987": None,                     # ~30 sections
}

# Verified historical / superseded cutoffs
EFFECTIVE_UNTIL: dict[str, tuple[str, bool]] = {
    "ipc-1860": ("2024-06-30", False),
    "iea-1872": ("2024-06-30", False),
    "crpc-1973": ("2024-06-30", False),
    "cpa-1986": ("2020-07-19", False),
}


def build_register() -> list[dict]:
    sources: list[dict] = []
    seen: set[str] = set()

    # Load verified India Code scoped resolutions
    for tmp_file in ("/tmp/indiacode_perfect.json", "/tmp/indiacode_exact.json", "/tmp/indiacode_extra.json"):
        p = Path(tmp_file)
        if not p.exists():
            continue
        raw = json.loads(p.read_text())
        items = raw.get("ok", raw) if isinstance(raw, dict) else raw
        for it in items:
            sid = it["source_id"]
            # Skip known false positives we audited earlier
            if sid in seen:
                continue
            if sid == "cpc-1908" and "1882" in (it.get("filename") or ""):
                continue
            if sid in ("bns-2023", "bnss-2023", "bsa-2023"):
                continue  # Use crisp NCRB Sankalan official PDFs below
            if sid in ("up-moneylending-1976",) and "REPEALING" in (it.get("document_title") or "").upper():
                continue
            if sid in ("bihar-moneylenders-1974", "bihar-buildings-rent-1982"):
                continue  # Not available as exact PDF on India Code; handled honestly below
            eff_until, is_active = EFFECTIVE_UNTIL.get(sid, (None, True))
            sources.append({
                "source_id": sid,
                "document_title": it["document_title"],
                "official_url": it["official_url"],
                "handle_url": it.get("handle_url", it["official_url"]),
                "issuing_authority": it.get("issuing_authority", "India Code (Ministry of Law and Justice, Government of India)"),
                "document_type": it.get("document_type", "central_act"),
                "jurisdiction": it.get("jurisdiction", "India"),
                "domain": it["domain"],
                "authority_tier": 1,
                "effective_from": it.get("effective_from"),
                "effective_until": eff_until,
                "is_active": is_active,
                "fetch_format": "pdf",
                "priority_sections": PRIORITY_SECTIONS.get(sid),
                "version": "indiacode-2026",
                "last_verified_at": VERIFIED_AT,
            })
            seen.add(sid)

    # Add verified NCRB official PDFs for BNS, BNSS, BSA 2023
    ncrb_acts = [
        ("bns-2023", "Bharatiya Nyaya Sanhita, 2023", "https://www.ncrb.mha.gov.in/uploads/SankalanPortal/DownloadPDF/BNS2023.pdf", "police_criminal", "2024-07-01"),
        ("bnss-2023", "Bharatiya Nagarik Suraksha Sanhita, 2023", "https://www.ncrb.mha.gov.in/uploads/SankalanPortal/DownloadPDF/BNSS2023.pdf", "police_criminal", "2024-07-01"),
        ("bsa-2023", "Bharatiya Sakshya Adhiniyam, 2023", "https://www.ncrb.mha.gov.in/uploads/SankalanPortal/DownloadPDF/BSA2023.pdf", "police_criminal", "2024-07-01"),
    ]
    for sid, title, url, dom, eff in ncrb_acts:
        if sid not in seen:
            sources.append({
                "source_id": sid,
                "document_title": title,
                "official_url": url,
                "handle_url": url,
                "issuing_authority": "National Crime Records Bureau, Ministry of Home Affairs",
                "document_type": "central_act",
                "jurisdiction": "India",
                "domain": dom,
                "authority_tier": 1,
                "effective_from": eff,
                "effective_until": None,
                "is_active": True,
                "fetch_format": "pdf",
                "priority_sections": PRIORITY_SECTIONS.get(sid),
                "version": "ncrb-2024-07-01",
                "last_verified_at": VERIFIED_AT,
            })
            seen.add(sid)

    # Add verified RBI official HTML notifications (banking, UPI fraud, digital lending, recovery, ombudsman)
    rbi_sources = [
        ("rbi-unauthorised-banking-2017", "RBI Customer Protection — Limiting Liability of Customers in Unauthorised Electronic Banking Transactions (DBR.No.Leg.BC.78/09.07.005/2017-18)", "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11040&Mode=0", "2017-07-06"),
        ("rbi-unauthorised-ppi-2019", "RBI Customer Protection — Limiting Liability of Customers in Unauthorised Electronic Payment Transactions in PPIs (DPSS.CO.PD.No.1417/02.14.006/2018-19)", "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11446&Mode=0", "2019-03-01"),
        ("rbi-failed-tx-tat-2019", "RBI Harmonisation of Turn Around Time (TAT) and Customer Compensation for Failed Transactions (DPSS.CO.PD No.629/02.01.014/2019-20)", "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11693&Mode=0", "2019-10-15"),
        ("rbi-integrated-ombudsman-2021", "Reserve Bank — Integrated Ombudsman Scheme, 2021 (RB-IOS)", "https://www.rbi.org.in/Scripts/BS_PressReleaseDisplay.aspx?prid=52549", "2021-11-12"),
        ("rbi-credit-debit-card-2022", "RBI Master Direction — Credit Card and Debit Card Issuance and Conduct Directions, 2022", "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12300&Mode=0", "2022-07-01"),
        ("rbi-digital-lending-2022", "RBI Guidelines on Digital Lending (DOR.CRE.REC.66/21.07.001/2022-23)", "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12382&Mode=0", "2022-09-02"),
        ("rbi-recovery-agents-2022", "RBI Outsourcing of Financial Services — Responsibilities of Regulated Entities Employing Recovery Agents (DOR.ORG.REC.65/21.04.158/2022-23)", "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12375&Mode=0", "2022-08-12"),
    ]
    for sid, title, url, eff in rbi_sources:
        sources.append({
            "source_id": sid,
            "document_title": title,
            "official_url": url,
            "handle_url": url,
            "issuing_authority": "Reserve Bank of India (RBI)",
            "document_type": "notification_circular",
            "jurisdiction": "India",
            "domain": "banking_cyber_fraud",
            "authority_tier": 1,
            "effective_from": eff,
            "effective_until": None,
            "is_active": True,
            "fetch_format": "html",
            "priority_sections": None,
            "version": f"rbi-{eff}",
            "last_verified_at": VERIFIED_AT,
        })
        seen.add(sid)

    # Preserved official Consumer Protection & NALSA repo sources (existing clean records)
    repo_preserved = [
        ("india-code-cpa-2019", "Consumer Protection Act, 2019", "https://consumeraffairs.gov.in/public/upload/files/CP%20Act%202019_1732700731.pdf", "Department of Consumer Affairs, Govt of India", "central_act", "India", "consumer_protection", "2020-07-20"),
        ("cpa-ecommerce-rules-2020", "Consumer Protection (E-Commerce) Rules, 2020", "https://consumeraffairs.gov.in/public/upload/files/E%20commerce%20rules_1732703966.pdf", "Department of Consumer Affairs, Govt of India", "rules_regulations", "India", "consumer_protection", "2020-07-23"),
        ("cpa-ecommerce-amendment-2021", "Consumer Protection (E-Commerce) (Amendment) Rules, 2021", "https://consumeraffairs.gov.in/public/upload/files/Consumer%20Protection%20%28E-Commerce%29%20%28Amendment%29%20Rules%2C%202021_1732704241.pdf", "Department of Consumer Affairs, Govt of India", "rules_regulations", "India", "consumer_protection", "2021-05-17"),
        ("cpa-jurisdiction-rules-2021", "Consumer Protection (Jurisdiction of District, State and National Commission) Rules, 2021", "https://consumeraffairs.gov.in/public/upload/files/232278_1732705181.pdf", "Department of Consumer Affairs, Govt of India", "rules_regulations", "India", "consumer_protection", "2021-12-30"),
        ("cpa-cdrc-general-rules-2020", "Consumer Protection (Consumer Disputes Redressal Commissions) Rules, 2020", "https://consumeraffairs.gov.in/public/upload/files/Consumer%20Commission%20Rules%20%26%20General%20Rules_1732703661.pdf", "Department of Consumer Affairs, Govt of India", "rules_regulations", "India", "consumer_protection", "2020-07-20"),
        ("cpa-cdrc-amendment-rules-2023", "Consumer Protection (Consumer Disputes Redressal Commissions) Amendment Rules, 2023", "https://consumeraffairs.gov.in/public/upload/files/CDRC%20Amendment%20Rules%202023-1_1732707073.pdf", "Department of Consumer Affairs, Govt of India", "rules_regulations", "India", "consumer_protection", "2023-08-17"),
        ("cpa-commission-procedure-regulations-2020", "Consumer Protection (Consumer Commission Procedure) Regulations, 2020", "https://consumeraffairs.gov.in/pages/consumer-protection-unit", "NCDRC / Department of Consumer Affairs", "rules_regulations", "India", "consumer_protection", "2020-07-24"),
        ("cpa-mediation-rules-2020", "Consumer Protection (Mediation) Rules, 2020", "https://consumeraffairs.gov.in/public/upload/files/Mediation%20Rules_1732703912.pdf", "Department of Consumer Affairs, Govt of India", "rules_regulations", "India", "consumer_protection", "2020-07-20"),
        ("cpa-mediation-regulations-2020", "Consumer Protection (Mediation) Regulations, 2020", "https://consumeraffairs.gov.in/pages/consumer-protection-unit", "NCDRC / Department of Consumer Affairs", "rules_regulations", "India", "consumer_protection", "2020-07-24"),
        ("doca-consumer-unit-ejagriti", "Department of Consumer Affairs — e-Jagriti & Consumer Protection Unit", "https://e-jagriti.gov.in/", "Department of Consumer Affairs, Govt of India", "official_portal", "India", "consumer_protection", "2024-01-01"),
        ("nch-about", "National Consumer Helpline (NCH 1915 / INGRAM)", "https://consumerhelpline.gov.in/", "Department of Consumer Affairs, Govt of India", "official_portal", "India", "consumer_protection", "2020-07-20"),
        ("nalsa-faq-legal-services", "NALSA Legal Services Frequently Asked Questions", "https://nalsa.gov.in/", "National Legal Services Authority (NALSA)", "official_portal", "India", "legal_aid_adr", "2020-01-01"),
        ("sc-experion-sushma-2022", "Experion Developers Pvt. Ltd. v. Sushma Ashok Shiroor (Supreme Court of India, 2022)", "https://api.sci.gov.in/supremecourt/2019/26982/26982_2019_2_1501_34781_Judgement_07-Apr-2022.pdf", "Supreme Court of India", "supreme_court_judgment", "India", "consumer_protection", "2022-04-07"),
    ]
    for sid, title, url, auth, dtype, juris, dom, eff in repo_preserved:
        if sid not in seen:
            sources.append({
                "source_id": sid,
                "document_title": title,
                "official_url": url,
                "handle_url": url,
                "issuing_authority": auth,
                "document_type": dtype,
                "jurisdiction": juris,
                "domain": dom,
                "authority_tier": 1,
                "effective_from": eff,
                "effective_until": None,
                "is_active": True,
                "fetch_format": "repo_preserved",
                "priority_sections": None,
                "version": "preserved-clean-v2",
                "last_verified_at": VERIFIED_AT,
            })
            seen.add(sid)

    # Official curated/reference sources for playbooks, precedents, schemes, templates, and portals
    curated_sources = [
        ("src-playbooks-v2", "Nyay Sathi Structured Citizen Legal Playbooks (v2 — Grounded in Official Statutes & Portals)", "https://www.indiacode.nic.in/", "Nyay Sathi Editorial Compilation (Unreviewed by Advocate)", "curated_playbook_pack", "India", "legal_aid_adr", 3),
        ("src-templates-v2", "Nyay Sathi Bilingual Citizen Complaint & Application Templates (English + Hindi)", "https://nalsa.gov.in/", "Nyay Sathi Editorial Compilation (Unreviewed by Advocate)", "curated_template_pack", "India", "legal_aid_adr", 3),
        ("src-sc-precedents-v2", "Supreme Court of India Landmark Precedent Excerpts (DigiSCR / e-SCR Verified Citations)", "https://digiscr.sci.gov.in/", "Supreme Court of India", "supreme_court_judgment", "India", "constitutional_rights", 1),
        ("src-allahabad-hc-precedents-v2", "High Court of Judicature at Allahabad Landmark Precedent Excerpts", "https://www.allahabadhighcourt.in/", "Allahabad High Court", "high_court_judgment", "Uttar Pradesh", "land_property", 2),
        ("src-patna-hc-precedents-v2", "High Court of Judicature at Patna Landmark Precedent Excerpts", "https://patnahighcourt.gov.in/", "Patna High Court", "high_court_judgment", "Bihar", "land_property", 2),
        ("src-welfare-schemes-central", "Central Government Welfare Scheme Guidelines (PM-KISAN, PMAY, Ayushman Bharat PM-JAY, NSAP, PMFBY)", "https://www.myscheme.gov.in/", "Government of India Ministries (MoA&FW, MoRD, MoHUA, NHA)", "scheme_guideline", "India", "government_welfare", 2),
        ("src-up-revenue-portals", "Uttar Pradesh Revenue & Public Services Portals (UP Bhulekh, Vaad, e-District, Jansunwai IGRS)", "https://upbhulekh.gov.in/", "Board of Revenue, Government of Uttar Pradesh", "official_portal", "Uttar Pradesh", "land_property", 2),
        ("src-bihar-revenue-portals", "Bihar Revenue & Public Services Portals (Bihar Bhumi, Parimarjan Plus, RTPS ServicePlus, Lok Shikayat)", "https://biharbhumi.bihar.gov.in/", "Department of Revenue & Land Reforms, Government of Bihar", "official_portal", "Bihar", "land_property", 2),
        ("src-up-bihar-labour-minwages", "Uttar Pradesh & Bihar Minimum Wages and Labour Commissioner Grievance Guidelines", "https://shramsuvidha.gov.in/", "Ministry of Labour & Employment / UP & Bihar Labour Departments", "notification_circular", "India", "labour_wages", 2),
        ("src-cybercrime-i4c", "Indian Cyber Crime Coordination Centre (I4C) — National Cybercrime Reporting Portal & 1930 Helpline", "https://cybercrime.gov.in/", "Ministry of Home Affairs (I4C)", "official_portal", "India", "banking_cyber_fraud", 2),
        ("src-irdai-bima-bharosa", "IRDAI Insurance Ombudsman Rules, 2017 & Bima Bharosa Grievance Portal", "https://bimabharosa.irdai.gov.in/", "Insurance Regulatory and Development Authority of India (IRDAI)", "rules_regulations", "India", "banking_cyber_fraud", 2),
        ("src-electricity-consumer-rules-2020", "Electricity (Rights of Consumers) Rules, 2020 & CGRF/Ombudsman Framework", "https://powermin.gov.in/", "Ministry of Power, Government of India", "rules_regulations", "India", "electricity_utilities", 1),
        ("src-cpc-1908-reference", "Code of Civil Procedure, 1908 — Priority Citizen Provisions (Jurisdiction, Injunctions, Summary Suits, Indigent Persons, Execution)", "https://indiacode.gov.in/", "India Code (Ministry of Law and Justice, Government of India)", "central_act", "India", "civil_contracts", 1),
        ("src-crpc-1973-historical", "Code of Criminal Procedure, 1973 (Repealed w.e.f. 1 July 2024; Saved for Pending Proceedings under BNSS S.531)", "https://indiacode.gov.in/", "India Code (Ministry of Law and Justice, Government of India)", "central_act", "India", "police_criminal", 1),
        ("src-bihar-rent-moneylending-ref", "Bihar Buildings (Lease, Rent and Eviction) Control Act, 1982 & Bihar Money Lenders Act, 1974 (Reference Provisions)", "https://state.bihar.gov.in/", "Government of Bihar", "state_act", "Bihar", "tenancy_rera", 2),
    ]
    for sid, title, url, auth, dtype, juris, dom, tier in curated_sources:
        if sid not in seen:
            sources.append({
                "source_id": sid,
                "document_title": title,
                "official_url": url,
                "handle_url": url,
                "issuing_authority": auth,
                "document_type": dtype,
                "jurisdiction": juris,
                "domain": dom,
                "authority_tier": tier,
                "effective_from": None,
                "effective_until": "2024-06-30" if sid == "src-crpc-1973-historical" else None,
                "is_active": sid != "src-crpc-1973-historical",
                "fetch_format": "curated_structured",
                "priority_sections": None,
                "version": "v2.0",
                "last_verified_at": VERIFIED_AT,
            })
            seen.add(sid)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(sources, indent=2, ensure_ascii=False))
    print(f"Wrote {len(sources)} official sources to {OUT_PATH}")
    return sources


if __name__ == "__main__":
    build_register()
