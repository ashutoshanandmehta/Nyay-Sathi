"""Generate curated supplemental reference records for critical provisions whose
official PDFs are either HTML portals, scheme guidelines, or historical Acts not
available as clean single-Act PDFs on India Code:

  1. Priority CPC 1908 provisions (Jurisdiction, Res Judicata, Summary Suits O.37,
     Indigent Persons O.33, Temporary Injunctions O.39, Execution O.21, S.80 Notice)
  2. Historical CrPC 1973 transitional provisions (marked is_active=False,
     effective_until='2024-06-30', cross-mapped to BNSS 2023)
  3. Central & State Government Welfare Schemes (PM-KISAN, PMAY-G/U, Ayushman Bharat
     PM-JAY & 70+ Vaya Vandana, NSAP Pensions, PMFBY Crop Insurance, ONORC)
  4. UP & Bihar Revenue Portals, Khasra/Khatauni/Jamabandi terminology, Revenue
     Appeals Hierarchy, Bihar Buildings Rent Control Act 1982, Bihar Money Lenders Act 1974
  5. Electricity (Rights of Consumers) Rules 2020, IRDAI Insurance Ombudsman Rules 2017,
     UP & Bihar Minimum Wages VDA framework, I4C Cybercrime 1930 workflow
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "legal_rag" / "supplemental_provisions.json"
VERIFIED_AT = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def make_rec(
    rid: str,
    source_id: str,
    ktype: str,
    domain: str,
    subdomain: str,
    jurisdiction: str,
    act_name: str,
    locator: str,
    title: str,
    text: str,
    summary: str,
    keywords: list[str],
    synonyms: list[str],
    applicability: str,
    exceptions: list[str],
    eff_from: str | None = None,
    eff_until: str | None = None,
    is_active: bool = True,
    date_indep: bool = False,
) -> dict:
    return {
        "record_id": f"sup-{rid}",
        "source_id": source_id,
        "knowledge_type": ktype,
        "domain": domain,
        "subdomain": subdomain,
        "jurisdiction": jurisdiction,
        "act_name": act_name,
        "section_locator": locator,
        "title": title,
        "original_text": text,
        "plain_summary": summary,
        "keywords": keywords,
        "regional_synonyms": synonyms,
        "applicability_conditions": applicability,
        "exceptions": exceptions,
        "related_record_ids": [],
        "structured_data": {},
        "effective_from": eff_from,
        "effective_until": eff_until,
        "date_independent": date_indep,
        "is_active": is_active,
        "review_status": "ai_structured_unreviewed",
        "last_verified_at": VERIFIED_AT,
        "content_hash": hashlib.sha256(text.encode("utf-8")).hexdigest(),
        "corpus_version": "v2.0",
    }


def build_supplemental() -> list[dict]:
    items = [
        # --- CPC 1908 PRIORITY CITIZEN PROVISIONS ---
        ("cpc-s9", "src-cpc-1908-reference", "statute", "civil_contracts", "civil_jurisdiction", "India",
         "Code of Civil Procedure, 1908", "Section 9", "CPC Section 9 — Courts to Try All Civil Suits Unless Barred",
         "Section 9 CPC: Civil Courts have jurisdiction to try all suits of a civil nature excepting suits of which their cognizance is either expressly or impliedly barred (such as revenue title declarations under UP Revenue Code S.206 or matters exclusively assigned to RERA/DRT/Tribunals).",
         "Every civil property, contract, money, injunction, or declaration dispute goes to Civil Court unless a special statute bars it.",
         ["cpc section 9", "civil court jurisdiction", "expressly barred"], ["दीवानी न्यायालय क्षेत्राधिकार"],
         "Applies nationwide to civil litigation.", ["Special tribunals (Revenue Courts, Family Courts, RERA, DRT, Consumer Commissions) handle designated categories."], "1909-01-01", None, True, False),

        ("cpc-s11", "src-cpc-1908-reference", "statute", "civil_contracts", "res_judicata", "India",
         "Code of Civil Procedure, 1908", "Section 11", "CPC Section 11 — Res Judicata (Bar on Re-Litigating Decided Issue)",
         "Section 11 CPC: No Court shall try any suit or issue in which the matter directly and substantially in issue has been directly and substantially in issue in a former suit between the same parties (or persons claiming under them) and has been heard and finally decided by a competent Court.",
         "Prevents an opponent from harassing you with repeated civil suits on the exact same dispute already decided finally.",
         ["res judicata", "cpc section 11", "repeated suit barred"], ["पूर्व न्याय", "दोबारा मुकदमा रोक"],
         "Applies to civil suits and writ petitions.", ["Does not bar a timely statutory Appeal against the original decree."], "1909-01-01", None, True, False),

        ("cpc-s16-20", "src-cpc-1908-reference", "statute", "civil_contracts", "territorial_jurisdiction", "India",
         "Code of Civil Procedure, 1908", "Sections 15–20", "CPC Sections 15–20 — Place of Suing (Where to File Civil Suit)",
         "Sections 15–20 CPC: Suits for immovable property (partition, possession, foreclosure, cancellation affecting land) MUST be filed where the property is situated (S.16). Other suits (money recovery, contract) are filed where the defendant resides/works OR where the cause of action wholly or partly arises (S.20). Every suit starts in the lowest grade competent court (S.15).",
         "Land cases are filed where the land is located; money/contract cases where defendant lives or cause of action arose.",
         ["place of suing", "cpc section 16", "cpc section 20", "territorial jurisdiction"], ["मुकदमा कहाँ दायर करें"],
         "Applies across India (note: Consumer Protection Act S.34 additionally allows filing where the consumer resides).", [], "1909-01-01", None, True, False),

        ("cpc-s80", "src-cpc-1908-reference", "statute", "civil_contracts", "government_notice", "India",
         "Code of Civil Procedure, 1908", "Section 80", "CPC Section 80 — Mandatory 2-Month Prior Notice Before Suing Government",
         "Section 80 CPC: No civil suit shall be instituted against the Government or a public officer for an official act until the expiration of 2 months after delivering written notice stating cause of action, name/address, and relief claimed. Under Section 80(2), court may grant leave to file an URGENT suit without 2-month notice (though no interim relief without hearing Government).",
         "Give 2 months' written notice before filing a civil suit against a Government department/officer (urgent exemption available under S.80(2)).",
         ["cpc section 80", "2 months notice government", "sue government"], ["सरकार के खिलाफ नोटिस धारा 80"],
         "Applies to civil suits against Union/State Government and public officers (not required for High Court Article 226 writs).", ["Urgent leave under S.80(2) available for imminent injury."], "1909-01-01", None, True, False),

        ("cpc-o33", "src-cpc-1908-reference", "statute", "civil_contracts", "indigent_suit", "India",
         "Code of Civil Procedure, 1908", "Order XXXIII Rules 1–18", "CPC Order 33 — Suits by Indigent Persons (Exemption from Upfront Court Fee)",
         "Order 33 CPC: A person who does not possess sufficient means (excluding property exempt from attachment and the subject-matter of the suit) to pay the prescribed court fee may apply to sue as an 'indigent person'. Rule 9A also empowers the Court to assign a free pleader.",
         "Poor citizens can file property/recovery civil suits without paying heavy upfront court fees via Order 33 or DLSA free legal aid.",
         ["indigent person", "cpc order 33", "no court fee", "pauper suit"], ["गरीब व्यक्ति कोर्ट फीस माफ"],
         "Applies to all civil suits and appeals (Order 44).", ["If the plaintiff later wins substantial money/property, state may recover court fee from decree proceeds."], "1909-01-01", None, True, False),

        ("cpc-o37", "src-cpc-1908-reference", "statute", "civil_contracts", "summary_suit", "India",
         "Code of Civil Procedure, 1908", "Order XXXVII Rules 1–7", "CPC Order 37 — Fast-Track Summary Suit for Money Recovery",
         "Order 37 CPC: Provides expedited summary recovery procedure for bills of exchange, hundies, promissory notes, dishonoured cheques, and liquidated debts/guarantees arising from written contracts. Defendant has NO automatic right to defend—must enter appearance within 10 days and seek 'leave to defend' showing a triable defence, failing which decree is passed immediately!",
         "Fastest civil court route to recover lent money, unpaid salary, or business invoices backed by written proof/cheque.",
         ["summary suit", "cpc order 37", "money recovery", "10 days appearance"], ["समरी सूट पैसे वसूली"],
         "Applies within 3-year limitation where liquidated sum is proved by written instrument/contract.", ["Purely oral loans without written acknowledgement follow ordinary civil suit."], "1909-01-01", None, True, False),

        ("cpc-o39", "src-cpc-1908-reference", "statute", "civil_contracts", "temporary_injunction", "India",
         "Code of Civil Procedure, 1908", "Order XXXIX Rules 1, 2, 2A & 3", "CPC Order 39 — Temporary Injunctions (Stay Orders) & Punishment for Disobedience",
         "Order 39 Rules 1–2 CPC: Civil Court may grant Temporary Injunction restraining alienation, demolition, dispossession, or illegal construction during pendency of suit upon proving (1) prima facie case, (2) balance of convenience, and (3) irreparable injury. Rule 2A empowers court to attach property and order up to 3 months civil imprisonment for disobeying a stay order.",
         "Primary court mechanism to obtain an urgent stay order protecting land, house, or assets.",
         ["temporary injunction", "cpc order 39", "stay order", "rule 2a disobedience"], ["अस्थायी निषेधाज्ञा स्टे ऑर्डर"],
         "Filed alongside a substantive suit (injunction/partition/cancellation/specific performance).", ["Ex-parte stay (Rule 3) requires immediate notice & compliance affidavit; court must aim to decide within 30 days (Rule 3A)."], "1909-01-01", None, True, False),

        ("cpc-o21", "src-cpc-1908-reference", "statute", "civil_contracts", "execution", "India",
         "Code of Civil Procedure, 1908", "Order XXI & Limitation Act Art. 136", "CPC Order 21 — Execution of Civil Decrees (12-Year Limit & 6-Month Disposal Directive)",
         "Order 21 CPC: Enforces civil decrees via delivery of possession (with police aid if obstructed), attachment & sale of judgment-debtor's property/salary, or arrest/detention. Limitation to file execution is 12 years from decree (Limitation Act Art. 136). Supreme Court in Rahul S. Shah (2021) directed disposal of execution petitions within 6 months.",
         "How to actually get possession or recover money after winning a civil court decree.",
         ["execution of decree", "cpc order 21", "12 years execution", "salary attachment"], ["डिक्री निष्पादन इजराय"],
         "Applies to all civil decrees and Lok Adalat/Mediation awards.", ["Mandatory injunction decrees have 3-year execution limit (Art. 135)."], "1909-01-01", None, True, False),

        # --- HISTORICAL CrPC 1973 TRANSITIONAL PROVISIONS (is_active=False, effective_until='2024-06-30') ---
        ("crpc-s154-hist", "src-crpc-1973-historical", "statute", "police_criminal", "fir_historical", "India",
         "Code of Criminal Procedure, 1973 (Repealed w.e.f. 1 July 2024)", "Section 154 -> Replaced by BNSS Section 173",
         "Historical CrPC Section 154 (FIR Registration — Pre-1 July 2024) Mapped to BNSS Section 173",
         "CrPC Section 154 (repealed w.e.f. 1 July 2024): Governed FIR registration and SP postal escalation (S.154(3)) prior to 1 July 2024. Replaced by BNSS, 2023 Section 173 (which adds explicit statutory Zero FIR, e-FIR signed within 3 days, and S.173(3) preliminary inquiry for 3–7 yr offences). Under BNSS S.531(2)(a), pending pre-1 July 2024 investigations/trials continue under CrPC, while fresh FIRs registered on/after 1 July 2024 follow BNSS S.173.",
         "Historical pre-1 July 2024 FIR rule (CrPC S.154); use BNSS Section 173 for all fresh FIRs today.",
         ["crpc 154", "historical fir", "bnss 173", "1 july 2024"], ["पुरानी धारा 154 सीआरपीसी"],
         "Applies ONLY to investigations/trials already pending before 1 July 2024 (BNSS S.531).", ["Fresh FIRs today MUST cite BNSS Section 173."], "1974-04-01", "2024-06-30", False, False),

        ("crpc-s156-3-hist", "src-crpc-1973-historical", "statute", "police_criminal", "magistrate_fir_historical", "India",
         "Code of Criminal Procedure, 1973 (Repealed w.e.f. 1 July 2024)", "Section 156(3) -> Replaced by BNSS Section 175(3)",
         "Historical CrPC Section 156(3) (Magistrate FIR Order) Mapped to BNSS Section 175(3)",
         "CrPC Section 156(3) (repealed w.e.f. 1 July 2024): Empowered Magistrates to order police FIR/investigation. Replaced by BNSS, 2023 Section 175(3), which now expressly codifies prior SP application (S.173(4)), mandatory sworn affidavit, and hearing the police officer's submissions before directing FIR.",
         "Historical CrPC S.156(3) is now BNSS Section 175(3) for fresh applications filed on/after 1 July 2024.",
         ["crpc 156(3)", "bnss 175(3)", "magistrate fir"], ["पुरानी धारा 156(3) सीआरपीसी"],
         "Pending pre-1 July 2024 proceedings only; fresh applications use BNSS S.175(3).", [], "1974-04-01", "2024-06-30", False, False),

        ("crpc-s41a-hist", "src-crpc-1973-historical", "statute", "police_criminal", "arrest_notice_historical", "India",
         "Code of Criminal Procedure, 1973 (Repealed w.e.f. 1 July 2024)", "Sections 41 & 41A -> Replaced by BNSS Section 35",
         "Historical CrPC Sections 41 & 41A (Notice Before Arrest) Mapped to BNSS Section 35",
         "CrPC Sections 41 & 41A (repealed w.e.f. 1 July 2024): Mandated Notice of Appearance before arrest for offences punishable up to 7 years (Arnesh Kumar). Consolidated unchanged in substance into BNSS, 2023 Section 35(1)–(6) (plus new S.35(7) requiring DSP prior permission to arrest infirm/60+ person for offences punishable <3 years).",
         "Old CrPC 41A notice is now BNSS Section 35(3).",
         ["crpc 41a", "bnss 35", "notice of appearance"], ["पुरानी धारा 41A सीआरपीसी"],
         "Pending pre-1 July 2024 investigations; fresh notices use BNSS S.35(3).", [], "1974-04-01", "2024-06-30", False, False),

        ("crpc-s125-hist", "src-crpc-1973-historical", "statute", "family_vulnerable", "maintenance_historical", "India",
         "Code of Criminal Procedure, 1973 (Repealed w.e.f. 1 July 2024)", "Section 125 -> Replaced by BNSS Section 144",
         "Historical CrPC Section 125 (Maintenance) Mapped to BNSS Section 144",
         "CrPC Section 125 (repealed w.e.f. 1 July 2024): Secular monthly maintenance provision for wives, children, and parents. Re-enacted in substance as BNSS, 2023 Section 144. Pending pre-1 July 2024 cases continue under CrPC S.125; fresh petitions filed on/after 1 July 2024 invoke BNSS S.144.",
         "Old CrPC 125 maintenance is now BNSS Section 144.",
         ["crpc 125", "bnss 144", "maintenance transition"], ["पुरानी धारा 125 सीआरपीसी"],
         "Pre-1 July 2024 pending petitions only; new petitions use BNSS S.144.", [], "1974-04-01", "2024-06-30", False, False),

        ("crpc-s145-hist", "src-crpc-1973-historical", "statute", "land_property", "land_breach_peace_historical", "India",
         "Code of Criminal Procedure, 1973 (Repealed w.e.f. 1 July 2024)", "Section 145 -> Replaced by BNSS Section 164",
         "Historical CrPC Section 145 (SDM Land Possession Breach of Peace) Mapped to BNSS Section 164",
         "CrPC Section 145 (repealed w.e.f. 1 July 2024): Empowered Executive Magistrate/SDM to pass preventive possession orders in land/water disputes threatening breach of peace. Re-enacted as BNSS, 2023 Section 164.",
         "Old CrPC 145 land-dispute SDM procedure is now BNSS Section 164.",
         ["crpc 145", "bnss 164", "sdm land dispute"], ["पुरानी धारा 145 सीआरपीसी"],
         "Pre-1 July 2024 pending SDM cases; fresh applications use BNSS S.164.", [], "1974-04-01", "2024-06-30", False, False),

        ("crpc-s438-482-hist", "src-crpc-1973-historical", "statute", "police_criminal", "bail_quashing_historical", "India",
         "Code of Criminal Procedure, 1973 (Repealed w.e.f. 1 July 2024)", "Sections 436, 437, 438, 439, 482 -> Replaced by BNSS 478, 480, 482, 483, 528",
         "Historical CrPC Bail & Quashing Sections Mapped to BNSS, 2023",
         "Cross-reference mapping effective 1 July 2024: CrPC S.436 (bailable bail) -> BNSS S.478; CrPC S.436A (undertrial) -> BNSS S.479 (expanded to 1/3rd for first-time offenders); CrPC S.437 (Magistrate bail) -> BNSS S.480; CrPC S.438 (Anticipatory Bail) -> BNSS S.482; CrPC S.439 (Sessions/HC bail) -> BNSS S.483; CrPC S.482 (High Court Quashing) -> BNSS S.528.",
         "Quick transition map from old CrPC bail/quashing sections to current BNSS sections.",
         ["crpc 438", "crpc 439", "crpc 482", "bnss 482", "bnss 483", "bnss 528"], ["सीआरपीसी से बीएनएसएस धारा मैपिंग"],
         "Applies to transitional queries comparing old CrPC and current BNSS.", [], "1974-04-01", "2024-06-30", False, False),

        # --- CENTRAL WELFARE SCHEMES (PM-KISAN, PMAY, AYUSHMAN, NSAP, PMFBY) ---
        ("scheme-pmkisan", "src-welfare-schemes-central", "scheme", "government_welfare", "pm_kisan", "India",
         "Pradhan Mantri Kisan Samman Nidhi (PM-KISAN)", "Operational Guidelines", "PM-KISAN — ₹6,000/Year Farmer Direct Benefit Transfer, Eligibility & Grievance",
         "PM-KISAN provides ₹6,000 per year in three equal ₹2,000 four-monthly instalments directly via DBT to landholding farmer families (husband, wife, minor children). Excludes institutional landholders, constitutional post-holders, serving/retired govt officers (above Group D), income-tax payers, and registered doctors/lawyers/CAs. Mandatory trio for credit: (1) Land Seeding 'Yes' (verified by Tehsil/Lekhpal), (2) e-KYC 'Yes' (OTP/Face/CSC), (3) Aadhaar-NPCI Bank Account Seeding 'Yes'. Portal: pmkisan.gov.in; Helpline: 155261 / 011-24300606.",
         "₹6,000/yr to eligible landholding farmers; fix Land Seeding, e-KYC, and NPCI bank seeding to restore stopped instalments.",
         ["pm-kisan", "6000", "land seeding", "ekyc", "155261", "farmer dbt"], ["पीएम किसान सम्मान निधि"],
         "Eligible landholding farmer families across India.", ["Income-tax payers and excluded institutional/salaried categories are ineligible."], "2019-02-24", None, True, True),

        ("scheme-pmay", "src-welfare-schemes-central", "scheme", "government_welfare", "pmay", "India",
         "Pradhan Mantri Awas Yojana (PMAY-Gramin & PMAY-Urban)", "Operational Guidelines", "PMAY Housing Assistance — Beneficiary Selection, Instalments & Grievance",
         "PMAY-Gramin (MoRD) provides financial assistance (₹1.20 lakh in plain areas, ₹1.30 lakh in hilly/IAP areas + 90-95 days MGNREGA unskilled wages + Swachh Bharat toilet convergence) via DBT instalments to houseless/kutcha-house rural families selected from SECC-2011/Awaas+ verified by Gram Sabha. PMAY-Urban (MoHUA) supports EWS/LIG/MIG urban families via BLC/AHP/Interest Subsidy. ZERO fee or commission is payable to Gram Pradhan/officials. Portals: pmayg.nic.in & pmaymis.gov.in.",
         "PMAY-G gives ₹1.20L–₹1.30L + MGNREGA labour for rural pucca houses; report wrongful deletion or bribe to BDO/Jansunwai/Lok Shikayat.",
         ["pmay", "pmay gramin", "pmay urban", "awaas plus", "1.20 lakh"], ["प्रधानमंत्री आवास योजना"],
         "Eligible houseless / 0-1-2 kutcha-room families meeting Awaas+ / PMAY-U criteria.", ["Families owning pucca house, motorized 3/4-wheeler, or exceeding exclusion thresholds are ineligible."], "2016-11-20", None, True, True),

        ("scheme-ayushman", "src-welfare-schemes-central", "scheme", "government_welfare", "ayushman_bharat", "India",
         "Ayushman Bharat — Pradhan Mantri Jan Arogya Yojana (AB PM-JAY & 70+ Vaya Vandana)", "NHA Operational Guidelines", "Ayushman Bharat PM-JAY — ₹5 Lakh Cashless Hospitalization & 70+ Universal Cover",
         "AB PM-JAY provides ₹5,00,000 per family per year completely cashless secondary and tertiary hospitalization across empanelled public and private hospitals nationwide with NO cap on family size, age, or pre-existing diseases (plus 3 days pre-hospitalization & 15 days post-hospitalization). Covers SECC/AAY/eligible state-expanded NFSA families AND universally covers ALL Indian citizens aged 70+ regardless of income (Ayushman Vaya Vandana Card). Empanelled hospitals are strictly prohibited from demanding extra money. Helpline: 14555; Grievance: cgrms.pmjay.gov.in; Eligibility: beneficiary.nha.gov.in.",
         "₹5 lakh/year 100% cashless hospital cover for eligible families & ALL 70+ citizens; report hospital refusal or extra fee demand immediately on 14555.",
         ["ayushman bharat", "pm-jay", "5 lakh cashless", "14555", "vaya vandana 70 plus"], ["आयुष्मान भारत कार्ड"],
         "Eligible beneficiaries & all 70+ citizens across India.", ["OPD consultations and unapproved cosmetic procedures are outside inpatient PM-JAY packages."], "2018-09-23", None, True, True),

        ("scheme-nsap-pensions", "src-welfare-schemes-central", "scheme", "government_welfare", "social_pensions", "India",
         "National Social Assistance Programme (NSAP) & UP/Bihar State Social Security Pensions", "IGNOAPS / IGNWPS / IGNDPS Guidelines", "Old-Age, Widow & Disability Pensions — Eligibility, State Top-Ups & KYC Restoration",
         "NSAP comprises Indira Gandhi National Old Age Pension Scheme (IGNOAPS — BPL citizens aged 60+), Indira Gandhi National Widow Pension Scheme (IGNWPS — BPL widows aged 40–79; state schemes like UP Nirashrit Mahila & Bihar Laxmibai cover 18+ widows!), and Indira Gandhi National Disability Pension Scheme (IGNDPS — 80%+ severe disability; state schemes cover 40%+ disability!). Central contribution is topped up by State Governments (UP: sspy-up.gov.in; Bihar: sspmis.bihar.gov.in). Credit requires active Aadhaar-NPCI bank DBT seeding and periodic e-KYC.",
         "Monthly DBT pension for elderly, widows, and persons with disabilities; check UP SSPY / Bihar SSPMIS & bank NPCI seeding if stopped.",
         ["nsap", "old age pension", "widow pension", "disability pension", "sspy up", "sspmis bihar"], ["वृद्धावस्था पेंशन", "विधवा पेंशन", "दिव्यांग पेंशन"],
         "Eligible BPL / state-income-criteria elderly, widows, and PwDs.", ["State monthly payout rates are revised periodically by state budgets; verify current state rate on official portal."], "1995-08-15", None, True, True),

        ("scheme-pmfby", "src-welfare-schemes-central", "scheme", "government_welfare", "crop_insurance", "India",
         "Pradhan Mantri Fasal Bima Yojana (PMFBY)", "Revised Operational Guidelines", "PMFBY Crop Insurance — 2%/1.5% Premium, 72-Hour Loss Reporting & DGRC Grievance",
         "PMFBY covers food/oilseed crops (max 2% Kharif / 1.5% Rabi farmer premium) and commercial/horticultural crops (5% premium) against prevented sowing, standing crop loss (flood/drought/hail/cyclone), post-harvest losses (14 days), and localized calamities. CRITICAL: Farmers MUST report localized calamities/post-harvest losses within 72 HOURS via Crop Insurance App, Krishi Rakshak Helpline 14447, pmfby.gov.in, or bank/agriculture office. Disputes go to District Level Grievance Redressal Committee (DGRC headed by District Collector) -> State Committee (SGRC) -> Consumer Commission. (Note: Bihar operates Bihar Rajya Fasal Sahayata Yojana — state scheme without farmer premium via esahkari.bih.nic.in!)",
         "Report localized crop loss within 72 hours on 14447/PMFBY app; note Bihar runs state Bihar Rajya Fasal Sahayata Yojana.",
         ["pmfby", "crop insurance", "14447", "72 hours", "bihar fasal sahayata"], ["प्रधानमंत्री फसल बीमा योजना", "बिहार फसल सहायता योजना"],
         "Participating states under PMFBY (UP participates; Bihar operates state Fasal Sahayata Yojana — always check current state notification).", [], "2016-02-18", None, True, True),

        # --- UP & BIHAR REVENUE TERMINOLOGY, PORTALS & STATE REFERENCE RULES ---
        ("up-land-terminology", "src-up-revenue-portals", "definition", "land_property", "revenue_terminology", "Uttar Pradesh",
         "Uttar Pradesh Revenue Code, 2006 & Board of Revenue", "Glossary & Official Portals",
         "Uttar Pradesh Land Record Terminology (Khasra, Khatauni, Gata, Bhumidhar, Lekhpal, Kanungo, Varasat, Pa-Ka-11)",
         "UP Land Record Terms: (1) Khasra / Gata: Individual surveyed agricultural plot number with crop/area/irrigation record (maintained annually by Lekhpal). (2) Khatauni: Official Record of Rights (RoR) grouping all Khasra/Gata plots held by a tenure-holder family under one Khata number, showing Bhumidhar names, fractional shares (Ansh), court orders, and bank loans (Bandhak) — view free at upbhulekh.gov.in. (3) Bhumidhar with Transferable Rights (Sankramaniya): full owner able to sell/mortgage/bequeath. (4) Bhumidhar with Non-Transferable Rights (Asankramaniya): restricted Patta holder until statutory ripening. (5) Bhu-Naksha / Shajra: Village cadastral map at upbhunaksha.gov.in. (6) Varasat / Pa-Ka-11: Undisputed succession mutation after holder's death at vaad.up.nic.in. (7) Revenue Hierarchy: Lekhpal -> Revenue Inspector (Kanungo) -> Naib Tehsildar -> Tehsildar -> SDM (Sub-Divisional Officer) -> Collector/ADM -> Commissioner -> Board of Revenue (Prayagraj/Lucknow).",
         "Complete plain-language reference to UP Khasra, Khatauni, Gata, Bhumidhar, Varasat, and official UP Bhulekh/Vaad portals.",
         ["khasra", "khatauni", "gata", "bhumidhar", "lekhpal", "varasat", "upbhulekh", "vaad"], ["खसरा", "खतौनी", "गाटा", "भूमिधर", "वरासत"],
         "Applies to agricultural/revenue land in Uttar Pradesh.", [], "2016-02-11", None, True, True),

        ("bihar-land-terminology", "src-bihar-revenue-portals", "definition", "land_property", "revenue_terminology", "Bihar",
         "Bihar Land Mutation Act, 2011 & Bihar Land Disputes Resolution Act, 2009", "Glossary & Official Portals",
         "Bihar Land Record Terminology (Jamabandi, Register-II, Khesra, Khata, Khatiyan, Kewala, Parimarjan Plus, CO, DCLR)",
         "Bihar Land Record Terms: (1) Khatiyan: Original cadastral/revisional survey Record of Rights. (2) Khata & Khesra: Khata is the tenant's/raiyat's account number; Khesra is the specific individual plot number. (3) Jamabandi (Register-II): Running tenant revenue ledger recording current raiyat name, land area, and annual land rent (Lagan/Malguzari) — view & pay online at biharbhumi.bihar.gov.in. (4) Kewala / Kabala: Registered Sale Deed. (5) Basgit Parcha: Homestead land allotment slip for landless families. (6) Parimarjan Plus: Online portal on biharbhumi.bihar.gov.in for digitizing missing Jamabandi or correcting name/Khesra/area errors. (7) LPC: Land Possession Certificate issued online by Circle Officer. (8) Revenue Hierarchy: Rajaswa Karmchari -> Circle Inspector (CI) -> Circle Officer (CO / Anchal Adhikari) -> DCLR (Deputy Collector Land Reforms) -> Additional Collector (ADM) / Collector -> Divisional Commissioner -> Bihar Land Tribunal (Patna).",
         "Complete plain-language reference to Bihar Jamabandi, Khesra, Khata, Khatiyan, Parimarjan Plus, CO/DCLR hierarchy, and biharbhumi.bihar.gov.in.",
         ["jamabandi", "register 2", "khesra", "khatiyan", "kewala", "parimarjan plus", "dclr", "bihar bhumi"], ["जमाबंदी", "खेसरा", "खतियान", "केवाला", "परिमार्जन"],
         "Applies to land records and revenue disputes in Bihar.", [], "2012-02-16", None, True, True),

        ("bihar-rent-control-1982", "src-bihar-rent-moneylending-ref", "statute", "tenancy_rera", "bihar_tenancy", "Bihar",
         "Bihar Buildings (Lease, Rent and Eviction) Control Act, 1982", "Sections 5, 10, 11, 15",
         "Bihar Rent Control Act, 1982 — Fair Rent, Essential Amenities & Eviction Grounds",
         "Key citizen provisions of Bihar Buildings (Lease, Rent & Eviction) Control Act, 1982: (1) Section 5: Fair rent determination by House Controller (SDM). (2) Section 10: Landlord strictly prohibited from cutting off or withholding essential amenities (water, electricity, passage, sanitary facilities); tenant may apply to House Controller for immediate restoration. (3) Section 11: Tenant cannot be evicted except by Civil Court decree on statutory grounds—breach of tenancy, subletting without consent, 2 consecutive months' rent default, landlord's bona fide personal necessity, or expiry of fixed-term lease. (4) Section 15: During eviction suit, tenant must deposit arrears and month-to-month current rent on court order.",
         "Protects Bihar tenants from illegal eviction or water/electricity cut (S.10) while giving landlords clear statutory eviction grounds (S.11).",
         ["bihar rent control", "bbc act 1982", "section 10 amenities", "section 11 eviction", "house controller"], ["बिहार किरायेदारी कानून", "मकान मालिक बिहार"],
         "Applies to urban areas of Bihar notified under the 1982 Act.", ["Verify local municipal applicability & written lease clauses."], "1983-01-31", None, True, False),

        ("bihar-moneylenders-1974", "src-bihar-rent-moneylending-ref", "statute", "banking_cyber_fraud", "bihar_moneylending", "Bihar",
         "Bihar Money Lenders Act, 1974", "Sections 4, 7, 8, 12",
         "Bihar Money Lenders Act, 1974 — Registration Requirement, Interest Cap & Protection of Rural Borrowers",
         "Key provisions of Bihar Money Lenders Act, 1974: (1) Mandatory registration of every professional moneylender with the Anchal Adhikari / Registrar. (2) Bar on Suits (Section 8): No court shall entertain a recovery suit by an unregistered moneylender. (3) Interest Ceiling & Damdupat Rule (Section 11): Statutory cap on interest rates (e.g., max 12% secured / 18% unsecured under state limits) and total interest recovered cannot exceed principal (Damdupat). (4) Automatic Redemption of Usufructuary Mortgage of Agricultural Land (Section 12): Statutory protection after 7 years of usufructuary mortgage of raiyati agricultural land in Bihar!",
         "Protects Bihar farmers and borrowers from unregistered moneylenders, crushing interest rates, and permanent loss of mortgaged agricultural land.",
         ["bihar money lenders act", "section 12 bihar", "damdupat", "unregistered moneylender"], ["बिहार साहूकार महाजन कानून"],
         "Applies to private moneylending in Bihar (excludes banks/cooperative societies/RBI-regulated NBFCs).", [], "1975-03-20", None, True, False),

        ("up-bihar-min-wages-framework", "src-up-bihar-labour-minwages", "notification", "labour_wages", "minimum_wages_up_bihar", "India",
         "UP & Bihar Minimum Wages Notifications (Minimum Wages Act, 1948 / Code on Wages, 2019)", "Semi-Annual VDA Revision Framework (April & October)",
         "Uttar Pradesh & Bihar Minimum Wage Structure, Skill Categories & Verification",
         "Both Uttar Pradesh (uplabour.gov.in) and Bihar (state.bihar.gov.in/labour) notify minimum daily and monthly wages across 4 skill categories—Unskilled (Akushal), Semi-Skilled (Ardh-Kushal), Skilled (Kushal), and Highly Skilled / Clerical—with mandatory Variable Dearness Allowance (VDA) revised twice every year effective 1 April and 1 October based on Consumer Price Index (CPI). Paying below the notified rate is illegal even with worker consent (Minimum Wages Act S.25; PUDR Asiad SC 1982). Because VDA changes every 6 months, citizens and employers must verify the exact current rupee table on uplabour.gov.in or state.bihar.gov.in/labour before calculating arrears. Complaints go to District Assistant Labour Commissioner (UP) or Block Labour Enforcement Officer / District Labour Superintendent (Bihar).",
         "UP & Bihar revise minimum wages twice yearly (April & October VDA) by skill category; check uplabour.gov.in / state.bihar.gov.in/labour for current rates.",
         ["up minimum wage", "bihar minimum wage", "vda april october", "unskilled skilled", "labour commissioner"], ["उत्तर प्रदेश न्यूनतम मजदूरी", "बिहार न्यूनतम मजदूरी"],
         "Applies to scheduled employments across Uttar Pradesh & Bihar.", ["Exact rupee figures update every April 1 and October 1 via state gazette VDA circulars — never hardcode stale figures as current."], "2024-04-01", None, True, True),

        ("electricity-consumer-rules-2020", "src-electricity-consumer-rules-2020", "rule", "electricity_utilities", "consumer_rights_rules", "India",
         "Electricity (Rights of Consumers) Rules, 2020 (amended 2023/2024)", "Rules 4, 5, 6, 7, 10, 13, 14, 15",
         "Electricity (Rights of Consumers) Rules, 2020 — Guaranteed Timelines, Smart Meter Testing & Automatic Compensation",
         "Key binding consumer rights nationwide under Electricity (Rights of Consumers) Rules, 2020: (1) New Connection / Modification (Rule 4): max 3 days in metros, 7 days in municipal areas, 15–30 days in rural areas. (2) Metering (Rule 5): No connection without meter; on consumer complaint of fast/defective meter, DISCOM MUST test within 30 days and provide test report; if smart meter shows unexpected spike, consumer can demand check-meter. (3) Billing (Rule 6): Minimum 2 provisional bills cap; bill must be served >=10 days before due date; >60-day billing delay gets 2–5% rebate. (4) Guaranteed Compensation (Rule 13): Automatic bill credit for connection delay, faulty meter replacement delay, or prolonged outages. (5) CGRF (Rule 15): Multi-tier CGRF with consumer representative and 30-day appeal to State Electricity Ombudsman.",
         "Binding national rights for electricity consumers covering new connection deadlines, check-meter testing, bill rebates, and CGRF/Ombudsman.",
         ["electricity consumer rules 2020", "check meter", "cgrf", "automatic compensation", "billing rebate"], ["बिजली उपभोक्ता अधिकार नियम 2020"],
         "Applies to all DISCOMs nationwide (UPPCL, NBPDCL, SBPDCL, etc.).", [], "2020-12-31", None, True, True),

        ("irdai-insurance-ombudsman-2017", "src-irdai-bima-bharosa", "rule", "banking_cyber_fraud", "insurance_ombudsman", "India",
         "Insurance Ombudsman Rules, 2017 (amended 2021) & IRDAI Policyholders' Interests Regulations, 2024", "Rules 13, 14, 17; 30-Day Free Look",
         "IRDAI Insurance Ombudsman — Free Adjudication up to ₹50 Lakh & Policyholder Rights",
         "Under Insurance Ombudsman Rules, 2017 (as amended): (1) Scope: Individual, sole proprietorship, and micro-enterprise policyholders can complain FREE of charge for partial/total claim repudiation, delay in settlement, policy mis-selling, premium disputes, or non-issuance of policy up to ₹50,00,000 (₹50 lakh). (2) Prerequisite: First complain to insurer's Grievance Redressal Officer (GRO) and wait 30 days (or upon rejection). (3) Filing Deadline: Within 1 year of insurer's rejection/final reply via cioins.co.in or regional office (Lucknow covers UP/Uttarakhand; Patna covers Bihar/Jharkhand). (4) Binding Award: Must be complied with by insurer within 30 days; policyholder remains free to approach Consumer Commission if dissatisfied. (5) IRDAI 2024 Regulations: Mandatory 30-day Free-Look cancellation period on all life/health policies; cashless discharge authorization target within 3 hours.",
         "Free Insurance Ombudsman adjudication up to ₹50 lakh (Lucknow for UP, Patna for Bihar) + 30-day free-look cancellation under IRDAI 2024.",
         ["insurance ombudsman", "50 lakh", "bima bharosa", "cioins", "30 day free look", "cashless 3 hours"], ["बीमा लोकपाल नियम", "बीमा भरोसा"],
         "Personal lines, sole proprietorships, and micro-enterprises up to ₹50 lakh.", ["Claims above ₹50 lakh or already pending before Consumer Commission/Court go to Consumer Commission/Civil Court."], "2017-04-25", None, True, True),

        ("up-tenancy-2021-core", "src-up-revenue-portals", "statute", "tenancy_rera", "up_tenancy_2021", "Uttar Pradesh",
         "Uttar Pradesh Regulation of Urban Premises Tenancy Act, 2021 (UP Act 16 of 2021)", "Sections 4, 11, 20, 21, 23 & 35",
         "UP Urban Tenancy Act, 2021 — Written Agreement, 2-Month Security Deposit Cap, Essential Supplies & Eviction",
         "Key citizen provisions of UP Regulation of Urban Premises Tenancy Act, 2021 (note: official India Code PDF is image-scanned; verified statutory reference): (1) Section 4: Written tenancy agreement required with intimation to Rent Authority within 2 months. (2) Section 11: Security deposit strictly CAPPED at maximum 2 months' rent for residential premises (6 months for non-residential) and MUST be refunded by landlord on vacating after lawful arrears/damage deduction. (3) Section 20: Landlord strictly barred from cutting off or withholding essential water/electricity/sanitation supply; Rent Authority can restore immediately and fine landlord. (4) Section 21: Lawful eviction via Rent Authority (60-day disposal target) for 2 consecutive months' rent default, misuse, structural repair, or bona fide landlord need. (5) Section 23: Overstaying tenant after valid termination pays 2x rent (first 2 months) and 4x rent thereafter. (6) Section 35: Appeal against Rent Authority lies to Rent Tribunal (District Judge) within 30 days.",
         "UP Tenancy Act 2021 caps residential security deposit at 2 months' rent (S.11), bans cutting water/electricity (S.20), and provides 60-day Rent Authority adjudication (S.21).",
         ["up tenancy act 2021", "section 11", "2 months security deposit", "section 20 essential supply", "rent authority up"], ["यूपी किरायेदारी कानून 2021", "सिक्योरिटी डिपॉजिट 2 माह"],
         "Applies to urban residential & commercial premises in Uttar Pradesh.", ["Official India Code PDF (english_16_of_2021.pdf) is scanned image-only; verify latest UP rules before filing."], "2021-01-11", None, True, False),

        ("cybercrime-i4c-1930-workflow", "src-cybercrime-i4c", "notification", "banking_cyber_fraud", "cybercrime_reporting", "India",
         "National Cyber Crime Reporting Portal (cybercrime.gov.in) & 1930 Citizen Financial Cyber Fraud Reporting System (I4C, MHA)", "Golden Hour Lien Freeze Protocol",
         "How 1930 Financial Cyber Fraud Reporting & Real-Time Transaction Freeze Works",
         "Operated by Indian Cyber Crime Coordination Centre (I4C), Ministry of Home Affairs: When a citizen reports UPI, IMPS, NEFT, card, or wallet fraud on 1930 or cybercrime.gov.in with exact 12-digit UTR/RRN, date/time, amount, and fraudster account/UPI, an automated multi-bank alert flows instantly to the beneficiary bank and downstream hop banks to put a debit freeze/lien on the stolen funds before cash-out. Victims receive an Acknowledgement Number via SMS, which is routed to the local Cyber Crime Police Station for FIR registration. Remember: (1) Golden Hour (first 1–2 hours) yields highest freeze recovery; (2) Also notify YOUR bank within 3 working days for RBI 2017 Zero-Liability protection; (3) Frozen funds are returned to victim's account upon Judicial Magistrate release order (BNSS S.497) or designated Lok Adalat order.",
         "Call 1930 immediately with UTR for real-time multi-bank money freeze, then claim RBI Zero Liability & Magistrate release order.",
         ["1930", "i4c", "cybercrime.gov.in", "golden hour", "lien freeze", "utr"], ["साइबर हेल्पलाइन 1930 प्रक्रिया"],
         "Applies to all online financial frauds across India 24x7.", ["For non-financial cybercrimes (stalking, morphing, hacking), report online on cybercrime.gov.in under 'Other Cyber Crime' or 'Women/Child Crime'."], "2021-06-17", None, True, True),
    ]

    return [make_rec(*it) for it in items]


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    recs = build_supplemental()
    OUT.write_text(json.dumps(recs, indent=2, ensure_ascii=False))
    print(f"Wrote {len(recs)} supplemental statutory/scheme/state records -> {OUT}")


if __name__ == "__main__":
    main()
