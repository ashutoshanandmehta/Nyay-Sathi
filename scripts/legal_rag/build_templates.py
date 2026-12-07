"""Generate 26 bilingual (English + Hindi) citizen complaint and application templates
with strict [PLACEHOLDER] fields and verified statutory references (Section 8).

Never fabricates user facts; stored as knowledge_type='complaint_template' in
public.legal_knowledge with review_status='ai_structured_unreviewed'.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "legal_rag" / "templates_26.json"
VERIFIED_AT = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def make_template(
    tid: str,
    domain: str,
    subdomain: str,
    jurisdiction: str,
    title: str,
    act_name: str,
    section_locator: str,
    summary: str,
    keywords: list[str],
    synonyms: list[str],
    en_body: str,
    hi_body: str,
    placeholders: list[str],
    official_url: str,
) -> dict:
    full_text = f"ENGLISH TEMPLATE:\n{en_body.strip()}\n\nHINDI TEMPLATE (हिंदी प्रारूप):\n{hi_body.strip()}"
    return {
        "record_id": f"tpl-{tid}",
        "source_id": "src-templates-v2",
        "knowledge_type": "complaint_template",
        "domain": domain,
        "subdomain": subdomain,
        "jurisdiction": jurisdiction,
        "act_name": act_name,
        "section_locator": section_locator,
        "title": title,
        "original_text": full_text,
        "plain_summary": summary,
        "keywords": keywords,
        "regional_synonyms": synonyms,
        "applicability_conditions": "Use placeholders strictly with true, verifiable personal facts. Do not sign or submit without verifying dates, authority address, and attached documents.",
        "exceptions": ["This is a general informational draft template (not lawyer-reviewed legal advice). Seek advocate or DLSA review for contested court pleadings."],
        "related_record_ids": [],
        "structured_data": {
            "template_id": tid,
            "languages": ["en", "hi"],
            "placeholders": placeholders,
            "official_reference_url": official_url,
            "english_template": en_body.strip(),
            "hindi_template": hi_body.strip(),
        },
        "effective_from": "2024-07-01" if "BNSS" in act_name or "BNS" in act_name else None,
        "effective_until": None,
        "date_independent": True,
        "is_active": True,
        "review_status": "ai_structured_unreviewed",
        "last_verified_at": VERIFIED_AT,
        "content_hash": hashlib.sha256(full_text.encode("utf-8")).hexdigest(),
        "corpus_version": "v2.0",
    }


def build_templates() -> list[dict]:
    specs = [
        # 1. Written Police Complaint / FIR (BNSS S.173)
        ("police-fir-bnss-173", "police_criminal", "fir_registration", "India",
         "Bilingual Police Complaint for FIR / Zero FIR Registration (BNSS Section 173)",
         "Bharatiya Nagarik Suraksha Sanhita, 2023", "Section 173(1)",
         "Written application to SHO/Officer-in-Charge for registering a cognizable FIR or Zero FIR and obtaining a free copy.",
         ["fir", "zero fir", "police complaint", "bnss 173", "sho", "cognizable"],
         ["थाना शिकायत", "एफआईआर आवेदन", "thana application", "report likhwane ka aavedan"],
         """To,
The Station House Officer (SHO),
Police Station [POLICE_STATION_NAME], District [DISTRICT], [STATE].

Date: [DATE]
Subject: Written Complaint for Registration of FIR / Zero FIR under Section 173(1) of BNSS, 2023 regarding [BRIEF_OFFENCE_TYPE].

Sir/Madam,
1. I, [COMPLAINANT_NAME], S/o / D/o / W/o [PARENT_OR_SPOUSE_NAME], aged [AGE] years, residing at [FULL_ADDRESS], Mobile: [MOBILE_NUMBER], submit this complaint regarding a cognizable offence committed on [INCIDENT_DATE] at about [INCIDENT_TIME] at [INCIDENT_LOCATION].
2. Brief facts of the incident: [CHRONOLOGICAL_FACTS_WITHOUT_EXAGGERATION].
3. Details of accused (if known): [ACCUSED_NAME_AND_ADDRESS_OR_UNKNOWN].
4. Witnesses / Evidence available: [WITNESS_NAMES_AND_EVIDENCE_LIST_EG_MLC_CCTV_RECEIPTS].
5. Request: Kindly register an FIR (or Zero FIR irrespective of territorial jurisdiction under Section 173(1) BNSS, 2023), investigate the matter, ensure my safety, and provide me a free copy of the FIR under Section 173(2) BNSS, 2023.

Enclosures: [LIST_OF_ATTACHMENTS]
Yours faithfully,
[SIGNATURE]
[COMPLAINANT_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
थाना प्रभारी महोदय,
थाना [POLICE_STATION_NAME], जिला [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: भारतीय नागरिक सुरक्षा संहिता (BNSS), 2023 की धारा 173(1) के अंतर्गत एफआईआर / जीरो एफआईआर दर्ज करने हेतु प्रार्थना-पत्र।

महोदय/महोदया,
1. मैं [COMPLAINANT_NAME], पिता/पति [PARENT_OR_SPOUSE_NAME], आयु [AGE] वर्ष, निवासी [FULL_ADDRESS], मोबाइल [MOBILE_NUMBER], निवेदन करता/करती हूँ कि दिनांक [INCIDENT_DATE] को समय लगभग [INCIDENT_TIME] स्थान [INCIDENT_LOCATION] पर निम्नलिखित संज्ञेय अपराध घटित हुआ।
2. घटना का संक्षिप्त विवरण: [CHRONOLOGICAL_FACTS_WITHOUT_EXAGGERATION]।
3. आरोपी का विवरण (यदि ज्ञात हो): [ACCUSED_NAME_AND_ADDRESS_OR_UNKNOWN]।
4. उपलब्ध साक्ष्य एवं गवाह: [WITNESS_NAMES_AND_EVIDENCE_LIST_EG_MLC_CCTV_RECEIPTS]।
5. प्रार्थना: कृपया BNSS धारा 173(1) के तहत मेरी एफआईआर / जीरो एफआईआर दर्ज कर निष्पक्ष जांच करने तथा धारा 173(2) के तहत एफआईआर की निःशुल्क प्रति उपलब्ध कराने की कृपा करें।

संलग्नक: [LIST_OF_ATTACHMENTS]
प्रार्थी/प्रार्थिनी,
[SIGNATURE]
[COMPLAINANT_NAME] | [MOBILE_NUMBER]""",
         ["POLICE_STATION_NAME", "DISTRICT", "STATE", "DATE", "BRIEF_OFFENCE_TYPE", "COMPLAINANT_NAME", "PARENT_OR_SPOUSE_NAME", "AGE", "FULL_ADDRESS", "MOBILE_NUMBER", "INCIDENT_DATE", "INCIDENT_TIME", "INCIDENT_LOCATION", "CHRONOLOGICAL_FACTS_WITHOUT_EXAGGERATION", "ACCUSED_NAME_AND_ADDRESS_OR_UNKNOWN", "WITNESS_NAMES_AND_EVIDENCE_LIST_EG_MLC_CCTV_RECEIPTS", "LIST_OF_ATTACHMENTS"],
         "https://www.ncrb.mha.gov.in/uploads/SankalanPortal/DownloadPDF/BNSS2023.pdf"),

        # 2. Escalation to SP on FIR Refusal (BNSS S.173(4))
        ("police-sp-refusal-bnss-173-4", "police_criminal", "fir_refusal", "India",
         "Bilingual Complaint to Superintendent of Police (SP) for Refusal to Register FIR (BNSS Section 173(4))",
         "Bharatiya Nagarik Suraksha Sanhita, 2023", "Section 173(4)",
         "Written application by post/in person to SP/SSP/DCP when the police station refuses to register an FIR.",
         ["sp complaint", "fir refused", "bnss 173(4)", "police inaction", "registered post"],
         ["एसपी को शिकायत", "थाना रिपोर्ट नहीं लिख रहा", "sp ko application"],
         """To,
The Superintendent of Police / Senior Superintendent of Police / DCP,
District [DISTRICT], [STATE].
(Sent by Registered Post AD / Speed Post / Hand Delivery with Receiving)

Date: [DATE]
Subject: Application under Section 173(4) of BNSS, 2023 against Refusal to Register FIR by Police Station [POLICE_STATION_NAME].

Sir/Madam,
1. I, [COMPLAINANT_NAME], residing at [FULL_ADDRESS], Mobile: [MOBILE_NUMBER], approached Police Station [POLICE_STATION_NAME] on [DATE_VISITED_STATION] with a written complaint disclosing cognizable offences committed on [INCIDENT_DATE].
2. The Officer-in-Charge refused to register the FIR (copy of written complaint attached as Annexure-A).
3. Brief facts of the cognizable offence: [BRIEF_FACTS].
4. Under Section 173(4) of BNSS, 2023, I humbly request you to direct immediate registration of FIR and investigation, or investigate the matter yourself, and intimate the action taken.

Enclosures: Copy of complaint dated [DATE_VISITED_STATION], supporting evidence [EVIDENCE_LIST].
Yours faithfully,
[SIGNATURE] | [COMPLAINANT_NAME]""",
         """सेवा में,
पुलिस अधीक्षक / वरिष्ठ पुलिस अधीक्षक महोदय,
जिला [DISTRICT], [STATE]।
(रजिस्टर्ड डाक / स्पीड पोस्ट / प्राप्ति रसीद सहित)

दिनांक: [DATE]
विषय: थाना [POLICE_STATION_NAME] द्वारा एफआईआर दर्ज न करने पर BNSS, 2023 की धारा 173(4) के अंतर्गत प्रार्थना-पत्र।

महोदय,
1. मैं [COMPLAINANT_NAME], निवासी [FULL_ADDRESS], मोबाइल [MOBILE_NUMBER], दिनांक [DATE_VISITED_STATION] को थाना [POLICE_STATION_NAME] में दिनांक [INCIDENT_DATE] की संज्ञेय घटना की लिखित शिकायत लेकर गया/गई थी, किन्तु थाने द्वारा एफआईआर दर्ज नहीं की गई (शिकायत प्रति संलग्नक-अ)।
2. घटना का संक्षिप्त विवरण: [BRIEF_FACTS]।
3. अतः BNSS धारा 173(4) के अंतर्गत निवेदन है कि संबंधित थाने को तत्काल एफआईआर दर्ज कर निष्पक्ष जांच करने का आदेश देने की कृपा करें।

संलग्नक: पूर्व लिखित शिकायत प्रति एवं साक्ष्य [EVIDENCE_LIST]।
भवदीय/भवदीया,
[SIGNATURE] | [COMPLAINANT_NAME]""",
         ["DISTRICT", "STATE", "DATE", "POLICE_STATION_NAME", "COMPLAINANT_NAME", "FULL_ADDRESS", "MOBILE_NUMBER", "DATE_VISITED_STATION", "INCIDENT_DATE", "BRIEF_FACTS", "EVIDENCE_LIST"],
         "https://www.ncrb.mha.gov.in/uploads/SankalanPortal/DownloadPDF/BNSS2023.pdf"),

        # 3. Land Encroachment Complaint to SDM / Tehsildar / DCLR
        ("land-encroachment-sdm", "land_property", "encroachment", "India",
         "Bilingual Complaint for Land Encroachment / Illegal Occupation (SDM / Tehsildar / DCLR)",
         "UP Revenue Code 2006 / Bihar BLDR Act 2009 / BNSS Section 164", "Section 24, 67, 134 / BLDR S.4 / BNSS S.164",
         "Application to Revenue Authority / SDM reporting illegal occupation or boundary encroachment on private or public land.",
         ["land encroachment", "illegal occupation", "kabza", "sdm", "tehsildar", "dclr", "bnss 164"],
         ["जमीन कब्जा शिकायत", "अवैध कब्जा आवेदन", "zameen kabza application"],
         """To,
The Sub-Divisional Magistrate (SDM) / Tehsildar / DCLR,
Tehsil / Sub-Division [TEHSIL_OR_SUBDIVISION], District [DISTRICT], [STATE].

Date: [DATE]
Subject: Application regarding Illegal Encroachment / Dispossession of Land (Khata/Khasra/Khesra No. [PLOT_NUMBERS], Village [VILLAGE_NAME]).

Sir/Madam,
1. I, [APPLICANT_NAME], S/o / D/o / W/o [PARENT_NAME], resident of [ADDRESS], am the recorded tenure-holder / co-sharer of land bearing Khata No. [KHATA_NO], Khasra/Khesra No. [PLOT_NUMBERS], area [AREA], situated in Mauza/Village [VILLAGE_NAME] (copy of latest Khatauni / Jamabandi attached).
2. On [ENCROACHMENT_DATE], [OPPOSITE_PARTY_NAME_AND_ADDRESS] unlawfully encroached upon / attempted to dispossess me from [EXTENT_OF_ENCROACHMENT], creating an imminent apprehension of breach of peace.
3. Prayer: Kindly direct revenue demarcation/spot inspection, initiate eviction/restoration proceedings under applicable state land law (UP Revenue Code / Bihar BLDR Act), and pass preventive orders under Section 164 BNSS, 2023 where apprehension of breach of peace exists.

Enclosures: Khatauni/Jamabandi, Sale Deed/Patta, Revenue Map, Site Photos.
Yours faithfully,
[SIGNATURE] | [APPLICANT_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
उपजिलाधिकारी (SDM) / तहसीलदार / भूमि सुधार उप समाहर्ता (DCLR),
तहसील/अनुमंडल [TEHSIL_OR_SUBDIVISION], जिला [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: ग्राम [VILLAGE_NAME] स्थित भूमि खाता संख्या [KHATA_NO], खसरा/खेसरा संख्या [PLOT_NUMBERS] पर अवैध कब्जा हटाने एवं सीमांकन हेतु प्रार्थना-पत्र।

महोदय,
1. मैं [APPLICANT_NAME], पिता/पति [PARENT_NAME], निवासी [ADDRESS], ग्राम [VILLAGE_NAME] स्थित भूमि खाता [KHATA_NO], खसरा/खेसरा [PLOT_NUMBERS], रकबा [AREA] का वैध खातेदार/रैयत हूँ (नवीनतम खतौनी/जमाबंदी संलग्न)।
2. दिनांक [ENCROACHMENT_DATE] को [OPPOSITE_PARTY_NAME_AND_ADDRESS] द्वारा मेरी उक्त भूमि के [EXTENT_OF_ENCROACHMENT] भाग पर अवैध कब्जा कर लिया गया है, जिससे शांति भंग होने की आशंका है।
3. प्रार्थना: कृपया राजस्व टीम द्वारा स्थलीय जांच व पैमाइश कराकर अवैध कब्जा हटवाने तथा संबंधित राजस्व कानून एवं BNSS धारा 164 के तहत आवश्यक विधिक कार्यवाही करने की कृपा करें।

संलग्नक: खतौनी/जमाबंदी, बैनामा/पर्चा, नक्शा, फोटोग्राफ।
प्रार्थी,
[SIGNATURE] | [APPLICANT_NAME] | [MOBILE_NUMBER]""",
         ["TEHSIL_OR_SUBDIVISION", "DISTRICT", "STATE", "DATE", "PLOT_NUMBERS", "VILLAGE_NAME", "APPLICANT_NAME", "PARENT_NAME", "ADDRESS", "KHATA_NO", "AREA", "ENCROACHMENT_DATE", "OPPOSITE_PARTY_NAME_AND_ADDRESS", "EXTENT_OF_ENCROACHMENT", "MOBILE_NUMBER"],
         "https://upbhulekh.gov.in/"),

        # 4. Delayed Land Mutation Reminder / Escalation
        ("land-mutation-delay", "land_property", "mutation", "India",
         "Bilingual Application for Expeditious Disposal of Delayed Land Mutation (Dakhil-Kharij)",
         "UP Revenue Code, 2006 / Bihar Land Mutation Act, 2011", "UP S.34-35 / Bihar Mutation Act S.6-7",
         "Written reminder/escalation to Tehsildar/SDM (UP) or Circle Officer/DCLR (Bihar) when mutation exceeds statutory timeline.",
         ["mutation", "dakhil kharij", "delayed", "tehsildar", "circle officer", "dclr"],
         ["दाखिल खारिज विलंब आवेदन", "mutation reminder"],
         """To,
The Tehsildar / Sub-Divisional Magistrate (UP) OR Circle Officer / DCLR (Bihar),
[OFFICE_NAME], District [DISTRICT], [STATE].

Date: [DATE]
Subject: Request for Time-Bound Disposal of Pending Mutation (Dakhil-Kharij) Case No. [CASE_OR_APPLICATION_NO].

Sir/Madam,
1. I, [APPLICANT_NAME], applied for mutation (Dakhil-Kharij) on [APPLICATION_DATE] vide Case/Receipt No. [CASE_OR_APPLICATION_NO] based on [BASIS_REGISTERED_SALE_DEED_OR_SUCCESSION] dated [DEED_OR_DEATH_DATE] for Khata [KHATA_NO], Khasra/Khesra [PLOT_NO], Village [VILLAGE_NAME].
2. The statutory period for undisputed mutation disposal has elapsed, yet the application remains pending at [CURRENT_STAGE].
3. Request: Kindly direct verification and pass a reasoned mutation order expeditiously as mandated under state mutation law.

Enclosures: Mutation receipt, Registered deed / Death & Heir certificate, Khatauni/Jamabandi.
Yours faithfully,
[SIGNATURE] | [APPLICANT_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
तहसीलदार / उपजिलाधिकारी (यूपी) अथवा अंचलाधिकारी / DCLR (बिहार),
[OFFICE_NAME], जिला [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: लंबित दाखिल-खारिज वाद/आवेदन संख्या [CASE_OR_APPLICATION_NO] के समयबद्ध निस्तारण हेतु प्रार्थना-पत्र।

महोदय,
1. मैंने दिनांक [APPLICATION_DATE] को ग्राम [VILLAGE_NAME], खाता [KHATA_NO], खसरा/खेसरा [PLOT_NO] के दाखिल-खारिज हेतु आवेदन संख्या [CASE_OR_APPLICATION_NO] ([BASIS_REGISTERED_SALE_DEED_OR_SUCCESSION] दिनांक [DEED_OR_DEATH_DATE] के आधार पर) प्रस्तुत किया था।
2. निर्धारित समय-सीमा बीत जाने के बाद भी मामला [CURRENT_STAGE] स्तर पर लंबित है।
3. अनुरोध है कि कृपया जांच पूर्ण कराकर विधिसम्मत दाखिल-खारिज आदेश शीघ्र पारित करने की कृपा करें।

संलग्नक: आवेदन रसीद, बैनामा/मृत्यु एवं वरासत प्रमाण-पत्र, खतौनी/जमाबंदी।
प्रार्थी,
[SIGNATURE] | [APPLICANT_NAME] | [MOBILE_NUMBER]""",
         ["OFFICE_NAME", "DISTRICT", "STATE", "DATE", "CASE_OR_APPLICATION_NO", "APPLICANT_NAME", "APPLICATION_DATE", "BASIS_REGISTERED_SALE_DEED_OR_SUCCESSION", "DEED_OR_DEATH_DATE", "KHATA_NO", "PLOT_NO", "VILLAGE_NAME", "CURRENT_STAGE", "MOBILE_NUMBER"],
         "https://biharbhumi.bihar.gov.in/"),

        # 5. Land Demarcation (Paimaish / Medbandi) Application
        ("land-demarcation-paimaish", "land_property", "demarcation", "Uttar Pradesh",
         "Bilingual Application for Land Boundary Demarcation (Paimaish / Medbandi — UP Revenue Code S.24)",
         "Uttar Pradesh Revenue Code, 2006", "Section 24",
         "Formal request to Sub-Divisional Officer (SDM) for official survey and boundary pillar fixation.",
         ["demarcation", "paimaish", "medbandi", "section 24", "up revenue code", "sdm"],
         ["पैमाइश आवेदन", "मेड़बंदी प्रार्थना पत्र"],
         """To,
The Sub-Divisional Officer (SDM),
Tehsil [TEHSIL], District [DISTRICT], Uttar Pradesh.

Date: [DATE]
Subject: Application under Section 24 of U.P. Revenue Code, 2006 for Demarcation (Paimaish) of Gata/Khasra No. [GATA_NO], Village [VILLAGE_NAME].

Sir/Madam,
1. I, [APPLICANT_NAME], am the recorded Bhumidhar of Gata No. [GATA_NO], area [AREA], Village [VILLAGE_NAME], Pargana [PARGANA].
2. The boundary marks (med) between my holding and adjacent Gata Nos. [ADJACENT_GATA_NOS] have been disturbed/disputed.
3. I am ready to deposit the prescribed statutory demarcation fee (challan attached: [CHALLAN_DETAILS]).
4. Prayer: Kindly direct the Revenue Inspector (Kanungo) and Lekhpal to conduct formal demarcation after notice to adjoining tenure-holders and fix boundary pillars within the statutory timeframe.

Enclosures: Certified Khatauni, Certified Bhu-Naksha (Map), Fee Challan.
Yours faithfully,
[SIGNATURE] | [APPLICANT_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
उपजिलाधिकारी महोदय,
तहसील [TEHSIL], जिला [DISTRICT], उत्तर प्रदेश।

दिनांक: [DATE]
विषय: उ.प्र. राजस्व संहिता, 2006 की धारा 24 के अंतर्गत गाटा संख्या [GATA_NO], ग्राम [VILLAGE_NAME] की पैमाइश (मेड़बंदी) हेतु प्रार्थना-पत्र।

महोदय,
1. मैं [APPLICANT_NAME], ग्राम [VILLAGE_NAME], परगना [PARGANA] स्थित गाटा संख्या [GATA_NO], रकबा [AREA] का संक्रमणीय भूमिधर हूँ।
2. मेरी भूमि तथा समीपवर्ती गाटा संख्या [ADJACENT_GATA_NOS] की मेड़ें टूट/विवादित हो गई हैं।
3. मैं निर्धारित राजकीय शुल्क जमा कर चुका/चुकी हूँ (चालान विवरण: [CHALLAN_DETAILS])।
4. प्रार्थना: कृपया राजस्व निरीक्षक एवं लेखपाल को निर्देशित कर पड़ोसी खातेदारों को नोटिस देकर विधिवत पैमाइश व पत्थरगड्डी कराने की कृपा करें।

संलग्नक: प्रमाणित खतौनी, प्रमाणित भू-नक्शा, चालान।
प्रार्थी,
[SIGNATURE] | [APPLICANT_NAME] | [MOBILE_NUMBER]""",
         ["TEHSIL", "DISTRICT", "DATE", "GATA_NO", "VILLAGE_NAME", "APPLICANT_NAME", "AREA", "PARGANA", "ADJACENT_GATA_NOS", "CHALLAN_DETAILS", "MOBILE_NUMBER"],
         "https://upbhulekh.gov.in/"),

        # 6. Land Record Correction Application (UP S.38 / Bihar Parimarjan)
        ("land-record-correction", "land_property", "record_correction", "India",
         "Bilingual Application for Correction of Error in Khatauni / Jamabandi Land Records",
         "UP Revenue Code S.38 / Bihar Land Mutation Act S.9 & Parimarjan Plus", "Section 38 / Section 9",
         "Application to correct name spelling, Khata/Khesra number, area (Rakba), or missing entry in digitized land records.",
         ["record correction", "khatauni", "jamabandi", "parimarjan", "section 38", "clerical error"],
         ["खतौनी सुधार आवेदन", "जमाबंदी परिमार्जन आवेदन"],
         """To,
The Sub-Divisional Officer / Tehsildar (UP) OR Circle Officer (Bihar),
[OFFICE_NAME], District [DISTRICT], [STATE].

Date: [DATE]
Subject: Application for Correction of Clerical/Digitization Error in Khatauni / Jamabandi (Khata [KHATA_NO], Plot [PLOT_NO], Village [VILLAGE_NAME]).

Sir/Madam,
1. In the current computerized Khatauni / Jamabandi for Village [VILLAGE_NAME], Khata [KHATA_NO], Plot [PLOT_NO], an error has occurred: [INCORRECT_ENTRY].
2. As per the original/prior revenue record / registered deed dated [DOCUMENT_DATE], the correct entry should be: [CORRECT_ENTRY].
3. Request: Kindly verify the original Register-II / Khatauni and correct the record accordingly.

Enclosures: Copy of current online record, copy of old Khatauni/Jamabandi/Sale Deed/Lagan receipt, ID proof.
Yours faithfully,
[SIGNATURE] | [APPLICANT_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
उपजिलाधिकारी/तहसीलदार (यूपी) अथवा अंचलाधिकारी (बिहार),
[OFFICE_NAME], जिला [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: ग्राम [VILLAGE_NAME], खाता [KHATA_NO], खसरा/खेसरा [PLOT_NO] की खतौनी/जमाबंदी में त्रुटि सुधार हेतु प्रार्थना-पत्र।

महोदय,
1. वर्तमान ऑनलाइन खतौनी/जमाबंदी में निम्नलिखित त्रुटि दर्ज हो गई है: [INCORRECT_ENTRY]।
2. मूल अभिलेख / बैनामा दिनांक [DOCUMENT_DATE] के अनुसार सही विवरण इस प्रकार है: [CORRECT_ENTRY]।
3. प्रार्थना: कृपया मूल रजिस्टर-2 / पूर्व खतौनी से मिलान कर अभिलेख में आवश्यक संशोधन करने की कृपा करें।

संलग्नक: वर्तमान प्रति, पूर्व खतौनी/जमाबंदी/बैनामा/रसीद, पहचान-पत्र।
प्रार्थी,
[SIGNATURE] | [APPLICANT_NAME] | [MOBILE_NUMBER]""",
         ["OFFICE_NAME", "DISTRICT", "STATE", "DATE", "KHATA_NO", "PLOT_NO", "VILLAGE_NAME", "INCORRECT_ENTRY", "DOCUMENT_DATE", "CORRECT_ENTRY", "APPLICANT_NAME", "MOBILE_NUMBER"],
         "https://biharbhumi.bihar.gov.in/"),

        # 7. Ancestral Property Partition Notice / Request
        ("land-ancestral-partition-notice", "land_property", "partition", "India",
         "Bilingual Notice Demanding Partition of Ancestral / Joint Family Property (Hindu Succession Act S.6)",
         "Hindu Succession Act, 1956 (as amended 2005)", "Section 6 & Section 8",
         "Formal written demand to co-sharers requesting amicable partition and equal share (including daughters' coparcenary share) before filing partition suit.",
         ["partition notice", "ancestral property", "daughter share", "hindu succession", "section 6", "co-sharer"],
         ["पैतृक संपत्ति बंटवारा नोटिस", "बेटी का हिस्सा नोटिस"],
         """LEGAL / WRITTEN DEMAND NOTICE FOR PARTITION
Date: [DATE]
To: [CO_SHARER_NAMES_AND_ADDRESSES]

Subject: Demand for Amicable Partition of Joint/Ancestral Property situated at [PROPERTY_DESCRIPTION].

Dear [CO_SHARER_NAMES],
1. I, [CLAIMANT_NAME], am a lawful co-sharer / Class-I heir / coparcener (by birth under Section 6 of the Hindu Succession Act, 1956, as amended in 2005) entitled to an undivided [SHARE_FRACTION] share in the ancestral/joint property described as: [PROPERTY_DESCRIPTION].
2. Despite repeated oral requests, you have refused to partition the property or account for its income and are attempting to alienate/encumber it without my consent.
3. Kindly agree to a lawful amicable partition by metes and bounds within [DAYS_EG_15_OR_30] days of receipt of this notice, failing which I shall be constrained to initiate partition and injunction proceedings before the competent Civil/Revenue Court at your risk as to costs.

Yours sincerely,
[SIGNATURE] | [CLAIMANT_NAME] | [ADDRESS] | [MOBILE_NUMBER]""",
         """पैतृक / संयुक्त संपत्ति के बंटवारे हेतु लिखित नोटिस
दिनांक: [DATE]
प्रेषित: [CO_SHARER_NAMES_AND_ADDRESSES]

विषय: संपत्ति [PROPERTY_DESCRIPTION] के विधिसम्मत बंटवारे की मांग।

महोदय/महोदया,
1. मैं [CLAIMANT_NAME], हिंदू उत्तराधिकार अधिनियम, 1956 (संशोधित 2005) की धारा 6 व 8 के अंतर्गत उक्त पैतृक/संयुक्त संपत्ति ([PROPERTY_DESCRIPTION]) में [SHARE_FRACTION] भाग का/की वैध सह-हिस्सेदार हूँ।
2. बार-बार निवेदन के बावजूद आपने आपसी बंटवारा करने से मना कर दिया है।
3. आपसे अनुरोध है कि इस नोटिस की प्राप्ति के [DAYS_EG_15_OR_30] दिनों के भीतर आपसी सहमति से विधिसम्मत बंटवारा कर लें, अन्यथा मैं सक्षम दीवानी/राजस्व न्यायालय में बंटवारे एवं स्थगन (Stay) हेतु वाद दायर करने के लिए बाध्य होऊँगा/होऊँगी।

भवदीय/भवदीया,
[SIGNATURE] | [CLAIMANT_NAME] | [ADDRESS] | [MOBILE_NUMBER]""",
         ["DATE", "CO_SHARER_NAMES_AND_ADDRESSES", "PROPERTY_DESCRIPTION", "CO_SHARER_NAMES", "CLAIMANT_NAME", "SHARE_FRACTION", "DAYS_EG_15_OR_30", "ADDRESS", "MOBILE_NUMBER"],
         "https://indiacode.gov.in/"),

        # 8. Unpaid Salary Legal Demand Notice to Employer
        ("labour-unpaid-salary-notice", "labour_wages", "unpaid_salary", "India",
         "Bilingual Demand Notice to Employer for Unpaid Salary / Full-and-Final Dues",
         "Code on Wages, 2019 / Payment of Wages Act, 1936", "Section 17 & Section 45",
         "Formal demand notice to an employer for withheld monthly salary or full-and-final settlement prior to filing with Labour Commissioner.",
         ["unpaid salary", "full and final", "wages", "employer notice", "labour commissioner"],
         ["बकाया वेतन नोटिस", "सैलरी मांग पत्र"],
         """To,
The Managing Director / HR Head / Proprietor,
[COMPANY_OR_EMPLOYER_NAME], [EMPLOYER_ADDRESS].
Email: [EMPLOYER_EMAIL] | Date: [DATE]

Subject: Demand Notice for Immediate Release of Unpaid Salary / Full & Final Dues of ₹[AMOUNT_DUE].

Dear Sir/Madam,
1. I, [EMPLOYEE_NAME] (Employee ID: [EMP_ID]), was employed as [DESIGNATION] from [JOINING_DATE] to [LAST_WORKING_DATE_OR_PRESENT] at a monthly salary of ₹[MONTHLY_SALARY].
2. My earned salary / full-and-final dues for the period [UNPAID_PERIOD] amounting to ₹[AMOUNT_DUE] remain unpaid without lawful justification.
3. Kindly disburse ₹[AMOUNT_DUE] to my bank account within [DAYS_EG_7_OR_15] days of receipt of this notice along with salary slips and relieving/experience letter, failing which I shall file a statutory wage recovery claim before the Labour Commissioner / appropriate forum with claim for compensation and interest.

Enclosures: Appointment letter, attendance/work proof, prior email reminders.
Yours sincerely,
[SIGNATURE] | [EMPLOYEE_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
प्रबंध निदेशक / एचआर प्रमुख / प्रोपराइटर,
[COMPANY_OR_EMPLOYER_NAME], [EMPLOYER_ADDRESS]।
दिनांक: [DATE]

विषय: बकाया वेतन / फुल एंड फाइनल राशि ₹[AMOUNT_DUE] के तत्काल भुगतान हेतु मांग-पत्र।

महोदय,
1. मैं [EMPLOYEE_NAME] (कर्मचारी आईडी: [EMP_ID]), आपके संस्थान में दिनांक [JOINING_DATE] से [LAST_WORKING_DATE_OR_PRESENT] तक [DESIGNATION] पद पर ₹[MONTHLY_SALARY] मासिक वेतन पर कार्यरत रहा/रही हूँ।
2. अवधि [UNPAID_PERIOD] का मेरा अर्जित वेतन/बकाया ₹[AMOUNT_DUE] बिना किसी वैध कारण के रोका गया है।
3. अनुरोध है कि इस पत्र की प्राप्ति के [DAYS_EG_7_OR_15] दिनों के भीतर उक्त राशि ₹[AMOUNT_DUE] का भुगतान करें, अन्यथा मैं श्रम आयुक्त / सक्षम प्राधिकरण के समक्ष मुआवजे व ब्याज सहित दावा प्रस्तुत करने हेतु बाध्य होऊँगा/होऊँगी।

संलग्नक: नियुक्ति पत्र, उपस्थिति/कार्य प्रमाण, पूर्व पत्राचार।
भवदीय/भवदीया,
[SIGNATURE] | [EMPLOYEE_NAME] | [MOBILE_NUMBER]""",
         ["COMPANY_OR_EMPLOYER_NAME", "EMPLOYER_ADDRESS", "EMPLOYER_EMAIL", "DATE", "AMOUNT_DUE", "EMPLOYEE_NAME", "EMP_ID", "DESIGNATION", "JOINING_DATE", "LAST_WORKING_DATE_OR_PRESENT", "MONTHLY_SALARY", "UNPAID_PERIOD", "DAYS_EG_7_OR_15", "MOBILE_NUMBER"],
         "https://samadhan.labour.gov.in/"),

        # 9. Complaint to Labour Commissioner for Contractor / Daily-Wage Withholding
        ("labour-contractor-wages-commissioner", "labour_wages", "contractor_wages", "India",
         "Bilingual Complaint to Labour Commissioner against Contractor & Principal Employer for Unpaid Wages",
         "Code on Wages, 2019 / Contract Labour / Minimum Wages", "Section 43, 45 & Principal Employer Liability",
         "Complaint to Assistant Labour Commissioner / Labour Enforcement Officer holding both contractor and principal employer liable for unpaid wages.",
         ["contractor wages", "daily wage", "principal employer", "labour commissioner", "minimum wages"],
         ["ठेकेदार मजदूरी शिकायत", "श्रम आयुक्त आवेदन"],
         """To,
The Assistant Labour Commissioner / Labour Superintendent / Labour Enforcement Officer,
District [DISTRICT], [STATE].

Date: [DATE]
Subject: Complaint for Recovery of Unpaid Wages (₹[TOTAL_DUE]) against Contractor [CONTRACTOR_NAME] and Principal Employer [PRINCIPAL_EMPLOYER_NAME].

Sir/Madam,
1. I/We ([WORKER_NAMES_AND_COUNT]) worked as [WORK_TYPE_EG_MASON_HELPER_GUARD] at site [WORKSITE_ADDRESS] from [START_DATE] to [END_DATE] at agreed/minimum wage of ₹[DAILY_OR_MONTHLY_RATE].
2. Contractor [CONTRACTOR_NAME] ([CONTRACTOR_PHONE_IF_KNOWN]) engaged by Principal Employer [PRINCIPAL_EMPLOYER_NAME] has withheld ₹[TOTAL_DUE] for [DAYS_WORKED] days of work.
3. Prayer: Kindly summon both the Contractor and Principal Employer, inspect wage/muster records, and direct immediate payment of unpaid wages along with statutory compensation.

Enclosures: Work photos/muster notes, ID proof, call/UPI history.
Yours faithfully,
[SIGNATURE_OR_THUMB] | [WORKER_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
सहायक श्रम आयुक्त / श्रम अधीक्षक / श्रम प्रवर्तन अधिकारी,
जिला [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: ठेकेदार [CONTRACTOR_NAME] एवं मुख्य नियोक्ता [PRINCIPAL_EMPLOYER_NAME] से बकाया मजदूरी ₹[TOTAL_DUE] दिलाने हेतु शिकायत-पत्र।

महोदय,
1. मैं/हम ([WORKER_NAMES_AND_COUNT]) ने दिनांक [START_DATE] से [END_DATE] तक कार्यस्थल [WORKSITE_ADDRESS] पर [WORK_TYPE_EG_MASON_HELPER_GUARD] का कार्य ₹[DAILY_OR_MONTHLY_RATE] की दर से किया।
2. ठेकेदार [CONTRACTOR_NAME] (मोबाइल: [CONTRACTOR_PHONE_IF_KNOWN]), जिसे मुख्य नियोक्ता [PRINCIPAL_EMPLOYER_NAME] ने नियुक्त किया है, ने [DAYS_WORKED] दिन की मजदूरी ₹[TOTAL_DUE] का भुगतान नहीं किया है।
3. प्रार्थना: कृपया ठेकेदार एवं मुख्य नियोक्ता को तलब कर बकाया मजदूरी व वैधानिक मुआवजा दिलाने की कृपा करें।

संलग्नक: कार्यस्थल प्रमाण/मस्टर विवरण, पहचान-पत्र।
प्रार्थी,
[SIGNATURE_OR_THUMB] | [WORKER_NAME] | [MOBILE_NUMBER]""",
         ["DISTRICT", "STATE", "DATE", "TOTAL_DUE", "CONTRACTOR_NAME", "PRINCIPAL_EMPLOYER_NAME", "WORKER_NAMES_AND_COUNT", "WORK_TYPE_EG_MASON_HELPER_GUARD", "WORKSITE_ADDRESS", "START_DATE", "END_DATE", "DAILY_OR_MONTHLY_RATE", "CONTRACTOR_PHONE_IF_KNOWN", "DAYS_WORKED", "WORKER_NAME", "MOBILE_NUMBER"],
         "https://uplabour.gov.in/"),

        # 10. EPF / Gratuity Recovery Complaint
        ("labour-epf-gratuity", "labour_wages", "epf_gratuity", "India",
         "Bilingual Complaint for Unpaid EPF Contributions or Delayed Gratuity",
         "EPF & MP Act, 1952 / Payment of Gratuity Act, 1972", "EPF S.7A / Gratuity S.7",
         "Written application to RPFC (for EPF default) or Controlling Authority (for unpaid gratuity + statutory interest).",
         ["epf", "gratuity", "pf default", "controlling authority", "rpfc"],
         ["पीएफ शिकायत", "ग्रेच्युटी आवेदन"],
         """To,
The Regional Provident Fund Commissioner (EPFO) / Controlling Authority under Payment of Gratuity Act,
[OFFICE_ADDRESS].

Date: [DATE]
Subject: Claim / Complaint for [UNPAID_EPF_OR_GRATUITY] against M/s [EMPLOYER_NAME] (UAN: [UAN_NUMBER]).

Sir/Madam,
1. I, [EMPLOYEE_NAME], worked continuously with M/s [EMPLOYER_NAME] from [JOINING_DATE] to [EXIT_DATE] (Last drawn basic+DA: ₹[LAST_BASIC_DA]).
2. Details of default: [DESCRIBE_UNPAID_PF_MONTHS_OR_UNPAID_GRATUITY_AMOUNT_AND_FORM_I_DATE].
3. Request: Kindly initiate inquiry under Section 7A of EPF Act / Section 7 of Payment of Gratuity Act and direct immediate payment with statutory interest.

Enclosures: Payslips, UAN passbook, Appointment/Relieving letter, Form-I copy (for gratuity).
Yours faithfully,
[SIGNATURE] | [EMPLOYEE_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
क्षेत्रीय भविष्य निधि आयुक्त (EPFO) / नियंत्रक प्राधिकारी (ग्रेच्युटी अधिनियम),
[OFFICE_ADDRESS]।

दिनांक: [DATE]
विषय: संस्थान [EMPLOYER_NAME] के विरुद्ध बकाया [UNPAID_EPF_OR_GRATUITY] भुगतान हेतु शिकायत (UAN: [UAN_NUMBER])।

महोदय,
1. मैंने [EMPLOYER_NAME] में दिनांक [JOINING_DATE] से [EXIT_DATE] तक निरंतर सेवा की (अंतिम मूल वेतन+DA: ₹[LAST_BASIC_DA])।
2. चूक का विवरण: [DESCRIBE_UNPAID_PF_MONTHS_OR_UNPAID_GRATUITY_AMOUNT_AND_FORM_I_DATE]।
3. प्रार्थना: कृपया वैधानिक जांच कर बकाया राशि ब्याज सहित दिलाने की कृपा करें।

संलग्नक: वेतन पर्ची, यूएएन पासबुक, नियुक्ति/कार्यमुक्ति पत्र, फॉर्म-I (ग्रेच्युटी हेतु)।
प्रार्थी,
[SIGNATURE] | [EMPLOYEE_NAME] | [MOBILE_NUMBER]""",
         ["OFFICE_ADDRESS", "DATE", "UNPAID_EPF_OR_GRATUITY", "EMPLOYER_NAME", "UAN_NUMBER", "EMPLOYEE_NAME", "JOINING_DATE", "EXIT_DATE", "LAST_BASIC_DA", "DESCRIBE_UNPAID_PF_MONTHS_OR_UNPAID_GRATUITY_AMOUNT_AND_FORM_I_DATE", "MOBILE_NUMBER"],
         "https://epfigms.gov.in/"),

        # 11. Domestic Violence Complaint to Protection Officer (PWDVA 2005)
        ("family-domestic-violence-po", "family_vulnerable", "domestic_violence", "India",
         "Bilingual Complaint to Protection Officer for Domestic Incident Report (DIR) under PWDVA, 2005",
         "Protection of Women from Domestic Violence Act, 2005", "Sections 9, 12, 18, 19, 20, 21 & 23",
         "Application to District Protection Officer / One Stop Centre (Sakhi) seeking DIR filing, protection order, residence order, and interim maintenance.",
         ["domestic violence", "pwdva", "protection officer", "dir", "residence order", "maintenance"],
         ["घरेलू हिंसा शिकायत", "प्रोटेक्शन ऑफिसर आवेदन"],
         """To,
The Protection Officer / One Stop Centre (Sakhi),
District [DISTRICT], [STATE].

Date: [DATE]
Subject: Request to Record Domestic Incident Report (DIR) and Assist in Filing Application under Section 12 of PWDVA, 2005.

Sir/Madam,
1. I, [AGGRIEVED_WOMAN_NAME], aged [AGE], residing at [CURRENT_SAFE_ADDRESS], married to / in domestic relationship with [RESPONDENT_NAME] since [MARRIAGE_OR_RELATIONSHIP_DATE], have been subjected to physical, verbal, emotional, and/or economic abuse by [RESPONDENT_NAMES_AND_RELATIONS].
2. Summary of incidents & dates: [FACTUAL_INCIDENTS_AND_DATES].
3. Reliefs sought: (a) Protection Order (S.18), (b) Right to Reside in Shared Household / Alternative Accommodation (S.19), (c) Monetary Relief & Interim Maintenance (S.20 & S.23), (d) Custody/Return of Stridhan, (e) Free Legal Aid via DLSA.
4. Request: Kindly prepare the Domestic Incident Report (Form-I), arrange immediate safety/medical aid if needed, and forward the application to the Judicial Magistrate First Class.

Enclosures: Marriage proof, MLC/medical papers (if any), prior police complaints, ID proof.
Yours faithfully,
[SIGNATURE] | [AGGRIEVED_WOMAN_NAME] | [SAFE_CONTACT_NUMBER]""",
         """सेवा में,
संरक्षण अधिकारी (Protection Officer) / सखी वन स्टॉप सेंटर,
जिला [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: घरेलू हिंसा से महिलाओं का संरक्षण अधिनियम, 2005 के अंतर्गत घरेलू घटना रिपोर्ट (DIR) दर्ज करने एवं सुरक्षा/भरण-पोषण राहत हेतु आवेदन।

महोदय/महोदया,
1. मैं [AGGRIEVED_WOMAN_NAME], आयु [AGE] वर्ष, वर्तमान पता [CURRENT_SAFE_ADDRESS], दिनांक [MARRIAGE_OR_RELATIONSHIP_DATE] से [RESPONDENT_NAME] के साथ विवाहित/घरेलू संबंध में हूँ। मुझे [RESPONDENT_NAMES_AND_RELATIONS] द्वारा शारीरिक, मानसिक एवं आर्थिक हिंसा का शिकार बनाया जा रहा है।
2. प्रमुख घटनाओं का विवरण: [FACTUAL_INCIDENTS_AND_DATES]।
3. वांछित राहत: (क) सुरक्षा आदेश (धारा 18), (ख) साझे घर में निवास का अधिकार (धारा 19), (ग) अंतरिम भरण-पोषण व आर्थिक सहायता (धारा 20 व 23), (घ) स्त्रीधन की वापसी, (ङ) DLSA से निःशुल्क विधिक सहायता।
4. निवेदन है कि कृपया DIR तैयार कर मजिस्ट्रेट न्यायालय के समक्ष प्रस्तुत करने एवं आवश्यक सुरक्षा दिलाने की कृपा करें।

प्रार्थिनी,
[SIGNATURE] | [AGGRIEVED_WOMAN_NAME] | [SAFE_CONTACT_NUMBER]""",
         ["DISTRICT", "STATE", "DATE", "AGGRIEVED_WOMAN_NAME", "AGE", "CURRENT_SAFE_ADDRESS", "RESPONDENT_NAME", "MARRIAGE_OR_RELATIONSHIP_DATE", "RESPONDENT_NAMES_AND_RELATIONS", "FACTUAL_INCIDENTS_AND_DATES", "SAFE_CONTACT_NUMBER"],
         "https://wcd.gov.in/"),

        # 12. Senior Citizen Maintenance & Protection Application (SDM Tribunal)
        ("family-senior-citizen-tribunal", "family_vulnerable", "senior_citizens", "India",
         "Bilingual Application to Senior Citizens Maintenance Tribunal (SDM) under 2007 Act",
         "Maintenance and Welfare of Parents and Senior Citizens Act, 2007", "Sections 4, 5 & 23",
         "Application before Sub-Divisional Magistrate Tribunal seeking monthly maintenance or cancellation of property gift/transfer deed on neglect.",
         ["senior citizen", "parents maintenance", "sdm tribunal", "section 5", "section 23"],
         ["वरिष्ठ नागरिक भरण पोषण आवेदन", "माता पिता न्याय अधिकरण"],
         """To,
The Presiding Officer, Maintenance Tribunal (Sub-Divisional Magistrate),
Sub-Division [SUB_DIVISION], District [DISTRICT], [STATE].

Date: [DATE]
Subject: Application under Sections 5 & 23 of Maintenance and Welfare of Parents and Senior Citizens Act, 2007.

Sir/Madam,
1. I, [SENIOR_CITIZEN_NAME], aged [AGE] years (Senior Citizen / Parent), residing at [ADDRESS], am unable to maintain myself adequately from my own earnings/property.
2. Respondent(s): [CHILDREN_OR_RELATIVES_NAMES_AND_ADDRESSES] have neglected/refused to provide maintenance and basic amenities.
3. [OPTIONAL_SECTION_23_CLAUSE: On [DEED_DATE], I transferred property [PROPERTY_DETAILS] to [TRANSFEREE_NAME] subject to care and maintenance, which they have failed to provide.]
4. Prayer: Kindly award monthly maintenance of ₹[MONTHLY_AMOUNT] (up to statutory limit / as assessed), ensure peaceful residence, and [OPTIONAL: declare the transfer deed void under Section 23].

Enclosures: Age/Aadhaar proof, medical bills, property deed copy (if applicable).
Yours faithfully,
[SIGNATURE] | [SENIOR_CITIZEN_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
पीठासीन अधिकारी, भरण-पोषण अधिकरण (उपजिलाधिकारी),
अनुमंडल/तहसील [SUB_DIVISION], जिला [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: माता-पिता और वरिष्ठ नागरिकों का भरण-पोषण तथा कल्याण अधिनियम, 2007 की धारा 5 एवं 23 के अंतर्गत आवेदन।

महोदय,
1. मैं [SENIOR_CITIZEN_NAME], आयु [AGE] वर्ष, निवासी [ADDRESS], स्वयं का भरण-पोषण करने में असमर्थ हूँ।
2. विपक्षी [CHILDREN_OR_RELATIVES_NAMES_AND_ADDRESSES] मेरी देखभाल व भरण-पोषण करने से इंकार कर रहे हैं।
3. [OPTIONAL_SECTION_23_CLAUSE: मैंने दिनांक [DEED_DATE] को संपत्ति [PROPERTY_DETAILS] देखभाल की शर्त पर [TRANSFEREE_NAME] के नाम अंतरित की थी, जिसका वे पालन नहीं कर रहे।]
4. प्रार्थना: कृपया मुझे ₹[MONTHLY_AMOUNT] मासिक भरण-पोषण, शांतिपूर्ण निवास सुरक्षा एवं [यदि लागू हो तो धारा 23 के तहत अंतरण पत्र शून्य घोषित करने] का आदेश पारित करें।

प्रार्थी/प्रार्थिनी,
[SIGNATURE] | [SENIOR_CITIZEN_NAME] | [MOBILE_NUMBER]""",
         ["SUB_DIVISION", "DISTRICT", "STATE", "DATE", "SENIOR_CITIZEN_NAME", "AGE", "ADDRESS", "CHILDREN_OR_RELATIVES_NAMES_AND_ADDRESSES", "OPTIONAL_SECTION_23_CLAUSE", "MONTHLY_AMOUNT", "MOBILE_NUMBER"],
         "https://socialjustice.gov.in/"),

        # 13. SC/ST Atrocity Police Complaint
        ("family-scst-atrocity-fir", "family_vulnerable", "sc_st_atrocities", "India",
         "Bilingual Complaint for FIR under SC/ST (Prevention of Atrocities) Act, 1989",
         "SC/ST (Prevention of Atrocities) Act, 1989", "Section 3 & Section 18A",
         "Complaint to SHO/DSP for mandatory FIR registration, DSP-rank investigation, protection, and statutory relief under SC/ST PoA Rules.",
         ["sc st act", "caste atrocity", "fir", "dsp", "relief compensation"],
         ["अनुसूचित जाति अत्याचार शिकायत", "एससी एसटी एक्ट एफआईआर"],
         """To,
The Station House Officer / Deputy Superintendent of Police (DSP),
Police Station [POLICE_STATION], District [DISTRICT], [STATE].

Date: [DATE]
Subject: Complaint for Registration of FIR under SC/ST (Prevention of Atrocities) Act, 1989 & BNS, 2023.

Sir/Madam,
1. I, [COMPLAINANT_NAME], belonging to [CASTE_COMMUNITY_NAME] (Scheduled Caste / Scheduled Tribe — Caste Certificate attached), residing at [ADDRESS], report that on [INCIDENT_DATE] at [INCIDENT_PLACE], accused [ACCUSED_NAMES] (who are not members of SC/ST) intentionally humiliated/assaulted/abused me using caste-based slurs / committed atrocity in public view.
2. Exact factual sequence and witnesses: [INCIDENT_DETAILS_AND_WITNESSES].
3. Request: Under Section 18A of the SC/ST (PoA) Act, 1989 and Section 173 BNSS, kindly register an FIR immediately without preliminary delay, assign investigation to an officer not below the rank of DSP, provide victim protection, and forward the case to the District Magistrate for statutory relief under SC/ST (PoA) Rules.

Enclosures: Caste certificate, MLC/photos/audio (if available).
Yours faithfully,
[SIGNATURE] | [COMPLAINANT_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
थाना प्रभारी / पुलिस उपाधीक्षक (DSP),
थाना [POLICE_STATION], जिला [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: अनुसूचित जाति एवं जनजाति (अत्याचार निवारण) अधिनियम, 1989 एवं BNS के अंतर्गत एफआईआर दर्ज करने हेतु शिकायत।

महोदय,
1. मैं [COMPLAINANT_NAME], जाति [CASTE_COMMUNITY_NAME] (अनुसूचित जाति/जनजाति, प्रमाण-पत्र संलग्न), निवासी [ADDRESS], निवेदन करता/करती हूँ कि दिनांक [INCIDENT_DATE] को स्थान [INCIDENT_PLACE] पर आरोपी [ACCUSED_NAMES] (गैर-एससी/एसटी) ने सार्वजनिक दृष्टि में जातिसूचक गालियाँ देकर अपमानित किया / मारपीट व अत्याचार किया।
2. घटना व गवाहों का विवरण: [INCIDENT_DETAILS_AND_WITNESSES]।
3. प्रार्थना: कृपया SC/ST अधिनियम धारा 18A व BNSS धारा 173 के अंतर्गत तत्काल एफआईआर दर्ज कर DSP स्तर के अधिकारी से जांच कराने, सुरक्षा देने एवं नियमानुसार राहत राशि हेतु जिलाधिकारी को रिपोर्ट भेजने की कृपा करें।

प्रार्थी/प्रार्थिनी,
[SIGNATURE] | [COMPLAINANT_NAME] | [MOBILE_NUMBER]""",
         ["POLICE_STATION", "DISTRICT", "STATE", "DATE", "COMPLAINANT_NAME", "CASTE_COMMUNITY_NAME", "ADDRESS", "INCIDENT_DATE", "INCIDENT_PLACE", "ACCUSED_NAMES", "INCIDENT_DETAILS_AND_WITNESSES", "MOBILE_NUMBER"],
         "https://socialjustice.gov.in/"),

        # 14. Unauthorized UPI / Electronic Banking Fraud Dispute to Bank
        ("banking-unauthorised-upi-bank", "banking_cyber_fraud", "upi_fraud", "India",
         "Bilingual Bank Dispute Letter for Unauthorized UPI / Electronic Debit (RBI Zero-Liability Circular 2017)",
         "RBI Circular DBR.No.Leg.BC.78/09.07.005/2017-18", "Zero Liability / Shadow Reversal within 10 Working Days",
         "Written notice to Bank Branch Manager & Nodal Officer claiming zero/limited liability and shadow credit within 10 working days after reporting to 1930.",
         ["upi fraud", "unauthorised debit", "rbi zero liability", "10 working days", "1930", "bank complaint"],
         ["यूपीआई फ्रॉड बैंक शिकायत", "खाते से अवैध कटौती आवेदन"],
         """To,
The Branch Manager / Principal Nodal Officer,
[BANK_NAME], Branch [BRANCH_NAME].
Date: [DATE]

Subject: Urgent Dispute & Zero-Liability Claim for Unauthorized Electronic Debit of ₹[DISPUTED_AMOUNT] (Account No. ending [LAST_4_DIGITS]).

Sir/Madam,
1. I hold Account No. ending [LAST_4_DIGITS] with your branch. On [TXN_DATE] at [TXN_TIME], an unauthorized debit of ₹[DISPUTED_AMOUNT] (UTR/Ref No.: [UTR_NUMBER]) occurred without my authorization.
2. I immediately reported the fraud on National Cybercrime Helpline 1930 / cybercrime.gov.in (Acknowledgement No.: [CYBER_ACK_NO]) and notified the bank customer care on [BANK_REPORT_DATE] (Ticket No.: [BANK_TICKET_NO]).
3. In accordance with RBI Circular DBR.No.Leg.BC.78/09.07.005/2017-18 dated 06 July 2017, since I reported the unauthorized transaction promptly, kindly treat my liability as Zero/Limited as applicable, credit the shadow reversal within 10 working days, and resolve this complaint within 90 days.

Enclosures: Bank statement screenshot, SMS/email alerts, 1930 Cybercrime acknowledgement.
Yours faithfully,
[SIGNATURE] | [CUSTOMER_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
शाखा प्रबंधक / नोडल अधिकारी,
[BANK_NAME], शाखा [BRANCH_NAME]।
दिनांक: [DATE]

विषय: खाते (अंतिम 4 अंक [LAST_4_DIGITS]) से अनाधिकृत यूपीआई/ऑनलाइन कटौती ₹[DISPUTED_AMOUNT] पर RBI जीरो-लायबिलिटी दावा।

महोदय,
1. दिनांक [TXN_DATE] को समय [TXN_TIME] मेरे खाते से बिना मेरी अनुमति के ₹[DISPUTED_AMOUNT] (UTR संख्या: [UTR_NUMBER]) की अनाधिकृत निकासी हुई।
2. मैंने तत्काल साइबर हेल्पलाइन 1930 / cybercrime.gov.in (शिकायत संख्या: [CYBER_ACK_NO]) तथा बैंक कस्टमर केयर (टिकट संख्या: [BANK_TICKET_NO], दिनांक [BANK_REPORT_DATE]) पर सूचना दे दी है।
3. RBI परिपत्र दिनांक 06 जुलाई 2017 के अनुसार कृपया मेरे दायित्व को शून्य (Zero Liability) मानते हुए 10 कार्यदिवसों के भीतर शैडो क्रेडिट (अस्थायी वापसी) प्रदान करें और शिकायत का समयबद्ध निस्तारण करें।

संलग्नक: बैंक स्टेटमेंट, एसएमएस अलर्ट, 1930 पावती।
भवदीय/भवदीया,
[SIGNATURE] | [CUSTOMER_NAME] | [MOBILE_NUMBER]""",
         ["BANK_NAME", "BRANCH_NAME", "DATE", "DISPUTED_AMOUNT", "LAST_4_DIGITS", "TXN_DATE", "TXN_TIME", "UTR_NUMBER", "CYBER_ACK_NO", "BANK_REPORT_DATE", "BANK_TICKET_NO", "CUSTOMER_NAME", "MOBILE_NUMBER"],
         "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=11040&Mode=0"),

        # 15. RBI Integrated Ombudsman Complaint (RB-IOS 2021)
        ("banking-rbi-ombudsman-cms", "banking_cyber_fraud", "ombudsman", "India",
         "Bilingual Complaint to RBI Integrated Ombudsman (RB-IOS 2021) after 30 Days of Bank Inaction",
         "Reserve Bank — Integrated Ombudsman Scheme, 2021", "Clause 10 & Clause 11",
         "Structured complaint for cms.rbi.org.in when a bank/NBFC/payment app fails to resolve a dispute within 30 days or gives an unsatisfactory reply.",
         ["rbi ombudsman", "cms", "30 days", "bank complaint", "failed upi compensation", "recovery harassment"],
         ["आरबीआई लोकपाल शिकायत", "बैंक लोकपाल आवेदन"],
         """To,
The RBI Ombudsman (via https://cms.rbi.org.in/ or CRPC, RBI Chandigarh).
Date: [DATE]

Subject: Complaint under Reserve Bank — Integrated Ombudsman Scheme, 2021 against [BANK_OR_NBFC_NAME].

1. Complainant: [CUSTOMER_NAME], Address: [ADDRESS], Mobile: [MOBILE_NUMBER], Email: [EMAIL].
2. Regulated Entity: [BANK_OR_NBFC_NAME], Branch/App: [BRANCH_OR_APP], Account/Loan No.: [ACCOUNT_NO].
3. Prior Complaint to Bank/NBFC: Filed on [INITIAL_COMPLAINT_DATE] (Reference No.: [BANK_REF_NO]). Status: [NO_REPLY_AFTER_30_DAYS_OR_UNSATISFACTORY_REPLY_DATED].
4. Nature of Deficiency: [EG_UNAUTHORISED_DEBIT_OR_FAILED_UPI_TAT_DELAY_OR_RECOVERY_HARASSMENT_OR_CIBIL_ERROR].
5. Relief Claimed: Refund/reversal of ₹[PRINCIPAL_AMOUNT] + statutory compensation (e.g. ₹100/day under RBI TAT 2019 / CIBIL 2023 circular, if applicable) + compensation for harassment/mental agony.

Enclosures: Initial bank complaint & reply, bank statement, transaction proof, call recordings/notices (if any).""",
         """सेवा में,
भारतीय रिज़र्व बैंक लोकपाल (https://cms.rbi.org.in/ के माध्यम से)।
दिनांक: [DATE]

विषय: आरबीआई एकीकृत लोकपाल योजना, 2021 के अंतर्गत [BANK_OR_NBFC_NAME] के विरुद्ध शिकायत।

1. शिकायतकर्ता: [CUSTOMER_NAME], पता: [ADDRESS], मोबाइल: [MOBILE_NUMBER], ईमेल: [EMAIL]।
2. बैंक/एनबीएफसी: [BANK_OR_NBFC_NAME], शाखा/ऐप: [BRANCH_OR_APP], खाता/लोन संख्या: [ACCOUNT_NO]।
3. बैंक को पूर्व शिकायत: दिनांक [INITIAL_COMPLAINT_DATE] (संदर्भ संख्या: [BANK_REF_NO])। स्थिति: [NO_REPLY_AFTER_30_DAYS_OR_UNSATISFACTORY_REPLY_DATED]।
4. सेवा में कमी का विवरण: [EG_UNAUTHORISED_DEBIT_OR_FAILED_UPI_TAT_DELAY_OR_RECOVERY_HARASSMENT_OR_CIBIL_ERROR]।
5. वांछित राहत: ₹[PRINCIPAL_AMOUNT] की वापसी, लागू होने पर RBI परिपत्र के अनुसार प्रतिदिन ₹100 मुआवजा एवं उत्पीड़न हेतु क्षतिपूर्ति।

संलग्नक: बैंक को दी गई शिकायत प्रति, उत्तर, स्टेटमेंट एवं साक्ष्य।""",
         ["DATE", "BANK_OR_NBFC_NAME", "CUSTOMER_NAME", "ADDRESS", "MOBILE_NUMBER", "EMAIL", "BRANCH_OR_APP", "ACCOUNT_NO", "INITIAL_COMPLAINT_DATE", "BANK_REF_NO", "NO_REPLY_AFTER_30_DAYS_OR_UNSATISFACTORY_REPLY_DATED", "EG_UNAUTHORISED_DEBIT_OR_FAILED_UPI_TAT_DELAY_OR_RECOVERY_HARASSMENT_OR_CIBIL_ERROR", "PRINCIPAL_AMOUNT"],
         "https://cms.rbi.org.in/"),

        # 16. Bank / NBFC Recovery Agent Harassment Complaint
        ("banking-recovery-harassment", "banking_cyber_fraud", "recovery_harassment", "India",
         "Bilingual Complaint against Abusive Loan Recovery Agents (RBI 2022 Circular & Police)",
         "RBI Circular DOR.ORG.REC.65/21.04.158/2022-23 & BNS S.351", "Prohibition of Intimidation, Abusive Calls & Odd-Hour Contact",
         "Dual-purpose complaint to Bank/NBFC Nodal Officer and Police SHO when recovery agents threaten, abuse, contact family/employer, or call outside 8 AM–7 PM.",
         ["recovery agent", "harassment", "rbi 2022", "8 am 7 pm", "intimidation", "nodal officer"],
         ["रिकवरी एजेंट धमकी शिकायत", "लोन एजेंट उत्पीड़न आवेदन"],
         """To,
The Principal Nodal Officer, [BANK_OR_NBFC_NAME] / Copy to SHO, Police Station [POLICE_STATION].
Date: [DATE]

Subject: Urgent Complaint against Unlawful Harassment & Intimidation by Recovery Agents (Loan/Card Account: [LOAN_ACCOUNT_NO]).

Sir/Madam,
1. I, [BORROWER_NAME], hold Loan/Card Account [LOAN_ACCOUNT_NO] with [BANK_OR_NBFC_NAME].
2. On [INCIDENT_DATES], agents claiming to represent your institution (Phone Nos.: [AGENT_PHONES]) violated RBI Circular DOR.ORG.REC.65/21.04.158/2022-23 dated 12 August 2022 by: [SPECIFIC_VIOLATIONS_EG_CALLING_BEFORE_8AM_OR_AFTER_7PM_ABUSIVE_LANGUAGE_THREATS_CONTACTING_RELATIVES].
3. Financial inability to pay EMI is a civil matter and does not permit criminal intimidation, trespass, or privacy breach.
4. Request: Immediately restrain your recovery agency, issue written confirmation of action taken, and process my restructuring/settlement request lawfully. Failing immediate action, I shall escalate to the RBI Ombudsman (cms.rbi.org.in) and press criminal charges under BNS Section 351.

Enclosures: Call logs, screenshots, audio/video recordings.
Yours faithfully,
[SIGNATURE] | [BORROWER_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
प्रमुख नोडल अधिकारी, [BANK_OR_NBFC_NAME] / प्रतिलिपि: थाना प्रभारी, थाना [POLICE_STATION]।
दिनांक: [DATE]

विषय: लोन/कार्ड खाता [LOAN_ACCOUNT_NO] के रिकवरी एजेंटों द्वारा धमकी एवं अवैध उत्पीड़न की शिकायत।

महोदय,
1. मैं [BORROWER_NAME], आपके संस्थान का खाताधारक हूँ।
2. दिनांक [INCIDENT_DATES] को आपके रिकवरी एजेंटों (मोबाइल: [AGENT_PHONES]) ने RBI परिपत्र दिनांक 12 अगस्त 2022 का उल्लंघन करते हुए [SPECIFIC_VIOLATIONS_EG_CALLING_BEFORE_8AM_OR_AFTER_7PM_ABUSIVE_LANGUAGE_THREATS_CONTACTING_RELATIVES] किया।
3. ऋण न चुका पाना दीवानी विषय है; धमकी, गाली-गलौज या रिश्तेदारों को कॉल करना गैर-कानूनी है।
4. अनुरोध है कि रिकवरी एजेंटों के उत्पीड़न पर तत्काल रोक लगाएं, अन्यथा मैं RBI लोकपाल एवं पुलिस में BNS धारा 351 के अंतर्गत कार्यवाही करूँगा/करूँगी।

संलग्नक: कॉल लॉग, स्क्रीनशॉट, रिकॉर्डिंग।
भवदीय/भवदीया,
[SIGNATURE] | [BORROWER_NAME] | [MOBILE_NUMBER]""",
         ["BANK_OR_NBFC_NAME", "POLICE_STATION", "DATE", "LOAN_ACCOUNT_NO", "BORROWER_NAME", "INCIDENT_DATES", "AGENT_PHONES", "SPECIFIC_VIOLATIONS_EG_CALLING_BEFORE_8AM_OR_AFTER_7PM_ABUSIVE_LANGUAGE_THREATS_CONTACTING_RELATIVES", "MOBILE_NUMBER"],
         "https://www.rbi.org.in/Scripts/NotificationUser.aspx?Id=12375&Mode=0"),

        # 17. Consumer Notice & e-Jagriti Complaint Summary (Refund / Defective Goods)
        ("consumer-refund-notice-ejagriti", "consumer_protection", "refund_defect", "India",
         "Bilingual Consumer Grievance Notice for Denied Refund / Defective Product / Deficient Service",
         "Consumer Protection Act, 2019 & E-Commerce Rules, 2020", "Sections 2(10), 2(11), 35, 39 & Rule 4",
         "Pre-litigation notice to seller/e-commerce Grievance Officer before filing on NCH (1915) and e-Jagriti District Consumer Commission.",
         ["consumer notice", "refund denied", "defective goods", "ecommerce", "e-jagriti", "nch"],
         ["उपभोक्ता नोटिस", "ऑनलाइन रिफंड शिकायत"],
         """To,
The Grievance Officer / Manager,
[SELLER_OR_PLATFORM_NAME], [ADDRESS_OR_EMAIL].
Date: [DATE]

Subject: Consumer Notice under Consumer Protection Act, 2019 — Order/Invoice No. [ORDER_NO] dated [PURCHASE_DATE] (₹[AMOUNT_PAID]).

Dear Sir/Madam,
1. I purchased [PRODUCT_OR_SERVICE_NAME] vide Invoice/Order No. [ORDER_NO] dated [PURCHASE_DATE] for ₹[AMOUNT_PAID].
2. Defect / Deficiency: [DESCRIBE_DEFECT_WRONG_ITEM_OR_SERVICE_FAILURE]. Despite raising Ticket No. [TICKET_NO] on [COMPLAINT_DATE], you have failed to refund/replace the item.
3. Under the Consumer Protection Act, 2019 and E-Commerce Rules, 2020, kindly process a full refund of ₹[AMOUNT_PAID] (or defect-free replacement) within 15 days, failing which I shall file a formal complaint on e-Jagriti before the District Consumer Disputes Redressal Commission claiming refund, interest, and compensation for harassment.

Enclosures: Tax Invoice, payment receipt, photos/video of defect, support chat transcripts.
Yours sincerely,
[SIGNATURE] | [CONSUMER_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
शिकायत निवारण अधिकारी / प्रबंधक,
[SELLER_OR_PLATFORM_NAME], [ADDRESS_OR_EMAIL]।
दिनांक: [DATE]

विषय: उपभोक्ता संरक्षण अधिनियम, 2019 के अंतर्गत नोटिस — ऑर्डर/बिल संख्या [ORDER_NO] दिनांक [PURCHASE_DATE] (राशि ₹[AMOUNT_PAID])।

महोदय,
1. मैंने दिनांक [PURCHASE_DATE] को ₹[AMOUNT_PAID] में [PRODUCT_OR_SERVICE_NAME] (ऑर्डर/बिल संख्या [ORDER_NO]) खरीदा था।
2. खराबी/सेवा में कमी का विवरण: [DESCRIBE_DEFECT_WRONG_ITEM_OR_SERVICE_FAILURE]। दिनांक [COMPLAINT_DATE] को शिकायत संख्या [TICKET_NO] दर्ज करने के बावजूद रिफंड/बदलाव नहीं दिया गया।
3. कृपया 15 दिनों के भीतर ₹[AMOUNT_PAID] का पूर्ण रिफंड करें, अन्यथा मैं राष्ट्रीय उपभोक्ता हेल्पलाइन (1915) एवं ई-जागृति (जिला उपभोक्ता आयोग) में ब्याज व क्षतिपूर्ति सहित वाद दायर करूँगा/करूँगी।

संलग्नक: बिल, भुगतान रसीद, खराबी की फोटो/वीडियो, चैट प्रमाण।
भवदीय/भवदीया,
[SIGNATURE] | [CONSUMER_NAME] | [MOBILE_NUMBER]""",
         ["SELLER_OR_PLATFORM_NAME", "ADDRESS_OR_EMAIL", "DATE", "ORDER_NO", "PURCHASE_DATE", "AMOUNT_PAID", "PRODUCT_OR_SERVICE_NAME", "DESCRIBE_DEFECT_WRONG_ITEM_OR_SERVICE_FAILURE", "TICKET_NO", "COMPLAINT_DATE", "CONSUMER_NAME", "MOBILE_NUMBER"],
         "https://e-jagriti.gov.in/"),

        # 18. Ration Dealer / NFSA Grievance to DGRO
        ("welfare-ration-nfsa-dgro", "government_welfare", "ration_pds", "India",
         "Bilingual Complaint to District Grievance Redressal Officer (DGRO) for Ration Denial / Under-Weighing",
         "National Food Security Act, 2013", "Sections 3, 14 & 15",
         "Complaint to DGRO/DSO when a Fair Price Shop dealer denies entitled foodgrains, under-weighs, or overcharges.",
         ["ration dealer", "nfsa", "dgro", "dso", "kotedar", "1967"],
         ["राशन डीलर शिकायत", "कोटेदार शिकायत आवेदन"],
         """To,
The District Grievance Redressal Officer (DGRO) / District Supply Officer (DSO),
District [DISTRICT], [STATE].

Date: [DATE]
Subject: Grievance under Section 15 of National Food Security Act, 2013 against Fair Price Shop Dealer [DEALER_NAME_AND_FPS_NO].

Sir/Madam,
1. I, [BENEFICIARY_NAME], hold Ration Card No. [RATION_CARD_NO] (Category: [PHH_OR_AAY], Members: [MEMBER_COUNT]), linked to FPS [DEALER_NAME_AND_FPS_NO], Village/Ward [VILLAGE_OR_WARD].
2. For the month(s) of [MONTHS_DENIED], the dealer [DENIED_RATION_OR_UNDERWEIGHED_BY_KG_OR_OVERCHARGED].
3. Prayer: Kindly inquire into the violation, ensure immediate delivery of my statutory foodgrain entitlement (or food security allowance), and take action against the defaulting dealer.

Enclosures: Copy of Ration Card, e-POS slip (if given), Aadhaar copy.
Yours faithfully,
[SIGNATURE_OR_THUMB] | [BENEFICIARY_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
जिला शिकायत निवारण अधिकारी (DGRO) / जिला पूर्ति अधिकारी (DSO),
जिला [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: राष्ट्रीय खाद्य सुरक्षा अधिनियम, 2013 की धारा 15 के अंतर्गत राशन डीलर/कोटेदार [DEALER_NAME_AND_FPS_NO] के विरुद्ध शिकायत।

महोदय,
1. मैं [BENEFICIARY_NAME], राशन कार्ड संख्या [RATION_CARD_NO] (श्रेणी: [PHH_OR_AAY], यूनिट: [MEMBER_COUNT]), ग्राम/वार्ड [VILLAGE_OR_WARD] का पात्र लाभार्थी हूँ।
2. माह [MONTHS_DENIED] में कोटेदार/डीलर [DEALER_NAME_AND_FPS_NO] द्वारा [DENIED_RATION_OR_UNDERWEIGHED_BY_KG_OR_OVERCHARGED] किया गया।
3. प्रार्थना: कृपया जांच कर मुझे मेरा निर्धारित राशन (अथवा खाद्य सुरक्षा भत्ता) दिलाने एवं दोषी डीलर के विरुद्ध कार्यवाही करने की कृपा करें।

संलग्नक: राशन कार्ड प्रति, ई-पॉस पर्ची (यदि हो)।
प्रार्थी,
[SIGNATURE_OR_THUMB] | [BENEFICIARY_NAME] | [MOBILE_NUMBER]""",
         ["DISTRICT", "STATE", "DATE", "DEALER_NAME_AND_FPS_NO", "BENEFICIARY_NAME", "RATION_CARD_NO", "PHH_OR_AAY", "MEMBER_COUNT", "VILLAGE_OR_WARD", "MONTHS_DENIED", "DENIED_RATION_OR_UNDERWEIGHED_BY_KG_OR_OVERCHARGED", "MOBILE_NUMBER"],
         "https://nfsa.gov.in/"),

        # 19. MGNREGA Unpaid Wages / Work Demand Complaint
        ("welfare-mgnrega-wages", "government_welfare", "mgnrega", "India",
         "Bilingual Complaint for Unpaid MGNREGA Wages & Delay Compensation (BPO / District Ombudsman)",
         "Mahatma Gandhi National Rural Employment Guarantee Act, 2005", "Section 3, Section 7 & Schedule II",
         "Complaint to Block Programme Officer (BPO) or District MGNREGA Ombudsman for unpaid wages beyond 15 days or job card denial.",
         ["mgnrega", "unpaid wages", "15 days", "delay compensation", "job card", "ombudsman"],
         ["मनरेगा मजदूरी शिकायत", "जॉब कार्ड आवेदन"],
         """To,
The Programme Officer (BDO) / District MGNREGA Ombudsman,
Block [BLOCK_NAME], District [DISTRICT], [STATE].

Date: [DATE]
Subject: Complaint for Unpaid MGNREGA Wages & Statutory Delay Compensation (Job Card No. [JOB_CARD_NO]).

Sir/Madam,
1. I, [WORKER_NAME], hold MGNREGA Job Card No. [JOB_CARD_NO] in Gram Panchayat [GRAM_PANCHAYAT].
2. I worked on project [WORK_NAME_OR_MUSTER_NO] from [WORK_START] to [WORK_END] ([DAYS_WORKED] days), yet my wages of ₹[AMOUNT_DUE] have not been credited within the statutory 15-day period.
3. Request: Kindly verify the muster roll/FTO status and release my pending wages along with statutory delay compensation under Schedule II of MGNREGA, 2005.

Enclosures: Job Card copy, Bank Passbook first page.
Yours faithfully,
[SIGNATURE_OR_THUMB] | [WORKER_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
कार्यक्रम पदाधिकारी (BPO/BDO) / जिला मनरेगा लोकपाल,
प्रखंड/ब्लॉक [BLOCK_NAME], जिला [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: मनरेगा बकाया मजदूरी एवं विलंब मुआवजा भुगतान हेतु शिकायत (जॉब कार्ड संख्या [JOB_CARD_NO])।

महोदय,
1. मैं [WORKER_NAME], ग्राम पंचायत [GRAM_PANCHAYAT] का जॉब कार्ड धारक (संख्या [JOB_CARD_NO]) हूँ।
2. मैंने कार्य [WORK_NAME_OR_MUSTER_NO] पर दिनांक [WORK_START] से [WORK_END] तक ([DAYS_WORKED] दिन) कार्य किया, किन्तु 15 दिन बीत जाने के बाद भी ₹[AMOUNT_DUE] मजदूरी मेरे खाते में नहीं आई है।
3. प्रार्थना: कृपया मस्टर रोल/FTO की जांच कर बकाया मजदूरी एवं मनरेगा अनुसूची-II के अनुसार विलंब मुआवजा भुगतान कराने की कृपा करें।

संलग्नक: जॉब कार्ड प्रति, बैंक पासबुक प्रति।
प्रार्थी,
[SIGNATURE_OR_THUMB] | [WORKER_NAME] | [MOBILE_NUMBER]""",
         ["BLOCK_NAME", "DISTRICT", "STATE", "DATE", "JOB_CARD_NO", "WORKER_NAME", "GRAM_PANCHAYAT", "WORK_NAME_OR_MUSTER_NO", "WORK_START", "WORK_END", "DAYS_WORKED", "AMOUNT_DUE", "MOBILE_NUMBER"],
         "https://nrega.nic.in/"),

        # 20. Stopped Pension / Welfare Benefit Restoration
        ("welfare-pension-stopped", "government_welfare", "social_pension", "India",
         "Bilingual Application for Restoration of Stopped Old-Age / Widow / Disability Pension",
         "NSAP Guidelines / UP Janhit Guarantee / Bihar Lok Shikayat", "Social Welfare Pension Grievance",
         "Application to District Social Welfare Officer / BDO to restart abruptly stopped pension and verify KYC/NPCI DBT status.",
         ["pension stopped", "old age pension", "widow pension", "disability pension", "social welfare"],
         ["पेंशन चालू कराने का आवेदन", "वृद्धा विधवा पेंशन शिकायत"],
         """To,
The District Social Welfare Officer / Block Development Officer (BDO),
Block [BLOCK], District [DISTRICT], [STATE].

Date: [DATE]
Subject: Request to Restore Stopped [OLD_AGE_WIDOW_DISABILITY] Pension (Registration/Sanction ID: [PENSION_ID]).

Sir/Madam,
1. I, [BENEFICIARY_NAME], residing at [ADDRESS], was receiving [OLD_AGE_WIDOW_DISABILITY] pension (ID: [PENSION_ID]) in bank account ending [BANK_LAST_4].
2. Since [STOPPED_MONTH_YEAR], my pension has stopped without prior written notice or hearing. I am alive and continue to fulfill all eligibility criteria.
3. Request: Kindly inform me of the exact reason for stoppage (e-KYC / Aadhaar-NPCI seeding / verification error), update my records, and restore my pension with arrears.

Enclosures: Aadhaar copy, Bank Passbook, Pension sanction copy, Life/KYC proof.
Yours faithfully,
[SIGNATURE_OR_THUMB] | [BENEFICIARY_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
जिला समाज कल्याण अधिकारी / प्रखंड विकास पदाधिकारी (BDO),
प्रखंड/ब्लॉक [BLOCK], जिला [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: बंद हुई [OLD_AGE_WIDOW_DISABILITY] पेंशन पुनः चालू कराने हेतु प्रार्थना-पत्र (पंजीकरण संख्या [PENSION_ID])।

महोदय,
1. मैं [BENEFICIARY_NAME], निवासी [ADDRESS], को [OLD_AGE_WIDOW_DISABILITY] पेंशन (आईडी: [PENSION_ID]) बैंक खाता (अंतिम 4 अंक [BANK_LAST_4]) में प्राप्त होती थी।
2. माह [STOPPED_MONTH_YEAR] से बिना किसी पूर्व सूचना के मेरी पेंशन बंद हो गई है, जबकि मैं जीवित एवं पूर्णतः पात्र हूँ।
3. अनुरोध है कि पेंशन रुकने का कारण बताकर (केवाईसी/एनपीसीआई त्रुटि सुधार कर) मेरी पेंशन बकाया सहित पुनः प्रारंभ करने की कृपा करें।

संलग्नक: आधार, बैंक पासबुक, पेंशन स्वीकृति प्रति।
प्रार्थी/प्रार्थिनी,
[SIGNATURE_OR_THUMB] | [BENEFICIARY_NAME] | [MOBILE_NUMBER]""",
         ["BLOCK", "DISTRICT", "STATE", "DATE", "OLD_AGE_WIDOW_DISABILITY", "PENSION_ID", "BENEFICIARY_NAME", "ADDRESS", "BANK_LAST_4", "STOPPED_MONTH_YEAR", "MOBILE_NUMBER"],
         "https://nsap.nic.in/"),

        # 21. Electricity Billing / Faulty Meter Dispute (CGRF)
        ("utility-electricity-cgrf", "electricity_utilities", "billing_dispute", "India",
         "Bilingual Electricity Billing / Meter Dispute Complaint to Executive Engineer & CGRF",
         "Electricity Act, 2003 & Electricity (Rights of Consumers) Rules, 2020", "Sections 42(5) & 56",
         "Complaint challenging inflated electricity bill, requesting check-meter testing, and prohibiting disconnection during dispute resolution.",
         ["electricity bill", "cgrf", "meter testing", "section 56", "wrong disconnection"],
         ["बिजली बिल सुधार आवेदन", "सीजीआरएफ शिकायत"],
         """To,
The Executive Engineer / Consumer Grievance Redressal Forum (CGRF),
[DISCOM_NAME_EG_UPPCL_NBPDCL_SBPDCL], Division [DIVISION], [STATE].

Date: [DATE]
Subject: Complaint regarding Inflated/Erroneous Electricity Bill of ₹[DISPUTED_BILL_AMOUNT] (Consumer/Account No. [CONSUMER_NO]).

Sir/Madam,
1. I, [CONSUMER_NAME], hold electricity connection No. [CONSUMER_NO] (Sanctioned Load: [LOAD_KW] kW) at [ADDRESS]. My average monthly bill is approximately ₹[AVG_BILL].
2. For billing cycle [BILL_MONTH], I received an abnormally inflated bill of ₹[DISPUTED_BILL_AMOUNT] due to [FAULTY_METER_OR_WRONG_READING_OR_TIME_BARRED_ARREARS].
3. Under Section 56(1) & 56(2) of the Electricity Act, 2003 and Electricity (Rights of Consumers) Rules, 2020, I am willing to deposit the undisputed/average amount pending verification.
4. Request: Kindly test the meter, revise the bill based on actual reading/average norms, and restrain disconnection pending disposal.

Enclosures: Disputed bill copy, last 6 months paid bills, meter reading photo.
Yours faithfully,
[SIGNATURE] | [CONSUMER_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
अधिशासी अभियंता / उपभोक्ता शिकायत निवारण फोरम (CGRF),
[DISCOM_NAME_EG_UPPCL_NBPDCL_SBPDCL], मंडल [DIVISION], [STATE]।

दिनांक: [DATE]
विषय: अत्यधिक/त्रुटिपूर्ण बिजली बिल ₹[DISPUTED_BILL_AMOUNT] सुधार एवं मीटर जांच हेतु शिकायत (उपभोक्ता संख्या [CONSUMER_NO])।

महोदय,
1. मेरा विद्युत कनेक्शन संख्या [CONSUMER_NO] (स्वीकृत भार [LOAD_KW] kW) पता [ADDRESS] पर है। मेरा औसत मासिक बिल लगभग ₹[AVG_BILL] आता है।
2. माह [BILL_MONTH] में [FAULTY_METER_OR_WRONG_READING_OR_TIME_BARRED_ARREARS] के कारण ₹[DISPUTED_BILL_AMOUNT] का अत्यधिक बिल जारी किया गया है।
3. विद्युत अधिनियम, 2003 की धारा 56 के अंतर्गत मैं निर्विवादित औसत राशि जमा करने हेतु तैयार हूँ।
4. प्रार्थना: कृपया मीटर की जांच कर वास्तविक खपत के अनुसार बिल संशोधित करें और निस्तारण तक विद्युत विच्छेदन (कनेक्शन काटने) पर रोक लगाएं।

संलग्नक: विवादित बिल, पूर्व 6 माह के बिल, मीटर रीडिंग फोटो।
प्रार्थी,
[SIGNATURE] | [CONSUMER_NAME] | [MOBILE_NUMBER]""",
         ["DISCOM_NAME_EG_UPPCL_NBPDCL_SBPDCL", "DIVISION", "STATE", "DATE", "DISPUTED_BILL_AMOUNT", "CONSUMER_NO", "CONSUMER_NAME", "LOAD_KW", "ADDRESS", "AVG_BILL", "BILL_MONTH", "FAULTY_METER_OR_WRONG_READING_OR_TIME_BARRED_ARREARS", "MOBILE_NUMBER"],
         "https://powermin.gov.in/"),

        # 22. Rental Security Deposit Refund Notice to Landlord
        ("tenancy-security-deposit-notice", "tenancy_rera", "security_deposit", "India",
         "Bilingual Demand Notice to Landlord for Refund of Rental Security Deposit",
         "UP Regulation of Urban Premises Tenancy Act, 2021 / Indian Contract Act, 1872", "UP Tenancy S.11 / Contract Act S.73",
         "Written notice to landlord demanding return of refundable security deposit after vacating rented premises.",
         ["security deposit", "landlord", "tenant", "rent agreement", "refund notice"],
         ["सिक्योरिटी डिपॉजिट वापसी नोटिस", "मकान मालिक को नोटिस"],
         """To,
[LANDLORD_NAME], [LANDLORD_ADDRESS].
Date: [DATE]

Subject: Demand Notice for Refund of Security Deposit of ₹[DEPOSIT_AMOUNT] for Premises [RENTED_ADDRESS].

Dear [LANDLORD_NAME],
1. I, [TENANT_NAME], occupied your premises at [RENTED_ADDRESS] under Rent Agreement dated [AGREEMENT_DATE] and paid a refundable security deposit of ₹[DEPOSIT_AMOUNT] via [PAYMENT_MODE_AND_REF].
2. I duly gave prior notice on [NOTICE_DATE], cleared all rent and utility bills, and handed over peaceful vacant possession and keys on [VACATE_DATE].
3. Despite repeated requests, you have withheld my security deposit without any itemized lawful deduction.
4. Kindly refund ₹[DEPOSIT_AMOUNT] within 15 days to my bank account/UPI, failing which I shall initiate recovery proceedings before the Rent Authority / Civil Court with interest and legal costs.

Enclosures: Rent agreement copy, deposit payment proof, final utility receipts, key handover proof.
Yours sincerely,
[SIGNATURE] | [TENANT_NAME] | [MOBILE_NUMBER]""",
         """सेवा में,
[LANDLORD_NAME], [LANDLORD_ADDRESS]।
दिनांक: [DATE]

विषय: किराए के मकान [RENTED_ADDRESS] की सिक्योरिटी डिपॉजिट राशि ₹[DEPOSIT_AMOUNT] की वापसी हेतु नोटिस।

महोदय/महोदया,
1. मैंने किरायानामा दिनांक [AGREEMENT_DATE] के अनुसार आपका मकान [RENTED_ADDRESS] किराए पर लिया था तथा ₹[DEPOSIT_AMOUNT] की वापसी योग्य सिक्योरिटी राशि ([PAYMENT_MODE_AND_REF] द्वारा) जमा की थी।
2. मैंने दिनांक [NOTICE_DATE] को पूर्व सूचना देकर सभी किराया व बिजली बिल चुकता कर दिनांक [VACATE_DATE] को चाबी सहित मकान खाली कर दिया।
3. अनुरोध है कि 15 दिनों के भीतर मेरी सिक्योरिटी राशि ₹[DEPOSIT_AMOUNT] वापस करें, अन्यथा मैं रेंट अथॉरिटी / दीवानी न्यायालय में ब्याज व खर्च सहित वसूली वाद दायर करने हेतु बाध्य होऊँगा/होऊँगी।

भवदीय/भवदीया,
[SIGNATURE] | [TENANT_NAME] | [MOBILE_NUMBER]""",
         ["LANDLORD_NAME", "LANDLORD_ADDRESS", "DATE", "DEPOSIT_AMOUNT", "RENTED_ADDRESS", "TENANT_NAME", "AGREEMENT_DATE", "PAYMENT_MODE_AND_REF", "NOTICE_DATE", "VACATE_DATE", "MOBILE_NUMBER"],
         "https://indiacode.gov.in/"),

        # 23. Cheque Dishonour Statutory Demand Notice (NI Act Section 138)
        ("civil-cheque-bounce-138-notice", "civil_contracts", "cheque_dishonour", "India",
         "Bilingual Statutory Demand Notice for Cheque Dishonour (NI Act Section 138 — 30-Day Deadline)",
         "Negotiable Instruments Act, 1881", "Section 138(b)",
         "Mandatory statutory notice to be sent within 30 days of receiving bank cheque return memo, giving the drawer 15 days to pay.",
         ["cheque bounce", "section 138", "ni act", "30 days", "15 days", "demand notice"],
         ["चेक बाउंस नोटिस", "धारा 138 नोटिस"],
         """STATUTORY DEMAND NOTICE UNDER SECTION 138 OF NEGOTIABLE INSTRUMENTS ACT, 1881
(Sent via Registered Post AD / Speed Post — MUST BE SENT WITHIN 30 DAYS OF BANK RETURN MEMO)
Date: [DATE]
To: [DRAWER_NAME], [DRAWER_ADDRESS].

Subject: Statutory Demand Notice under Section 138(b) of the Negotiable Instruments Act, 1881 for Dishonour of Cheque No. [CHEQUE_NO] for ₹[CHEQUE_AMOUNT].

Sir/Madam,
1. Towards discharge of your legally enforceable debt/liability ([NATURE_OF_LIABILITY]), you issued Cheque No. [CHEQUE_NO] dated [CHEQUE_DATE] for ₹[CHEQUE_AMOUNT] drawn on [DRAWEE_BANK].
2. On presentation through my bank [PAYEE_BANK], the said cheque was dishonoured and returned unpaid vide Bank Return Memo dated [RETURN_MEMO_DATE] with remark "[DISHONOUR_REASON_EG_INSUFFICIENT_FUNDS]".
3. I hereby call upon you under Section 138(b) of the NI Act, 1881 to make payment of the cheque amount of ₹[CHEQUE_AMOUNT] within 15 (fifteen) days of receipt of this notice, failing which I shall file a criminal complaint under Section 138 NI Act before the competent Magistrate at your risk and cost.

Note: Consult a qualified advocate before sending to verify exact limitation dates and postal proof.
Yours faithfully,
[SIGNATURE] | [PAYEE_NAME] | [ADDRESS] | [MOBILE_NUMBER]""",
         """परक्राम्य लिखत अधिनियम, 1881 की धारा 138 के अंतर्गत वैधानिक मांग नोटिस
(रजिस्टर्ड डाक / स्पीड पोस्ट द्वारा — बैंक रिटर्न मेमो के 30 दिनों के भीतर भेजना अनिवार्य)
दिनांक: [DATE]
प्रेषित: [DRAWER_NAME], [DRAWER_ADDRESS]।

विषय: चेक संख्या [CHEQUE_NO] राशि ₹[CHEQUE_AMOUNT] अनादरित (बाउंस) होने पर धारा 138(b) के अंतर्गत नोटिस।

महोदय,
1. आपने अपने विधिक दायित्व ([NATURE_OF_LIABILITY]) के भुगतान हेतु चेक संख्या [CHEQUE_NO] दिनांक [CHEQUE_DATE] राशि ₹[CHEQUE_AMOUNT] ([DRAWEE_BANK]) मुझे जारी किया था।
2. मेरे बैंक [PAYEE_BANK] में प्रस्तुत करने पर उक्त चेक दिनांक [RETURN_MEMO_DATE] के बैंक रिटर्न मेमो द्वारा "[DISHONOUR_REASON_EG_INSUFFICIENT_FUNDS]" कारण से अनादरित हो गया।
3. इस नोटिस की प्राप्ति के 15 दिनों के भीतर चेक राशि ₹[CHEQUE_AMOUNT] का भुगतान करें, अन्यथा मैं सक्षम मजिस्ट्रेट न्यायालय में धारा 138 NI Act के अंतर्गत परिवाद दायर करूँगा/करूँगी।

भवदीय/भवदीया,
[SIGNATURE] | [PAYEE_NAME] | [ADDRESS] | [MOBILE_NUMBER]""",
         ["DATE", "DRAWER_NAME", "DRAWER_ADDRESS", "CHEQUE_NO", "CHEQUE_AMOUNT", "NATURE_OF_LIABILITY", "CHEQUE_DATE", "DRAWEE_BANK", "PAYEE_BANK", "RETURN_MEMO_DATE", "DISHONOUR_REASON_EG_INSUFFICIENT_FUNDS", "PAYEE_NAME", "ADDRESS", "MOBILE_NUMBER"],
         "https://indiacode.gov.in/"),

        # 24. RTI Application & First Appeal (RTI Act 2005)
        ("rti-application-section-6", "rti_governance", "rti_filing", "India",
         "Bilingual RTI Application under Section 6(1) of Right to Information Act, 2005",
         "Right to Information Act, 2005", "Sections 6(1), 7(1) & 7(5)",
         "Standard RTI application to Public Information Officer (PIO) with ₹10 fee or BPL free-fee declaration and 30-day (or 48-hour life/liberty) statutory deadline.",
         ["rti", "section 6", "pio", "bpl free", "30 days", "information"],
         ["आरटीआई आवेदन प्रारूप", "सूचना का अधिकार आवेदन"],
         """APPLICATION UNDER SECTION 6(1) OF THE RIGHT TO INFORMATION ACT, 2005
To,
The Public Information Officer (PIO),
[PUBLIC_AUTHORITY_DEPARTMENT_NAME], [OFFICE_ADDRESS].
Date: [DATE]

1. Name of Applicant: [APPLICANT_NAME]
2. Full Postal Address: [FULL_ADDRESS] | Mobile: [MOBILE_NUMBER]
3. Particulars of Information Requested (period: [TIME_PERIOD]):
   (a) [SPECIFIC_QUESTION_OR_RECORD_1]
   (b) [SPECIFIC_QUESTION_OR_RECORD_2]
   (c) [SPECIFIC_QUESTION_OR_RECORD_3_EG_CERTIFIED_COPY_OF_ACTION_TAKEN_REPORT]
4. Application Fee: ₹10 paid via [IPO_NUMBER_OR_COURT_FEE_OR_ONLINE_RECEIPT] (OR: I belong to Below Poverty Line [BPL] category; BPL proof attached for fee exemption under Section 7(5) RTI Act).
5. Citizenship Declaration: I hereby state that I am a citizen of India. Kindly supply the information within 30 days under Section 7(1) of the RTI Act, 2005 (or transfer under Section 6(3) within 5 days if held by another authority).

[SIGNATURE] | [APPLICANT_NAME]""",
         """सूचना का अधिकार अधिनियम, 2005 की धारा 6(1) के अंतर्गत आवेदन
सेवा में,
जन सूचना अधिकारी (PIO),
[PUBLIC_AUTHORITY_DEPARTMENT_NAME], [OFFICE_ADDRESS]।
दिनांक: [DATE]

1. आवेदक का नाम: [APPLICANT_NAME]
2. पूरा डाक पता: [FULL_ADDRESS] | मोबाइल: [MOBILE_NUMBER]
3. मांगी गई सूचना का स्पष्ट विवरण (अवधि: [TIME_PERIOD]):
   (क) [SPECIFIC_QUESTION_OR_RECORD_1]
   (ख) [SPECIFIC_QUESTION_OR_RECORD_2]
   (ग) [SPECIFIC_QUESTION_OR_RECORD_3_EG_CERTIFIED_COPY_OF_ACTION_TAKEN_REPORT]
4. आवेदन शुल्क: ₹10 ([IPO_NUMBER_OR_COURT_FEE_OR_ONLINE_RECEIPT] द्वारा संलग्न) अथवा मैं बीपीएल श्रेणी से हूँ (धारा 7(5) के अंतर्गत शुल्क छूट हेतु बीपीएल प्रमाण संलग्न)।
5. घोषणा: मैं भारत का नागरिक हूँ। कृपया धारा 7(1) के अनुसार 30 दिनों के भीतर प्रमाणित सूचना उपलब्ध कराएं।

[SIGNATURE] | [APPLICANT_NAME]""",
         ["PUBLIC_AUTHORITY_DEPARTMENT_NAME", "OFFICE_ADDRESS", "DATE", "APPLICANT_NAME", "FULL_ADDRESS", "MOBILE_NUMBER", "TIME_PERIOD", "SPECIFIC_QUESTION_OR_RECORD_1", "SPECIFIC_QUESTION_OR_RECORD_2", "SPECIFIC_QUESTION_OR_RECORD_3_EG_CERTIFIED_COPY_OF_ACTION_TAKEN_REPORT", "IPO_NUMBER_OR_COURT_FEE_OR_ONLINE_RECEIPT"],
         "https://rtionline.gov.in/"),

        # 25. Free Legal Aid Application (NALSA / DLSA — LSA Act S.12)
        ("legal-aid-dlsa-application", "legal_aid_adr", "free_legal_aid", "India",
         "Bilingual Application for Free Legal Aid & Advocate Representation (NALSA / DLSA)",
         "Legal Services Authorities Act, 1987", "Section 12 & Section 13",
         "Application to Secretary, District Legal Services Authority (DLSA) requesting a free panel advocate, court-fee assistance, or mediation.",
         ["free legal aid", "dlsa", "nalsa", "section 12", "panel advocate", "15100"],
         ["मुफ्त कानूनी सहायता आवेदन", "सरकारी वकील प्रार्थना पत्र"],
         """To,
The Secretary,
District Legal Services Authority (DLSA),
District Court Complex, [DISTRICT], [STATE].

Date: [DATE]
Subject: Application for Free Legal Aid and Representation under Section 12 of the Legal Services Authorities Act, 1987.

Sir/Madam,
1. Name: [APPLICANT_NAME] | S/o / D/o / W/o: [PARENT_OR_SPOUSE] | Age: [AGE] | Mobile: [MOBILE_NUMBER]
2. Address: [FULL_ADDRESS]
3. Eligibility Category under Section 12 (tick applicable): [CATEGORY_EG_WOMAN_CHILD_SCST_PWD_IN_CUSTODY_INDUSTRIAL_WORKMAN_OR_ANNUAL_INCOME_BELOW_STATE_LIMIT].
4. Nature of Legal Matter & Court (if pending): [BRIEF_MATTER_DESCRIPTION_AND_CASE_NO_IF_ANY].
5. Relief Requested: Appointment of a free Panel Advocate / Legal Aid Defense Counsel (LADC) and legal aid assistance to defend/file my matter.

Enclosures: ID/Aadhaar copy, eligibility proof (Caste/Disability/Income affidavit as applicable), relevant case documents.
Yours faithfully,
[SIGNATURE_OR_THUMB] | [APPLICANT_NAME]""",
         """सेवा में,
सचिव महोदय,
जिला विधिक सेवा प्राधिकरण (DLSA),
जिला न्यायालय परिसर, [DISTRICT], [STATE]।

दिनांक: [DATE]
विषय: विधिक सेवा प्राधिकरण अधिनियम, 1987 की धारा 12 के अंतर्गत निःशुल्क विधिक सहायता एवं अधिवक्ता हेतु आवेदन।

महोदय,
1. नाम: [APPLICANT_NAME] | पिता/पति: [PARENT_OR_SPOUSE] | आयु: [AGE] | मोबाइल: [MOBILE_NUMBER]
2. पता: [FULL_ADDRESS]
3. धारा 12 पात्रता श्रेणी: [CATEGORY_EG_WOMAN_CHILD_SCST_PWD_IN_CUSTODY_INDUSTRIAL_WORKMAN_OR_ANNUAL_INCOME_BELOW_STATE_LIMIT]।
4. मामले का संक्षिप्त विवरण एवं वाद संख्या (यदि लंबित हो): [BRIEF_MATTER_DESCRIPTION_AND_CASE_NO_IF_ANY]।
5. प्रार्थना: कृपया मेरे मामले की पैरवी हेतु निःशुल्क पैनल अधिवक्ता / विधिक सहायता उपलब्ध कराने की कृपा करें।

संलग्नक: पहचान-पत्र, पात्रता प्रमाण (जाति/दिव्यांगता/आय शपथ-पत्र यदि लागू हो), मामले के कागजात।
प्रार्थी/प्रार्थिनी,
[SIGNATURE_OR_THUMB] | [APPLICANT_NAME]""",
         ["DISTRICT", "STATE", "DATE", "APPLICANT_NAME", "PARENT_OR_SPOUSE", "AGE", "MOBILE_NUMBER", "FULL_ADDRESS", "CATEGORY_EG_WOMAN_CHILD_SCST_PWD_IN_CUSTODY_INDUSTRIAL_WORKMAN_OR_ANNUAL_INCOME_BELOW_STATE_LIMIT", "BRIEF_MATTER_DESCRIPTION_AND_CASE_NO_IF_ANY"],
         "https://nalsa.gov.in/"),

        # 26. Anti-Corruption / Bribe Demand Complaint (PCA 1988 S.7 & S.8)
        ("police-bribe-vigilance-pca", "police_criminal", "anti_corruption", "India",
         "Bilingual Anti-Corruption / Vigilance Complaint for Bribe Demand by Public Servant (PCA 1988)",
         "Prevention of Corruption Act, 1988 (as amended 2018)", "Section 7 & Section 8(1) Proviso",
         "Written complaint to State Vigilance / Anti-Corruption Bureau / Lokayukta (also serves as 7-day compelled-reporting protection record under S.8(1) proviso).",
         ["bribe", "corruption", "vigilance", "pca 1988", "section 7", "section 8", "acb"],
         ["रिश्वत शिकायत आवेदन", "भ्रष्टाचार निरोधक ब्यूरो शिकायत"],
         """To,
The Superintendent of Police (Anti-Corruption Bureau / State Vigilance Establishment) / Lokayukta,
[OFFICE_ADDRESS], [STATE].

Date: [DATE]
Subject: Complaint under Section 7 of Prevention of Corruption Act, 1988 against Bribe Demand by [OFFICIAL_NAME_AND_DESIGNATION].

Sir/Madam,
1. I, [COMPLAINANT_NAME], residing at [ADDRESS], Mobile: [MOBILE_NUMBER], had applied for [OFFICIAL_WORK_EG_MUTATION_CERTIFICATE_FIR_BILL] (Application No.: [APP_NO]) in the office of [DEPARTMENT_NAME].
2. On [DEMAND_DATE], [OFFICIAL_NAME_AND_DESIGNATION] demanded an illegal gratification (bribe) of ₹[BRIBE_AMOUNT] to perform this lawful public duty.
3. I do NOT wish to pay any bribe (OR if compelled earlier on [PAID_DATE], I am reporting this within 7 days to invoke statutory protection under the proviso to Section 8(1) of the Prevention of Corruption Act, 1988).
4. Request: Kindly register a complaint, verify the demand, take lawful trap/vigilance action, and protect me from retaliation.

Enclosures: Application receipt, call/message evidence (if available).
Yours faithfully,
[SIGNATURE] | [COMPLAINANT_NAME]""",
         """सेवा में,
पुलिस अधीक्षक (भ्रष्टाचार निरोधक संगठन / सतर्कता अधिष्ठान) / लोकायुक्त,
[OFFICE_ADDRESS], [STATE]।

दिनांक: [DATE]
विषय: भ्रष्टाचार निवारण अधिनियम, 1988 की धारा 7 के अंतर्गत लोक सेवक [OFFICIAL_NAME_AND_DESIGNATION] द्वारा रिश्वत मांगने की शिकायत।

महोदय,
1. मैंने विभाग [DEPARTMENT_NAME] में [OFFICIAL_WORK_EG_MUTATION_CERTIFICATE_FIR_BILL] (आवेदन संख्या: [APP_NO]) हेतु आवेदन किया था।
2. दिनांक [DEMAND_DATE] को [OFFICIAL_NAME_AND_DESIGNATION] ने इस वैध कार्य के बदले ₹[BRIBE_AMOUNT] की अवैध रिश्वत मांगी।
3. मैं रिश्वत नहीं देना चाहता/चाहती हूँ (अथवा यदि मजबूरी में दिनांक [PAID_DATE] को भुगतान करना पड़ा, तो धारा 8(1) के परन्तुक के अंतर्गत 7 दिनों के भीतर सूचित कर रहा/रही हूँ)।
4. प्रार्थना: कृपया सत्यापन कर विधिसम्मत ट्रैप/सतर्कता कार्यवाही करने की कृपा करें।

प्रार्थी/प्रार्थिनी,
[SIGNATURE] | [COMPLAINANT_NAME] | [MOBILE_NUMBER]""",
         ["OFFICE_ADDRESS", "STATE", "DATE", "OFFICIAL_NAME_AND_DESIGNATION", "COMPLAINANT_NAME", "ADDRESS", "MOBILE_NUMBER", "OFFICIAL_WORK_EG_MUTATION_CERTIFICATE_FIR_BILL", "APP_NO", "DEPARTMENT_NAME", "DEMAND_DATE", "BRIBE_AMOUNT", "PAID_DATE"],
         "https://indiacode.gov.in/"),
    ]

    return [make_template(*s) for s in specs]


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tpls = build_templates()
    OUT.write_text(json.dumps(tpls, indent=2, ensure_ascii=False))
    print(f"Wrote {len(tpls)} bilingual complaint templates -> {OUT}")


if __name__ == "__main__":
    main()
