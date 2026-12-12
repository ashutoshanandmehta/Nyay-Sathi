export interface EmbeddingBudgetContext {
  executionId: string
  ownerId: string
  leaseToken: string
}

export class EmbeddingBudgetError extends Error {}

// Shared with Antigravity. Dates and region must come from confirmed case data.
export interface RetrievalRequest {
  query: string
  region: string | null
  domain?: string | null
  incidentDate: string | null
  asOfDate: string
  dateBasis?: RetrievalDateBasis
  allowUnconfirmedDate?: boolean
  limit: number
  signal: AbortSignal
  embeddingBudget?: EmbeddingBudgetContext
}
export interface RetrievedPassage {
  sourceTier?:'official_text'|'editorial'
  passageId: string
  documentId: string
  title: string
  text: string
  locator: string
  officialUrl: string
  authority: string
  region: string
  validFrom: string | null
  validUntil: string | null
  dateIndependent?: boolean
  dateUnconfirmed?: boolean
  version: string
  acquiredAt: string
  reviewState: 'approved' | 'pending' | 'retired'
  limitations: string[]
  relatedPassageIds: string[]
}
export interface RetrievalResult {
  passages: RetrievedPassage[]
  limitations: string[]
}
export type RetrieveEvidence = (request: RetrievalRequest)=>Promise<RetrievalResult>
export type RetrievalDateBasis = 'confirmed_incident' | 'general_current_law' | 'incident_date_required'

export function retrievalDateBasis(message: string, incidentDate: string | null): RetrievalDateBasis {
  if (incidentDate) return 'confirmed_incident'
  const query = message.normalize('NFKC').toLowerCase()
  // A statute's title year is not an incident date. Only remove years directly
  // attached to a named law; other years and first-person/history cues stay gated.
  const temporalQuery=query.replace(/\b(act|rules?|regulations?|code|sanhita)\s*,?\s*(?:19|20)\d{2}\b/gu,'$1')
    .replace(/(अधिनियम|नियम|संहिता)\s*,?\s*(?:19|20)\d{2}\b/gu,'$1')
  // Default to requiring a confirmed date. A first-person or historical query is not
  // promoted to current law simply because it contains a question about rules.
  const caseSpecific = /\b(my|mine|i|me|we|our|yesterday|last|ago|before|previous|happened|mera|meri|mere|maine|mujhe|humara|hamara|kal|pichle|hua|hui|gaye|gaya)\b|(?:मेरा|मेरी|मेरे|मैंने|मुझे|हमारा|हमारे|पिछले|कल|हुआ|हुई)|\b(?:19|20)\d{2}\b/u
  const general = /\b(?:what (?:are|is) (?:the |current )?(?:rules?|law|procedure|legal|rights?|time limit|difference|distinction|meaning)|difference between|distinction between|compare|versus|vs\.?|explain|define|generally|current (?:law|rules?)|kya (?:niyam|kanoon|fark|antar)|aaj ke niyam)\b|(?:क्या नियम|क्या कानून|क्या अंतर|क्या फर्क|तुलना|सामान्यतः|वर्तमान नियम|मौजूदा कानून)/u
  const statutoryQuestion=/\bwhat (?:do|does)\b.{0,180}\b(?:act|rules?|regulations?|code|sanhita)\b.{0,80}\b(?:say|provide|require|mean|allow)\b|(?:अधिनियम|नियम|संहिता).{0,100}(?:क्या कहते|क्या कहता|क्या कहती|क्या प्रावधान)|\b(?:act|rules?|code)\b.{0,100}\bkya (?:kehte|kehta|kehti)\b/u
  return !caseSpecific.test(temporalQuery) && (general.test(temporalQuery)||statutoryQuestion.test(temporalQuery)) ? 'general_current_law' : 'incident_date_required'
}

const UNCONFIRMED_DATE_LIMITATION = (asOfDate: string) =>
  `Incident date is unconfirmed; showing provisions retrieved as of ${asOfDate}. Confirm exact incident date before relying on transitional statutes (e.g., BNS/BNSS/BSA effective 1 July 2024 vs former IPC/CrPC/IEA).`

export function applicablePassages(results: RetrievalResult, request: RetrievalRequest): RetrievedPassage[] {
  const allowUnconfirmed = request.allowUnconfirmedDate === true
  const date = request.incidentDate ?? (request.dateBasis === 'general_current_law' ? request.asOfDate : null)
  const unconfirmedDate = allowUnconfirmed && date === null

  const candidates = results.passages.slice(0,request.limit).filter(p => {
    let url: URL
    try { url = new URL(p.officialUrl) } catch { return false }
    const regionMatches = p.region==='India' || p.region===request.region || (allowUnconfirmed && request.region===null)
    const dateMatches = p.dateIndependent===true
      || (date!==null && p.validFrom!==null && p.validFrom<=date && (!p.validUntil || date<p.validUntil))
      || (unconfirmedDate && (p.validFrom===null || p.validFrom<=request.asOfDate))

    return p.reviewState==='approved' && /^[\w.-]{1,100}$/.test(p.passageId)
      && !p.passageId.startsWith('segment') && Boolean(p.version && p.documentId && p.locator && p.text)
      && p.text.length<=3200 && url.protocol==='https:' && !url.username && !url.password
      && regionMatches
      && dateMatches
  }).map(p => {
    if (!unconfirmedDate || p.dateIndependent === true) return p
    const note = `Incident date unconfirmed: verify applicability window (effective_from=${p.validFrom || 'unspecified'}${p.validUntil ? `, effective_until=${p.validUntil}` : ''}).`
    return {
      ...p,
      dateUnconfirmed: true,
      limitations: p.limitations.includes(note) ? p.limitations : [...p.limitations, note],
    }
  })

  let eligible=candidates.filter(p=>candidates.filter(q=>q.passageId===p.passageId).length===1)
  while(true) {
    const ids=new Set(eligible.map(p=>p.passageId))
    const next=eligible.filter(p=>p.relatedPassageIds.every(id=>ids.has(id)))
    if(next.length===eligible.length) return next
    eligible=next
  }
}

export async function retrieveWithUnconfirmedDateSupport(
  retrieve: RetrieveEvidence,
  request: RetrievalRequest & { message?: string },
): Promise<RetrievalResult & { dateBasis: RetrievalDateBasis; dateUnconfirmed: boolean }> {
  const dateBasis = request.dateBasis ?? retrievalDateBasis(request.message ?? request.query, request.incidentDate)
  const allowUnconfirmedDate = request.allowUnconfirmedDate ?? true
  const fullRequest: RetrievalRequest = {
    ...request,
    dateBasis,
    allowUnconfirmedDate,
  }
  const raw = await retrieve(fullRequest)
  const passages = applicablePassages(raw, fullRequest)
  const dateUnconfirmed = request.incidentDate === null && dateBasis === 'incident_date_required'
  const limitations = [...raw.limitations]
  if (dateUnconfirmed) {
    limitations.push(UNCONFIRMED_DATE_LIMITATION(request.asOfDate))
  }
  return {
    passages,
    limitations: [...new Set(limitations)],
    dateBasis,
    dateUnconfirmed,
  }
}
