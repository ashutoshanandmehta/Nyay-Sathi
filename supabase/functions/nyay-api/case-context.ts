import type { AgentAnswer, CaseMemoryModel, Language } from './contracts.ts'
import { PUBLIC_LEGAL_VOCABULARY } from './public-vocabulary.ts'

export interface DialogueItem { id:string; role:'user'|'assistant'; content:string }
export interface QuestionState extends Record<string,unknown> {
  id:string; text:string; slot:string; status:'asked'|'answered'|'declined'|'response_received'|'superseded'
  asked_at_turn:string; answer_source_ids:string[]; attempts:number
}

const digits=(text:string)=>text.replace(/[०-९]/g,c=>String('०१२३४५६७८९'.indexOf(c)))
const monthNames=[['jan','january','जनवरी'],['feb','february','फरवरी'],['mar','march','मार्च'],['apr','april','अप्रैल'],['may','मई'],['jun','june','जून'],['jul','july','जुलाई'],['aug','august','अगस्त'],['sep','sept','september','सितंबर','सितम्बर'],['oct','october','अक्टूबर'],['nov','november','नवंबर','नवम्बर'],['dec','december','दिसंबर','दिसम्बर']]

function validDate(year:number,month:number,day:number,today:string):string|null {
  const value=`${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`
  const date=new Date(value+'T00:00:00Z')
  return year>=1900 && Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===value && value<=today ? value : null
}

// Only literal, unambiguous user dates are projected. Model-inferred dates and
// ambiguous numeric/relative expressions remain questions, never current law.
export function explicitIncidentDate(message:string,today:string,lastQuestion=''):string|null {
  const text=digits(message.normalize('NFKC')).toLowerCase()
  const relevant=/\b(?:bought|purchased|delivered|delivery|payment|paid|debited|fraud|incident|happened|received|transaction|kharida|mila|hua|hui|tarikh)\b|घटना|भुगतान|डिलीवरी|खरीद|हुआ|तारीख/u.test(text)
    || /\b(?:when|date|kab|tarikh)\b|कब|तारीख/u.test(lastQuestion.toLowerCase()) && /\b(?:happen(?:ed)?|incident|deliver(?:y|ed)?|payment|transaction|purchase(?:d)?|bought|occur(?:red)?)\b|घटना|डिलीवरी|भुगतान/u.test(lastQuestion.toLowerCase())
  if(!relevant) return null
  const found:string[]=[]
  const add=(y:number,m:number,d:number)=>{const date=validDate(y,m,d,today);if(date)found.push(date)}
  for(const match of text.matchAll(/\b(\d{4})-(\d{2})-(\d{2})\b/g)) add(+match[1],+match[2],+match[3])
  for(const match of text.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g)) {
    if(+match[1]<=12 && +match[1]!==+match[2]) return null
    add(+match[3],+match[2],+match[1])
  }
  for(let m=0;m<monthNames.length;m++) {
    const names=monthNames[m].join('|')
    for(const match of text.matchAll(new RegExp(`(?:^|\\s)(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:${names})[.,]?\\s+(\\d{4})(?=$|[\\s.,!?])`,'gu'))) add(+match[2],m+1,+match[1])
    for(const match of text.matchAll(new RegExp(`(?:^|\\s)(?:${names})\\s+(\\d{1,2})(?:st|nd|rd|th)?[,]?\\s+(\\d{4})(?=$|[\\s.,!?])`,'gu'))) add(+match[2],m+1,+match[1])
  }
  return new Set(found).size===1 ? found[0] : null
}

// Form answers are the user's own confirmation of where and when.
export function intakeIncidentFacts(answers:Array<{question_id:string;status:string;value?:unknown;kind?:string;value_label?:string}>,today:string):{date:string|null;region:string|null} {
  const answered=answers.filter(a=>a.status==='answered'&&typeof a.value==='string') as Array<{question_id:string;value:string;kind?:string;value_label?:string}>
  // A question's declared kind is the structured signal; the id is only a fallback.
  const isDate=(a:{question_id:string;kind?:string})=>a.kind==='date'||!a.kind&&/date|when|time|day/i.test(a.question_id)||/(?:^|_)(?:date|when)(?:_|$)/i.test(a.question_id)
  const isPlace=(a:{question_id:string;kind?:string})=>a.kind==='location'||/location|state|jurisdiction|city|district|place|where|region|(?:^|_)ut(?:_|$)/i.test(a.question_id)
  let date:string|null=null
  for(const a of answered.filter(isDate)) {
    const value=a.value.normalize('NFKC').toLowerCase()
    if(/^\d{4}-\d{2}-\d{2}$/.test(value)) date=validDate(+value.slice(0,4),+value.slice(5,7),+value.slice(8,10),today)
    else if(/\b(?:today|tonight|aaj|abhi)\b|आज|अभी/u.test(value)) date=today
    else if(/\byesterday\b/.test(value)) date=new Date(Date.parse(today+'T00:00:00Z')-86_400_000).toISOString().slice(0,10)
    else date=explicitIncidentDate(value,today,'When did this incident happen?')
    if(date) break
  }
  const regionQuestion='In which state did the incident happen?'
  const regionOf=(a:{value:string;value_label?:string})=>explicitIncidentRegion(a.value_label||a.value,regionQuestion)
  const region=answered.filter(isPlace).map(regionOf).find(Boolean) ?? answered.map(regionOf).find(Boolean) ?? null
  return {date,region}
}

export function questionSlot(text:string):string {
  const value=text.normalize('NFKC').toLowerCase()
  if(/\b(?:when|date|kab|tarikh)\b|कब|तारीख/u.test(value)) return /complain|ticket|grievance|शिकायत/u.test(value)?'complaint_date':'incident_date'
  if(/state|city|location|district|shehar|rajya|शहर|राज्य/u.test(value)) return 'jurisdiction'
  if(/refund|replacement|remedy|resolution|चाहते|रिफंड/u.test(value)) return 'requested_remedy'
  if(/amount|how much|kitn|राशि|कितन/u.test(value)) return 'amount'
  if(/invoice|receipt|document|screenshot|proof|बिल|दस्तावेज/u.test(value)) return 'document'
  return 'detail:'+value.replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim().slice(0,100)
}

const incidentStates:Record<string,string[]>={
 'Andhra Pradesh':['andhra pradesh'],'Arunachal Pradesh':['arunachal pradesh'],'Assam':['assam'],'Bihar':['bihar','बिहार'],'Chhattisgarh':['chhattisgarh'],'Goa':['goa'],'Gujarat':['gujarat','गुजरात'],'Haryana':['haryana'],'Himachal Pradesh':['himachal pradesh'],'Jharkhand':['jharkhand'],'Karnataka':['karnataka'],'Kerala':['kerala'],'Madhya Pradesh':['madhya pradesh'],'Maharashtra':['maharashtra','महाराष्ट्र'],'Manipur':['manipur'],'Meghalaya':['meghalaya'],'Mizoram':['mizoram'],'Nagaland':['nagaland'],'Odisha':['odisha','orissa'],'Punjab':['punjab','पंजाब'],'Rajasthan':['rajasthan','राजस्थान'],'Sikkim':['sikkim'],'Tamil Nadu':['tamil nadu'],'Telangana':['telangana'],'Tripura':['tripura'],'Uttar Pradesh':['uttar pradesh','उत्तर प्रदेश'],'Uttarakhand':['uttarakhand'],'West Bengal':['west bengal'],'Delhi':['delhi','new delhi','दिल्ली'],'Jammu and Kashmir':['jammu and kashmir'],'Ladakh':['ladakh'],'Puducherry':['puducherry'],'Chandigarh':['chandigarh'],'Andaman and Nicobar Islands':['andaman and nicobar islands'],'Lakshadweep':['lakshadweep'],'Dadra and Nagar Haveli and Daman and Diu':['dadra and nagar haveli','daman and diu'],
}
export function explicitIncidentRegion(message:string,lastQuestion=''):string|null {
 const text=message.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ')
 const question=lastQuestion.toLowerCase()
 const isIncident=/\b(?:incident|happened|occurred|property|ghatna|hua|hui)\b|घटना|हुआ|हुई|जमीन|मकान/u.test(text)
   || /\b(?:state|city|where|rajya|shehar)\b|राज्य|शहर|कहाँ/u.test(question)&&/\b(?:incident|happen|happened|occur|property)\b|घटना|हुआ|जमीन/u.test(question)
 if(!isIncident)return null
 const found=Object.entries(incidentStates).filter(([,aliases])=>aliases.some(alias=>(' '+text+' ').includes(' '+alias+' '))).map(([state])=>state)
 return found.length===1?found[0]:null
}

export function updateQuestionLedger(memory:CaseMemoryModel,history:DialogueItem[],current:string,requestId:string,answer?:AgentAnswer):QuestionState[] {
  const ledger=(memory.pending_questions||[]).filter(q=>typeof q.id==='string' && typeof q.text==='string').map(q=>({...q})) as QuestionState[]
  if(!ledger.length) {
    const last=history.filter(m=>m.role==='assistant').at(-1)
    const text=last?.content.match(/[^.!?\n]+[?？]/gu)?.at(-1)?.trim()
    if(last && text) ledger.push({id:`question-${last.id}`,text,slot:questionSlot(text),status:'asked',asked_at_turn:last.id,answer_source_ids:[],attempts:1})
  }
  const active=[...ledger].reverse().find(q=>q.status==='asked')
  if(active && active.asked_at_turn!==requestId) {
    const declined=/^(?:i (?:do not|don't) know|not sure|skip|prefer not|pata nahi|nahin pata|पता नहीं|नहीं पता)[.!\s]*$/iu.test(current.trim())
    const slot = active.slot || questionSlot(active.text)
    const dateReply = ['incident_date', 'complaint_date'].includes(slot) && /\d/u.test(current) && Boolean(explicitIncidentDate(current, '9999-12-31', active.text))
    const regionReply = slot === 'jurisdiction' && Boolean(explicitIncidentRegion(current, active.text))
    if (declined || dateReply || regionReply) {
      active.status=declined?'declined':'response_received'
      active.answer_source_ids=[`request:${requestId}`]
    }
  }
  if(answer) {
    const question=answer.claims.find(c=>c.kind==='question')
    if(question) {
      const slot=questionSlot(question.text)
      const prior=[...ledger].reverse().find(q=>q.slot===slot)
      // Never silently re-open an answered or declined slot.
      if(!prior || !['answered','declined','response_received'].includes(prior.status)) {
        ledger.push({id:`question-${requestId}`,text:question.text.slice(0,700),slot,status:'asked',asked_at_turn:requestId,answer_source_ids:[],attempts:Number(prior?.attempts||0)+1})
      }
    }
  }
  return ledger.slice(-16)
}

// Deterministic O(n) PII scrubber + 14-domain legal query builder keeping private names,
// emails, phone/Aadhaar/account identifiers, PANs, and exact currency amounts out of
// public retrieval/embedding requests while unlocking all 5,087 rows across 14 domains.
const SELF_ID_EXEMPT_RE =
  /^(?:Hindu|Muslim|Christian|Sikh|Parsi|Buddhist|Jain|Indian|NRI|SC|ST|OBC|EWS|BPL|IPC|BNS|BNSS|BSA|CrPC|CPC|RTI|FIR|POSH|RERA|MACT|NALSA|DLSA|UPI|RBI|EPF)$/

export function scrubPublicLegalQuery(raw: string): string {
  if (typeof raw !== 'string' || !raw.trim()) return ''
  let text = raw.normalize('NFKC')

  // 1. Strip URLs and emails / UPI handles (e.g. user@example.com, name@oksbi)
  text = text.replace(/\bhttps?:\/\/\S+/giu, ' ')
  text = text.replace(/[\w.+-]+@[\w.-]+/gu, ' ')

  // 2. Strip GSTIN, PAN ([A-Z]{5}\d{4}[A-Z]), and IFSC ([A-Z]{4}0[A-Z0-9]{6})
  text = text.replace(/\b\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]\b/giu, ' ')
  text = text.replace(/\b[A-Z]{5}\d{4}[A-Z]\b/giu, ' ')
  text = text.replace(/\b[A-Z]{4}0[A-Z0-9]{6}\b/gu, ' ')

  // 3. Strip rupee / currency amounts (before digit scrubbing so trailing lakh/crore units are removed cleanly)
  text = text.replace(
    /(?:₹|\brs\.?|\binr\b|\brupees?\b)\s*[\d०-९,]+(?:\.[\d०-९]+)?(?:\s*(?:lakh|lac|lakhs|lacs|crore|crores|thousand|k|लाख|करोड़|हजार|हज़ार))?\b/giu,
    ' ',
  )
  text = text.replace(
    /\b[\d०-९,]+(?:\.[\d०-९]+)?\s*(?:₹|\binr\b|\brupees?\b|रुपये|रुपए|(?:lakh|lac|lakhs|lacs|crore|crores|लाख|करोड़)\s*(?:rupees?|rs\.?|रुपये|रुपए)?)\b/giu,
    ' ',
  )

  // 4. Strip spaced/hyphenated Aadhaar (4-4-4), Indian phone numbers (+91 / 5-5), and any 6+ digit sequence
  text = text.replace(/\b[\d०-९]{4}[\s-][\d०-९]{4}[\s-][\d०-९]{4}\b/gu, ' ')
  text = text.replace(/(?:\+91[\s-]?)?\b[6-9][\d०-९]{4}[\s-]?[\d०-९]{5}\b/gu, ' ')
  text = text.replace(/\+91[\s-]?[\d०-९]{6,12}\b/gu, ' ')
  text = text.replace(/\b[\d०-९]{6,}\b/gu, ' ')

  // 5. Strip self-identification name clauses and uppercase placeholder tokens (e.g. "I am Rahul Sharma", "I am PRIVATE_NAME")
  text = text.replace(/\b[A-Z]{2,}_[A-Z0-9_]+\b/g, ' ')
  text = text.replace(
    /\b(?:[Mm]y\s+name\s+is|[Ii]\s+am|[Ii]['’]m|[Tt]his\s+is)\s+([A-Z][A-Za-z'-]*(?:\s+[A-Z][A-Za-z'-]*){0,2})/g,
    (full, captured: string) => {
      const firstToken = captured.split(/\s+/)[0] || ''
      return SELF_ID_EXEMPT_RE.test(firstToken) ? full : ' '
    },
  )
  text = text.replace(/(?:मेरा\s+नाम\s+\S+(?:\s+\S+)?\s+है|\bmera\s+naam\s+\S+(?:\s+\S+)?\s+hai\b)/giu, ' ')

  // 6. Clean control characters, orphan punctuation spacing, and truncate cleanly to <= 350 chars
  text = text
    .replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ')
    .replace(/\s+([,.;:!?])/gu, '$1')
    .replace(/(?:^|[\s])[.,;:]+(?=\s|$)/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()

  if (text.length <= 350) return text
  const cut = text.slice(0, 350)
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace >= 260 ? cut.slice(0, lastSpace) : cut).trim()
}

const publicConcepts:Array<[RegExp,string]>=[
  [/refund|return|paise.*wapas|paisa.*wapas|रिफंड|पैसे.*वापस/iu,'consumer refund return'],
  [/defect|broken|damag|faulty|kharab|खराब|टूटा/iu,'defective damaged product replacement'],
  [/order|deliver|seller|e[ -]?commerce|ई[ -]?कॉमर्स|amazon|flipkart|मंगाय|डिलीवरी|विक्रेता/iu,'ecommerce seller delivery consumer grievance'],
  [/fraud|scam|unauthori|dhok|ठगी|धोखा|फ्रॉड/iu,'financial fraud unauthorized payment reporting'],
  [/upi|bank|payment|debit|credit|transaction|bhugtan|भुगतान|बैंक|पैसे/iu,'banking UPI payment transaction grievance'],
  [/insurance|policy|बीमा/iu,'insurance consumer claim grievance'],
  [/flight|airline|travel|उड़ान/iu,'flight travel consumer service grievance'],
  [/telecom|broadband|internet|mobile|फोन/iu,'telecom consumer service grievance'],
  [/lawyer|legal aid|nalsa|dlsa|lok adalat|mediation|vakil|वकील|विधिक|लोक अदालत/iu,'legal aid assistance'],
  [/police|fir|zero fir|arrest|bail|remand|custody|warrant|chargesheet|ipc|bns|bnss|bsa|crpc|पुलिस|गिरफ्तारी|जमानत|एफआईआर/iu,'police criminal law procedure'],
  [/constitution|\barticles?\b|fundamental rights?|writ|habeas corpus|mandamus|supreme court|high court|संविधान|अनुच्छेद|मौलिक अधिकार|रिट/iu,'constitutional rights articles remedies'],
  [/cheque|check bounce|dishonou?r|section 138|\bni act\b|negotiable instrument|contract|breach|promissory|specific relief|money recovery|चेक बाउंस|अनुबंध/iu,'civil contract cheque dishonour section 138'],
  [/tenant|tenancy|landlord|rent|eviction|lease|security deposit|pagdi|rera|builder|flat possession|किरायेदार|मकान मालिक|किराया|बिल्डर/iu,'tenancy rent eviction rera rights'],
  [/land|property|mutation|dakhil[ -]?kharij|khatauni|khasra|jamabandi|parimarjan|sale deed|bainama|registry|partition|ancestral|encroachment|kabza|patta|जमीन|संपत्ति|दाखिल खारिज|खतौनी|जमाबंदी|रजिस्ट्री|बंटवारा/iu,'land property mutation title dispute'],
  [/labour|worker|employee|employer|salary|wages?|epf|\bpf\b|gratuity|posh|harassment|maternity|overtime|termination|retrenchment|bonded|मजदूर|वेतन|सैलरी|ग्रेच्युटी|पीएफ/iu,'labour wages employment rights'],
  [/divorce|maintenance|alimony|custody|guardianship|domestic violence|pwdva|dowry|498a|stridhan|pocso|marriage|senior citizen|atrocity|तलाक|गुजारा भत्ता|घरेलू हिंसा|दहेज|कस्टडी/iu,'family marriage maintenance protection'],
  [/\brti\b|right to information|information commission|public grievance|lok shikayat|cpgrams|bribe|corruption|panchayat|municipality|आरटीआई|सूचना का अधिकार|रिश्वत|लोक शिकायत/iu,'rti governance public grievance'],
  [/ration|nfsa|mgnrega|mnrega|pm[ -]?kisan|pmay|ayushman|pension|aadhaar|scholarship|\brte\b|caste certificate|income certificate|domicile|birth certificate|death certificate|राशन|मनरेगा|आयुष्मान|पेंशन|आधार|प्रमाण पत्र/iu,'government welfare citizen entitlement'],
  [/electricity|bijli|power outage|transformer|smart meter|discom|water supply|lpg|gas cylinder|बिजली|मीटर|ट्रांसफॉर्मर/iu,'electricity utilities consumer rules'],
  [/motor accident|road accident|\bmact\b|hit and run|traffic challan|driving licen[cs]e|motor vehicle|सड़क दुर्घटना|एक्सीडेंट|चालान/iu,'motor accident mact compensation'],
  [/limitation|deadline|time limit|notice|धारा|अधिनियम|संहिता|कानून|अदालत|अवधि/iu,'legal limitation deadline'],
  [/complain|grievance|shikayat|शिकायत/iu,'complaint grievance redressal procedure'],
]

const LEGAL_QUERY_SIGNAL_RE =
  /\b(?:ipc|bns|bnss|bsa|crpc|cpc|iea|constitution|constitutional|articles?|sections?|acts?|rules?|codes?|sanhita|statutes?|laws?|legal|rights?|courts?|judges?|magistrates?|tribunals?|commissions?|ombudsman|writs?|petitions?|appeals?|suits?|notices?|affidavits?|agreements?|contracts?|deeds?|leases?|evictions?|tenants?|landlords?|rents?|rera|builders?|cheques?|dishonou?r|bounce|138|420|498a|fir|arrests?|bails?|custody|divorce|maintenance|alimony|dowry|domestic|posh|epf|gratuity|wages?|salary|labour|workers?|employees?|employers?|rti|ration|pension|aadhaar|mgnrega|ayushman|mutation|khatauni|khasra|jamabandi|property|land|partition|ancestral|inheritance|succession|will|electricity|bijli|meters?|challan|mact|accidents?|insurance|upi|fraud|scam|cyber|refunds?|warranty|defective|consumer|nalsa|dlsa|adalat|mediation|helpline)\b|(?:संविधान|अनुच्छेद|धारा|अधिनियम|संहिता|कानून|अदालत|न्यायालय|पुलिस|जमानत|गिरफ्तारी|एफआईआर|किराया|मकान|जमीन|संपत्ति|खतौनी|जमाबंदी|दाखिल|रजिस्ट्री|तलाक|दहेज|भत्ता|मजदूरी|वेतन|पीएफ|ग्रेच्युटी|आरटीआई|राशन|पेंशन|आधार|बिजली|दुर्घटना|रिफंड|धोखाधड़ी|चेक|शिकायत|वकील)/iu

export function publicIssueQuery(current:string,priorUsers:Array<{content:string}>,domain:string,includeOriginal=true):string {
  const conceptsFor=(text:string)=>{
    const goods=/defect|broken|damag|faulty|kharab|replacement|खराब|टूटा|रिप्लेसमेंट/iu.test(text)
    const connectivity=/telecom|broadband|internet|recharge|\bsim\b|network|call drop|डेटा|रिचार्ज|नेटवर्क|सिम|ब्रॉडबैंड|इंटरनेट/iu.test(text)
    return publicConcepts.filter(([pattern,term])=>pattern.test(text)&&(!goods||connectivity||!term.startsWith('telecom '))).map(([,term])=>term)
  }
  const vocabularyMatches=(text:string)=>{
    const normalized=text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ')
    return PUBLIC_LEGAL_VOCABULARY.map(entry=>({entry,score:Math.max(0,...entry.phrases.map(phrase=>{
      const publicPhrase=phrase.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim()
      return publicPhrase.length>=3 && (' '+normalized+' ').includes(' '+publicPhrase+' ')?publicPhrase.length:0
    }))})).filter(item=>item.score>0).sort((a,b)=>b.score-a.score).slice(0,3)
  }
  const currentVocabulary=vocabularyMatches(current)
  const priorText=priorUsers.slice(-2).map(m=>m.content).join(' ')
  const selected=currentVocabulary.length?currentVocabulary:vocabularyMatches(priorText)
  const currentMatches=conceptsFor(current)
  const currentHasLegalSignal=Boolean(currentMatches.length || currentVocabulary.length || LEGAL_QUERY_SIGNAL_RE.test(current))
  const text=currentHasLegalSignal ? current : priorText
  const terms=conceptsFor(text)
  if(/e[ -]?commerce|ई[ -]?कॉमर्स/iu.test(text)&&/acknowledg|redress|time.?limit|प्राप्ति|निपटार|समय.?सीमा/iu.test(text))terms.unshift('ecommerce grievance officer complaint acknowledgement redressal time limit')
  const knownDomain = Boolean(domain && !['unknown', 'general'].includes(domain))
  if(!terms.length && knownDomain) terms.push(domain.replaceAll('_',' ')+' rights grievance')

  const hasAnyLegalSignal = Boolean(
    terms.length ||
    selected.length ||
    knownDomain ||
    (text && LEGAL_QUERY_SIGNAL_RE.test(text)),
  )
  if (!hasAnyLegalSignal) return ''

  const scrubbed = includeOriginal ? scrubPublicLegalQuery(text) : ''
  // Keep specific issue terms & vocabulary ahead of scrubbed legal query text and within
  // the same 600-character bound used by SQL, so truncation cannot discard the core issue.
  return [...new Set([...terms,...selected.flatMap(({entry})=>[entry.concept,...entry.terms]),...(scrubbed ? [scrubbed] : [])])].join(' ').slice(0,600)
}

export function boundedCaseContext(context:{memory:{memory:CaseMemoryModel;summary:string};recentDialogue?:DialogueItem[];documentStatuses?:Array<{filename:string;status:string;extraction_status:string}>;requestId:string},current:string) {
  const memory=context.memory.memory
  return {
    case_stage:memory.case_stage,domain:memory.domain,requested_remedy:memory.requested_remedy,
    summary:context.memory.summary.slice(0,1000),
    recent_dialogue:(context.recentDialogue||[]).slice(-6).map(m=>({role:m.role,content:m.content.slice(0,1000)})),
    pending_questions:updateQuestionLedger(memory,context.recentDialogue||[],current,context.requestId),
    contradictions:memory.contradictions.filter(c=>!c.resolved).slice(0,4),
    actions_completed:memory.actions_completed.slice(-5),
    document_processing:context.documentStatuses||[],
    policy:'Address the latest request. Use relevant context and ask only for facts that change the next action. Dates and allegations are user reports, not adjudicated facts.',
  }
}

export function missingDateQuestion(language:Language):string {
  return {en:'On what date did the delivery, payment, or incident you need help with occur?',hi:'जिस डिलीवरी, भुगतान या घटना के बारे में मदद चाहिए, वह किस तारीख को हुई थी?',hinglish:'Jis delivery, payment ya incident ke liye help chahiye, woh kis tareekh ko hua tha?'}[language]
}
