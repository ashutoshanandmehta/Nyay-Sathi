import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSupabaseLegalRetriever, type LegalHybridSearchRow } from '../../supabase/functions/nyay-api/legal-retrieval'
import { retrieveWithUnconfirmedDateSupport, type RetrievalRequest } from '../../supabase/functions/nyay-api/retrieval-port'

const historical: LegalHybridSearchRow = {
  record_id: 'historical-reference',
  source_id: 'public-reference',
  knowledge_type: 'statute',
  domain: 'police_criminal',
  subdomain: 'criminal-procedure',
  jurisdiction: 'India',
  act_name: 'Historical statute',
  section_locator: 'Section 12',
  title: 'Historical procedural reference',
  original_text: 'Synthetic official-source text for testing date filtering.',
  plain_summary: '',
  applicability_conditions: '',
  exceptions: [],
  related_record_ids: [],
  structured_data: null,
  effective_from: '1975-01-01',
  effective_until: '2024-07-01',
  is_active: false,
  review_status: 'source_verified_unreviewed',
  last_verified_at: '2026-12-12T00:00:00Z',
  official_url: 'https://www.indiacode.nic.in/test-fixture',
  issuing_authority: 'India Code',
  authority_tier: 1,
  lexical_rank: null,
  semantic_rank: 1,
  cosine_score: 0.81,
  rrf_score: 0.03,
  matched_vocab_terms: [],
}

const current: LegalHybridSearchRow = {
  ...historical,
  record_id: 'current-reference',
  title: 'Current procedural reference',
  effective_from: '2024-07-01',
  effective_until: null,
  is_active: true,
}

function request(overrides: Partial<RetrievalRequest> = {}): RetrievalRequest {
  return {
    query: 'Criminal procedure for my arrest. Contact example.user@example.test or +91 98765 43210.',
    incidentDate: null,
    region: null,
    domain: 'police_criminal',
    asOfDate: '2026-12-12',
    dateBasis: 'incident_date_required',
    allowUnconfirmedDate: true,
    limit: 6,
    signal: new AbortController().signal,
    ...overrides,
  }
}

afterEach(() => vi.useRealTimers())

describe('v3 legal retrieval', () => {
  it('scrubs input before indexing and carries date uncertainty without replacing the legacy RPC', async () => {
    const rpc = vi.fn(async () => [current, historical])
    const embedder = vi.fn(async () => [1, 0])
    const retrieve = createSupabaseLegalRetriever({ rpc, embedder, fetchPassagesByIds: vi.fn() })

    const uncertain = await retrieveWithUnconfirmedDateSupport(retrieve, request())
    expect(rpc).toHaveBeenCalledWith('legal_hybrid_search_v3', expect.objectContaining({
      p_domain: 'police_criminal',
      p_incident_date: null,
      p_unconfirmed_incident_date: true,
      p_query: expect.stringContaining('Criminal procedure'),
    }), expect.any(AbortSignal))
    expect(embedder.mock.calls.flat().join()).not.toMatch(/example\.test|98765|43210/)
    expect(uncertain.passages.map(p => p.passageId)).toEqual(['current-reference', 'historical-reference'])
    expect(uncertain.passages.every(p => p.dateUnconfirmed)).toBe(true)
    expect(uncertain.limitations.join(' ')).toContain('alternatives pending date confirmation')

    const confirmed = await retrieveWithUnconfirmedDateSupport(retrieve, request({
      incidentDate: '2024-06-30',
      dateBasis: 'confirmed_incident',
    }))
    expect(rpc).toHaveBeenLastCalledWith('legal_hybrid_search_v3', expect.objectContaining({
      p_incident_date: '2024-06-30',
      p_unconfirmed_incident_date: false,
    }), expect.any(AbortSignal))
    expect(confirmed.passages.map(p => p.passageId)).toEqual(['historical-reference'])

    await retrieve(request({ allowUnconfirmedDate: false }))
    expect(rpc).toHaveBeenLastCalledWith('legal_hybrid_search', expect.not.objectContaining({
      p_unconfirmed_incident_date: expect.anything(),
    }), expect.any(AbortSignal))
  })

  it('caches only hashed keys and IDs while rechecking withdrawals and isolating filters', async () => {
    vi.useFakeTimers()
    const rpc = vi.fn().mockResolvedValueOnce([current]).mockResolvedValue([historical])
    const embedder = vi.fn().mockResolvedValue([1, 0])
    const cacheGet = vi.fn().mockResolvedValue(null)
    const cachePut = vi.fn().mockResolvedValue(undefined)
    const fetchPassagesByIds = vi.fn().mockResolvedValueOnce([current]).mockResolvedValue([{ ...current, review_status: 'retired' }])
    const retrieve = createSupabaseLegalRetriever({ rpc, embedder, fetchPassagesByIds, cacheGet, cachePut })

    await retrieve(request())
    const cached = await retrieve(request())
    expect(cached.passages[0]?.passageId).toBe('current-reference')
    expect(cacheGet).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(cachePut).toHaveBeenCalledWith(expect.stringMatching(/^[a-f0-9]{64}$/), 'India', ['current-reference'], expect.any(AbortSignal))

    const refreshed = await retrieve(request())
    expect(refreshed.passages[0]?.passageId).toBe('historical-reference')
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(embedder).toHaveBeenCalledTimes(1)

    await retrieve(request({ domain: 'civil_contracts' }))
    expect(rpc).toHaveBeenCalledTimes(3)
    expect(embedder).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(5 * 60 * 1000)
    await retrieve(request())
    expect(cacheGet).toHaveBeenCalledTimes(3)
    expect(embedder).toHaveBeenCalledTimes(3)
  })

  it('tries semantic retrieval again after a transient lexical-only response', async () => {
    const rpc = vi.fn().mockResolvedValue([current])
    const embedder = vi.fn().mockResolvedValueOnce(null).mockResolvedValue([1, 0])
    const cachePut = vi.fn().mockResolvedValue(undefined)
    const retrieve = createSupabaseLegalRetriever({ rpc, embedder, cachePut, fetchPassagesByIds: vi.fn() })

    await retrieve(request())
    expect(cachePut).not.toHaveBeenCalled()
    await retrieve(request())
    expect(rpc).toHaveBeenCalledTimes(2)
    expect(cachePut).toHaveBeenCalledTimes(1)
  })
})
