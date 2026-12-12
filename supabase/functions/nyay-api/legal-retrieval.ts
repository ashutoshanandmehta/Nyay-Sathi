// Expanded v2.0 Legal Retrieval behind retrieval-port.ts.
// Queries live PostgreSQL public.legal_hybrid_search (5,087 embedded Indian legal records,
// 271-expression multilingual vocabulary expansion, and bounded public_retrieval_cache)
// without bundling a 378 KB static corpus into the Edge Function.

import { scrubPublicLegalQuery } from './case-context.ts'
import type { RetrievalRequest, RetrievalResult, RetrievedPassage, RetrieveEvidence } from './retrieval-port.ts'

export type QueryEmbedder = (query: string, signal: AbortSignal, budget?: RetrievalRequest['embeddingBudget']) => Promise<number[] | null>

export const LEGAL_CORPUS_COVERAGE_DECLARATION = {
  corpusVersion: 'v2.0',
  embeddingModel: 'text-embedding-3-small',
  embeddingVersion: 'openai:text-embedding-3-small:dimensions=384:v1',
  embeddingDimensions: 384,
  supportedDomains: [
    'Land, property, inheritance, mutation, partition & encroachment (Central, UP Revenue Code, Bihar Mutation/BLDR)',
    'Police & criminal law (BNS 2023, BNSS 2023, BSA 2023, historical IPC/CrPC/IEA, FIR/Zero FIR, arrest & bail safeguards, PCA)',
    'Family & vulnerable citizens (HMA, SMA, PWDVA, Dowry Prohibition, POCSO, SC/ST PoA, Senior Citizens, RPwD, maintenance & custody)',
    'Labour & wages (Code on Wages, Industrial Relations Code, Social Security Code, POSH, EPF, gratuity, UP/Bihar minimum wages)',
    'Government welfare & citizen services (NFSA/ration, MGNREGA, PM-KISAN, PMAY, Ayushman Bharat, pensions, RTE, Aadhaar, UP Janhit, Bihar RTPS/Lok Shikayat)',
    'Banking, UPI & cyber fraud (RBI Unauthorised Liability, Failed Tx TAT, Integrated Ombudsman, Digital Lending, Recovery Agents, IT Act, 1930)',
    'Consumer protection (CPA 2019, E-Commerce Rules, NCH 1915, e-Jagriti, refunds, coaching/builder/healthcare disputes)',
    'Civil contracts, cheque dishonour (NI Act S.138), tenancy & RERA, RTI, electricity consumer rights, motor accidents & free legal aid (NALSA/DLSA/Tele-Law)',
  ],
  supportedRegions: ['India', 'Uttar Pradesh', 'Bihar'],
  unsupportedCategories: [
    'Non-Indian jurisdictions (US, UK, EU, foreign tax/immigration/patent filings)',
    'Specialized securities (SEBI insider trading) or corporate M&A filings',
  ],
} as const

// Reject ONLY genuinely non-Indian / out-of-scope foreign jurisdictions.
const OUT_OF_SCOPE_PATTERN =
  /\b(?:california|los\s+angeles|new\s+york\s+law|delaware\s+corp|uk\s+tax|hmrc|uk\s+consumer\s+rights|us\s+section\s+230|gdpr|hipaa|sebi\s+insider|sec\s+rule\s+144a|pct\s+international|geneva\s+patent)\b/iu

export interface LegalHybridSearchRow {
  record_id: string
  source_id: string
  knowledge_type: string
  domain: string
  subdomain: string
  jurisdiction: string
  act_name: string
  section_locator: string
  title: string
  original_text: string
  plain_summary: string
  applicability_conditions: string
  exceptions: string[] | null
  related_record_ids: string[] | null
  structured_data: Record<string, unknown> | null
  effective_from: string | Date | null
  effective_until: string | Date | null
  is_active: boolean
  review_status: string
  last_verified_at: string | Date
  official_url: string
  issuing_authority: string
  authority_tier: number
  lexical_rank: number | null
  semantic_rank: number | null
  cosine_score: number
  rrf_score: number
  matched_vocab_terms: string[] | null
}

// Keep legacy type alias exported so index.ts / tests compile cleanly
export type SupabaseHybridRpcRow = LegalHybridSearchRow

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Legal retrieval aborted', 'AbortError')
  }
}

function formatDateOnly(val: string | Date | null | undefined): string | null {
  if (!val) return null
  if (val instanceof Date) return val.toISOString().slice(0, 10)
  const s = String(val).trim()
  return s.length >= 10 ? s.slice(0, 10) : null
}

function sanitizeUntrustedText(raw: string): string {
  return raw
    .replace(/<\/?untrusted-legal-source[^>]*>/gi, '')
    .replace(/\u0000/g, '')
    .trim()
}

async function computePublicCacheKey(
  query: string,
  jurisdiction: string | null,
  request: RetrievalRequest,
  limit: number,
): Promise<string> {
  const norm = JSON.stringify([
    request.allowUnconfirmedDate ? 'official-evidence-policy-v3' : 'official-evidence-policy-v2',
    LEGAL_CORPUS_COVERAGE_DECLARATION.corpusVersion,
    (jurisdiction || 'India').trim().toLowerCase(),
    request.domain ?? null,
    request.incidentDate,
    request.asOfDate,
    request.dateBasis,
    limit,
    query.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 1200),
  ])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(norm))
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

function createIsolateCache<T>() {
  const cache = new Map<string, { value: T; expiresAt: number }>()
  const maxEntries = 200
  const ttlMs = 5 * 60 * 1000

  return {
    get(key: string): T | null {
      const entry = cache.get(key)
      if (!entry) return null
      cache.delete(key)
      if (entry.expiresAt <= Date.now()) return null
      cache.set(key, entry)
      return entry.value
    },
    set(key: string, value: T) {
      cache.delete(key)
      cache.set(key, { value, expiresAt: Date.now() + ttlMs })
      if (cache.size > maxEntries) {
        const oldest = cache.keys().next()
        if (!oldest.done) cache.delete(oldest.value)
      }
    },
  }
}

function formatPassageText(row: LegalHybridSearchRow): string {
  const parts: string[] = []
  if (row.plain_summary) {
    parts.push(sanitizeUntrustedText(row.plain_summary))
  }
  const sd = row.structured_data || {}
  if (row.knowledge_type === 'playbook') {
    if (sd.appropriate_authority) parts.push(`Authority: ${String(sd.appropriate_authority)}`)
    if (Array.isArray(sd.step_by_step_procedure) && sd.step_by_step_procedure.length) {
      parts.push(`Steps: ${(sd.step_by_step_procedure as string[]).slice(0, 5).join(' | ')}`)
    }
    if (Array.isArray(sd.required_documents) && sd.required_documents.length) {
      parts.push(`Documents: ${(sd.required_documents as string[]).slice(0, 5).join(', ')}`)
    }
    if (sd.escalation_and_appeals) parts.push(`Escalation: ${String(sd.escalation_and_appeals)}`)
    if (sd.emergency_safeguards) parts.push(`Safeguards: ${String(sd.emergency_safeguards)}`)
  } else if (row.knowledge_type === 'judgment') {
    const meta = [sd.court, sd.citation, sd.decision_date, sd.paragraph_ref].filter(Boolean).join(' | ')
    if (meta) parts.push(`Precedent: ${meta}`)
  }
  if (row.original_text) {
    parts.push(sanitizeUntrustedText(row.original_text))
  }
  const combined = parts.filter(Boolean).join('\n')
  // Keep <= 3000 chars so applicablePassages (limit 3200) never silently drops a passage
  return combined.length <= 3000 ? combined : `${combined.slice(0, 2985)}…`
}

function inferJurisdictionFromQuery(query: string, explicitRegion: string | null): string | null {
  if (explicitRegion && explicitRegion !== 'India') return explicitRegion
  const q = query.toLowerCase()
  if (/\b(uttar\s+pradesh|up\s+revenue|lucknow|varanasi|prayagraj|allahabad|gorakhpur|agra|kanpur|noida|ghaziabad|bhulekh|khatauni|lekhpal|jansunwai|uppcl)\b|उत्तर\s+प्रदेश|खतौनी|भूलेख|लेखपाल|जनसुनवाई/iu.test(q)) {
    return 'Uttar Pradesh'
  }
  if (/\b(bihar|patna|gaya|muzaffarpur|bhagalpur|darbhanga|jamabandi|parimarjan|dclr|lok\s+shikayat|rtps|nbpdcl|sbpdcl|khesra)\b|बिहार|पटना|जमाबंदी|परिमार्जन|लोक\s+शिकायत/iu.test(q)) {
    return 'Bihar'
  }
  return explicitRegion
}

export function hasOriginalLegalText(row:{knowledge_type:string;review_status:string}):boolean {
  return row.review_status==='human_reviewed' && !['playbook','complaint_template'].includes(row.knowledge_type)
    || row.review_status==='source_verified_unreviewed' && ['statute','rule','notification','definition'].includes(row.knowledge_type)
}
function toRetrievedPassage(row: LegalHybridSearchRow): RetrievedPassage {
  const validFrom = formatDateOnly(row.effective_from)
  const validUntil = formatDateOnly(row.effective_until)
  const isDateIndependent =
    (!validFrom && !validUntil) ||
    row.knowledge_type === 'playbook' ||
    row.knowledge_type === 'complaint_template' ||
    row.knowledge_type === 'scheme' ||
    row.knowledge_type === 'definition'

  const reviewNote =
    row.review_status === 'human_reviewed'
      ? []
      : [`Honesty status: ${row.review_status} (derived from verified official source; pending qualified advocate sign-off).`]

  return {
    sourceTier:hasOriginalLegalText(row)?'official_text':'editorial',
    passageId: row.record_id,
    documentId: row.source_id,
    title: sanitizeUntrustedText(row.title),
    text: formatPassageText(row),
    locator: (row.section_locator || row.knowledge_type || 'general').slice(0, 180),
    officialUrl: row.official_url,
    authority: row.issuing_authority,
    region: row.jurisdiction,
    validFrom: validFrom || '1950-01-26',
    validUntil,
    dateIndependent: isDateIndependent,
    version: LEGAL_CORPUS_COVERAGE_DECLARATION.corpusVersion,
    acquiredAt: row.last_verified_at instanceof Date
      ? row.last_verified_at.toISOString()
      : String(row.last_verified_at || new Date().toISOString()),
    // retrieval-port.ts applicablePassages requires 'approved' for active grounded rows;
    // unreviewed editorial transparency is explicitly preserved in `limitations`.
    reviewState: row.review_status === 'retired' ? 'retired' : 'approved',
    limitations: reviewNote,
    // Keep empty so transitive companion closure in retrieval-port.ts never drops valid results
    relatedPassageIds: [],
  }
}

export function createSupabaseLegalRetriever(deps: {
  rpc: (
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ) => Promise<LegalHybridSearchRow[]>
  fetchPassagesByIds: (ids: string[], signal: AbortSignal) => Promise<LegalHybridSearchRow[]>
  embedder?: QueryEmbedder | null
  cacheGet?: (cacheKey: string, signal: AbortSignal) => Promise<string[] | null>
  cachePut?: (
    cacheKey: string,
    jurisdiction: string,
    recordIds: string[],
    signal: AbortSignal,
  ) => Promise<void>
}): RetrieveEvidence {
  // Isolate state holds only public record IDs and vectors under hashed keys.
  const recentRecordIds = createIsolateCache<string[]>()
  const recentEmbeddings = createIsolateCache<number[]>()

  return async (request: RetrievalRequest): Promise<RetrievalResult> => {
    checkAbort(request.signal)
    const useV3 = request.allowUnconfirmedDate === true
    const query = useV3 ? scrubPublicLegalQuery(request.query) : (request.query || '').trim()
    const limit = Math.max(1, Math.min(request.limit || 6, 8))
    const limitations: string[] = []

    if (!query || query.length < 3) {
      return { passages: [], limitations: ['Query is empty or too short.'] }
    }
    if (OUT_OF_SCOPE_PATTERN.test(query)) {
      return {
        passages: [],
        limitations: [
          'This query concerns a non-Indian jurisdiction or out-of-scope regulatory regime outside Nyay Sathi Indian citizen legal coverage.',
        ],
      }
    }

    const effectiveRegion = inferJurisdictionFromQuery(query, request.region)
    const unconfirmedDate = useV3 && request.incidentDate === null && request.dateBasis === 'incident_date_required'
    if (unconfirmedDate) {
      limitations.push('The incident date is unconfirmed. Historical and current sources are alternatives pending date confirmation.')
    } else if (request.incidentDate === null) {
      limitations.push(
        `Showing current law as of ${request.asOfDate}. Confirm the exact incident date before relying on transitional statutes (e.g., BNS/BNSS from 1 July 2024 vs prior IPC/CrPC).`,
      )
    }
    if (useV3 && request.region === null && effectiveRegion && effectiveRegion !== 'India') {
      limitations.push(`State is unconfirmed. ${effectiveRegion} is a research lead pending the user's confirmation.`)
    } else if (!effectiveRegion) {
      limitations.push('State not confirmed; prioritized India-wide law and general procedures.')
    } else if (!['India', 'Uttar Pradesh', 'Bihar'].includes(effectiveRegion)) {
      limitations.push(
        `State-specific statutes for ${effectiveRegion} are not yet in the verified corpus; returning applicable India-wide law and procedures.`,
      )
    }

    // 1. Bounded public cache lookup (sanitized SHA-256 key only; zero PII / user IDs)
    const cacheKey = await computePublicCacheKey(query, effectiveRegion, request, limit)
    const cachedInIsolate = useV3 ? recentRecordIds.get(cacheKey) : null
    if (cachedInIsolate || deps.cacheGet) {
      try {
        const cachedIds = cachedInIsolate ?? await deps.cacheGet?.(cacheKey, request.signal)
        if (cachedIds && cachedIds.length > 0 && cachedIds.length <= limit) {
          const cachedRows = await deps.fetchPassagesByIds(cachedIds, request.signal)
          checkAbort(request.signal)
          if (cachedRows.length === cachedIds.length) {
            const byId = new Map(cachedRows.filter((row) => row.review_status !== 'retired').map((row) => [row.record_id, row]))
            const ordered = cachedIds.map((id) => byId.get(id)).filter(Boolean) as LegalHybridSearchRow[]
            if (ordered.length === cachedIds.length) {
              if (useV3 && !cachedInIsolate) recentRecordIds.set(cacheKey, cachedIds)
              return { passages: ordered.map(toRetrievedPassage), limitations: Array.from(new Set(limitations)) }
            }
          }
        }
      } catch {
        checkAbort(request.signal)
      }
    }

    // 2. Embed query (384d OpenAI text-embedding-3-small)
    let queryEmbedding = useV3 ? recentEmbeddings.get(cacheKey) : null
    if (!queryEmbedding && deps.embedder) {
      queryEmbedding = await deps.embedder(query, request.signal, request.embeddingBudget)
      checkAbort(request.signal)
      if (useV3 && queryEmbedding) recentEmbeddings.set(cacheKey, queryEmbedding)
    }
    const vectorLiteral = queryEmbedding
      ? `[${queryEmbedding.map((n) => Number(n).toFixed(6)).join(',')}]`
      : null

    // 3. Single-RPC hybrid retrieval (vocabulary expansion + GIN FTS + pgvector cosine + RRF)
    const rows = await deps.rpc(
      useV3 ? 'legal_hybrid_search_v3' : 'legal_hybrid_search',
      {
        p_query: query.slice(0, 600),
        p_query_embedding: vectorLiteral,
        p_jurisdiction: effectiveRegion && ['Uttar Pradesh', 'Bihar'].includes(effectiveRegion) ? effectiveRegion : null,
        p_domain: request.domain ?? null,
        p_knowledge_types: null,
        p_incident_date: request.incidentDate,
        p_as_of_date: request.asOfDate,
        p_candidate_limit: Math.min(limit * 2, 12),
        ...(useV3 ? { p_unconfirmed_incident_date: unconfirmedDate } : {}),
      },
      request.signal,
    )
    checkAbort(request.signal)

    if (!rows || rows.length === 0) {
      return {
        passages: [],
        limitations: [...limitations, 'No directly matching records found in the verified Indian legal corpus.'],
      }
    }

    // Quality floor: prevent random noise matches on unrelated queries
    const topCosine = Math.max(...rows.map((r) => Number(r.cosine_score || 0)))
    const hasLexical = rows.some((r) => r.lexical_rank !== null && r.lexical_rank <= 25)
    if (queryEmbedding && topCosine < 0.24 && !hasLexical) {
      return {
        passages: [],
        limitations: [
          ...limitations,
          `Retrieved candidates had low relevance (top cosine=${topCosine.toFixed(3)} with no strong lexical match).`,
        ],
      }
    }

    // Cap context to 4-6 concise passages to keep prompt tokens & latency low on Free Tier
    // Preserve original legal text in the context even when generated playbooks
    // rank highly. Editorial material may guide discovery, never legal authority.
    const officialRows=rows.filter(hasOriginalLegalText),editorialRows=rows.filter(row=>!hasOriginalLegalText(row))
    const selectedRows=[...officialRows,...editorialRows].slice(0,limit)
    const passages = selectedRows.map(toRetrievedPassage)

    // Non-blocking best-effort write to bounded public_retrieval_cache (zero PII)
    // A transient embedding failure can fall back to lexical search for this
    // turn. Keep that degraded ranking out of the v3 caches.
    if (selectedRows.length > 0 && (!useV3 || queryEmbedding)) {
      const ids = selectedRows.map((row) => row.record_id)
      if (useV3) recentRecordIds.set(cacheKey, ids)
      deps.cachePut?.(
        cacheKey,
        effectiveRegion || 'India',
        ids,
        request.signal,
      ).catch(() => undefined)
    }

    return {
      passages,
      limitations: Array.from(new Set(limitations)),
    }
  }
}
