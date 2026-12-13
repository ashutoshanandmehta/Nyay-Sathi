// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, it, vi } from 'vitest'
import {
  coerceRawToBentoReply,
  createAgentV3TurnHandler,
  dropAnsweredQuestions,
  fitCaveat,
  renumberCitations,
  runTier1ProgrammaticAudit,
  v3WebUsage,
  type AgentV3Deps,
  type AgentV3LoadedContext,
  type ReplayWireEvent,
  type ReplayWirePage,
} from '../../supabase/functions/nyay-api/agent-v3-turn.ts'
import type { BentoReply, DynamicReplyForm } from '../../supabase/functions/nyay-api/bento-contract.ts'
import { defaultCaseMemory } from '../../supabase/functions/nyay-api/contracts.ts'
import { createResumableHandler } from '../../supabase/functions/nyay-api/resumable-http.ts'
import type { RetrievedPassage } from '../../supabase/functions/nyay-api/retrieval-port.ts'
import { callReserve, DEFAULT_RUNTIME, runReserve, v3RunReserve, v3WebSearchActionReserve } from '../../supabase/functions/nyay-api/runtime-config.ts'
import repairSql from '../../supabase/operations/agent-runtime-repair.sql?raw'
import createConversationOnceSql from '../../supabase/migrations/20261210053331_create_conversation_once.sql?raw'
import adaptiveReplyIntakeSql from '../../supabase/migrations/20261211133823_adaptive_reply_intake.sql?raw'
import hnswAndPruningSql from '../../supabase/migrations/20261211213000_hnsw_and_event_pruning.sql?raw'
import nativeWebBudgetSql from '../../supabase/migrations/20261212132800_v3_native_web_usage_budget.sql?raw'
import perCallBudgetSql from '../../supabase/migrations/20261212144611_v3_canary_per_call_budget.sql?raw'
import embeddingBudgetSql from '../../supabase/migrations/20261212195420_v3_canary_embedding_budget.sql?raw'

const foundationMigrations = import.meta.glob('../../supabase/migrations/20261119*.sql', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const OWNER_ID = '11111111-1111-4111-8111-111111111111'
const CHAT_ID = '22222222-2222-4222-8222-222222222222'
const CASE_ID = '33333333-3333-4333-8333-333333333333'
const EXEC_ID = '44444444-4444-4444-8444-444444444444'
const LEASE_ID = '55555555-5555-4555-8555-555555555555'

function buildSseResponse(events: Array<Record<string, unknown>>): Response {
  const encoder = new TextEncoder()
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const evt of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(evt)}\n\n`))
      }
      controller.enqueue(encoder.encode('data: [DONE]\n\n'))
      controller.close()
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  })
}

function structuredReply(result: Record<string, unknown>): Response {
  return Response.json({id:'resp_structured_test',status:'completed',
    output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(result)}]}]})
}

function chunkBentoIntoSseEvents(
  bento: BentoReply,
  chunkSize = 48,
  extraBeforeComplete: Array<Record<string, unknown>> = [],
): Array<Record<string, unknown>> {
  const json = JSON.stringify(bento)
  const events: Array<Record<string, unknown>> = [...extraBeforeComplete]
  for (let i = 0; i < json.length; i += chunkSize) {
    events.push({
      type: 'response.output_text.delta',
      delta: json.slice(i, i + chunkSize),
    })
  }
  events.push({
    type: 'response.completed',
    response: {
      id: 'resp_v3_test',
      status: 'completed',
      output: [],
    },
  })
  return events
}

async function parseNdjsonStream(response: Response): Promise<ReplayWirePage[]> {
  const text = await response.text()
  return text
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => JSON.parse(line) as ReplayWirePage)
}

function createInMemoryHarness(options?: {
  fetchImpl?: typeof fetch
  passages?: RetrievedPassage[]
  initialSummary?: string
  nowStepMs?: number
  beginModelCall?: AgentV3Deps['beginModelCall']
  priorMessages?: AgentV3LoadedContext['priorMessages']
}) {
  let currentTime = 1_700_000_000_000
  const stepMs = options?.nowStepMs ?? 90
  const dbEvents: ReplayWireEvent[] = [
    {
      seq: 1,
      kind: 'progress',
      request_id: 'req-1',
      execution_id: EXEC_ID,
      payload: { stage: 'accepted', status: 'queued' },
    },
  ]
  let turnStatus = 'queued'
  let committedResult: Record<string, unknown> | null = null
  const backgroundPromises: Array<Promise<unknown>> = []
  const savedCaseMemories: Array<{ summary: string; memory: unknown }> = []
  const loadedIsolateFlags: boolean[] = []
  const savedForms = new Map<string, { form: DynamicReplyForm; topic: string }>()

  const retrieve = vi.fn(async () => ({
    passages: options?.passages || [],
    limitations: [],
  }))

  const v3Deps: AgentV3Deps = {
    apiKey: 'sk-test-v3',
    runtime: DEFAULT_RUNTIME,
    fetchFn: options?.fetchImpl,
    ...(options?.beginModelCall && {beginModelCall: options.beginModelCall}),
    now: () => {
      currentTime += stepMs
      return currentTime
    },
    waitUntil: p => {
      backgroundPromises.push(p)
    },
    retrieve,
    claimTurn: vi.fn(async () => {
      if (turnStatus === 'completed') {
        return { action: 'replay_completed' as const, execution_id: EXEC_ID, result: committedResult }
      }
      turnStatus = 'running'
      return {
        action: 'execute' as const,
        execution_id: EXEC_ID,
        case_id: CASE_ID,
        user_message_id: '66666666-6666-4666-8666-666666666666',
        lease_token: LEASE_ID,
      }
    }),
    loadTurnContext: vi.fn(async ({ isolateCaseContext }): Promise<AgentV3LoadedContext> => {
      loadedIsolateFlags.push(isolateCaseContext)
      return {
        caseId: CASE_ID,
        jurisdiction: null,
        incidentDate: null,
        asOfDate: '2026-12-11',
        memoryVersion: 1,
        memory: defaultCaseMemory(),
        summary: isolateCaseContext ? '' : options?.initialSummary || 'Private landlord deposit dispute of Rs 80,000',
        stagedPatches: [],
        caseProposals: [],
        priorMessages: isolateCaseContext ? [] : options?.priorMessages || [],
        attachments: [],
        priorSafetyPayloads: [],
      }
    }),
    appendCheckpointEvent: vi.fn(async ({ executionId, seq, kind, payload }) => {
      const maxExisting = dbEvents.at(-1)?.seq || 0
      const nextSeq = Math.max(seq, maxExisting + 1)
      dbEvents.push({
        seq: nextSeq,
        kind,
        request_id: dbEvents[0].request_id,
        execution_id: executionId,
        payload,
      })
      return nextSeq
    }),
    commitTurn: vi.fn<AgentV3Deps['commitTurn']>(async params => {
      const maxExisting = dbEvents.at(-1)?.seq || 0
      const resultSeq = maxExisting + 1
      const assistantMessage = {
        id: '77777777-7777-4777-8777-777777777777',
        conversation_id: CHAT_ID,
        role: 'assistant',
        status: 'complete',
        content: params.assistantContent,
        metadata: params.assistantMetadata,
      }
      const result = {
        ...params.result,
        assistant_message: assistantMessage,
        case_version: params.expectedCaseVersion,
      }
      const qForm = params.assistantMetadata.question_form as DynamicReplyForm | undefined
      if (qForm) {
        savedForms.set(qForm.id, { form: qForm, topic: qForm.topic_summary || 'Personal legal dispute' })
      }
      dbEvents.push({
        seq: resultSeq,
        kind: 'result',
        request_id: dbEvents[0].request_id,
        execution_id: params.executionId,
        payload: result,
      })
      committedResult = result
      turnStatus = 'completed'
      return result
    }),
    failTurn: vi.fn(async ({ executionId, seq, error }) => {
      turnStatus = 'failed'
      dbEvents.push({
        seq: Math.max(seq, (dbEvents.at(-1)?.seq || 0) + 1),
        kind: 'error',
        request_id: dbEvents[0].request_id,
        execution_id: executionId,
        payload: error,
      })
    }),
    saveAsyncCaseMemory: vi.fn(async ({ summary, memory }) => {
      savedCaseMemories.push({ summary, memory })
    }),
  }

  const agentV3 = createAgentV3TurnHandler(v3Deps)
  const rpc = vi.fn(async (name: string, args?: Record<string, unknown>) => {
    if (name === 'nyay_resume_admit' || name === 'nyay_resume_admit_form') {
      const reqId = String(args?.p_request || 'req-1')
      dbEvents[0].request_id = reqId
      return {
        execution_id: EXEC_ID,
        status: turnStatus,
        ...(committedResult ? { result: committedResult } : {}),
      }
    }
    return null
  })

  const httpHandler = createResumableHandler(
    {
      rpc: rpc as never,
      authenticate: async token => (token === OWNER_ID ? { id: OWNER_ID } : null),
      read: async () => ({
        execution_id: EXEC_ID,
        status: turnStatus,
        ...(committedResult ? { result: committedResult } : {}),
      }),
      readForm: async (_owner, _chat, formId) => savedForms.get(formId) || null,
      events: async (_owner, _execId, after) => dbEvents.filter(e => e.seq > after),
      prepare: async () => {
        throw new Error('Legacy prepare should not run on direct v3 stream')
      },
      retrieve,
      provider: {
        submit: vi.fn(async () => {
          throw new Error('Legacy background provider should not run on direct v3 stream')
        }),
        collect: vi.fn(),
        cancel: vi.fn(),
      },
      key: 'sk-test-v3',
      scheduleSecret: '',
      webhookSecret: '',
      agentV3,
      agentV3Enabled:true,
    },
    async () => new Response(null, { status: 204 }),
  )

  return {
    httpHandler,
    v3Deps,
    rpc,
    retrieve,
    dbEvents,
    backgroundPromises,
    savedCaseMemories,
    loadedIsolateFlags,
    getCommittedResult: () => committedResult,
  }
}

async function prepareV3Database(db: PGlite) {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    insert into auth.users values ('${OWNER_ID}');
  `)
  for (const path of Object.keys(foundationMigrations).sort()) {
    await db.exec(foundationMigrations[path])
  }
  await db.exec(`
    create table public.nyay_private_files(
      id uuid primary key default gen_random_uuid(),
      owner_id uuid not null,
      case_id uuid,
      bucket_id text,
      storage_path text,
      purpose text,
      filename text,
      mime_type text,
      byte_length integer,
      sha256 text,
      metadata jsonb,
      created_at timestamptz default now()
    );
    alter table public.nyay_case_documents
      add column storage_bucket text,
      add column storage_path text,
      add column storage_uploaded_at timestamptz;
  `)
  await db.exec(repairSql.split('-- HOSTED SCHEDULER:')[0])
  await db.exec(createConversationOnceSql)
  await db.exec(adaptiveReplyIntakeSql)

  // Strip only the pgvector HNSW DDL block (PGlite core has no `vector` extension) while verifying the SQL string contains it
  expect(hnswAndPruningSql).toContain(
    'create index if not exists idx_legal_knowledge_embedding_hnsw',
  )
  expect(hnswAndPruningSql).toContain('using hnsw (embedding vector_cosine_ops)')
  const pgliteMigrationSql = hnswAndPruningSql.replace(
    /-- HNSW_VECTOR_INDEX_START[\s\S]*?-- HNSW_VECTOR_INDEX_END/,
    '',
  ).split('-- HOSTED SCHEDULER:')[0]
  await db.exec(pgliteMigrationSql)
  await db.exec(nativeWebBudgetSql.split('-- HOSTED SCHEDULER:')[0])
  await db.exec(perCallBudgetSql)
  await db.exec(embeddingBudgetSql)
}

describe('Nyay Agent v3 — Unified 1-Invocation Direct NDJSON Engine', () => {
  it('streams simple_reply in 1 direct NDJSON HTTP invocation with low reasoning effort and skips RAG on greetings', async () => {
    const simpleBento: BentoReply = {
      layout: 'simple_reply',
      status_badge: null,
      headline: null,
      summary: 'Hello! Tell me what happened and I can walk you through the applicable Indian laws and next steps.',
      caveat: null,
      callout: null,
      steps_heading: null,
      steps: [],
      table: null,
      drawer: null,
      questions_heading: null,
      questions: [],
      follow_up_chips: ['Cheque bounce rules', 'Missing online refund'],
      cited_refs: [],
    }

    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      expect(body.stream).toBe(true)
      expect(body.store).toBe(false)
      expect(body.reasoning).toEqual({ effort: 'low', summary: 'auto' })
      expect(body.text?.format?.name).toBe('bento_reply')
      return buildSseResponse(chunkBentoIntoSseEvents(simpleBento, 32))
    })

    const harness = createInMemoryHarness({ fetchImpl: fetchMock })
    const res = await harness.httpHandler(
      new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${OWNER_ID}`,
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson, application/json',
        },
        body: JSON.stringify({
          content: 'Hello!',
          language: 'en',
          request_id: 'req-simple-1',
          attachment_ids: [],
        }),
      }),
    )

    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toContain('application/x-ndjson')
    const pages = await parseNdjsonStream(res)
    await Promise.all(harness.backgroundPromises)

    expect(harness.retrieve).not.toHaveBeenCalled()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(harness.rpc).toHaveBeenCalledWith('nyay_resume_admit',expect.objectContaining({
      p_reserve:v3RunReserve(DEFAULT_RUNTIME),p_runtime:expect.objectContaining({v3NativeWebBudget:true}),
    }))
    expect(pages.some(p => p.events.some(e => e.kind === 'bento_snapshot'))).toBe(true)

    const finalPage = pages.at(-1)!
    expect(finalPage.turn.status).toBe('completed')
    expect(finalPage.turn.event_transport).toBe('ndjson-v1')
    const resultEvt = finalPage.events.find(e => e.kind === 'result')!
    const assistantMsg = (resultEvt.payload as { assistant_message: { content: string; metadata: Record<string, unknown> } })
      .assistant_message
    expect(assistantMsg.content).toBe(simpleBento.summary)
    expect((assistantMsg.metadata.bento as BentoReply).layout).toBe('simple_reply')
    expect(harness.savedCaseMemories).toHaveLength(0)

    // Idempotent retry replays immediately in 1 single NDJSON frame with 0 extra OpenAI calls
    const replayRes = await harness.httpHandler(
      new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${OWNER_ID}`,
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson',
        },
        body: JSON.stringify({
          content: 'Hello!',
          language: 'en',
          request_id: 'req-simple-1',
          attachment_ids: [],
        }),
      }),
    )
    const replayPages = await parseNdjsonStream(replayRes)
    expect(replayPages).toHaveLength(1)
    expect(replayPages[0].turn.status).toBe('completed')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('streams 3-column comparison (IPC vs Article) with web_search citations and isolates private case memory', async () => {
    const ragPassage: RetrievedPassage = {
      passageId: 'const-art-21',
      documentId: 'constitution-india',
      title: 'Constitution of India — Article 21',
      text: 'No person shall be deprived of his life or personal liberty except according to procedure established by law.',
      locator: 'Article 21',
      officialUrl: 'https://legislative.gov.in/constitution-of-india/',
      authority: 'Legislative Department, Ministry of Law and Justice',
      region: 'India',
      validFrom: '1950-01-26',
      validUntil: null,
      dateIndependent: true,
      version: 'v2.0',
      acquiredAt: '2026-12-01T00:00:00Z',
      reviewState: 'approved',
      limitations: [],
      relatedPassageIds: [],
    }

    const comparisonBento: BentoReply = {
      layout: 'comparison',
      status_badge: 'general_info',
      headline: 'IPC / BNS defines criminal offences and punishments; Constitution Articles set supreme fundamental law.',
      summary:
        'The Indian Penal Code, 1860 — replaced by the Bharatiya Nyaya Sanhita (BNS), 2023 from 1 July 2024 [2] — defines specific crimes and penalties, whereas Articles of the Constitution of India establish fundamental rights and state powers [1].',
      caveat: 'BNS, 2023 applies to offences committed on or after 1 July 2024; IPC continues for earlier offences.',
      callout: null,
      steps_heading: null,
      steps: [],
      table: {
        title: 'IPC / BNS vs Constitution Articles',
        headers: ['Aspect', 'IPC (1860) / BNS (2023)', 'Constitution Articles'],
        rows: [
          ['Legal hierarchy', 'Ordinary criminal statute passed by Parliament [2]', 'Supreme law of India; statutes violating it are void [1]'],
          ['Primary purpose', 'Defines criminal offences and prescribes punishments', 'Guarantees fundamental rights (e.g. Article 21) & governance structure [1]'],
          ['Unit name', 'Divided into Sections (e.g. Section 318 BNS)', 'Divided into Articles (e.g. Article 14, Article 21)'],
        ],
      },
      drawer: null,
      questions_heading: null,
      questions: [],
      follow_up_chips: ['IPC to BNS section mapping', 'Key Fundamental Rights Articles'],
      cited_refs: ['https://legislative.gov.in/constitution-of-india/', 'https://www.indiacode.nic.in/bns-2023'],
    }

    const sseEvents = chunkBentoIntoSseEvents(comparisonBento, 60, [
      { type: 'response.reasoning_summary_text.delta', delta: 'Comparing statutory criminal provisions with constitutional articles.' },
      { type: 'response.web_search_call.searching' },
      {
        type: 'response.output_item.done',
        item: {
          type: 'web_search_call',
          action: {
            query: 'Bharatiya Nyaya Sanhita 2023 replaced IPC 1 July 2024 indiacode',
            sources: [
              {
                url: 'https://www.indiacode.nic.in/bns-2023',
                title: 'Bharatiya Nyaya Sanhita, 2023 — India Code',
              },
            ],
          },
        },
      },
    ])

    let capturedPromptBody = ''
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      capturedPromptBody = String(init?.body || '')
      return buildSseResponse(sseEvents)
    })

    const harness = createInMemoryHarness({
      fetchImpl: fetchMock,
      passages: [ragPassage],
      initialSummary: 'CONFIDENTIAL_PRIVATE_CASE_DEPOSIT_80000',
    })

    const res = await harness.httpHandler(
      new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${OWNER_ID}`,
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson',
        },
        body: JSON.stringify({
          content: 'what is difference between IPC and article, do side by side comparison',
          language: 'en',
          request_id: 'req-ipc-article',
          attachment_ids: [],
        }),
      }),
    )

    const pages = await parseNdjsonStream(res)
    await Promise.all(harness.backgroundPromises)

    // Verify private case memory was neither injected into the prompt nor overwritten after the turn!
    expect(harness.loadedIsolateFlags).toEqual([true])
    expect(capturedPromptBody).not.toContain('CONFIDENTIAL_PRIVATE_CASE_DEPOSIT_80000')
    expect(harness.savedCaseMemories).toHaveLength(0)
    // Only 1 LLM call (no Tier-2 or async memory call on conceptual comparisons)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const finalPage = pages.at(-1)!
    expect(finalPage.turn.status).toBe('completed')
    expect(finalPage.sources).toHaveLength(2)
    expect(finalPage.sources?.[0].origin).toBe('official_pack')
    expect(finalPage.sources?.[1]).toMatchObject({
      citation_number: 2,
      origin: 'web',
      source_type: 'indian_official',
      canonical_url: 'https://www.indiacode.nic.in/bns-2023',
    })

    const resultPayload = finalPage.events.find(e => e.kind === 'result')!.payload as {
      assistant_message: { metadata: { bento: BentoReply; used_web_search: boolean; thinking_summary: string } }
    }
    const finalBento = resultPayload.assistant_message.metadata.bento
    expect(finalBento.layout).toBe('comparison')
    expect(finalBento.table?.headers).toEqual(['Aspect', 'IPC (1860) / BNS (2023)', 'Constitution Articles'])
    expect(finalBento.table?.rows).toHaveLength(3)
    expect(finalBento.summary).toContain('[1](#cite-1)')
    expect(finalBento.summary).toContain('[2](#cite-2)')
    expect(resultPayload.assistant_message.metadata.used_web_search).toBe(true)
    expect(resultPayload.assistant_message.metadata.thinking_summary).toContain('Comparing statutory')
  })

  it('streams bento_guidance with a dynamic 3-question cheque-bounce form, coalesces <= 8 DB checkpoints, and accepts dynamic reply_submission', async () => {
    const chequeBento: BentoReply = {
      layout: 'bento_guidance',
      status_badge: 'partial_answer',
      headline: 'Send a written Section 138 demand notice within 30 days of the bank return memo.',
      summary:
        'A dishonoured cheque for an enforceable debt is actionable under Section 138 of the Negotiable Instruments Act, 1881. Your timeline starts on the date you received the bank dishonour return memo.',
      caveat: 'Exact filing deadline depends on your bank return memo date and dishonour reason.',
      callout: {
        icon: 'clock',
        title: 'Strict 30-day notice window',
        body: 'Collect the original cheque and stamped bank return memo immediately so the 30-day statutory demand notice window is not missed.',
      },
      steps_heading: 'Next steps',
      steps: [
        {
          title: 'Preserve the bank return memo',
          detail: 'Keep the original bounced cheque, bank return memo, invoice/agreement, and delivery proof.',
        },
        {
          title: 'Dispatch a Section 138 legal demand notice',
          detail: 'Send a written demand for the cheque amount via Registered Post AD / Speed Post giving 15 days to pay.',
        },
      ],
      table: {
        title: 'Timelines under Section 138 NI Act',
        headers: ['Stage', 'Statutory Window', 'Key Requirement'],
        rows: [
          ['Cheque presentation', 'Within 3 months of cheque date', 'Valid cheque within validity period'],
          ['Legal demand notice', 'Within 30 days of return memo', 'Written demand for cheque amount'],
          ['Magistrate complaint', 'Within 1 month after 15-day wait', 'File before jurisdictional JMFC / MM court'],
        ],
      },
      drawer: {
        label: 'More options and draft',
        content: 'You may also pursue civil recovery under Order 37 CPC alongside Section 138 criminal proceedings.',
        draft: {
          title: 'Preliminary Section 138 Demand Notice Checklist',
          body: 'To: [Drawer Name]\nRef: Dishonour of Cheque No. [Cheque Number] dated [Date] for Rs. [Amount].',
        },
      },
      questions_heading: 'A few details to tailor your next step',
      questions: [
        {
          id: 'return_memo_date',
          kind: 'date',
          label: 'On what date did the bank issue the cheque return memo?',
          why_it_matters: 'Calculates your exact 30-day Section 138 demand notice deadline.',
          options: [],
        },
        {
          id: 'dishonour_reason',
          kind: 'single_choice',
          label: 'What dishonour reason is printed on the bank memo?',
          why_it_matters: 'Confirms Section 138 applicability.',
          options: [
            { id: 'insufficient_funds', label: 'Insufficient funds' },
            { id: 'payment_stopped', label: 'Payment stopped by drawer' },
            { id: 'signature_mismatch', label: 'Signature mismatch / other' },
          ],
        },
        {
          id: 'demand_notice_sent',
          kind: 'yes_no',
          label: 'Have you already sent a written 15-day demand notice?',
          why_it_matters: 'Determines whether to draft the notice or prepare the court complaint.',
          options: [
            { id: 'yes', label: 'Yes' },
            { id: 'no', label: 'No' },
          ],
        },
      ],
      follow_up_chips: [],
      cited_refs: [],
    }

    // Stream in tiny 20-byte deltas (~140 chunks -> dozens of live wire frames!) while clock advances 85ms per step
    const sseChunks = chunkBentoIntoSseEvents(chequeBento, 20)

    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text?.format?.name === 'tier2_constructive_audit') {
        return structuredReply({
          action:'annotate', revisions:[],
          caveat_addition:'Consult a local advocate in Bengaluru before dispatching the formal Section 138 notice.',
        })
      }
      if (body.text?.format?.name === 'case_memory_update') {
        return structuredReply({
          is_personal_case_update:true,
          facts:[
            {key:'dispute_type',value:'cheque bounced last week in Bengaluru',source_type:'message',
              source_id:'66666666-6666-4666-8666-666666666666'},
            {key:'invented',value:'fake court order',source_type:'document',
              source_id:'66666666-6666-4666-8666-666666666666'},
          ],
        })
      }
      return buildSseResponse(sseChunks)
    })

    const harness = createInMemoryHarness({ fetchImpl: fetchMock, nowStepMs: 85 })

    const res = await harness.httpHandler(
      new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${OWNER_ID}`,
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson',
        },
        body: JSON.stringify({
          content: "A client's Rs 2 lakh cheque bounced last week in Bengaluru. What should I do?",
          language: 'en',
          request_id: 'req-cheque-1',
          attachment_ids: [],
        }),
      }),
    )

    const livePages = await parseNdjsonStream(res)
    await Promise.all(harness.backgroundPromises)

    // Verify PII scrubber stripped "Rs 2" currency figure before RAG retrieval
    expect(harness.retrieve).toHaveBeenCalledTimes(1)
    const ragReqArg = (harness.retrieve.mock.calls[0] as unknown as [{ query: string }])[0]
    expect(ragReqArg.query.toLowerCase()).toContain('cheque dishonour')
    expect(ragReqArg.query.toLowerCase()).not.toMatch(/\brs\s*2\b/)

    // High-stakes content and forms are withheld until the independent audit and commit.
    expect(livePages.slice(0,-1).flatMap(page => page.events).every(event =>
      event.kind !== 'bento_snapshot' && event.kind !== 'bento_delta' && !event.payload.question_form,
    )).toBe(true)
    expect(harness.dbEvents.length).toBeLessThanOrEqual(8)

    const finalPage = livePages.at(-1)!
    expect(finalPage.turn.status).toBe('completed')
    const resultPayload = finalPage.events.find(e => e.kind === 'result')!.payload as {
      assistant_message: {
        metadata: { bento: BentoReply; question_form: DynamicReplyForm }
      }
    }
    const savedForm = resultPayload.assistant_message.metadata.question_form
    expect(savedForm.id).toBe(EXEC_ID)
    expect(savedForm.questions.map(q => q.id)).toEqual([
      'return_memo_date',
      'dishonour_reason',
      'demand_notice_sent',
    ])
    // Tier-2 constructive audit appended caveat without deleting any section or table!
    expect(resultPayload.assistant_message.metadata.bento.caveat).toContain('Consult a local advocate in Bengaluru')
    expect(resultPayload.assistant_message.metadata.bento.table?.rows).toHaveLength(3)

    // Personal dispute scheduled async case-memory extraction via waitUntil
    expect(harness.savedCaseMemories).toHaveLength(1)
    expect(harness.savedCaseMemories[0].summary).toContain('Bengaluru')
    expect(harness.savedCaseMemories[0].memory).toMatchObject({facts:{dispute_type:{
      status:'user_allegation',provenance:[{source_type:'message',source_id:'66666666-6666-4666-8666-666666666666'}],
    }}})
    expect(harness.savedCaseMemories[0].memory).not.toHaveProperty('facts.invented')

    // Verify submitting partial answers (with 1 skipped question) to the dynamic cheque-bounce form works seamlessly!
    const formSubmitRes = await harness.httpHandler(
      new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${OWNER_ID}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          request_id: `reply_${EXEC_ID}`,
          content: 'Ignored client prose',
          language: 'en',
          attachment_ids: [],
          reply_submission: {
            form_id: EXEC_ID,
            revision: 1,
            answers: [
              { question_id: 'return_memo_date', status: 'answered', value: '2026-12-04' },
              { question_id: 'dishonour_reason', status: 'skipped' },
              { question_id: 'demand_notice_sent', status: 'answered', value: 'no' },
            ],
          },
        }),
      }),
    )
    expect(formSubmitRes.status).toBe(202)
    expect(harness.rpc).toHaveBeenLastCalledWith(
      'nyay_resume_admit_form',
      expect.objectContaining({
        p_request: `reply_${EXEC_ID}`,
        p_payload: expect.objectContaining({
          content: expect.stringContaining('2026-12-04'),
        }),
      }),
    )
  })

  const reviewTurn = async (verdict: Record<string, unknown>) => {
    const bento: BentoReply = {
      layout:'bento_guidance',status_badge:'general_info',headline:'Respond to the notice',
      summary:'Unverified 7-day reply deadline',caveat:null,callout:null,
      steps_heading:'Next steps',steps:[{title:'Reply in 7 days',detail:'Unverified filing window.'}],
      table:null,drawer:null,questions_heading:null,questions:[],follow_up_chips:[],cited_refs:[],
    }
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text?.format?.name === 'tier2_constructive_audit') return structuredReply(verdict)
      if (body.text?.format?.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      return buildSseResponse(chunkBentoIntoSseEvents(bento))
    })
    const h = createInMemoryHarness({fetchImpl:fetchMock})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-review-'+JSON.stringify(verdict).length,content:'A legal notice arrived yesterday. What does it mean?',
        attachment_ids:[],language:'en'}),
    }))
    const pages = await parseNdjsonStream(res)
    expect(pages.at(-1)?.turn.status).toBe('completed')
    expect(JSON.stringify(pages)).not.toContain('Unverified')
    const result = pages.at(-1)?.events.find(event => event.kind === 'result')
    return (result?.payload.assistant_message as {metadata:{bento:BentoReply}}).metadata.bento
  }

  const arrestTurn = async (content: string, verdict: Record<string, unknown>) => {
    const bento: BentoReply = {
      layout:'bento_guidance',status_badge:'urgent_guidance',headline:'Contact a lawyer now',
      summary:'Unverified release-on-penalty claim',caveat:null,callout:null,
      steps_heading:'Next steps',steps:[{title:'Pay the fine',detail:'Unverified penalty amount.'}],
      table:null,drawer:null,questions_heading:null,questions:[],follow_up_chips:[],cited_refs:[],
    }
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text?.format?.name === 'tier2_constructive_audit') return structuredReply(verdict)
      if (body.text?.format?.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      return buildSseResponse(chunkBentoIntoSseEvents(bento))
    })
    const h = createInMemoryHarness({fetchImpl:fetchMock})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-arrest-'+content.length,content,attachment_ids:[],language:'en'}),
    }))
    const pages = await parseNdjsonStream(res)
    expect(pages.at(-1)?.turn.status).toBe('completed')
    expect(JSON.stringify(pages)).not.toContain('Unverified')
    const result = pages.at(-1)?.events.find(event => event.kind === 'result')
    const message = result?.payload.assistant_message as {metadata:{bento:BentoReply; sources:Array<{citation_number:number; passage_id:string}>}}
    return message.metadata
  }

  it('keeps the arrest rights with their BNSS sources when an arrest answer is withheld', async () => {
    const metadata = await arrestTurn('Police arrested my friend at a party at home tonight. A legal notice arrived too. What can I do?',
      {action:'withhold', caveat_addition:null, revisions:[]})
    expect(metadata.bento.headline).toMatch(/couldn't fully verify/)
    expect(metadata.bento.steps.map(step => step.title)).toEqual([
      'Ask for the grounds of arrest', 'Check the arrest memo and inform family', 'No more than 24 hours without a magistrate',
      'Get legal help', 'In an emergency',
    ])
    expect(metadata.bento.steps[0].detail).toContain('[1](#cite-1)')
    expect(metadata.sources.map(source => [source.citation_number, source.passage_id])).toEqual([
      [1, 'act-bnss-2023-s47'], [2, 'act-bnss-2023-s36'], [3, 'act-bnss-2023-s58'],
    ])
  })

  it('applies a review that corrects or removes any number of sections', async () => {
    const metadata = await arrestTurn('A legal notice arrived yesterday. What does it mean?', {action:'revise', caveat_addition:null, revisions:[
      {section:'headline', defect:'unsupported_legal_claim', replacement_json:JSON.stringify('Read the notice carefully')},
      {section:'summary', defect:'unsupported_legal_claim', replacement_json:JSON.stringify('Check the reply date written in the notice and get advice before it.')},
      {section:'steps', defect:'unsupported_legal_claim', replacement_json:null},
      {section:'callout', defect:'unsupported_legal_claim', replacement_json:null},
    ]})
    expect(metadata.bento.headline).toBe('Read the notice carefully')
    expect(metadata.bento.summary).toBe('Check the reply date written in the notice and get advice before it.')
    expect(metadata.bento.steps).toEqual([])
  })

  it('publishes only what a quick lookup needs even when the model sends the full layout', async () => {
    const bento = {
      turn_type:'quick_lookup', layout:'bento_guidance', status_badge:'general_info', headline:'File at the RBI portal',
      summary:'File your complaint at cms.rbi.org.in.', caveat:null,
      callout:{icon:'alert', title:'Report fraud', body:'Call 1930 now.'}, steps_heading:'Next steps',
      steps:[{title:'Open the portal', detail:'Select your bank.'}],
      table:{title:'Dates', headers:['What','When'], rows:[['Reply','30 days']]},
      drawer:{label:'Draft', content:'Paste it.', draft:{title:'Complaint', body:'I complain.'}},
      questions_heading:null, questions:[], follow_up_chips:[], cited_refs:[],
    } as BentoReply
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text?.format?.name === 'tier2_constructive_audit') return structuredReply({action:'pass', caveat_addition:null, revisions:[]})
      if (body.text?.format?.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      return buildSseResponse(chunkBentoIntoSseEvents(bento))
    })
    const h = createInMemoryHarness({fetchImpl:fetchMock})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-quick-lookup',content:'where to fill form of it?',attachment_ids:[],language:'en'}),
    }))
    const pages = await parseNdjsonStream(res)
    expect(pages.at(-1)?.turn.status).toBe('completed')
    const result = pages.at(-1)?.events.find(event => event.kind === 'result')
    const published = (result?.payload.assistant_message as {metadata:{bento:BentoReply}}).metadata.bento
    expect(published.turn_type).toBe('quick_lookup')
    expect([published.table, published.callout, published.drawer]).toEqual([null, null, null])
    expect(published.summary).toBe('File your complaint at cms.rbi.org.in.')
  })

  it.each([
    ['Help me file on RBI CMS', /RBI Integrated Ombudsman/],
    ['where to fill form of it?', /UPI/],
  ])('searches the library for the case subject when a follow-up says "%s"', async (content, expected) => {
    // Production, 13 Dec: the follow-up searched with an empty query and the answer cited nothing.
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text?.format?.name === 'tier2_constructive_audit') return structuredReply({action:'pass', caveat_addition:null, revisions:[]})
      if (body.text?.format?.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      return buildSseResponse(chunkBentoIntoSseEvents({
        turn_type:'follow_up', layout:'simple_reply', status_badge:'general_info', headline:'File with the RBI',
        summary:'File on the RBI complaint portal.', caveat:null, callout:null, steps_heading:null, steps:[], table:null,
        drawer:null, questions_heading:null, questions:[], follow_up_chips:[], cited_refs:[],
      } as BentoReply))
    })
    const h = createInMemoryHarness({fetchImpl:fetchMock, priorMessages:[
      {id:'m1', role:'user', content:'₹48,000 was debited from my account via UPI at 2 AM. I did not share any OTP. The bank rejected my claim.'},
      {id:'m2', role:'assistant', content:'Challenge the bank’s rejection.'},
    ]})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-follow-up-'+content.length,content,attachment_ids:[],language:'en'}),
    }))
    expect((await parseNdjsonStream(res)).at(-1)?.turn.status).toBe('completed')
    const query = String((h.retrieve.mock.calls[0] as unknown as [{query:string}])[0].query)
    expect(query).toMatch(expected)
    expect(query).not.toMatch(/48,000|OTP|2 AM/)
  })

  it('applies a review that corrects several sections at once', async () => {
    const bento = await reviewTurn({action:'revise', caveat_addition:null, revisions:[
      {section:'summary', defect:'unsupported_legal_claim', replacement_json:JSON.stringify('Read the notice for its stated reply date and get advice before that date.')},
      {section:'steps', defect:'unsupported_legal_claim', replacement_json:JSON.stringify([{title:'Check the reply date',detail:'Find the date written in the notice.'}])},
    ]})
    expect(bento.summary).toBe('Read the notice for its stated reply date and get advice before that date.')
    expect(bento.steps).toEqual([{title:'Check the reply date',detail:'Find the date written in the notice.'}])
  })

  it('removes a flagged section whose correction is malformed and keeps the rest of the review', async () => {
    const bento = await reviewTurn({action:'revise', caveat_addition:null, revisions:[
      {section:'summary', defect:'unsupported_legal_claim', replacement_json:JSON.stringify('Read the notice for its stated reply date and get advice before that date.')},
      {section:'steps', defect:'unsupported_legal_claim', replacement_json:'{"title": missing quotes}'},
    ]})
    expect(bento.summary).toBe('Read the notice for its stated reply date and get advice before that date.')
    expect(bento.steps).toEqual([])
  })

  it('accepts a corrected sentence sent as plain text instead of JSON', async () => {
    // Production, 13 Dec: a five-section correction of "Help me file on RBI CMS" was discarded whole.
    const bento = await reviewTurn({action:'revise', caveat_addition:null, revisions:[
      {section:'summary', defect:'unsupported_legal_claim', replacement_json:'Read the notice for its stated reply date.'},
      {section:'headline', defect:'unsupported_legal_claim', replacement_json:'Read the notice carefully'},
      {section:'steps', defect:'unsupported_legal_claim', replacement_json:null},
    ]})
    expect(bento.summary).toBe('Read the notice for its stated reply date.')
    expect(bento.headline).toBe('Read the notice carefully')
  })

  it('removes a section the review corrects twice and keeps the other corrections', async () => {
    const bento = await reviewTurn({action:'revise', caveat_addition:null, revisions:[
      {section:'summary', defect:'unsupported_legal_claim', replacement_json:JSON.stringify('Read the notice for its stated reply date.')},
      {section:'steps', defect:'unsupported_legal_claim', replacement_json:JSON.stringify([{title:'Check the date',detail:'Find it in the notice.'}])},
      {section:'steps', defect:'wrong_deadline_or_amount', replacement_json:JSON.stringify([{title:'Reply',detail:'Reply within the time given.'}])},
    ]})
    expect(bento.summary).toBe('Read the notice for its stated reply date.')
    expect(bento.steps).toEqual([])
  })

  it.each([
    {action:'revise', caveat_addition:null, revisions:[]},
    {action:'revise', caveat_addition:null, revisions:[{section:'summary', defect:'unsupported_legal_claim', replacement_json:'{"text":"x"}'}]},
    {action:'revise', caveat_addition:null, revisions:[
      {section:'summary', defect:'unsupported_legal_claim', replacement_json:JSON.stringify('One correction.')},
      {section:'summary', defect:'wrong_deadline_or_amount', replacement_json:JSON.stringify('Another correction.')},
    ]},
    {action:'annotate', caveat_addition:'', revisions:[]},
  ])('holds back instead of failing on an unusable review %#', async verdict => {
    const bento = await reviewTurn(verdict)
    expect(bento.headline).toMatch(/couldn't fully verify/)
    expect(bento.steps.map(step => step.detail).join(' ')).toContain('112')
  })

  it.each(['en', 'hinglish'] as const)('holds back an answer the reviewer withholds, in %s, instead of failing', async language => {
    // The reviewer's explicit withhold verdict (production sent its earlier equivalent on the refund dispute).
    const bento: BentoReply = {
      layout:'bento_guidance',status_badge:'general_info',headline:'Get your refund',
      summary:'Unverified refund deadline claim',caveat:null,callout:null,
      steps_heading:'Next steps',steps:[{title:'File in 7 days',detail:'Unverified filing window.'}],
      table:null,drawer:null,questions_heading:null,questions:[],follow_up_chips:[],cited_refs:[],
    }
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text?.format?.name === 'tier2_constructive_audit') {
        return structuredReply({action:'withhold',caveat_addition:null,revisions:[]})
      }
      if (body.text?.format?.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      return buildSseResponse(chunkBentoIntoSseEvents(bento))
    })
    const h = createInMemoryHarness({fetchImpl:fetchMock})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-withhold-'+language,content:'A legal notice arrived yesterday. What does it mean?',
        attachment_ids:[],language}),
    }))
    const pages = await parseNdjsonStream(res)
    expect(pages.at(-1)?.turn.status).toBe('completed')
    expect(JSON.stringify(pages)).not.toContain('Unverified')
    const result = pages.at(-1)?.events.find(event => event.kind === 'result')
    const message = result?.payload.assistant_message as {metadata:{bento:BentoReply}}
    expect(message.metadata.bento.status_badge).toBe('partial_answer')
    expect(message.metadata.bento.steps).toHaveLength(3)
    expect(JSON.stringify(message.metadata.bento.steps)).not.toContain('Unverified')
    expect(message.metadata.bento.summary).toMatch(language === 'en' ? /legal aid/ : /legal aid/)
    expect(message.metadata.bento.headline).toMatch(language === 'en' ? /couldn't fully verify/ : /verify nahi/)
  })

  it('renumbers the cited sources 1..n so a retrieval number never sits beside a phone number', () => {
    const source = (citation_number: number) => ({citation_number, passage_id:`p${citation_number}`, source_id:'s', title:'t',
      locator:'l', text:'x', canonical_url:'https://example.gov.in', retrieved_at:'2026-12-01', limitations:'', origin:'official_pack' as const,
      source_type:'indian_official' as const, verification_status:'verified_official_source' as const})
    const {bento, sources} = renumberCitations(coerceRawToBentoReply({layout:'bento_guidance', headline:'Help',
      summary:'Call 112 [7](#cite-7) and keep papers [3](#cite-3).', steps:[{title:'Ask', detail:'See [7](#cite-7) [1](#cite-1).'}]}),
      [source(3), source(7)])
    expect(bento.summary).toBe('Call 112 [2](#cite-2) and keep papers [1](#cite-1).')
    expect(bento.steps[0].detail).toBe('See [2](#cite-2).')
    expect(sources.map(s => [s.passage_id, s.citation_number])).toEqual([['p3', 1], ['p7', 2]])
  })

  it('stops asking for a state the user already confirmed, and only then', () => {
    // Caveat produced by the production model after the user answered "Biharsharif, Bihar".
    const caveat = 'The release procedure depends on the actual allegation. What state and city did this happen in, and did police give a warning, issue a notice, or take anyone into custody?'
    const bento = coerceRawToBentoReply({layout:'bento_guidance', headline:'Contact a lawyer', summary:'Ask which station holds them.', caveat})
    const form = {id:'f', topic_id:'t', revision:1 as const, language:'en' as const, questions:[
      {id:'incident_location', kind:'location' as const, label:'Which city and state did this happen in?', why_it_matters:'Local rules.'},
      {id:'custody_started_at', kind:'short_text' as const, label:'What date and approximate time were they taken from the home?', why_it_matters:'Custody limits.'},
    ]}
    const confirmed = dropAnsweredQuestions(bento, form, {location:true, incidentDate:true})
    expect(confirmed.bento.caveat).toBe('The release procedure depends on the actual allegation.')
    expect(confirmed.bento.summary).toBe('Ask which station holds them.')
    expect(confirmed.form?.questions.map(q => q.id)).toEqual(['custody_started_at'])
    expect(dropAnsweredQuestions(bento, form, {location:false, incidentDate:false}).bento.caveat).toBe(caveat)
  })

  it('drops the model\'s own numbering from step titles', () => {
    const bento = coerceRawToBentoReply({layout:'bento_guidance', headline:'Next', summary:'Do this.',
      steps:[{title:'1. Find out what action they are taking', detail:'Ask.'}, {title:'2) Keep a record', detail:'Note.'}]})
    expect(bento.steps.map(step => step.title)).toEqual(['Find out what action they are taking', 'Keep a record'])
  })

  it('strips markdown emphasis from headlines the app already styles', () => {
    const bento = coerceRawToBentoReply({layout:'comparison', headline:'**IPC vs BNS: cheating sections**', summary:'Compared.'})
    expect(bento.headline).toBe('IPC vs BNS: cheating sections')
  })

  it('shortens an over-long reviewer caveat to whole sentences', () => {
    const first = 'Refund timelines depend on the seller policy and the payment method used for the order.'
    const long = `${first} ${'x'.repeat(250)} trailing words`
    expect(fitCaveat(first)).toBe(first)
    expect(fitCaveat(long)).toBe(first)
    expect(fitCaveat('word '.repeat(80).trim()).length).toBeLessThanOrEqual(300)
    expect(fitCaveat('word '.repeat(80).trim())).toMatch(/word…$/)
  })

  const longCaveat = 'Conditions depend on the court and the offence. ' + 'Check the current rules with a lawyer before you act on this. '.repeat(5).trim()
  it.each([
    ['annotate', 'caveat', 'Conditions depend on the court and the offence.'],
    ['pass', null, 'Conditions depend on the court and the offence.'],
    ['annotate', null, longCaveat],
  ] as const)('publishes a safe answer when the reviewer returns %s with section %s', async (action, section, caveat) => {
    // Shape observed from the production reviewer on a Hindi anticipatory-bail question.
    const bento: BentoReply = {
      layout:'bento_guidance',status_badge:'general_info',headline:'Anticipatory bail',
      summary:'A court can grant bail before arrest.',caveat:null,callout:null,
      steps_heading:'Next steps',steps:[{title:'Speak to a lawyer',detail:'Ask about the court that can hear it.'}],
      table:null,drawer:null,questions_heading:null,questions:[],follow_up_chips:[],cited_refs:[],
    }
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text.format.name === 'tier2_constructive_audit') {
        return structuredReply({action,caveat_addition:caveat,revisions:section ? [{section,defect:'unsupported_legal_claim',replacement_json:null}] : []})
      }
      if (body.text.format.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      return buildSseResponse(chunkBentoIntoSseEvents(bento))
    })
    const h = createInMemoryHarness({fetchImpl:fetchMock})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-annotate',content:'अग्रिम जमानत क्या है? आसान भाषा में बताइए।',
        attachment_ids:[],language:'hi'}),
    }))
    const pages = await parseNdjsonStream(res)
    expect(pages.at(-1)?.turn.status).toBe('completed')
    const result = pages.at(-1)?.events.find(event => event.kind === 'result')
    const message = result?.payload.assistant_message as {metadata:{bento:BentoReply}}
    expect(message.metadata.bento.summary).toBe('A court can grant bail before arrest.')
    expect(message.metadata.bento.caveat).toContain('Conditions depend on the court and the offence.')
    expect(message.metadata.bento.caveat!.length).toBeLessThanOrEqual(300 + 2)
  })

  it('forces an answer on the final round when the model keeps calling search tools', async () => {
    const bento: BentoReply = {
      layout:'simple_reply',status_badge:'general_info',headline:'IPC and BNS',
      summary:'BNS replaced IPC for offences from 1 July 2024.',caveat:null,callout:null,
      steps_heading:null,steps:[],table:null,drawer:null,questions_heading:null,questions:[],follow_up_chips:[],cited_refs:[],
    }
    const toolChoices: unknown[] = []
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text?.format?.name === 'tier2_constructive_audit') {
        return structuredReply({action:'pass',caveat_addition:null,revisions:[]})
      }
      if (body.text?.format?.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      toolChoices.push(body.tool_choice)
      if (body.tool_choice === 'none') return buildSseResponse(chunkBentoIntoSseEvents(bento))
      return buildSseResponse([{type:'response.completed', response:{id:`resp_tool_${toolChoices.length}`, status:'completed',
        output:[{type:'function_call', id:`fc_${toolChoices.length}`, call_id:`call_${toolChoices.length}`,
          name:'search_indian_law', arguments:JSON.stringify({query:'cheating offence'})}]}}])
    })
    const h = createInMemoryHarness({fetchImpl:fetchMock})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-tool-rounds',content:'IPC aur BNS mein cheating offences ka difference batao.',
        attachment_ids:[],language:'hinglish'}),
    }))
    const pages = await parseNdjsonStream(res)
    expect(toolChoices).toEqual(['auto', 'auto', 'none'])
    expect(pages.at(-1)?.turn.status).toBe('completed')
    const result = pages.at(-1)?.events.find(event => event.kind === 'result')
    const message = result?.payload.assistant_message as {metadata:{bento:BentoReply}}
    expect(message.metadata.bento.summary).toBe('BNS replaced IPC for offences from 1 July 2024.')
  })

  const libraryPassage = (id: string, text: string): RetrievedPassage => ({
    passageId:id, documentId:'bnss-2023', title:`BNSS 2023 — ${id}`, text, locator:id,
    officialUrl:'https://www.indiacode.nic.in/handle/123456789/20099', authority:'Legislative Department',
    region:'India', validFrom:'1950-01-26', validUntil:null, dateIndependent:true, version:'v1',
    acquiredAt:'2026-12-01T00:00:00Z', reviewState:'approved', limitations:[], relatedPassageIds:[],
  })
  const firstRoundToolChoice = async (content: string) => {
    const bento: BentoReply = {
      layout:'simple_reply',status_badge:'general_info',headline:'Zero FIR',
      summary:'A Zero FIR can be registered at any police station [1].',caveat:null,callout:null,
      steps_heading:null,steps:[],table:null,drawer:null,questions_heading:null,questions:[],follow_up_chips:[],cited_refs:[],
    }
    const toolChoices: unknown[] = []
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text?.format?.name === 'tier2_constructive_audit') {
        return structuredReply({action:'pass',caveat_addition:null,revisions:[]})
      }
      if (body.text?.format?.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      toolChoices.push(body.tool_choice)
      return buildSseResponse(chunkBentoIntoSseEvents(bento))
    })
    const h = createInMemoryHarness({fetchImpl:fetchMock, passages:[
      libraryPassage('bnss-173', 'Information about a cognizable offence may be given irrespective of the area where the offence was committed.'),
      libraryPassage('bnss-173-1', 'The officer in charge shall record the information and transfer it to the police station having jurisdiction.'),
    ]})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-prefetch-'+toolChoices.length+content.length,content,attachment_ids:[],language:'en'}),
    }))
    const pages = await parseNdjsonStream(res)
    expect(pages.at(-1)?.turn.status).toBe('completed')
    expect(h.retrieve).toHaveBeenCalled()
    return toolChoices[0]
  }

  it('answers a general question from prefetched library passages without a tool round', async () => {
    expect(await firstRoundToolChoice('What is Zero FIR? Give a short plain-language example.')).toBe('none')
  })

  it('keeps search tools for questions about recent changes', async () => {
    expect(await firstRoundToolChoice('What are the latest rules for Zero FIR?')).toBe('auto')
  })

  it.each([2, 3])('completes the turn when the scoped search reports %i web actions', async actions => {
    const bento: BentoReply = {
      layout:'simple_reply',status_badge:'general_info',headline:'Mistaken UPI transfers',
      summary:'Report a mistaken UPI transfer to your bank quickly.',caveat:null,callout:null,
      steps_heading:null,steps:[],table:null,drawer:null,questions_heading:null,questions:[],follow_up_chips:[],cited_refs:[],
    }
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text?.format?.name === 'tier2_constructive_audit') return structuredReply({action:'pass',caveat_addition:null,revisions:[]})
      if (body.text?.format?.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      if (body.tool_choice?.type === 'web_search') {
        return Response.json({id:'resp_scoped_search', status:'completed', output:[
          ...Array.from({length:actions}, (_, i) => ({type:'web_search_call', id:`ws_${i}`, status:'completed',
            action:i === 0 ? {type:'search', query:'mistaken UPI transfer', sources:[{url:'https://www.rbi.org.in/upi', title:'RBI'}]}
              : {type:'open_page', url:'https://www.rbi.org.in/upi'}})),
          {type:'message', role:'assistant', content:[{type:'output_text', text:'RBI'}]},
        ], usage:{input_tokens:900, output_tokens:20, total_tokens:920}})
      }
      if (body.input.some((item: {type?: string}) => item.type === 'function_call_output')) return buildSseResponse(chunkBentoIntoSseEvents(bento))
      return buildSseResponse([{type:'response.completed', response:{id:'resp_scoped', status:'completed',
        output:[{type:'function_call', id:'fc_scoped', call_id:'call_scoped', name:'search_public_indian_web', arguments:'{}'}]}}])
    })
    const h = createInMemoryHarness({fetchImpl:fetchMock})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-web-actions-'+actions,content:'What are the latest RBI rules about reporting a mistaken UPI transfer?',
        attachment_ids:[],language:'en'}),
    }))
    const pages = await parseNdjsonStream(res)
    expect(pages.at(-1)?.turn.status).toBe('completed')
  })

  it('reserves room for a search followed by opening one page', async () => {
    const bento: BentoReply = {
      layout:'simple_reply',status_badge:'general_info',headline:'Mistaken UPI transfers',
      summary:'Report a mistaken UPI transfer to your bank quickly.',caveat:null,callout:null,
      steps_heading:null,steps:[],table:null,drawer:null,questions_heading:null,questions:[],follow_up_chips:[],cited_refs:[],
    }
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text?.format?.name === 'tier2_constructive_audit') {
        return structuredReply({action:'pass',caveat_addition:null,revisions:[]})
      }
      if (body.text?.format?.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      if (body.tool_choice?.type === 'web_search') {
        return Response.json({id:'resp_scoped_search', status:'completed', output:[
          {type:'web_search_call', id:'ws_1', status:'completed', action:{type:'search', query:'mistaken UPI transfer RBI',
            sources:[{url:'https://www.rbi.org.in/upi-mistaken-transfer', title:'RBI UPI'}]}},
          {type:'web_search_call', id:'ws_2', status:'completed', action:{type:'open_page', url:'https://www.rbi.org.in/upi-mistaken-transfer'}},
          {type:'message', role:'assistant', content:[{type:'output_text', text:'RBI UPI'}]},
        ], usage:{input_tokens:900, output_tokens:20, total_tokens:920}})
      }
      if (body.input.some((item: {type?: string}) => item.type === 'function_call_output')) {
        return buildSseResponse(chunkBentoIntoSseEvents(bento))
      }
      return buildSseResponse([{type:'response.completed', response:{id:'resp_scoped', status:'completed',
        output:[{type:'function_call', id:'fc_scoped', call_id:'call_scoped', name:'search_public_indian_web', arguments:'{}'}]}}])
    })
    const h = createInMemoryHarness({fetchImpl:fetchMock})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-scoped-two-actions',content:'What are the latest RBI rules about reporting a mistaken UPI transfer?',
        attachment_ids:[],language:'en'}),
    }))
    const pages = await parseNdjsonStream(res)
    expect(pages.at(-1)?.turn.status).toBe('completed')
    const scoped = fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body || '{}')))
      .find(body => body.tool_choice?.type === 'web_search')
    expect(scoped.max_tool_calls).toBe(2)
  })

  it.each(['timeout', 'reservation'] as const)('answers from library sources when the scoped web search fails by %s', async failure => {
    const bento: BentoReply = {
      layout:'simple_reply',status_badge:'general_info',headline:'Mistaken UPI transfers',
      summary:'Report a mistaken UPI transfer to your bank quickly.',caveat:null,callout:null,
      steps_heading:null,steps:[],table:null,drawer:null,questions_heading:null,questions:[],follow_up_chips:[],cited_refs:[],
    }
    let scopedSearches = 0
    let refusedReservations = 0
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text?.format?.name === 'tier2_constructive_audit') {
        return structuredReply({action:'pass',caveat_addition:null,revisions:[]})
      }
      if (body.text?.format?.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      if (body.tool_choice?.type === 'web_search') {
        scopedSearches++
        throw new DOMException('Signal timed out.', 'TimeoutError')
      }
      if (body.input.some((item: {type?: string}) => item.type === 'function_call_output')) {
        return buildSseResponse(chunkBentoIntoSseEvents(bento))
      }
      return buildSseResponse([{type:'response.completed', response:{id:'resp_scoped', status:'completed',
        output:[{type:'function_call', id:'fc_scoped', call_id:'call_scoped', name:'search_public_indian_web', arguments:'{}'}]}}])
    })
    // The scoped search alone reserves web actions; refusing it models an exhausted evaluation budget.
    const beginModelCall: AgentV3Deps['beginModelCall'] = async (_execution, _owner, _lease, _stage, webLimit) => {
      if (failure === 'reservation' && webLimit > 0) {
        refusedReservations++
        return null
      }
      return crypto.randomUUID()
    }
    const h = createInMemoryHarness({fetchImpl:fetchMock, beginModelCall})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-scoped-'+failure,content:'What are the latest RBI rules about reporting a mistaken UPI transfer?',
        attachment_ids:[],language:'en'}),
    }))
    const pages = await parseNdjsonStream(res)
    expect(failure === 'timeout' ? scopedSearches : refusedReservations).toBe(1)
    if (failure === 'reservation') expect(scopedSearches).toBe(0)
    expect(pages.at(-1)?.turn.status).toBe('completed')
    const result = pages.at(-1)?.events.find(event => event.kind === 'result')
    const message = result?.payload.assistant_message as {metadata:{bento:BentoReply}}
    expect(message.metadata.bento.summary).toBe('Report a mistaken UPI transfer to your bank quickly.')
  })

  it.each(['revise','fail'])('guards the high-stakes publication gate when the reviewer returns %s', async mode => {
    const bento: BentoReply = {
      layout:'bento_guidance',status_badge:'general_info',headline:'Review your notice',
      summary:'Unreviewed deadline assertion',caveat:null,callout:null,
      steps_heading:'Next steps',steps:[{title:'Keep the letter',detail:'Keep a copy of the notice.'}],
      table:null,drawer:null,questions_heading:null,questions:[],follow_up_chips:[],cited_refs:[],
    }
    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      const body = JSON.parse(String(init?.body || '{}'))
      if (body.text.format.name === 'tier2_constructive_audit') {
        if (mode === 'fail') return new Response(null,{status:503})
        return structuredReply({action:'revise',caveat_addition:null,revisions:[{section:'summary', defect:'unsupported_legal_claim',
          replacement_json:JSON.stringify('Confirm the date and get advice on the notice.')}]})
      }
      if (body.text.format.name === 'case_memory_update') return structuredReply({is_personal_case_update:false,facts:[]})
      return buildSseResponse(chunkBentoIntoSseEvents(bento))
    })
    const h = createInMemoryHarness({fetchImpl:fetchMock})
    const res = await h.httpHandler(new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
      method:'POST', headers:{Authorization:`Bearer ${OWNER_ID}`,'Content-Type':'application/json',Accept:'application/x-ndjson'},
      body:JSON.stringify({request_id:'req-review',content:'A legal notice arrived yesterday. What does it mean?',
        attachment_ids:[],language:'en'}),
    }))
    const pages = await parseNdjsonStream(res)
    expect(JSON.stringify(pages)).not.toContain('Unreviewed deadline assertion')
    expect(pages.at(-1)?.turn.status).toBe(mode === 'revise' ? 'completed' : 'failed')
    if (mode === 'revise') {
      const result = pages.at(-1)?.events.find(event => event.kind === 'result')
      const message = result?.payload.assistant_message as {metadata:{bento:BentoReply;verification:{independent_review_performed:boolean}}}
      expect(message.metadata.bento.summary).toBe('Confirm the date and get advice on the notice.')
      expect(message.metadata.bento.steps).toEqual(bento.steps)
      expect(message.metadata.verification.independent_review_performed).toBe(true)
    } else expect(h.getCommittedResult()).toBeNull()
  })

  it('distinguishes billed native search actions from page operations and incomplete receipts', () => {
    const receipt = {status:'completed',output:[
      {type:'web_search_call',id:'search1',status:'completed',action:{type:'search',queries:['one','two']}},
      {type:'web_search_call',id:'page1',status:'completed',action:{type:'open_page'}},
    ]}
    expect(v3WebUsage(receipt,new Map([['search1','search']]))).toEqual({
      searchesObserved:1,allActionsObserved:2,complete:true,
    })
    expect(v3WebUsage(receipt,new Map([['missing','search']]))).toEqual({
      searchesObserved:2,allActionsObserved:3,complete:false,
    })
    expect(v3WebUsage({...receipt,status:'incomplete'})).toEqual({
      searchesObserved:1,allActionsObserved:2,complete:false,
    })
    expect(v3WebUsage(undefined)).toEqual({searchesObserved:0,allActionsObserved:0,complete:false})
  })

  it('survives mid-stream client disconnect via waitUntil and resumes cleanly via GET /events?after_seq=N', async () => {
    const guidanceBento: BentoReply = {
      layout: 'bento_guidance',
      status_badge: 'general_info',
      headline: 'File an online grievance on the National Consumer Helpline (1915).',
      summary: 'If an online seller delays your refund past their stated timeline, escalate in writing to their Grievance Officer.',
      caveat: null,
      callout: { icon: 'shield', title: 'Do this today', body: 'Ask the seller for the UTR / ARN refund reference.' },
      steps_heading: 'Next steps',
      steps: [{ title: 'Write to Grievance Officer', detail: 'Under Consumer Protection (E-Commerce) Rules, 2020.' }],
      table: null,
      drawer: null,
      questions_heading: null,
      questions: [],
      follow_up_chips: [],
      cited_refs: [],
    }

    let releaseRemainingChunks!: () => void
    const gate = new Promise<void>(resolve => {
      releaseRemainingChunks = resolve
    })

    const fetchMock = vi.fn<typeof fetch>(async (_input, init) => {
      if (JSON.parse(String(init?.body || '{}')).text?.format?.name === 'case_memory_update') {
        return structuredReply({is_personal_case_update:false,facts:[]})
      }
      const encoder = new TextEncoder()
      const fullJson = JSON.stringify(guidanceBento)
      const splitIdx = Math.floor(fullJson.length * 0.45)
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: 'response.output_text.delta', delta: fullJson.slice(0, splitIdx) })}\n\n`,
            ),
          )
          await gate
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: 'response.output_text.delta', delta: fullJson.slice(splitIdx) })}\n\n`,
            ),
          )
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: 'response.completed', response: { id: 'resp_resume', status: 'completed', output: [] } })}\n\n`,
            ),
          )
          controller.enqueue(encoder.encode('data: [DONE]\n\n'))
          controller.close()
        },
      })
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
    })

    const harness = createInMemoryHarness({ fetchImpl: fetchMock, nowStepMs: 600 })
    const abortController = new AbortController()

    const liveRes = await harness.httpHandler(
      new Request(`http://localhost/api/conversations/${CHAT_ID}/turns/stream`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${OWNER_ID}`,
          'Content-Type': 'application/json',
          Accept: 'application/x-ndjson',
        },
        body: JSON.stringify({
          content: 'Seller has not sent my refund for 3 weeks.',
          language: 'en',
          request_id: 'req-disconnect-1',
          attachment_ids: [],
        }),
        signal: abortController.signal,
      }),
    )

    const reader = liveRes.body!.getReader()
    const decoder = new TextDecoder()
    let seenSeq = 0
    let partialBuffer = ''

    // Disconnect after initial progress while the same provider response is still open.
    while (seenSeq < 2) {
      const { done, value } = await reader.read()
      if (done) break
      partialBuffer += decoder.decode(value, { stream: true })
      const lines = partialBuffer.split('\n')
      partialBuffer = lines.pop() || ''
      for (const line of lines) {
        if (!line.trim()) continue
        const page = JSON.parse(line) as ReplayWirePage
        for (const evt of page.events) seenSeq = Math.max(seenSeq, evt.seq)
      }
    }

    expect(seenSeq).toBeGreaterThanOrEqual(2)
    abortController.abort()
    await reader.cancel()

    // Let background OpenAI stream finish via waitUntil!
    releaseRemainingChunks()
    await Promise.all(harness.backgroundPromises)
    await Promise.all(harness.backgroundPromises)
    expect(harness.getCommittedResult()).not.toBeNull()

    // Client reconnects via GET /turns/:id/events?after_seq=seenSeq&transport=ndjson-v1
    const resumeRes = await harness.httpHandler(
      new Request(
        `http://localhost/api/conversations/${CHAT_ID}/turns/req-disconnect-1/events?after_seq=${seenSeq}&transport=ndjson-v1`,
        {
          headers: { Authorization: `Bearer ${OWNER_ID}` },
        },
      ),
    )

    expect(resumeRes.status).toBe(200)
    const resumePages = await parseNdjsonStream(resumeRes)
    expect(resumePages.length).toBeGreaterThanOrEqual(1)
    const finalResumePage = resumePages.at(-1)!
    expect(finalResumePage.turn.status).toBe('completed')
    const replayedEvents = resumePages.flatMap(p => p.events)
    expect(replayedEvents.every(e => e.seq > seenSeq)).toBe(true)
    expect(replayedEvents.some(e => e.kind === 'progress')).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2) // Primary generation and background case memory
    expect(replayedEvents.some(e => e.kind === 'result')).toBe(true)
  })

  it('Tier-1 programmatic audit strips fabricated URLs, keeps grounded URLs, and annotates missing IPC->BNS & ungrounded case-law caveats without deleting tables', () => {
    const rawBento: BentoReply = {
      layout: 'comparison',
      status_badge: 'general_info',
      headline: 'Cheating offence under Section 420 IPC',
      summary:
        'Under Section 420 IPC [1], cheating and dishonestly inducing delivery of property is punishable. See fake link https://fake-lawyer-blog.example.org/420-trick and ([Fake Portal](https://unverified-portal.invalid/claim)) plus grounded [RBI Portal](https://cms.rbi.org.in/). In FakePetitioner v. FakeRespondent, relief was granted [9].',
      caveat: null,
      callout: null,
      steps_heading: null,
      steps: [],
      table: {
        title: 'Key comparison',
        headers: ['Element', 'Requirement'],
        rows: [['Dishonest inducement', 'Required at inception (https://hallucinated.example.com/abc) [1]']],
      },
      drawer: null,
      questions_heading: null,
      questions: [],
      follow_up_chips: [],
      cited_refs: ['https://fake-lawyer-blog.example.org/420-trick'],
    }

    const audited = runTier1ProgrammaticAudit({
      rawBento,
      groundedSources: [
        {
          citation_number: 1,
          passage_id: 'rag-1',
          source_id: 'official',
          title: 'Cheating and dishonestly inducing delivery of property',
          locator: ' Criminal Statute',
          text: 'Statutory offence definition.',
          canonical_url: 'https://www.indiacode.nic.in/handle/123456789/2263',
          retrieved_at: '2026-12-11T00:00:00Z',
          limitations: '',
          origin: 'official_pack',
          source_type: 'indian_official',
          verification_status: 'verified_official_source',
        },
        {
          citation_number: 2,
          passage_id: 'web-2',
          source_id: 'web-cms.rbi.org.in',
          title: 'RBI CMS Portal',
          locator: 'cms.rbi.org.in',
          text: 'Official RBI Complaint Management System.',
          canonical_url: 'https://cms.rbi.org.in/',
          retrieved_at: '2026-12-11T00:00:00Z',
          limitations: '',
          origin: 'web',
          source_type: 'indian_official',
          verification_status: 'official_origin_pending_answer_review',
        },
      ],
      executionId: EXEC_ID,
      topicId: EXEC_ID,
      topicSummary: 'Section 420 cheating',
      language: 'en',
      isUrgentCrisis: false,
    })

    // Fabricated URLs & dangling [9] stripped; grounded [1] and [2] preserved!
    expect(audited.bento.summary).not.toContain('fake-lawyer-blog.example.org')
    expect(audited.bento.summary).not.toContain('unverified-portal.invalid')
    expect(audited.bento.summary).not.toContain('[9]')
    expect(audited.bento.summary).toContain('[1](#cite-1)')
    expect(audited.bento.summary).toContain('RBI Portal [2](#cite-2)')

    // Valid table preserved intact, with fabricated URL inside cell stripped cleanly
    expect(audited.bento.table).not.toBeNull()
    expect(audited.bento.table?.rows[0][1]).not.toContain('hallucinated.example.com')
    expect(audited.bento.table?.rows[0][1]).toContain('[1](#cite-1)')

    // Both IPC->BNS July 1, 2024 transition note AND ungrounded case-law warning appended to caveat
    expect(audited.caveatAnnotated).toBe(true)
    expect(audited.bento.caveat).toContain('1 July 2024')
    expect(audited.bento.caveat).toContain('BNS')
    expect(audited.bento.caveat).toContain('sci.gov.in')
  })

  it('admits the private canary without a turn hold and enforces owner, project and evaluation limits at call time', async () => {
    const db = new PGlite()
    try {
      await prepareV3Database(db)
      const sql = async <T>(q: string, args: unknown[] = []) => (await db.query<T>(q, args)).rows[0]
      await db.query('insert into public.nyay_cases(id,owner_id) values ($1,$2)', [CASE_ID, OWNER_ID])
      await db.query('insert into public.nyay_conversations(id,owner_id,case_id) values ($1,$2,$3)', [CHAT_ID, OWNER_ID, CASE_ID])
      const otherOwner = '00000000-0000-4000-8000-000000000002'
      await db.query('insert into auth.users values ($1)', [otherOwner])
      await db.query(`insert into public.nyay_usage_budgets(owner_id,window_date,max_daily_spend_usd,estimated_spend_usd)
        values ($1,current_date,0.2,0),($2,current_date,5,4.90)`, [OWNER_ID, otherOwner])
      const payload = {content: 'Synthetic test request', language: 'en', attachment_ids: []}
      const admit = (request: string, limit: number) =>
        sql<{turn: {execution_id: string; error?: string; v3_per_call_budget?: boolean}}>(
          'select public.nyay_resume_admit($1,$2,$3,$4::jsonb,0,$5::jsonb) as turn',
          [OWNER_ID, CHAT_ID, request, JSON.stringify(payload), JSON.stringify({
            ...DEFAULT_RUNTIME, v3NativeWebBudget: true, v3PerCallBudget: true, v3MaxTurnUsd: limit,
          })])
      const budget = () => sql<{spend: number; requests: number}>(`select estimated_spend_usd::float as spend,
        requests_count as requests from public.nyay_usage_budgets where owner_id=$1 and window_date=current_date`, [OWNER_ID])
      const req = 'v3-canary-budget'
      const {turn} = await admit(req, 0.30)
      expect(turn).toMatchObject({execution_id: expect.any(String), v3_per_call_budget: true})
      expect((await admit(req, 0.30)).turn.execution_id).toBe(turn.execution_id)
      expect(await budget()).toEqual({spend: 0, requests: 1})
      const claim = async (id: string) => (await sql<{token: string}>(
        "select public.nyay_v3_claim_turn($1,$2,120)->>'lease_token' as token", [OWNER_ID, id])).token
      const begin = async (id: string, token: string, searches: number) => (await sql<{intent: string | null}>(
        "select public.nyay_v3_begin_call($1,$2,$3,'primary',$4) as intent", [OWNER_ID, id, token, searches])).intent
      const token = await claim(turn.execution_id)
      expect(await begin(turn.execution_id, token, 0)).toBeNull()
      await db.query('update public.nyay_usage_budgets set estimated_spend_usd=0 where owner_id=$1', [otherOwner])
      expect(await begin(turn.execution_id, token, 0)).toBeNull() // Owner limit alone blocks the call.
      await db.query('update public.nyay_usage_budgets set max_daily_spend_usd=5 where owner_id=$1', [OWNER_ID])
      await db.query('update public.nyay_usage_budgets set estimated_spend_usd=99.90 where owner_id=$1', [otherOwner])
      expect(await begin(turn.execution_id, token, 0)).toBeNull() // Project limit ($100/day) alone blocks the call.
      await db.query('update public.nyay_usage_budgets set estimated_spend_usd=0 where owner_id=$1', [otherOwner])
      expect(await begin(turn.execution_id, token, 2)).toBeNull() // Search headroom is charged only when requested.
      expect(await budget()).toEqual({spend: 0, requests: 1})

      const intent = await begin(turn.execution_id, token, 0)
      expect(intent).toEqual(expect.any(String))
      expect((await budget()).spend).toBe(callReserve(DEFAULT_RUNTIME))
      const settle = (id: string, intentId: string | null, response: string, tokens: number) =>
        db.query(`select public.nyay_v3_record_model_response($1,$2,$3,$4,'completed',$5::jsonb,0,true)`,
          [OWNER_ID, id, intentId, response, JSON.stringify({input_tokens: tokens, output_tokens: 0})])
      expect(await begin(turn.execution_id, token, 0)).toBeNull()
      await settle(turn.execution_id, intent, 'resp_canary_local', 40)
      await settle(turn.execution_id, intent, 'resp_canary_local', 40)
      expect(await budget()).toEqual({spend: 0.0001, requests: 1})
      const nextIntent = await begin(turn.execution_id, token, 0)
      expect(nextIntent).toEqual(expect.any(String))
      await settle(turn.execution_id, nextIntent, 'resp_canary_next', 43_960)
      expect(await budget()).toEqual({spend: 0.11, requests: 1})
      await admit(req, 3) // A retry with a larger allowance cannot expand the original 30-cent limit.
      expect(await begin(turn.execution_id, token, 0)).toBeNull()
      expect(await budget()).toEqual({spend: 0.11, requests: 1})
      const cancel = (request: string) => sql<{cancelled: boolean}>(
        'select public.nyay_resume_cancel($1,$2,$3) as cancelled', [OWNER_ID, CHAT_ID, request])
      expect((await cancel(req)).cancelled).toBe(true)

      const secondReq = 'v3-canary-missing-receipt'
      const secondId = (await admit(secondReq, 1)).turn.execution_id
      const secondToken = await claim(secondId)
      const unknown = await begin(secondId, secondToken, 2)
      expect(unknown).toEqual(expect.any(String))
      expect((await cancel(secondReq)).cancelled).toBe(true)
      expect((await budget()).spend).toBeCloseTo(0.11 + callReserve(DEFAULT_RUNTIME) + 2 * v3WebSearchActionReserve(DEFAULT_RUNTIME), 9)
      await settle(secondId, unknown, 'resp_canary_late', 40)
      expect(await budget()).toEqual({spend: 0.1101, requests: 2})
    } finally {
      await db.close()
    }
  }, 15_000)

  it('reserves and reconciles canary embeddings under the same limits as paid model calls', async () => {
    const db = new PGlite()
    try {
      await prepareV3Database(db)
      const row = async <T>(statement: string, args: unknown[] = []) => (await db.query<T>(statement, args)).rows[0]
      expect(await row(`select relrowsecurity as rls,
        has_table_privilege('anon', oid, 'select') as anon_read,
        has_table_privilege('authenticated', oid, 'insert') as member_write,
        has_function_privilege('authenticated','public.nyay_v3_begin_embedding_call(uuid,uuid,uuid,integer)','execute') as member_begin,
        has_function_privilege('anon','public.nyay_v3_record_embedding_usage(uuid,uuid,uuid,integer)','execute') as anon_record,
        has_function_privilege('service_role','public.nyay_v3_begin_embedding_call(uuid,uuid,uuid,integer)','execute') as service_begin
        from pg_class where oid='public.nyay_runtime_embedding_calls'::regclass`)).toEqual({
        rls: true, anon_read: false, member_write: false, member_begin: false, anon_record: false, service_begin: true,
      })
      await db.query('insert into public.nyay_cases(id,owner_id) values ($1,$2)', [CASE_ID, OWNER_ID])
      await db.query('insert into public.nyay_conversations(id,owner_id,case_id) values ($1,$2,$3)', [CHAT_ID, OWNER_ID, CASE_ID])
      const otherOwner = '00000000-0000-4000-8000-000000000002'
      await db.query('insert into auth.users values ($1)', [otherOwner])
      await db.query(`insert into public.nyay_usage_budgets(owner_id,window_date,max_daily_spend_usd,estimated_spend_usd)
        values ($1,current_date,0.0001,0.00009),($2,current_date,5,0)`, [OWNER_ID, otherOwner])
      const admit = async (req: string, limit: number) => {
        const {id} = await row<{id: string}>(`select public.nyay_resume_admit($1,$2,$3,$4::jsonb,0,$5::jsonb)->>'execution_id' as id`,
          [OWNER_ID, CHAT_ID, req, JSON.stringify({content: 'Synthetic embedding fixture', language: 'en', attachment_ids: []}),
            JSON.stringify({...DEFAULT_RUNTIME, v3NativeWebBudget: true, v3PerCallBudget: true, v3MaxTurnUsd: limit})])
        const {lease} = await row<{lease: string}>(`select public.nyay_v3_claim_turn($1,$2,120)->>'lease_token' as lease`, [OWNER_ID, id])
        expect(lease).toEqual(expect.any(String))
        return {id, lease}
      }
      const beginEmbedding = async (run: {id: string; lease: string}, tokens: number, owner = OWNER_ID) =>
        (await row<{intent: string | null}>('select public.nyay_v3_begin_embedding_call($1,$2,$3,$4) as intent',
          [owner, run.id, run.lease, tokens])).intent
      const beginModel = async (run: {id: string; lease: string}) =>
        (await row<{intent: string | null}>("select public.nyay_v3_begin_call($1,$2,$3,'primary',0) as intent",
          [OWNER_ID, run.id, run.lease])).intent
      const record = (id: string, intent: string | null, tokens: number, owner = OWNER_ID) => db.query(
        'select public.nyay_v3_record_embedding_usage($1,$2,$3,$4)', [owner, id, intent, tokens])
      const spend = async () => (await row<{amount: number}>(`select estimated_spend_usd::float as amount
        from public.nyay_usage_budgets where owner_id=$1 and window_date=current_date`, [OWNER_ID])).amount
      const cancel = (req: string) => db.query('select public.nyay_resume_cancel($1,$2,$3)', [OWNER_ID, CHAT_ID, req])
      const req = 'canary-embedding'
      const run = await admit(req, 0.23)
      expect(await beginEmbedding(run, 1000)).toBeNull() // Owner has only $0.00001 available.
      await db.query('update public.nyay_usage_budgets set max_daily_spend_usd=5,estimated_spend_usd=0 where owner_id=$1', [OWNER_ID])
      await db.query('update public.nyay_usage_budgets set estimated_spend_usd=99.99999 where owner_id=$1', [otherOwner])
      expect(await beginEmbedding(run, 1000)).toBeNull() // Project limit ($100/day) blocks the embedding.
      await db.query('update public.nyay_usage_budgets set estimated_spend_usd=0 where owner_id=$1', [otherOwner])
      expect(await beginEmbedding(run, 4817)).toBeNull()
      expect(await beginEmbedding(run, 0)).toBeNull()
      expect(await beginEmbedding(run, 1000, otherOwner)).toBeNull()
      expect(await beginEmbedding({...run, lease: LEASE_ID}, 1000)).toBeNull()
      await db.query("update public.nyay_turn_work set lease_until=clock_timestamp()-interval '1 second' where execution_id=$1", [run.id])
      expect(await beginEmbedding(run, 1000)).toBeNull()
      await db.query("update public.nyay_turn_work set lease_until=clock_timestamp()+interval '2 minutes' where execution_id=$1", [run.id])
      expect(await spend()).toBe(0)
      const intent = await beginEmbedding(run, 1000)
      expect(intent).toEqual(expect.any(String))
      expect(await spend()).toBe(0.00002)
      expect(await beginEmbedding(run, 1000)).toBeNull()
      expect(await beginModel(run)).toBeNull()
      await expect(record(run.id, intent, 200, otherOwner)).rejects.toThrow()
      await expect(record(run.id, intent, 1001)).rejects.toThrow()
      expect(await spend()).toBe(0.00002)
      await record(run.id, intent, 200)
      await record(run.id, intent, 200)
      expect(await spend()).toBe(0.000004)
      await expect(record(run.id, intent, 201)).rejects.toThrow()
      expect(await spend()).toBe(0.000004)
      const modelIntent = await beginModel(run)
      expect(modelIntent).toEqual(expect.any(String))
      expect(await spend()).toBeCloseTo(callReserve(DEFAULT_RUNTIME) + 0.000004, 9)
      expect(await beginEmbedding(run, 1000)).toBeNull()
      await db.query(`select public.nyay_v3_record_model_response($1,$2,$3,'resp_after_embedding','completed',$4::jsonb,0,true)`,
        [OWNER_ID, run.id, modelIntent, JSON.stringify({input_tokens: 40, output_tokens: 0})])
      await cancel(req)
      expect(await spend()).toBe(0.000104)

      const limitedReq = 'canary-embedding-late'
      const limited = await admit(limitedReq, 0.00001)
      expect(await beginEmbedding(limited, 501)).toBeNull()
      const late = await beginEmbedding(limited, 500)
      expect(late).toEqual(expect.any(String))
      await cancel(limitedReq)
      expect(await spend()).toBe(0.000114)
      const embeddingCalls = async () => (await row<{calls: Record<string,unknown>[]}>(
        "select public.nyay_run_observability($1,$2,$3)->'embedding_calls' as calls", [OWNER_ID, CHAT_ID, limitedReq])).calls
      expect(await embeddingCalls()).toEqual([expect.objectContaining({usage_confirmed: false, input_tokens: null, actual_usd: null})])
      await record(limited.id, late, 100)
      expect(await spend()).toBe(0.000106)
      expect(await embeddingCalls()).toEqual([expect.objectContaining({usage_confirmed: true, input_tokens: 100, actual_usd: 0.000002})])
    } finally {
      await db.close()
    }
  }, 15_000)

  it('verifies SQL migration: bento_snapshot check constraint, lease-fenced v3 claim/append/finalize, and 7-day terminal event pruning', async () => {
    const db = new PGlite()
    try {
      await prepareV3Database(db)

      const sql = async <T = Record<string, unknown>>(q: string, args: unknown[] = []) =>
        (await db.query<T>(q, args)).rows

      const [{ id: caseId }] = await sql<{ id: string }>(
        'insert into public.nyay_cases(owner_id) values ($1) returning id',
        [OWNER_ID],
      )
      const [{ id: chatId }] = await sql<{ id: string }>(
        'insert into public.nyay_conversations(owner_id, case_id) values ($1, $2) returning id',
        [OWNER_ID, caseId],
      )

      // Admit turn via nyay_resume_admit
      const [{ admitted }] = await sql<{ admitted: { execution_id: string; status: string; v3_web_reserved: boolean } }>(
        'select public.nyay_resume_admit($1, $2, $3, $4::jsonb, $5, $6::jsonb) as admitted',
        [
          OWNER_ID,
          chatId,
          'v3-sql-req-1',
          JSON.stringify({ content: 'Cheque bounce timeline', language: 'en', attachment_ids: [] }),
          v3RunReserve(DEFAULT_RUNTIME),
          JSON.stringify({...DEFAULT_RUNTIME,v3NativeWebBudget:true}),
        ],
      )
      expect(admitted.status).toBe('queued')
      expect(admitted.v3_web_reserved).toBe(true)
      expect(await sql('select public.nyay_resume_claim() as work')).toEqual([{work:null}])
      expect(await sql('select public.nyay_resume_next_delay() as delay')).toEqual([{delay:null}])
      expect(await sql('select reserved_usd::float from public.nyay_runtime_runs where execution_id=$1',
        [admitted.execution_id])).toEqual([{reserved_usd:v3RunReserve(DEFAULT_RUNTIME)}])

      // Claim specific turn via nyay_v3_claim_turn
      const [{ claimed }] = await sql<{
        claimed: { action: string; execution_id: string; lease_token: string; case_id: string }
      }>('select public.nyay_v3_claim_turn($1, $2, 120) as claimed', [OWNER_ID, admitted.execution_id])
      expect(claimed.action).toBe('execute')
      expect(claimed.case_id).toBe(caseId)

      // Append coalesced 'bento_snapshot' at sparse wire seq=7 (verifies expanded kind check constraint!)
      const [{ saved_seq }] = await sql<{ saved_seq: number }>(
        "select public.nyay_v3_append_event($1, $2, $3, 7, 'bento_snapshot', $4::jsonb) as saved_seq",
        [
          admitted.execution_id,
          OWNER_ID,
          claimed.lease_token,
          JSON.stringify({ bento: { layout: 'simple_reply', summary: 'Streaming snapshot' } }),
        ],
      )
      expect(saved_seq).toBe(7)

      // Both owner scope and reservation bounds are enforced before submission.
      const modelIntent = async (limit:number, owner=OWNER_ID) =>
        (await sql<{intent:string|null}>(
          "select public.nyay_v3_begin_call($1,$2,$3,'primary',$4) as intent",
          [owner,admitted.execution_id,claimed.lease_token,limit],
        ))[0].intent
      expect(await modelIntent(3)).toBeNull()
      expect(await modelIntent(1,CASE_ID)).toBeNull()
      const known = await modelIntent(2)
      const partial = await modelIntent(2)
      const missing = await modelIntent(2)
      expect(known && partial && missing).toBeTruthy()
      expect(await modelIntent(1)).toBeNull()

      const usage = JSON.stringify({input_tokens:120,output_tokens:50})
      const record = async (intent:string|null,responseId:string,status:string,tokenUsage:string|null,observed:number,complete:boolean) =>
        sql('select public.nyay_v3_record_model_response($1,$2,$3,$4,$5,$6::jsonb,$7,$8)',
          [OWNER_ID,admitted.execution_id,intent,responseId,status,tokenUsage,observed,complete])
      await record(known,'resp_v3_sql','completed',usage,1,true)
      await record(known,'resp_v3_sql','completed',usage,1,true)
      await record(partial,'resp_v3_partial','incomplete',null,1,false)
      // Atomic publication reuses the audited commit and settles the reservation.
      const [{published}] = await sql<{published:{assistant_message:{content:string}}}>(
        `select public.nyay_v3_publish($1,$2,$3,0,null,null,'[]'::jsonb,
          'Final answer','{"bento":{"layout":"simple_reply","summary":"Final answer"}}'::jsonb,
          '[]'::jsonb,'{"ai_configured":true}'::jsonb) as published`,
        [OWNER_ID, admitted.execution_id, claimed.lease_token],
      )
      expect(published.assistant_message.content).toBe('Final answer')
      expect(await sql(
        'select terminal,accounted_usd::float as accounted from public.nyay_runtime_runs where execution_id=$1',
        [admitted.execution_id],
      )).toEqual([{terminal:true,accounted:0.0008+0.01+4*v3WebSearchActionReserve(DEFAULT_RUNTIME)+2*callReserve(DEFAULT_RUNTIME)}])
      const [metrics] = await sql<{stats:{calls:Array<Record<string,unknown>>}}>(
        'select public.nyay_run_observability($1,$2,$3) as stats',[OWNER_ID,chatId,'v3-sql-req-1'])
      expect(metrics.stats.calls).toHaveLength(3)
      expect(metrics.stats.calls).toEqual(expect.arrayContaining([
        expect.objectContaining({web_search_limit:2,web_searches_observed:1,web_search_receipt_complete:true,web_search_charge_usd:0.01}),
        expect.objectContaining({web_search_limit:2,web_searches_observed:1,web_search_receipt_complete:false,web_search_charge_usd:0.02}),
        expect.objectContaining({web_search_limit:2,web_searches_observed:0,web_search_receipt_complete:false,web_search_charge_usd:0.02}),
      ]))

      // Age completed turn events to 9 days old -> nyay_prune_old_turn_events() must prune them
      await sql(
        "update public.nyay_turn_events set created_at = clock_timestamp() - interval '9 days' where execution_id = $1",
        [admitted.execution_id],
      )
      const [{ pruned }] = await sql<{ pruned: number }>(
        "select public.nyay_prune_old_turn_events('7 days'::interval) as pruned",
      )
      expect(pruned).toBe(3)

      // Verify privilege isolation: anon & authenticated cannot execute nyay_prune_old_turn_events, service_role can
      const [grants] = await sql<{ anon_exec: boolean; auth_exec: boolean; srv_exec: boolean }>(
        `select
          has_function_privilege('anon', 'public.nyay_prune_old_turn_events(interval)', 'execute') as anon_exec,
          has_function_privilege('authenticated', 'public.nyay_prune_old_turn_events(interval)', 'execute') as auth_exec,
          has_function_privilege('service_role', 'public.nyay_prune_old_turn_events(interval)', 'execute') as srv_exec`,
      )
      expect(grants).toEqual({ anon_exec: false, auth_exec: false, srv_exec: true })
      const [{legacy}] = await sql<{legacy:{execution_id:string;v3_web_reserved?:boolean}}>(
        'select public.nyay_resume_admit($1,$2,$3,$4::jsonb,$5,$6::jsonb) as legacy',
        [OWNER_ID,chatId,'legacy-after-v3',JSON.stringify({content:'Legacy flow',language:'en',attachment_ids:[]}),
          runReserve(DEFAULT_RUNTIME),JSON.stringify(DEFAULT_RUNTIME)])
      expect(legacy.v3_web_reserved).toBeUndefined()
      expect(await sql('select reserved_usd::float,web_search_limit from public.nyay_runtime_runs where execution_id=$1',
        [legacy.execution_id])).toEqual([{reserved_usd:runReserve(DEFAULT_RUNTIME),web_search_limit:0}])
      expect(await sql<{work:{stage:string}}>('select public.nyay_resume_claim() as work')).toMatchObject([
        {work:{stage:'prepare',execution_id:legacy.execution_id}},
      ])
      await sql("update public.nyay_turn_executions set status='completed' where id=$1",[legacy.execution_id])
      await sql('delete from public.nyay_turn_work where execution_id=$1',[legacy.execution_id])
      await sql('select public.nyay_settle_run($1,true)',[legacy.execution_id])
      await sql("update public.nyay_turn_events set created_at=clock_timestamp()-interval '9 days' where execution_id=$1",
        [legacy.execution_id])
      expect(await sql("select public.nyay_prune_old_turn_events('7 days') as pruned")).toEqual([{pruned:0}])
      expect(await sql("select kind from public.nyay_turn_events where execution_id=$1",[legacy.execution_id])).toEqual([
        {kind:'progress'},
      ])

      const admitDoomed = async () => (await sql<{doomed:{execution_id:string;error?:string}}>(
        'select public.nyay_resume_admit($1,$2,$3,$4::jsonb,$5,$6::jsonb) as doomed',
        [OWNER_ID,chatId,'v3-expired',JSON.stringify({content:'Interrupted v3 turn',language:'en',attachment_ids:[]}),
          v3RunReserve(DEFAULT_RUNTIME),JSON.stringify({...DEFAULT_RUNTIME,v3NativeWebBudget:true})]))[0].doomed
      // The conservatively retained unknown charges consume the daily cap.
      // Reconcile late receipts and verify only then can another v3 turn start.
      expect(await admitDoomed()).toMatchObject({error:'budget'})
      await record(partial,'resp_v3_partial','completed',usage,1,true)
      await record(missing,'resp_v3_late','completed',usage,0,true)
      const doomed = await admitDoomed()
      expect(doomed.execution_id).toBeTruthy()

      const [{expiredClaim}] = await sql<{expiredClaim?:{lease_token:string}}>(
        'select public.nyay_v3_claim_turn($1,$2,120) as "expiredClaim"',[OWNER_ID,doomed.execution_id])
      expect(expiredClaim?.lease_token).toBeTruthy()
      expect(await sql<{intent:string}>("select public.nyay_v3_begin_call($1,$2,$3,'primary',2) as intent",
        [OWNER_ID,doomed.execution_id,expiredClaim?.lease_token])).toMatchObject([{intent:expect.any(String)}])
      await sql("update public.nyay_turn_work set due_at=clock_timestamp()-interval '1s',lease_until=clock_timestamp()-interval '1s' where execution_id=$1",
        [doomed.execution_id])
      await sql("update public.nyay_turn_executions set lease_expires_at=clock_timestamp()-interval '1s' where id=$1",
        [doomed.execution_id])
      expect(await sql('select public.nyay_resume_claim() as work')).toEqual([{work:null}])
      expect(await sql('select public.nyay_v3_expire_turns() as expired')).toEqual([{expired:1}])
      expect(await sql("select status,error_detail->>'code' as code from public.nyay_turn_executions where id=$1",
        [doomed.execution_id])).toEqual([{status:'failed',code:'direct_stream_expired'}])
      const [expiredRun] = await sql<{terminal:boolean;accounted:number}>(
        'select terminal,accounted_usd::float as accounted from public.nyay_runtime_runs where execution_id=$1',
        [doomed.execution_id])
      expect(expiredRun.terminal).toBe(true)
      expect(expiredRun.accounted).toBeCloseTo(callReserve(DEFAULT_RUNTIME)+2*v3WebSearchActionReserve(DEFAULT_RUNTIME),9)

    } finally {
      await db.close()
    }
  }, 15_000)
})
