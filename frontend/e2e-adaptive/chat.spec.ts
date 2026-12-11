import { expect, test, type BrowserContext } from '@playwright/test'
import { buildReplyForm } from '../../supabase/functions/nyay-api/reply-forms'
import type { ReplySubmission } from '../../supabase/functions/nyay-api/adaptive-contract'
import type { Message, ResolutionBlock, Source } from '../src/types'

const stamp = '2026-12-11T04:00:00.000Z'
const conversation = {id:'22222222-2222-4222-8222-222222222222', title:'Refund dispute',language:'en',created_at:stamp,updated_at:stamp}
const form = buildReplyForm('33333333-3333-4333-8333-333333333333',['refund_started','records_available','return_date'],'en')!
const source: Source = {
  source_id:'s',passage_id:'p',title:'Official consumer guidance',locator:'Refunds',text:'Synthetic source excerpt.',
  canonical_url:'https://example.gov.in/refunds',limitations:'Check eligibility before proceeding.',origin:'official_pack',citation_number:1,retrieved_at:stamp,
}
const comparison: ResolutionBlock = {
  block_id:'comparison',block_type:'alternatives',title:'Compare options',content:'Compare two next steps.',items:[],
  grounding:'verified_legal_source',claim_ids:[],source_ids:['p'],revision:1,publication_status:'approved',
  table:{
    headers:['Option','What to consider'],
    rows:[
      ['Ask the seller', 'Start here if the refund was never issued. [1](#cite-1)'],
      ['Ask the payment provider','Use the refund reference if the seller issued it. [1](#cite-1)'],
    ],
  },
}
const shortAnswer = 'MS Dhoni is a former India cricket captain and wicketkeeper-batter.'
const privateAnswer = 'For your private order RS-412, here are two options.'

function gate() {
  let open = () => {}
  const wait = new Promise<void>(resolve => { open = resolve })
  return { wait, open }
}

async function fixture(context: BrowserContext) {
  const messages: Message[] = []
  const calls: Array<{request_id:string;content:string;reply_submission?: ReplySubmission}> = []
  const cursors: string[] = []
  const pendingReview = gate()
  const pendingDetail = gate()
  const sentRequests = new Set<string>()
  await context.addInitScript(() => {
    localStorage.setItem('nyay_preferred_language','en')
    localStorage.setItem('nyay_language_chosen','true')
    localStorage.setItem('sb-adaptive-fixture-auth-token',JSON.stringify({
      access_token:'fixture-access',refresh_token:'fixture-refresh',expires_at:Math.floor(Date.now()/1000)+3600,
      user:{id:'11111111-1111-4111-8111-111111111111',email:'tester@example.test',is_anonymous:false,user_metadata:{}},
    }))
    Object.defineProperty(navigator,'clipboard',{value:{
      writeText:async (value:string) => { document.documentElement.dataset.copied = value },
    }})
    Object.defineProperty(navigator,'canShare',{value:() => true})
    Object.defineProperty(navigator,'share',{value:async ({text}:ShareData) => { document.documentElement.dataset.shared = text }})
  })
  const headers = {
    'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers':'authorization, apikey, x-nyay-key-unlock, content-type, x-client-info',
  }
  await context.route('https://adaptive-fixture.supabase.co/**',async route => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname.replace('/functions/v1/nyay-api','')
    const json = (body: unknown, status = 200) => route.fulfill({headers,json:body,status})
    if (req.method() === 'OPTIONS') return route.fulfill({headers,status:204})
    if (path === '/api/bootstrap') return json({ai_configured:true})
    if (path === '/api/conversations') return json([conversation])
    if (path.endsWith('/turns/active')) return json({turn:null})
    if (path.endsWith('/turns/stream')) {
      const request = req.postDataJSON()
      calls.push(request)
      return json({status:'queued',event_transport:'ndjson-v1',execution_id:form.id},202)
    }
    if (path.endsWith('/events')) {
      const id = path.split('/').at(-2)!
      const call = calls.find(item => item.request_id === id)!
      const after = url.searchParams.get('after_seq') || '0'
      const first = call === calls[0]
      const event = (seq:number,kind:string,payload:unknown) => ({seq,kind,payload,request_id:id,execution_id:form.id})
      const turn = {execution_id:form.id,request_id:id,status:'running'}
      const stream = (page: object) => route.fulfill({
        headers:{...headers,'Content-Type':'application/x-ndjson'},body:JSON.stringify(page)+'\n',
      })
      cursors.push(after)
      if (first && after === '0') {
        return stream({turn,events:[event(1,'progress',{stage:'verifying',question_form:form})]})
      }
      if (first) await pendingReview.wait
      const content = first ? privateAnswer : call.reply_submission ? 'I received your answers. Keep the receipt.' : shortAnswer
      const direct: ResolutionBlock = {
        block_id:'direct',block_type:'direct_answer',title:'Direct answer',content,items:[content],
        grounding:'practical_precaution',claim_ids:[],source_ids:[],revision:1,publication_status:'approved',
      }
      const blocks = first ? [direct,comparison] : [direct]
      if (!sentRequests.has(id)) {
        sentRequests.add(id)
        messages.push(
          {id,role:'user',content:call.content,created_at:stamp,status:'complete',
            metadata:call.reply_submission ? {reply_form_id:call.reply_submission.form_id} : {}},
          {id:'answer-'+id,role:'assistant',content,created_at:stamp,status:'complete',metadata:{
            resolution_blocks:blocks,...(first ? {question_form:form,sources:[source]} : {}),
          }},
        )
      }
      return stream({
        turn:{...turn,status:'completed'},
        events:blocks.map((block,i) => event(i+2,'answer_block',{block})),
        ...(first ? {sources:[source]} : {}),
      })
    }
    if (path === '/api/conversations/'+conversation.id) {
      if (calls.length === 1 && sentRequests.size) await pendingDetail.wait
      return json({conversation,messages,safety_messages:[],attachments:[],drafts:[],summary:'',
        case_memory:{version:0,domain:'unknown',facts:{},contradictions:[],unknowns:[],actions_completed:[],evidence:[]}})
    }
    return json({},404)
  })
  return {calls,cursors,pendingReview,pendingDetail}
}

test('replays progress, keeps draft answers through a new topic, and shares the exact preview', async ({page, context}) => {
  const mock = await fixture(context)
  const box = page.getByRole('textbox',{name:'Message',exact:true})
  await page.goto('/chat/'+conversation.id)
  await expect(box).toBeEnabled()
  await box.fill('Compare the options for my refund.')
  await box.press('Enter')
  await expect(page.getByRole('form',{name:'A few details'})).toBeVisible()
  await expect(page.getByText('Reviewing the answer…')).toBeVisible()
  await expect(box).toBeEnabled()
  await expect(page.getByRole('table')).toHaveCount(0)
  await page.getByRole('radio',{name:'No',exact:true}).check()
  await page.getByRole('checkbox',{name:'Receipt or invoice'}).check()
  const skip = page.getByRole('button',{name:'Skip · When did you return the item?'})
  await skip.click()
  await expect(skip).toHaveAttribute('aria-pressed','true')
  const submit = page.getByRole('button',{name:'Send 2 answers'})
  await expect(submit).toBeDisabled()

  mock.pendingReview.open()
  const table = page.getByRole('table')
  await expect(table.getByRole('row')).toHaveCount(3)
  await expect(table.getByRole('button',{name:'Source 1: Official consumer guidance'}).first()).toBeVisible()
  await expect(submit).toBeDisabled()
  mock.pendingDetail.open()
  await expect(submit).toBeEnabled()
  expect(mock.cursors).toContain('1')

  await box.fill('Who is MS Dhoni?')
  await box.press('Enter')
  await expect(page.getByText(shortAnswer,{exact:true})).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(1)
  await expect(page.getByRole('radio',{name:'No',exact:true})).toBeChecked()
  await expect(page.getByRole('checkbox',{name:'Receipt or invoice'})).toBeChecked()
  await expect(skip).toHaveAttribute('aria-pressed','true')
  expect(mock.calls[1].reply_submission).toBeUndefined()

  const reply = page.locator('article').filter({hasText:'A few details'})
  await expect(reply.getByRole('button',{name:'Sources · 1'})).toBeVisible()
  await reply.getByRole('button',{name:'Share answer'}).click()
  const dialog = page.getByRole('dialog',{name:'Share answer'})
  const preview = dialog.getByRole('textbox',{name:'Share preview'})
  await expect(preview).toHaveValue(/Check eligibility/)
  await expect(preview).not.toHaveValue(/RS-412/)
  await dialog.getByRole('button',{name:'Full answer'}).click()
  await expect(dialog.getByRole('button',{name:'Copy preview'})).toBeDisabled()
  await dialog.getByRole('checkbox',{name:/Include answer text/}).check()
  const exact = await preview.inputValue()
  expect(exact).toContain('RS-412')
  expect(exact).toContain('Use the refund reference if the seller issued it. [1]')
  await dialog.getByRole('button',{name:'Copy preview'}).click()
  await expect(page.locator('html')).toHaveAttribute('data-copied',exact)
  await dialog.getByRole('button',{name:'Share preview'}).click()
  await expect(page.locator('html')).toHaveAttribute('data-shared',exact)
  await dialog.getByRole('button',{name:'Close'}).click()

  await submit.click()
  await expect(page.getByText('Answers sent',{exact:true})).toBeVisible()
  await expect(page.getByText('I received your answers. Keep the receipt.')).toBeVisible()
  expect(mock.calls[2]).toMatchObject({request_id:`reply_${form.id}`,reply_submission:{
    form_id:form.id,revision:1,answers:[
      {question_id:'refund_started',status:'answered',value:'no'},
      {question_id:'records_available',status:'answered',value:['receipt']},
      {question_id:'return_date',status:'skipped'},
    ],
  }})
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})
