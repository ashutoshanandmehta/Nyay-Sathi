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

// A controlled multilingual vocabulary keeps private names, account identifiers
// and document text out of public retrieval/embedding requests.
const publicConcepts:Array<[RegExp,string]>=[
  [/refund|return|paise.*wapas|paisa.*wapas|रिफंड|पैसे.*वापस/iu,'consumer refund return'],
  [/defect|broken|damag|faulty|kharab|खराब|टूटा/iu,'defective damaged product replacement'],
  [/order|deliver|seller|e[ -]?commerce|ई[ -]?कॉमर्स|amazon|flipkart|मंगाय|डिलीवरी|विक्रेता/iu,'ecommerce seller delivery consumer grievance'],
  [/fraud|scam|unauthori|dhok|ठगी|धोखा|फ्रॉड/iu,'financial fraud unauthorized payment reporting'],
  [/upi|bank|payment|debit|credit|transaction|bhugtan|भुगतान|बैंक|पैसे/iu,'banking UPI payment transaction grievance'],
  [/insurance|policy|बीमा/iu,'insurance consumer claim grievance'],
  [/flight|airline|travel|उड़ान/iu,'flight travel consumer service grievance'],
  [/telecom|broadband|internet|mobile|फोन/iu,'telecom consumer service grievance'],
  [/lawyer|legal aid|vakil|वकील|विधिक/iu,'legal aid assistance'],
  [/police|fir|पुलिस/iu,'police complaint procedure'],
  [/limitation|deadline|time limit|अवधि/iu,'legal limitation deadline'],
  [/complain|grievance|shikayat|शिकायत/iu,'complaint grievance redressal procedure'],
]
export function publicIssueQuery(current:string,priorUsers:Array<{content:string}>,domain:string):string {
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
  const selected=currentVocabulary.length?currentVocabulary:vocabularyMatches(priorUsers.slice(-2).map(m=>m.content).join(' '))
  const currentMatches=conceptsFor(current)
  const text=currentMatches.length ? current : priorUsers.slice(-2).map(m=>m.content).join(' ')
  const terms=conceptsFor(text)
  if(/e[ -]?commerce|ई[ -]?कॉमर्स/iu.test(text)&&/acknowledg|redress|time.?limit|प्राप्ति|निपटार|समय.?सीमा/iu.test(text))terms.unshift('ecommerce grievance officer complaint acknowledgement redressal time limit')
  if(!terms.length && ['consumer','banking','financial_fraud'].includes(domain)) terms.push(domain.replaceAll('_',' ')+' rights grievance')
  // Keep specific issue terms ahead of broad vocabulary expansion and within the
  // same 600-character bound used by SQL, so truncation cannot discard the issue.
  return [...new Set([...terms,...selected.flatMap(({entry})=>[entry.concept,...entry.terms])])].join(' ').slice(0,600)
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
