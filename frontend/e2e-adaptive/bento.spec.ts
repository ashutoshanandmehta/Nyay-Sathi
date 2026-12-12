import { createServer, type ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import { expect, test as base, type Locator, type Page } from '@playwright/test'
import type { BentoReply, DynamicReplyForm } from '../../supabase/functions/nyay-api/bento-contract'
import type { Message, ResolutionBlock, Source } from '../src/types'

const date = '2026-12-12T06:10:00.000Z'
const conversation = { id: '22222222-2222-4222-8222-222222222222', title: 'Bento design walkthrough', language: 'en', created_at: date, updated_at: date }
const source: Source = {
  source_id: 'fixture-source', passage_id: 'fixture-p1', title: 'Synthetic legal library',
  locator: 'Fixture paragraph 1', text: 'Fixture excerpt', canonical_url: 'https://example.gov.in/fixture',
  limitations: 'Fixture only. Check the applicable dates.', origin: 'official_pack', citation_number: 1, retrieved_at: date,
}
const questionForm: DynamicReplyForm = {
  id: '33333333-3333-4333-8333-333333333333',
  revision: 1, language: 'en', topic_id: 'refund_fixture', topic_summary: 'A returned online order',
  questions: [
    { id: 'seller_started', kind: 'single_choice', label: 'Did the seller say they started the refund?', why_it_matters: 'It helps find the right contact.', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] },
    { id: 'return_date', kind: 'date', label: 'When did you return it?', why_it_matters: 'The timeline matters.', options: [] },
    { id: 'records', kind: 'multi_choice', label: 'Which records do you have?', why_it_matters: 'Records help substantiate a request.', options: [{ id: 'receipt', label: 'Order receipt' }, { id: 'proof', label: 'Return delivery proof' }] },
  ],
}
const blank: BentoReply = {
  layout: 'simple_reply', status_badge: null, headline: null, summary: '', caveat: null,
  callout: null, steps_heading: null, steps: [], table: null, drawer: null, questions_heading: null,
  questions: [], follow_up_chips: [], cited_refs: [],
}
const simple = { ...blank, summary: 'A refund reference helps a payment provider trace a refund.' }
const comparison: BentoReply = {
  ...blank, layout: 'comparison', headline: 'One comparison, two different legal concepts',
  summary: 'Read the scope before choosing the relevant legal provision. [1]',
  caveat: 'Use the correct version for the relevant dates.',
  table: {
    title: 'IPC / BNS and Constitution Articles',
    headers: ['Aspect', 'IPC / BNS', 'Constitution Articles'],
    rows: [['Purpose', 'Criminal offences', 'Constitutional framework [1]'], ['Typical use', 'Identify an alleged offence', 'Consider a constitutional safeguard']],
  },
}
const refund: BentoReply = {
  ...blank, layout: 'bento_guidance', status_badge: 'partial_answer', headline: 'Ask for a written refund update.',
  summary: 'For synthetic order RS-412, start by asking the seller for a written status update. [1]',
  caveat: 'The available facts do not establish whether the refund is overdue.',
  callout: { icon: 'clock', title: 'Do this today', body: 'Save the last seller message as a dated record.' },
  steps_heading: 'Next steps', steps: [{ title: 'Message the seller', detail: 'Ask for the date and reference.' }, { title: 'Keep the record', detail: 'Save your return evidence.' }],
  table: { title: 'Who to contact', headers: ['Contact', 'When to use it'], rows: [['Seller', 'For a written update'], ['Payment provider', 'When you have a refund reference [1]']] },
  drawer: { label: 'More options and draft', content: 'Start with a written request.', draft: { title: 'Refund status request', body: 'Hello [seller], please confirm the refund status for synthetic order RS-412.' } },
  questions_heading: 'A few details to tailor your next step',
  questions: questionForm.questions.map(question => ({ ...question, why_it_matters: question.why_it_matters ?? '', options: question.options ?? [] })), cited_refs: ['fixture-p1'],
}
const chequeForm: DynamicReplyForm = {
  ...questionForm, id: '44444444-4444-4444-8444-444444444444', topic_id: 'cheque_fixture',
  questions: [
    { id: 'memo_date', kind: 'date', label: 'What date is printed on the return memo?', why_it_matters: 'It anchors the chronology.', options: [] },
    { id: 'notice_received', kind: 'yes_no', label: 'Do you have a copy of the notice?', why_it_matters: 'It helps identify what was communicated.', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }] },
    { id: 'memo_reason', kind: 'short_text', label: 'What reason does the memo list?', why_it_matters: 'It helps clarify the evidence.', options: [] },
  ],
}
const cheque: BentoReply = {
  ...refund, headline: 'Start with the cheque return memo.', summary: 'Gather a copy of the memo and compare its dates. [1]',
  callout: { icon: 'alert', title: 'Check the dates', body: 'The memo is the starting record.' },
  steps: [{ title: 'Gather the relevant records', detail: 'Keep the bank memo and any notice together.' }],
  table: { title: 'Records to review', headers: ['Record', 'Why'], rows: [['Return memo', 'It lists the date and reason.']] },
  drawer: null,
  questions: chequeForm.questions.map(question => ({ ...question, why_it_matters: question.why_it_matters ?? '', options: question.options ?? [] })),
}
const legacyBlock: ResolutionBlock = {
  block_id: 'old-block', block_type: 'direct_answer', title: 'Saved legacy answer',
  content: 'This reviewed answer was saved before the Bento upgrade.', items: [],
  grounding: 'practical_precaution', claim_ids: [], source_ids: [], revision: 1, publication_status: 'approved',
}
const messagesBefore: Message[] = [{
  id: 'fixture-legacy', role: 'assistant', content: legacyBlock.content, created_at: date, status: 'complete',
  metadata: { resolution_blocks: [legacyBlock] },
}]
const sample = {
  simple: 'What is a refund reference?',
  comparison: 'Compare IPC and Constitution Articles in a table.',
  refund: 'I returned my order and the seller has not issued the refund.',
  cheque: 'A client cheque bounced. What should I check?',
}
const cors = {
  'Access-Control-Allow-Origin': 'http://127.0.0.1:5191',
  'Access-Control-Allow-Credentials': 'true',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-nyay-key-unlock, content-type, x-client-info, x-region, x-csrf-token, last-event-id',
}

function deferred() {
  let release: () => void = () => {}
  const wait = new Promise<void>(resolve => { release = resolve })
  return { release, wait }
}

type TurnInput = {
  request_id: string
  content: string
  reply_submission?: { form_id: string; revision: number; answers: unknown[] }
}
type FixtureTurn = {
  request_id: string
  execution_id: string
  status: 'running' | 'completed'
  event_transport: 'ndjson-v1'
}

const test = base.extend<{
  mock: {
    calls: TurnInput[]
    cursors: number[]
    endDirect: () => void
    releaseReplay: () => void
    releaseFollowup: () => void
  }
}>({
  mock: async ({ context }, use) => {
    const messages = [...messagesBefore]
    const calls: TurnInput[] = []
    const cursors: number[] = []
    const direct = deferred()
    const replay = deferred()
    const followup = deferred()
    let active: FixtureTurn | null = null
    const userMessage = (input: TurnInput): Message => ({
      id: 'user-' + input.request_id, role: 'user', content: input.content, created_at: date, status: 'complete',
      metadata: input.reply_submission ? { reply_form_id: input.reply_submission.form_id } : {},
    })
    const finish = (turn: FixtureTurn, input: TurnInput, bento: BentoReply, form?: DynamicReplyForm) => {
      const sources = bento.caveat ? [source] : []
      const assistant: Message = {
        id: 'answer-' + turn.request_id, role: 'assistant', content: bento.summary, created_at: date, status: 'complete',
        metadata: { bento, sources, ...(form && { question_form: form }) },
      }
      if (!messages.some(message => message.id === assistant.id)) messages.push(assistant)
      turn.status = 'completed'
      return { sources, assistant_message: assistant, user_message: userMessage(input), ai_configured: true }
    }
    const openStream = (resp: ServerResponse) => {
      resp.writeHead(200, { ...cors, 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-cache' })
      resp.flushHeaders()
    }
    const frame = (resp: ServerResponse, turn: FixtureTurn, seq: number, kind: string, payload: object, sources?: Source[]) => {
      if (resp.destroyed || resp.writableEnded) return
      resp.write(JSON.stringify({
        turn, events: [{ seq, kind, payload, request_id: turn.request_id, execution_id: turn.execution_id }],
        ...(sources?.length ? { sources } : {}),
      }) + '\n')
    }
    const finishFrame = (resp: ServerResponse, turn: FixtureTurn, input: TurnInput, bento: BentoReply, form?: DynamicReplyForm) => {
      const saved = finish(turn, input, bento, form)
      frame(resp, turn, 3, 'result', saved, saved.sources)
      if (!resp.destroyed) resp.end()
    }
    const http = createServer(async (request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      if (request.method === 'OPTIONS') {
        response.writeHead(204, cors).end()
        return
      }
      if (request.method === 'POST' && url.pathname.endsWith('/turns/stream')) {
        try {
          let body = ''
          for await (const chunk of request) body += String(chunk)
          const input: TurnInput = JSON.parse(body)
          calls.push(input)
          messages.push(userMessage(input))
          const turn = active = {
            execution_id: randomUUID(), request_id: input.request_id, status: 'running', event_transport: 'ndjson-v1',
          }
          openStream(response)
          frame(response, turn, 1, 'progress', { stage: 'researching', status: 'running' })
          if (input.content === sample.simple) {
            frame(response, turn, 2, 'bento_delta', { bento: { layout: simple.layout, summary: 'A refund reference' } })
            await direct.wait
            finishFrame(response, turn, input, simple)
          } else if (input.content === sample.refund) {
            await direct.wait
            // EOF without a terminal receipt forces cursor replay. The real mock transport uses
            // a network stream so the UI can render or reconnect while the response is outstanding.
            if (!response.destroyed) response.end()
          } else if (input.reply_submission) {
            await followup.wait
            finishFrame(response, turn, input, { ...blank, summary: 'Your selected answers were saved in this chat.' })
          } else if (input.content === sample.cheque) {
            finishFrame(response, turn, input, cheque, chequeForm)
          } else {
            frame(response, turn, 2, 'bento_delta', { bento: { layout: comparison.layout, headline: comparison.headline } })
            finishFrame(response, turn, input, comparison)
          }
        } catch {
          if (!response.destroyed) response.destroy()
        }
        return
      }
      if (request.method === 'GET' && url.pathname.endsWith('/events') && active) {
        const turn = active
        const input = calls.find(call => call.request_id === turn.request_id)
        if (input?.content === sample.refund && url.pathname.split('/').at(-2) === turn.request_id) {
          const after = Number(url.searchParams.get('after_seq') || '0')
          cursors.push(after)
          openStream(response)
          if (after < 2) {
            frame(response, turn, 2, 'bento_snapshot', { bento: { layout: refund.layout }, detail: 'Checking the applicable next steps' })
          }
          await replay.wait
          finishFrame(response, turn, input, refund, questionForm)
          return
        }
      }
      response.writeHead(404, cors).end()
    })
    await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve))
    const address = http.address()
    if (!address || typeof address === 'string') throw new Error('Fixture server has no TCP port')
    await context.addInitScript(port => {
      localStorage.setItem('nyay_preferred_language', 'en')
      localStorage.setItem('nyay_language_chosen', 'true')
      localStorage.setItem('sb-adaptive-fixture-auth-token', JSON.stringify({
        access_token: 'fixture-access', refresh_token: 'fixture-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: '11111111-1111-4111-8111-111111111111', email: 'fixture@example.test', is_anonymous: false, user_metadata: {} },
      }))
      Object.defineProperty(navigator, 'clipboard', { value: {
        writeText: async (value: string) => { document.documentElement.dataset.copied = value },
      } })
      const actualFetch = window.fetch.bind(window)
      window.fetch = (input, options) => {
        const url = new URL(input instanceof Request ? input.url : String(input), window.location.href)
        if (url.origin === 'https://adaptive-fixture.supabase.co' && /\/turns\/(?:stream|[^/]+\/events)$/.test(url.pathname)) {
          return actualFetch('http://127.0.0.1:' + port + url.pathname + url.search, options)
        }
        return actualFetch(input, options)
      }
    }, address.port)

    await context.route('https://adaptive-fixture.supabase.co/**', async route => {
      const req = route.request()
      const path = new URL(req.url()).pathname.replace('/functions/v1/nyay-api', '')
      const json = (body: unknown, status = 200) => route.fulfill({ headers: cors, json: body, status })
      if (req.method() === 'OPTIONS') return route.fulfill({ headers: cors, status: 204 })
      if (path === '/api/bootstrap') return json({ ai_configured: true })
      if (path === '/api/conversations') return json([conversation])
      if (path.endsWith('/turns/active')) return json({ turn: active?.status === 'running' ? active : null })
      if (path === '/api/conversations/' + conversation.id) return json({
        conversation, messages, safety_messages: [], attachments: [], drafts: [], summary: '',
        case_memory: { version: 0, domain: 'unknown', facts: {}, contradictions: [], unknowns: [], actions_completed: [], evidence: [] },
      })
      return json({}, 404)
    })
    try {
      await use({ calls, cursors, endDirect: direct.release, releaseReplay: replay.release, releaseFollowup: followup.release })
    } finally {
      direct.release()
      replay.release()
      followup.release()
      http.closeAllConnections()
      await new Promise<void>((resolve, reject) => http.close(error => error ? reject(error) : resolve()))
    }
  },
})

async function openChat(page: Page) {
  await page.goto('/chat/' + conversation.id)
  const box = page.getByRole('textbox', { name: 'Message', exact: true })
  await expect(box).toBeEnabled()
  return box
}

async function center(target: Locator) {
  await target.evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
}

async function screenshot(page: Page, filename: string) {
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  )
  await page.screenshot({ path: test.info().outputPath(filename), animations: 'disabled' })
}

test('renders real incremental content for a simple reply without replay or empty cards', async ({ page, mock }) => {
  const box = await openChat(page)
  await box.fill(sample.simple)
  await box.press('Enter')
  await expect(page.getByText('A refund reference', { exact: true })).toBeVisible()
  await expect(page.getByText(simple.summary, { exact: true })).toHaveCount(0)
  expect(mock.calls).toHaveLength(1)
  expect(mock.cursors).toHaveLength(0)
  mock.endDirect()
  await expect(page.getByText(simple.summary, { exact: true })).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)
  await expect(page.locator('main fieldset')).toHaveCount(0)
  expect(mock.cursors).toHaveLength(0)
  await screenshot(page, 'simple.png')
})

test('renders a cited three-column comparison and an older saved answer in the same chat', async ({ page, mock }) => {
  const box = await openChat(page)
  await expect(page.getByText(legacyBlock.content)).toBeVisible()
  await box.fill(sample.comparison)
  await box.press('Enter')
  await expect(page.getByRole('heading', { name: comparison.headline! })).toBeVisible()
  const table = page.getByRole('table')
  await expect(table.getByRole('columnheader')).toHaveText(comparison.table!.headers)
  await expect(table.getByRole('row')).toHaveCount(3)
  await expect(table.getByRole('button', { name: 'Source 1: Synthetic legal library' })).toBeVisible()
  await expect(page.getByText(legacyBlock.content)).toBeVisible()
  expect(mock.calls).toHaveLength(1)
  expect(mock.cursors).toHaveLength(0)
  await screenshot(page, 'comparison.png')
})

test('resumes on EOF and reload, then shares and submits only selected refund answers', async ({ page, mock }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  const box = await openChat(page)
  await box.fill(sample.refund)
  await box.press('Enter')
  await expect.poll(() => mock.calls.length).toBe(1)
  await expect(page.getByRole('button', { name: /Send.*answers/i })).toHaveCount(0)
  mock.endDirect()
  await expect.poll(() => mock.cursors).toContain(1)
  await page.reload()
  await expect.poll(() => mock.cursors).toContain(0)
  expect(mock.calls).toHaveLength(1)
  mock.releaseReplay()
  await expect(page.getByRole('heading', { name: refund.headline! })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'A few details to tailor your next step' })).toBeVisible()
  await expect(page.getByText('Do this today')).toBeVisible()
  await expect(page.getByText(refund.caveat!)).toBeVisible()
  await expect(page.getByRole('columnheader', { name: 'Contact' })).toBeVisible()
  await expect(page.getByText('More options and draft', { exact: true })).toBeVisible()
  const [callout, contacts] = await Promise.all([
    page.getByText('Do this today', { exact: true }).boundingBox(),
    page.getByRole('columnheader', { name: 'Contact' }).boundingBox(),
  ])
  expect(callout).not.toBeNull()
  expect(contacts).not.toBeNull()
  if ((page.viewportSize()?.width ?? 0) > 768) {
    expect(contacts!.x).toBeGreaterThan(callout!.x + callout!.width)
  } else {
    expect(contacts!.y).toBeGreaterThan(callout!.y)
  }
  await screenshot(page, 'refund.png')
  await center(page.getByRole('heading', { name: 'A few details to tailor your next step' }))
  await screenshot(page, 'refund-form.png')
  await page.getByText('More options and draft', { exact: true }).click()
  await expect(page.getByText(refund.drawer!.draft!.body)).toBeVisible()
  await page.getByText('More options and draft', { exact: true }).click()
  await page.getByRole('button', { name: 'Share answer' }).last().click()
  const dialog = page.getByRole('dialog', { name: 'Share answer' })
  const preview = dialog.getByRole('textbox', { name: 'Share preview' })
  await expect(preview).not.toHaveValue(/RS-412/)
  await dialog.getByRole('button', { name: 'Full answer' }).click()
  await expect(dialog.getByRole('button', { name: 'Copy preview' })).toBeDisabled()
  await dialog.getByRole('checkbox', { name: /Include answer text/ }).check()
  const exact = await preview.inputValue()
  expect(exact).toContain('RS-412')
  await dialog.getByRole('button', { name: 'Copy preview' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-copied', exact)
  await dialog.getByRole('button', { name: 'Close' }).click()

  const no = page.getByRole('button', { name: 'No', exact: true })
  await no.click()
  await expect(no).toHaveAttribute('aria-pressed', 'true')
  const receipt = page.getByText('Order receipt', { exact: true })
  await center(receipt)
  await receipt.click()
  await expect(page.getByRole('checkbox', { name: 'Order receipt' })).toBeChecked()
  const skip = page.getByRole('button', { name: 'Skip · When did you return it?' })
  await center(skip)
  await skip.click()
  await expect(skip).toHaveAttribute('aria-pressed', 'true')
  const send = page.getByRole('button', { name: 'Send 2 answers' })
  await center(send)
  await send.click()
  await expect(page.getByRole('region', { name: 'Conversation' }).getByText(/Did the seller say they started the refund\?\s*[—–:-]\s*No/i)).toBeVisible()
  await expect.poll(() => mock.calls.length).toBe(2)
  expect(mock.calls[1]).toMatchObject({
    request_id: 'reply_' + questionForm.id,
    reply_submission: { form_id: questionForm.id, revision: 1, answers: [
      { question_id: 'seller_started', status: 'answered', value: 'no' },
      { question_id: 'return_date', status: 'skipped' },
      { question_id: 'records', status: 'answered', value: ['receipt'] },
    ] },
  })
  await expect(page.getByText('Your selected answers were saved in this chat.')).toHaveCount(0)
  mock.releaseFollowup()
  await expect(page.getByText('Your selected answers were saved in this chat.')).toBeVisible()
  expect(mock.calls.filter(call => call.reply_submission)).toHaveLength(1)
})

test('renders enquiry-specific cheque questions without the refund template', async ({ page, mock }) => {
  const box = await openChat(page)
  await box.fill(sample.cheque)
  await box.press('Enter')
  await expect(page.getByRole('heading', { name: cheque.headline! })).toBeVisible()
  await expect(page.getByText('What date is printed on the return memo?', { exact: true })).toBeVisible()
  await expect(page.getByText('What reason does the memo list?', { exact: true })).toBeVisible()
  await expect(page.getByText('Did the seller say they started the refund?', { exact: true })).toHaveCount(0)
  expect(mock.calls).toHaveLength(1)
  await screenshot(page, 'cheque.png')
})
