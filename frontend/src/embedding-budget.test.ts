// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOpenAiQueryEmbedder, createRequiredSemanticRetriever } from '../../supabase/functions/nyay-api/semantic-retrieval'
import { EmbeddingBudgetError } from '../../supabase/functions/nyay-api/retrieval-port'

const budget = { ownerId:'owner', executionId:'execution', leaseToken:'lease' }
const signal = new AbortController().signal
const vector = [1, ...Array<number>(383).fill(0)]
const query = 'क'.repeat(1300)
const maxTokens = 1200 * 3 + 16
const usage = {prompt_tokens:25, total_tokens:25}

function embeddingResponse(tokens: unknown = usage, embedding = vector) {
  return Response.json({model:'text-embedding-3-small',data:[{embedding}],usage:tokens})
}

afterEach(() => vi.unstubAllGlobals())

describe('private evaluation query embedding budget', () => {
  it('reserves the UTF-8 bound for exactly the submitted input and settles the provider receipt', async () => {
    const begin = vi.fn().mockResolvedValue('intent')
    const record = vi.fn().mockResolvedValue(undefined)
    const provider = vi.fn(async (_url:string, init:RequestInit) => {
      expect(begin).toHaveBeenCalledWith(budget, maxTokens)
      expect(JSON.parse(String(init.body))).toEqual({input:query.slice(0,1200),model:'text-embedding-3-small',dimensions:384,encoding_format:'float'})
      return embeddingResponse()
    })
    vi.stubGlobal('fetch', provider)
    const embed = createOpenAiQueryEmbedder('fixture', {begin, record})
    expect(await embed(query, signal, budget)).toEqual(vector)
    expect(record).toHaveBeenCalledExactlyOnceWith(budget, 'intent', usage.prompt_tokens)
  })

  it('holds the intent on absent, inconsistent or excessive usage; it settles valid usage even for an invalid vector', async () => {
    const meter = {begin:vi.fn().mockResolvedValue('intent'), record:vi.fn().mockResolvedValue(undefined)}
    const embed = createOpenAiQueryEmbedder('fixture', meter)
    const provider = vi.fn()
    vi.stubGlobal('fetch', provider)
    for (const tokens of [null,{prompt_tokens:1,total_tokens:2},{prompt_tokens:-1,total_tokens:-1},
      {prompt_tokens:1.5,total_tokens:1.5},{prompt_tokens:maxTokens+1,total_tokens:maxTokens+1}]) {
      provider.mockResolvedValueOnce(embeddingResponse(tokens))
      await expect(embed(query, signal, budget)).rejects.toBeInstanceOf(EmbeddingBudgetError)
    }
    provider.mockRejectedValueOnce(new Error('disconnected'))
    await expect(embed(query, signal, budget)).rejects.toBeInstanceOf(EmbeddingBudgetError)
    expect(meter.record).not.toHaveBeenCalled()
    provider.mockResolvedValueOnce(embeddingResponse(usage, [1]))
    await expect(embed(query, signal, budget)).rejects.toThrow('Invalid legal query embedding')
    expect(meter.record).toHaveBeenCalledExactlyOnceWith(budget, 'intent', usage.prompt_tokens)
  })

  it('prevents an unreserved provider call and propagates an accounting failure through hybrid retrieval', async () => {
    const meter = {begin:vi.fn().mockResolvedValue(null), record:vi.fn()}
    const embed = createOpenAiQueryEmbedder('fixture', meter)
    const provider = vi.fn()
    vi.stubGlobal('fetch', provider)
    await expect(embed(query, signal)).rejects.toThrow('Missing embedding budget context')
    expect(meter.begin).not.toHaveBeenCalled()
    const rpc = vi.fn().mockResolvedValue([])
    const retrieve = createRequiredSemanticRetriever({embedder:embed,rpc,fetchPassagesByIds:vi.fn()})
    const request = {query:'consumer refund rights',limit:4,region:null,incidentDate:null,asOfDate:'2026-12-12',signal,embeddingBudget:budget}
    await expect(retrieve(request)).rejects.toThrow('Embedding budget unavailable')
    expect(meter.begin).toHaveBeenCalledWith(budget,expect.any(Number))
    expect(provider).not.toHaveBeenCalled()
    expect(rpc).not.toHaveBeenCalled()
    meter.begin.mockResolvedValueOnce('intent')
    provider.mockResolvedValueOnce(embeddingResponse())
    meter.record.mockRejectedValueOnce(new Error('Database connection lost'))
    await expect(retrieve(request)).rejects.toBeInstanceOf(EmbeddingBudgetError)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('preserves ordinary retrieval without metering callbacks', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(embeddingResponse(null)))
    expect(await createOpenAiQueryEmbedder('fixture')('consumer refund', signal)).toEqual(vector)
  })
})
