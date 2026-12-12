// Guidance that does not depend on the model: the rights of an arrested person under the BNSS,
// quoted from the official text in the legal corpus. A withheld reply in an arrest or custody
// conversation carries these steps, so the user is never left with nothing.
import type { BentoReply } from './bento-contract.ts'
import type { Language } from './contracts.ts'
import type { GroundedNumberedSource } from './agent-v3-turn.ts'

const BNSS_URL = 'https://www.ncrb.mha.gov.in/uploads/SankalanPortal/DownloadPDF/BNSS2023.pdf'

function bnss(citation_number: number, section: string, title: string, text: string): GroundedNumberedSource {
  return {
    citation_number,
    passage_id: `act-bnss-2023-s${section}`,
    source_id: 'bnss-2023',
    title: `Bharatiya Nagarik Suraksha Sanhita, 2023 — Section ${section}: ${title}`,
    locator: `Section ${section}`,
    text,
    canonical_url: BNSS_URL,
    retrieved_at: '2026-12-13T00:00:00Z',
    limitations: '',
    origin: 'official_pack',
    source_type: 'indian_official',
    effective_date: '2024-07-01',
    verification_status: 'verified_official_source',
  }
}

export const ARREST_FLOOR_SOURCES: GroundedNumberedSource[] = [
  bnss(1, '47', 'Person arrested to be informed of grounds of arrest and of right to bail',
    '47. (1) Every police officer or other person arresting any person without warrant shall forthwith communicate to him full particulars of the offence for which he is arrested or other grounds for such arrest. (2) Where a police officer arrests without warrant any person other than a person accused of a non-bailable offence, he shall inform the person arrested that he is entitled to be released on bail and that he may arrange for sureties on his behalf.'),
  bnss(2, '36', 'Procedure of arrest and duties of officer making arrest',
    '36. Every police officer while making an arrest shall— (a) bear an accurate, visible and clear identification of his name which will facilitate easy identification; (b) prepare a memorandum of arrest which shall be— (i) attested by at least one witness, who is a member of the family of the person arrested or a respectable member of the locality where the arrest is made; (ii) countersigned by the person arrested; and (c) inform the person arrested, unless the memorandum is attested by a member of his family, that he has a right to have a relative or a friend or any other person named by him to be informed of his arrest.'),
  bnss(3, '58', 'Person arrested not to be detained more than twenty-four hours',
    "58. No police officer shall detain in custody a person arrested without warrant for a longer period than under all the circumstances of the case is reasonable, and such period shall not, in the absence of a special order of a Magistrate under section 187, exceed twenty-four hours exclusive of the time necessary for the journey from the place of arrest to the Magistrate's Court, whether having jurisdiction or not."),
]

const ARREST_FLOOR_STEPS: Record<Language, {heading: string; steps: BentoReply['steps']}> = {
  en: {
    heading: 'Rights after an arrest',
    steps: [
      {title: 'Ask for the grounds of arrest', detail: 'Police must tell the arrested person the full particulars of the offence or other grounds for the arrest. For a bailable offence they must also say the person can be released on bail [1](#cite-1).'},
      {title: 'Check the arrest memo and inform family', detail: 'The arresting officer must prepare an arrest memo attested by a witness and signed by the arrested person, and must tell them they can have a relative or friend informed [2](#cite-2).'},
      {title: 'No more than 24 hours without a magistrate', detail: "Police cannot hold the person beyond 24 hours, apart from travel time to court, without a magistrate's order [3](#cite-3). Note the time of arrest."},
    ],
  },
  hi: {
    heading: 'गिरफ्तारी के बाद के अधिकार',
    steps: [
      {title: 'गिरफ्तारी का कारण पूछें', detail: 'पुलिस को गिरफ्तार व्यक्ति को अपराध का पूरा विवरण या गिरफ्तारी का कारण तुरंत बताना होता है। जमानती अपराध में यह भी बताना होता है कि व्यक्ति जमानत पर रिहा हो सकता है [1](#cite-1)।'},
      {title: 'अरेस्ट मेमो देखें और परिवार को सूचना दिलाएँ', detail: 'गिरफ्तार करने वाले अधिकारी को एक गवाह से सत्यापित और गिरफ्तार व्यक्ति के हस्ताक्षर वाला अरेस्ट मेमो बनाना होता है, और बताना होता है कि वह किसी रिश्तेदार या दोस्त को सूचना दिला सकता है [2](#cite-2)।'},
      {title: 'मजिस्ट्रेट के बिना 24 घंटे से ज़्यादा नहीं', detail: 'पुलिस मजिस्ट्रेट के आदेश के बिना व्यक्ति को 24 घंटे से ज़्यादा हिरासत में नहीं रख सकती, अदालत तक जाने का समय छोड़कर [3](#cite-3)। गिरफ्तारी का समय नोट करें।'},
    ],
  },
  hinglish: {
    heading: 'Giraftari ke baad ke adhikaar',
    steps: [
      {title: 'Giraftari ka kaaran poochein', detail: 'Police ko giraftar vyakti ko apradh ki poori jaankari ya giraftari ka kaaran turant batana hota hai. Bailable apradh mein yeh bhi batana hota hai ki vyakti bail par chhoot sakta hai [1](#cite-1).'},
      {title: 'Arrest memo dekhein aur parivaar ko soochna dilayein', detail: 'Giraftar karne wale officer ko ek gawah se attest aur giraftar vyakti ke signature wala arrest memo banana hota hai, aur batana hota hai ki woh kisi rishtedaar ya dost ko soochna dila sakta hai [2](#cite-2).'},
      {title: 'Magistrate ke bina 24 ghante se zyada nahi', detail: 'Police magistrate ke order ke bina vyakti ko 24 ghante se zyada hirasat mein nahi rakh sakti, court tak ke safar ka samay chhodkar [3](#cite-3). Giraftari ka samay note karein.'},
    ],
  },
}

const CUSTODY_RE = /\b(?:arrest(?:ed)?|custody|detain(?:ed)?|taken\s+to\s+(?:the\s+)?(?:police\s+)?station|not\s+free\s+to\s+leave|giraft?a?r\w*|hirasat|thane\s+le\s+gaye)\b|गिरफ्तार|हिरासत|थाने\s+ले\s+गए/iu

export function indicatesCustody(text: string): boolean {
  return CUSTODY_RE.test(text)
}

export function arrestFloor(language: Language): {heading: string; steps: BentoReply['steps']; sources: GroundedNumberedSource[]} {
  return {...ARREST_FLOOR_STEPS[language], sources: ARREST_FLOOR_SOURCES}
}
