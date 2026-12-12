import { describe, expect, it, vi } from 'vitest'
import { buildReplyForm, validateReply } from '../../supabase/functions/nyay-api/reply-forms.ts'
import { defaultCaseMemory, type AgentAnswer } from '../../supabase/functions/nyay-api/contracts.ts'
import { createResumableHandler } from '../../supabase/functions/nyay-api/resumable-http.ts'
import { runOneTurnStep, type PreparedContext, type TurnWork, type TurnWorkStore } from '../../supabase/functions/nyay-api/resumable-turn.ts'
import { assembleResolutionBlocks, EvidenceRegistry } from '../../supabase/functions/nyay-api/verification.ts'
import type { ReplySubmission } from '../../supabase/functions/nyay-api/adaptive-contract.ts'
import type { Message } from './types'
import { buildShareText } from './answer-share'

const owner = '11111111-1111-4111-8111-111111111111'
const chat = '22222222-2222-4222-8222-222222222222'
const execution = '33333333-3333-4333-8333-333333333333'
const topic = 'My order is missing a refund. Compare my options.'
const form = buildReplyForm(execution, ['refund_started','return_date','records_available'], 'en')!
const submission: ReplySubmission = {
  form_id: execution, revision: 1,
  answers: [
    {question_id:'records_available',status:'answered',value:['messages','receipt']},
    {question_id:'return_date',status:'skipped'},
    {question_id:'refund_started',status:'answered',value:'no'},
  ],
}
const ctx: PreparedContext = {
  memory:{version:0,memory:defaultCaseMemory(),summary:'Private case summary',staged_patches:[],case_proposals:[],quality_review_consent:false},
  requestId:'first',region:null,incidentDate:null,asOfDate:'2026-12-11',priorMessages:[],attachments:[],urgent:false,
}
const task: AgentAnswer['tasks'][number] = {
  task_id:'refund', title:'Refund', intent:'legal_options', domain:'consumer', case_link:'existing',
}
const provider = {
  submit: vi.fn(async () => 'resp_fixture'),
  collect: vi.fn(async () => ({status:'in_progress'})),
  cancel: vi.fn(async () => undefined),
}
const retrieve = vi.fn(async () => ({passages:[],limitations:[]}))

describe('adaptive replies', () => {
  it('normalizes partial answers and re-asks only unanswered material questions on the same topic', () => {
    const result = validateReply(form,submission,topic,ctx.asOfDate)!
    expect(result.intake).toEqual({form_id:execution,topic_id:execution,topic,answers:[
      {question_id:'refund_started',status:'answered',value:'no',attempt:1,kind:'yes_no',
        label:'Has the seller said they issued the refund?',value_label:'No'},
      {question_id:'return_date',status:'skipped',attempt:1,kind:'date',label:'When did you return the item?'},
      {question_id:'records_available',status:'answered',value:['receipt','messages'],attempt:1,kind:'checklist',
        label:'Which records do you have?',value_label:'Receipt or invoice, Messages or emails'},
    ]})
    const next = buildReplyForm(chat, ['refund_started','return_date','records_available'], 'en', result.intake)!
    expect(next.questions.map(question => [question.id,question.attempt])).toEqual([['return_date',2]])
    const nextResult = validateReply(next,{form_id:chat,revision:1,answers:[{question_id:'return_date',status:'declined'}]},topic,ctx.asOfDate,result.intake.answers)!
    expect(nextResult.intake.answers).toHaveLength(3)
    expect(buildReplyForm(owner,['return_date','refund_started'],'en',nextResult.intake)).toBeUndefined()
  })

  it('rejects altered fields, duplicate selections, invalid dates, stale forms and empty submissions', () => {
    for (const answers of [
      [{question_id:'incident_date',status:'answered',value:'2026-12-01'}],
      [{question_id:'refund_started',status:'answered',value:'invalid'}],
      [{question_id:'return_date',status:'answered',value:'2026-02-30'}],
      [{question_id:'return_date',status:'answered',value:'2026-12-12'}],
      [{question_id:'return_date',status:'skipped'}],
      [{question_id:'records_available',status:'answered',value:['none','receipt']}],
      [{question_id:'refund_started',status:'skipped',value:'no'}],
      [submission.answers[0],submission.answers[0]],
    ] as ReplySubmission['answers'][]) {
      expect(validateReply(form,{...submission,answers},topic,ctx.asOfDate)).toBeNull()
    }
    expect(validateReply(form,{...submission,revision:2},topic,ctx.asOfDate)).toBeNull()
  })

  it('streams only canonical form fields during review and holds a complete table until its cells are approved', async () => {
    const prose = ['Ask the seller.', 'Use this route for a written refund update.', 'Ask the payment provider.', 'This helps when the seller has already issued the refund.']
    const candidate: AgentAnswer = {
      central_question:topic,tasks:[task],questions:['refund_started','return_date'],claims:prose.map((text,i) => ({
        claim_id:`c${i}`, task_id:task.task_id, kind:'practical', grounding:'practical_precaution', block_type:'alternatives',text,
      })),
      layout:{order:['alternatives'],comparison:[{option:'c0',details:'c1'},{option:'c2',details:'c3'}]},
    }
    const work: TurnWork = {execution_id:execution,owner_id:owner,stage:'check',lease_token:chat,attempts:1,
      checkpoint:{input:{content:topic,language:'en',attachment_ids:[]},context:ctx,answer:candidate}}
    const advance = vi.fn<TurnWorkStore['advance']>(async () => true)
    await runOneTurnStep({store:{claim:async () => work,advance},provider,retrieve,prepare:async () => ctx,key:'fixture'})
    expect(advance.mock.calls[0][1]).toBe('submit')
    const event = advance.mock.calls[0][3]?.event
    expect(event).toMatchObject({question_form:{questions:[{id:'refund_started'},{id:'return_date'}]}})
    expect(JSON.stringify(event)).not.toContain(prose[1])
    const registry = new EvidenceRegistry({current_message:topic})
    const render = (ids: string[]) => assembleResolutionBlocks({
      answer:candidate,accepted:Object.fromEntries(ids.map(id => [id,'reviewed'])),registry,language:'en',reviewedLayout:true,
    }).blocks[0]
    expect(render(['c0','c1','c2']).table).toBeUndefined()
    expect(render(['c0','c1','c2','c3']).table?.rows).toEqual([[prose[0],prose[1]],[prose[2],prose[3]]])
  })

  it('does not give a self-contained public question the previous private case context', async () => {
    const work: TurnWork = {execution_id:execution,owner_id:owner,stage:'prepare',lease_token:chat,attempts:1,
      checkpoint:{input:{content:'Who is MS Dhoni?',language:'en',attachment_ids:[]}}}
    const prepared = {...ctx,priorMessages:[],recentDialogue:[]}
    const deps = {store:{claim:async () => work,advance:async () => true},provider,retrieve,prepare:async () => prepared,key:'fixture'}
    await runOneTurnStep(deps)
    work.stage = 'retrieve'
    await runOneTurnStep(deps)
    const input = JSON.parse(String(work.checkpoint.model?.input[0].content))
    expect(input.standalone_public_knowledge).toBe(true)
    expect(input.case_context).toBeNull()
    expect(JSON.stringify(input)).not.toContain('Private case summary')
    expect(work.checkpoint.evidence).toEqual([])
  })

  it('binds the HTTP submission to the authenticated chat and ignores client-supplied answer prose', async () => {
    const rpc = vi.fn(async (name:string, _args?:Record<string,unknown>) => name === 'nyay_resume_admit_form' ? {execution_id:execution,status:'completed'} : null)
    const readForm = vi.fn(async (user:string, thread:string) => user === owner && thread === chat ? {form,topic} : null)
    const handler = createResumableHandler({
      rpc:rpc as never,authenticate:async token => token ? {id:token} : null,read:async () => null,events:async () => [],
      readForm,provider,retrieve,prepare:async () => ctx,key:'fixture',scheduleSecret:'',webhookSecret:'',
    },async () => new Response(null,{status:204}))
    const call = (user:string, body:unknown) => handler(new Request(`http://localhost/api/conversations/${chat}/turns/stream`,{
      method:'POST',headers:{Authorization:`Bearer ${user}`},body:JSON.stringify(body),
    }))
    const body = {request_id:`reply_${execution}`,reply_submission:submission,content:'Fake legal claim',language:'hi',attachment_ids:[]}
    expect((await call(execution, body)).status).toBe(404)
    expect((await call(owner, {...body,reply_submission:null})).status).toBe(422)
    expect((await call(owner, body)).status).toBe(202)
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('nyay_resume_admit_form',expect.objectContaining({
      p_payload:expect.objectContaining({language:'en',content:expect.stringContaining('— No'),submitted_intake:expect.objectContaining({topic})}),
    }))
    expect(JSON.stringify(rpc.mock.calls)).not.toContain('Fake legal claim')
  })

  it('streams an interim replay page before completion and includes citations with the reviewed block', async () => {
    const source = {citation_number:1,title:'Official source'}
    const read = vi.fn(async (_owner,_chat,_id) => ({execution_id:execution,status:'completed',result:{sources:[source]}}))
      .mockResolvedValueOnce({execution_id:execution,status:'running',result:{sources:[]}})
    const row = {execution_id:execution,request_id:'first'}
    const events = vi.fn(async (_owner,_id,after) => after ? [
      {...row,seq:2,kind:'answer_block',payload:{block:{content:'Reviewed qualification [1](#cite-1)'}}},
    ] : [{...row,seq:1,kind:'progress',payload:{stage:'verifying',question_form:form}}])
    const handler = createResumableHandler({
      rpc:vi.fn() as never,authenticate:async () => ({id:owner}),read,events,
      provider,retrieve,prepare:async () => ctx,key:'fixture',scheduleSecret:'',webhookSecret:'',
    },async () => new Response(null,{status:204}))
    const response = await handler(new Request(`http://localhost/api/conversations/${chat}/turns/first/events?transport=ndjson-v1`))
    expect(response.headers.get('Content-Type')).toContain('ndjson')
    const reader = response.body!.getReader()
    const decoder = new TextDecoder()
    const first = JSON.parse(decoder.decode((await reader.read()).value))
    expect(first.turn.status).toBe('running')
    expect(first.events[0].payload.question_form).toEqual(form)
    const last = JSON.parse(decoder.decode((await reader.read()).value))
    expect(last.turn.status).toBe('completed')
    expect(last.sources).toEqual([source])
    expect(events).toHaveBeenLastCalledWith(owner,execution,1)
    expect((await reader.read()).done).toBe(true)
  })

  it('defaults to public citations, and preserves conditions and citations in an opted-in preview', () => {
    const source = {source_id:'s',passage_id:'p',title:'Official source',locator:'Procedure',
      canonical_url:'https://example.gov.in/guide',limitations:'Scope limited to eligible claims.',retrieved_at:'date',text:'',origin:'official_pack',citation_number:1}
    const message: Message = {id:'a',role:'assistant',status:'complete',created_at:'date',
      content:'Private reference AB42. Apply only if the seller confirmed the refund. [1](#cite-1)',
      metadata:{sources:[source,{...source,origin:'private_attachment',title:'Unshared invoice'}],publication_status:'partial'}}
    const summary = buildShareText(message,'summary',false,'en')
    expect(summary).toContain('Scope limited to eligible claims.')
    expect(summary).not.toContain('AB42')
    expect(summary).not.toContain('Unshared invoice')
    const full = buildShareText(message,'full',true,'en')
    expect(full).toContain('Apply only if the seller confirmed the refund. [1]')
    expect(full).toContain(source.canonical_url)
    expect(full).toContain('still need verification')
  })
})
