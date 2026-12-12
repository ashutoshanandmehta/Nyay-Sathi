import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BentoReply as BentoReplyData, DynamicReplyForm } from '../../../supabase/functions/nyay-api/bento-contract'
import { buildShareText } from '../answer-share'
import { api } from '../api'
import type { AnyReplySubmission, Message, Source, StreamEvent } from '../types'
import MessageView from './MessageView'
import { formatReplySubmission, type ReplyDraft } from './ReplyQuestions'

const nchSource: Source = {
  source_id: 'nch-guide',
  passage_id: 'nch-p1',
  title: 'National Consumer Helpline Portal',
  locator: 'Grievance Registration',
  text: 'Consumers may register pre-litigation grievances on consumerhelpline.gov.in or 1915.',
  canonical_url: 'https://consumerhelpline.gov.in/public/',
  retrieved_at: '2026-12-11',
  limitations: 'Pre-litigation facilitation; binding orders require Consumer Commission filing.',
  origin: 'indian_official',
  source_type: 'indian_official',
  citation_number: 1,
}

const bnsSource: Source = {
  source_id: 'bns-2023',
  passage_id: 'bns-s1',
  title: 'Bharatiya Nyaya Sanhita, 2023',
  locator: 'Section 1 & Penal Provisions',
  text: 'Substantive criminal law replacing the Indian Penal Code, 1860 from 1 July 2024.',
  canonical_url: 'https://www.indiacode.nic.in/bns2023',
  retrieved_at: '2026-12-11',
  limitations: 'Verify offence date for pre-1 July 2024 IPC applicability.',
  origin: 'official_pack',
  citation_number: 1,
}

const constitutionSource: Source = {
  source_id: 'coi-1950',
  passage_id: 'coi-art21',
  title: 'Constitution of India',
  locator: 'Part III — Articles 14, 19, 21, 32, 226',
  text: 'Supreme constitutional charter defining fundamental rights and writ jurisdiction.',
  canonical_url: 'https://legislative.gov.in/constitution-of-india/',
  retrieved_at: '2026-12-11',
  limitations: 'General constitutional reference.',
  origin: 'official_pack',
  citation_number: 2,
}

const niActSource: Source = {
  source_id: 'ni-act-138',
  passage_id: 'ni-s138',
  title: 'Negotiable Instruments Act, 1881',
  locator: 'Section 138(b) & (c)',
  text: 'Demand notice must be issued within 30 days of receipt of bank dishonour information.',
  canonical_url: 'https://www.indiacode.nic.in/ni-act-1881',
  retrieved_at: '2026-12-11',
  limitations: 'Strict statutory limitation deadlines apply.',
  origin: 'official_pack',
  citation_number: 1,
}

beforeEach(() => {
  if (typeof HTMLDialogElement !== 'undefined') {
    HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
      this.setAttribute('open', '')
    })
    HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
      this.removeAttribute('open')
    })
  }
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('BentoReply layouts & citation normalization', () => {
  it('renders a simple reply with a read-only preview and activates a grounded citation after completion', () => {
    const onSources = vi.fn()
    const onChipClick = vi.fn()
    const bento: Partial<BentoReplyData> = {
      layout: 'simple_reply',
      status_badge: null,
      headline: null,
      summary: 'A Zero FIR lets you report a cognizable offence at any police station regardless of jurisdiction [1]. [Unsupported link](https://unverified.example/source)',
      caveat: 'Confirm which local office can help.',
      callout: null,
      steps_heading: null,
      steps: [],
      table: null,
      drawer: null,
      questions_heading: null,
      questions: [],
      follow_up_chips: ['How to file Zero FIR'],
      cited_refs: ['https://www.indiacode.nic.in/bns2023'],
    }
    const streamingMsg: Message = {
      id: 'm-simple',
      role: 'assistant',
      content: '',
      created_at: '2026-12-11T10:00:00Z',
      status: 'streaming',
      metadata: { bento, sources: [bnsSource] },
    }
    const { container, rerender } = render(
      <MessageView message={streamingMsg} onSources={onSources} onChipClick={onChipClick} />,
    )

    expect(container.querySelector('[data-bento-layout="simple_reply"]')).not.toBeNull()
    expect(container.querySelector('.bento-hero')).toBeNull()
    expect(container.querySelector('.bento-header-bar')).toBeNull()
    expect(container.querySelector('.streaming-cursor')).not.toBeNull()

    expect(screen.queryByRole('button', { name: 'Source 1: Bharatiya Nyaya Sanhita, 2023' })).not.toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('Confirm which local office can help.')
    expect(screen.queryByRole('button', { name: 'How to file Zero FIR' })).not.toBeInTheDocument()

    rerender(
      <MessageView
        message={{ ...streamingMsg, status: 'complete' }}
        onSources={onSources}
        onChipClick={onChipClick}
      />,
    )
    expect(container.querySelector('.streaming-cursor')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Source 1: Bharatiya Nyaya Sanhita, 2023' }))
    expect(onSources).toHaveBeenCalledWith([bnsSource], 1)
    expect(screen.queryByRole('link', { name: 'Unsupported link' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'How to file Zero FIR' }))
    expect(onChipClick).toHaveBeenCalledWith('How to file Zero FIR')
  })

  it('renders 3-column comparison layout (IPC/BNS vs Constitution Articles) with hero, caveat, cited cells, and chips', () => {
    const onSources = vi.fn()
    const onChipClick = vi.fn()
    const bento: BentoReplyData = {
      layout: 'comparison',
      status_badge: 'general_info',
      headline: 'IPC / BNS Sections vs Constitution Articles',
      summary: 'Criminal statutes punish offences [1], whereas Constitution Articles guarantee fundamental rights and structure the State [2](#cite-2).',
      caveat: 'Bharatiya Nyaya Sanhita (BNS), 2023 replaced the IPC for offences committed on or after 1 July 2024.',
      callout: null,
      steps_heading: null,
      steps: [],
      table: {
        title: 'IPC (1860) / BNS (2023) vs Constitution Articles',
        headers: ['Aspect', 'IPC (1860) / BNS (2023)', 'Constitution Articles'],
        rows: [
          ['Core role', 'Defines criminal offences and penalties [1]', 'Supreme law & fundamental rights [2]'],
          ['Subdivision unit', 'Numbered Sections (e.g., BNS Sec 318 / IPC Sec 420)', 'Numbered Articles (e.g., Article 21, Article 32)'],
          ['Remedy forum', 'Police FIR & Magistrate / Sessions Courts', 'High Court (Art 226) & Supreme Court (Art 32) [2]'],
        ],
      },
      drawer: null,
      questions_heading: null,
      questions: [],
      follow_up_chips: ['IPC to BNS mapping', 'Explain in Hindi'],
      cited_refs: [bnsSource.canonical_url, constitutionSource.canonical_url],
    }

    const msg: Message = {
      id: 'm-comp',
      role: 'assistant',
      content: '',
      created_at: '2026-12-11T10:01:00Z',
      status: 'complete',
      metadata: { bento, sources: [bnsSource, constitutionSource], public_share: true },
    }

    render(<MessageView message={msg} onSources={onSources} onChipClick={onChipClick} />)

    expect(screen.getByText('General info')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'IPC / BNS Sections vs Constitution Articles' })).toBeInTheDocument()
    expect(screen.getByRole('note')).toHaveTextContent('1 July 2024')

    const tableRegion = screen.getByRole('region', { name: 'IPC (1860) / BNS (2023) vs Constitution Articles' })
    const headers = within(tableRegion).getAllByRole('columnheader')
    expect(headers.map(h => h.textContent)).toEqual(['Aspect', 'IPC (1860) / BNS (2023)', 'Constitution Articles'])
    expect(within(tableRegion).getByText('Core role')).toBeInTheDocument()

    // Both bare [1] and [2](#cite-2) normalized into clickable citation buttons
    const source1Buttons = screen.getAllByRole('button', { name: 'Source 1: Bharatiya Nyaya Sanhita, 2023' })
    const source2Buttons = screen.getAllByRole('button', { name: 'Source 2: Constitution of India' })
    expect(source1Buttons.length).toBeGreaterThanOrEqual(2)
    expect(source2Buttons.length).toBeGreaterThanOrEqual(3)

    fireEvent.click(source2Buttons[1])
    expect(onSources).toHaveBeenCalledWith([bnsSource, constitutionSource], 2)

    fireEvent.click(screen.getByRole('button', { name: 'Explain in Hindi' }))
    expect(onChipClick).toHaveBeenCalledWith('Explain in Hindi')
  })

  it('renders full 2-column bento_guidance refund mockup with hero, callout, steps, table, draft drawer, and 3-card form', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })

    const refundBento: BentoReplyData = {
      layout: 'bento_guidance',
      status_badge: 'partial_answer',
      headline: 'Ask for a written refund update.',
      summary: "If the seller can't resolve it, the National Consumer Helpline can take a grievance before you file a case. [1]",
      caveat: "I can't tell whether your refund is overdue from the details so far.",
      callout: {
        icon: 'clock',
        title: 'Do this today',
        body: 'Save your latest support reply so you have a dated record.',
      },
      steps_heading: 'Next steps',
      steps: [
        {
          title: 'Message the seller or marketplace',
          detail: "Ask whether they've started the refund and when it should arrive.",
        },
        {
          title: 'Get a reference if they say it was sent',
          detail: 'Use the refund reference to ask your bank or payment provider to trace it.',
        },
      ],
      table: {
        title: 'Who to contact',
        headers: ['Contact', 'When to use it'],
        rows: [
          ['Seller or marketplace', 'You need a refund status, date, or reference.'],
          ['National Consumer Helpline', "Seller support hasn't resolved your grievance. [1]"],
        ],
      },
      drawer: {
        label: 'More options and draft',
        content: 'If 30 days pass without resolution, you can file on e-Daakhil / e-Jagriti.',
        draft: {
          title: 'Written refund follow-up',
          body: 'Order ID: [Order Number]\nPlease share the ARN / UTR refund reference for ₹4,299.',
        },
      },
      questions_heading: 'A few details to tailor your next step',
      questions: [
        {
          id: 'seller_started_refund',
          kind: 'yes_no',
          label: "Did the seller say they'd started the refund?",
          why_it_matters: 'Determines whether to trace UTR with your bank or escalate to grievance officer.',
          options: [],
        },
        {
          id: 'return_pickup_date',
          kind: 'date',
          label: 'When did you return it?',
          why_it_matters: 'Checks whether the marketplace refund window has elapsed.',
          options: [],
        },
        {
          id: 'available_records',
          kind: 'multi_choice',
          label: 'Which records do you have?',
          why_it_matters: 'Helps prepare your NCH grievance attachment list.',
          options: [
            { id: 'order_receipt', label: 'Order receipt' },
            { id: 'return_proof', label: 'Return delivery proof' },
            { id: 'support_reply', label: 'Latest support reply' },
          ],
        },
      ],
      follow_up_chips: ['Should remain hidden while form is active'],
      cited_refs: [nchSource.canonical_url],
    }

    const dynamicForm: DynamicReplyForm = {
      id: 'exec-refund-1',
      topic_id: 'exec-refund-1',
      revision: 1,
      language: 'en',
      questions: refundBento.questions,
    }

    const msg: Message = {
      id: 'm-refund',
      role: 'assistant',
      content: 'Ask for a written refund update.',
      created_at: '2026-12-11T10:05:00Z',
      status: 'complete',
      metadata: {
        bento: refundBento,
        question_form: dynamicForm,
        sources: [nchSource],
        publication_status: 'partial',
      },
    }

    function Harness({ onSubmit, streaming = false }: { onSubmit: (sub: AnyReplySubmission) => void; streaming?: boolean }) {
      const [draft, setDraft] = useState<ReplyDraft>({})
      return (
        <MessageView
          message={streaming ? { ...msg, status: 'streaming' } : msg}
          onSources={() => {}}
          replyDraft={draft}
          onReplyDraft={setDraft}
          onSubmitReply={onSubmit}
          onChipClick={() => {}}
        />
      )
    }

    const onSubmit = vi.fn()
    const { container, rerender } = render(<Harness onSubmit={onSubmit} streaming />)
    expect(screen.queryByText('More options and draft')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Share answer' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Send answers' })).not.toBeInTheDocument()
    expect(container.querySelectorAll('.reply-question-card')).toHaveLength(0)

    rerender(<Harness onSubmit={onSubmit} />)

    expect(screen.getByText('Partial answer')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Ask for a written refund update.' })).toBeInTheDocument()
    expect(screen.getByText('Do this today')).toBeInTheDocument()
    expect(screen.getByText('Message the seller or marketplace')).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Who to contact' })).toBeInTheDocument()
    expect(container.querySelector('.bento-columns.has-two-cols')).not.toBeNull()
    expect(container.querySelectorAll('.reply-question-card')).toHaveLength(3)
    // Follow-up chips suppressed when active form is shown
    expect(screen.queryByRole('button', { name: 'Should remain hidden while form is active' })).toBeNull()

    // Expand drawer and copy draft
    fireEvent.click(screen.getByText('More options and draft'))
    fireEvent.click(screen.getByRole('button', { name: /Copy draft/i }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining('[Order Number]')))

    // Interact with 3-card dynamic form: Yes on card 1, Skip on card 2, 2 checkboxes on card 3
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }))
    fireEvent.click(screen.getByRole('button', { name: 'Skip · When did you return it?' }))
    fireEvent.click(screen.getByLabelText('Order receipt'))
    fireEvent.click(screen.getByLabelText('Latest support reply'))

    const sendBtn = screen.getByRole('button', { name: 'Send 2 answers' })
    expect(sendBtn).toBeEnabled()
    fireEvent.click(sendBtn)

    expect(onSubmit).toHaveBeenCalledWith({
      form_id: 'exec-refund-1',
      revision: 1,
      answers: [
        { question_id: 'seller_started_refund', status: 'answered', value: 'yes' },
        { question_id: 'return_pickup_date', status: 'skipped' },
        { question_id: 'available_records', status: 'answered', value: ['order_receipt', 'support_reply'] },
      ],
    })
  })

  it('supports non-refund domain-specific dynamic 3-card forms (Section 138 Cheque Bounce) with partial skip & formatReplySubmission', () => {
    const chequeForm: DynamicReplyForm = {
      id: 'exec-cheque-138',
      topic_id: 'exec-cheque-138',
      revision: 1,
      language: 'en',
      questions: [
        {
          id: 'cheque_return_memo_date',
          kind: 'date',
          label: 'Date on the bank cheque return memo?',
          why_it_matters: 'Starts the mandatory 30-day Section 138 demand notice clock.',
          options: [],
        },
        {
          id: 'dishonour_reason',
          kind: 'single_choice',
          label: 'Reason stated on the return memo?',
          why_it_matters: 'Confirms Section 138 applicability.',
          options: [
            { id: 'insufficient_funds', label: 'Insufficient funds' },
            { id: 'payment_stopped', label: 'Payment stopped by drawer' },
            { id: 'signature_mismatch', label: 'Signature mismatch' },
          ],
        },
        {
          id: 'demand_notice_sent',
          kind: 'yes_no',
          label: 'Have you already sent a written demand notice?',
          why_it_matters: 'Determines whether to draft the 15-day notice or calculate complaint filing window.',
          options: [],
        },
      ],
    }

    const chequeBento: Partial<BentoReplyData> = {
      layout: 'bento_guidance',
      status_badge: 'urgent_guidance',
      headline: 'Send a Section 138 legal demand notice within 30 days of the bank return memo.',
      summary: 'Under Section 138 of the Negotiable Instruments Act, the drawer gets 15 days after receiving your notice to pay ₹2,00,000 [1].',
      callout: {
        icon: 'alert',
        title: 'Strict 30-day statutory deadline',
        body: 'Count 30 days from the date your bank handed or emailed you the dishonour return memo.',
      },
      steps_heading: 'Section 138 sequence',
      steps: [
        { title: 'Preserve the original cheque and bank return memo', detail: 'Keep original physical instruments safe for Magistrate filing.' },
        { title: 'Dispatch demand notice via Speed Post AD + email', detail: 'Give 15 clear days from receipt for payment.' },
      ],
      table: null,
      questions_heading: 'Cheque dishonour timeline details',
      questions: chequeForm.questions.map(question => ({ ...question, options: question.options ?? [] })),
    }

    const msg: Message = {
      id: 'm-cheque',
      role: 'assistant',
      content: '',
      created_at: '2026-12-11T10:10:00Z',
      status: 'complete',
      metadata: { bento: chequeBento, question_form: chequeForm, sources: [niActSource] },
    }

    function ChequeHarness({ onSubmit }: { onSubmit: (sub: AnyReplySubmission) => void }) {
      const [draft, setDraft] = useState<ReplyDraft>({})
      return (
        <MessageView
          message={msg}
          onSources={() => {}}
          replyDraft={draft}
          onReplyDraft={setDraft}
          onSubmitReply={onSubmit}
        />
      )
    }

    let submitted: AnyReplySubmission | null = null
    const { container } = render(<ChequeHarness onSubmit={sub => { submitted = sub }} />)

    // Because table is null, bento_guidance collapses cleanly to 1-col layout
    expect(container.querySelector('.bento-columns.has-one-col')).not.toBeNull()
    expect(screen.getByText('Urgent guidance')).toBeInTheDocument()
    expect(screen.getByText('Cheque dishonour timeline details')).toBeInTheDocument()

    // Fill date on card 1, select 'Insufficient funds' pill on card 2, click "I'm not sure" on card 3
    fireEvent.change(screen.getByLabelText('Date on the bank cheque return memo?'), {
      target: { value: '2026-12-04' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Insufficient funds' }))
    // Leave card 3 untouched (implicit skip) -> 2 answered!
    fireEvent.click(screen.getByRole('button', { name: 'Send 2 answers' }))

    expect(submitted).not.toBeNull()
    const formatted = formatReplySubmission(chequeForm, submitted!)
    expect(formatted).toBe([
      'Date on the bank cheque return memo? — 2026-12-04',
      'Reason stated on the return memo? — Insufficient funds',
      'Have you already sent a written demand notice? — Skipped',
    ].join('\n'))
  })

  it('integrates Bento metadata cleanly into buildShareText and lazy-loaded ShareAnswer dialog', async () => {
    const bento: Partial<BentoReplyData> = {
      layout: 'bento_guidance',
      status_badge: 'partial_answer',
      headline: 'Ask for a written refund update.',
      summary: 'Contact the National Consumer Helpline if seller support stalls [1].',
      caveat: 'Order return date for ref ZX991 is still unconfirmed.',
      callout: { icon: 'clock', title: 'Do this today', body: 'Save your support chat screenshot.' },
      steps_heading: 'Next steps',
      steps: [{ title: 'Ask seller for ARN', detail: 'Request bank refund reference in writing.' }],
      table: {
        title: 'Who to contact',
        headers: ['Contact', 'When to use it'],
        rows: [['National Consumer Helpline', 'Unresolved seller grievance [1]']],
      },
    }

    const msg: Message = {
      id: 'm-share',
      role: 'assistant',
      content: 'Fallback content',
      created_at: '2026-12-11T10:15:00Z',
      status: 'complete',
      metadata: {
        bento,
        sources: [nchSource],
        publication_status: 'partial',
      },
    }

    // Default summary mode keeps private case text out and shares verified public sources + limitations
    const summaryText = buildShareText(msg, 'summary', false, 'en')
    expect(summaryText).toContain('[1] National Consumer Helpline Portal')
    expect(summaryText).toContain(nchSource.limitations)
    expect(summaryText).not.toContain('ZX991')

    // Opted-in full mode extracts headline, summary, caveat, callout, steps, and table rows from Bento
    const fullText = buildShareText(msg, 'full', true, 'en')
    expect(fullText).toContain('Ask for a written refund update.')
    expect(fullText).toContain('Do this today: Save your support chat screenshot.')
    expect(fullText).toContain('1. Ask seller for ARN — Request bank refund reference in writing.')
    expect(fullText).toContain('Who to contact\nContact | When to use it\nNational Consumer Helpline | Unresolved seller grievance [1]')

    // Verify lazy-loaded ShareAnswer dialog opens via top-right "Share answer" pill
    render(<MessageView message={msg} onSources={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Share answer' }))
    const previewBox = await screen.findByLabelText('Share preview')
    expect((previewBox as HTMLTextAreaElement).value).toContain('National Consumer Helpline Portal')

    fireEvent.click(screen.getByRole('button', { name: 'Full answer' }))
    fireEvent.click(screen.getByLabelText(/Include answer text/i))
    expect((screen.getByLabelText('Share preview') as HTMLTextAreaElement).value).toContain('Ask for a written refund update.')
  })
})

describe('Direct 1-invocation NDJSON streamTurn & followTurn reconnect', () => {
  it('consumes live Bento deltas, snapshots, and the final result in one HTTP invocation', async () => {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(JSON.stringify({
          turn: { request_id: 'req-1', execution_id: 'ex-1', status: 'running', event_transport: 'ndjson-v1' },
          events: [{
            seq: 1,
            kind: 'bento_snapshot',
            request_id: 'req-1',
            execution_id: 'ex-1',
            payload: {
              bento: { layout: 'simple_reply', summary: 'Zero FIR can be filed anywhere' },
              used_web_search: true,
              thinking_summary: 'Checking BNSS Section 173.',
            },
          }],
        }) + '\n'))
        controller.enqueue(encoder.encode(JSON.stringify({
          turn: { request_id: 'req-1', execution_id: 'ex-1', status: 'running', event_transport: 'ndjson-v1' },
          events: [{
            seq: 2,
            kind: 'bento_delta',
            request_id: 'req-1',
            execution_id: 'ex-1',
            payload: {
              bento: { summary: 'Zero FIR can be filed anywhere [1]' },
              question_form: { id: 'provisional-form', revision: 1 },
            },
          }],
        }) + '\n'))
        controller.enqueue(encoder.encode(JSON.stringify({
          turn: { request_id: 'req-1', execution_id: 'ex-1', status: 'running', event_transport: 'ndjson-v1' },
          events: [{
            seq: 3,
            kind: 'thinking_delta',
            request_id: 'req-1',
            execution_id: 'ex-1',
            payload: { thinking_summary: 'Comparing the relevant official sources.' },
          }],
        }) + '\n'))
        controller.enqueue(encoder.encode(JSON.stringify({
          turn: { request_id: 'req-1', execution_id: 'ex-1', status: 'completed', event_transport: 'ndjson-v1' },
          sources: [bnsSource],
          events: [{
            seq: 4,
            kind: 'result',
            request_id: 'req-1',
            execution_id: 'ex-1',
            payload: {
              assistant_message: {
                id: 'a-1',
                role: 'assistant',
                content: 'Zero FIR can be filed anywhere [1].',
                status: 'complete',
                created_at: '2026-12-11T10:20:00Z',
                metadata: {
                  bento: { layout: 'simple_reply', summary: 'Zero FIR can be filed anywhere [1].' },
                  sources: [bnsSource],
                },
              },
            },
          }],
        }) + '\n'))
        controller.close()
      },
    })

    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(stream, { status: 200, headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8' } }),
    )
    vi.stubGlobal('fetch', fetchSpy)

    const received: StreamEvent[] = []
    await api.streamTurn('chat-1', 'What is Zero FIR?', 'en', 'req-1', [], ev => received.push(ev))

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    const [, init] = fetchSpy.mock.calls[0] as [string, RequestInit]
    expect(new Headers(init.headers).get('Accept')).toContain('application/x-ndjson')
    expect(received.some(e => e.type === 'bento_snapshot' && e.used_web_search === true)).toBe(true)
    expect(received.find(e => e.type === 'bento_delta')).toMatchObject({
      seq: 2,
      bento: { summary: 'Zero FIR can be filed anywhere [1]' },
    })
    expect(received.find(e => e.type === 'bento_delta')?.question_form).toBeUndefined()
    expect(received.find(e => e.type === 'thinking')).toMatchObject({
      seq: 3,
      thinking_summary: 'Comparing the relevant official sources.',
    })
    expect(received.some(e => e.type === 'result' && e.bento?.summary === 'Zero FIR can be filed anywhere [1].')).toBe(true)
  })

  it('seamlessly resumes via followTurn GET /events?after_seq=N when direct NDJSON stream closes mid-turn', async () => {
    const encoder = new TextEncoder()
    const partialDirectStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(JSON.stringify({
          turn: { request_id: 'req-2', execution_id: 'ex-2', status: 'running', event_transport: 'ndjson-v1' },
          events: [{
            seq: 3,
            kind: 'bento_snapshot',
            request_id: 'req-2',
            execution_id: 'ex-2',
            payload: { bento: { layout: 'simple_reply', summary: 'Partial...' } },
          }],
        }) + '\n'))
        // Close stream before turn.status === 'completed'
        controller.close()
      },
    })

    const resumedStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(JSON.stringify({
          turn: { request_id: 'req-2', execution_id: 'ex-2', status: 'completed', event_transport: 'ndjson-v1' },
          events: [{
            seq: 4,
            kind: 'result',
            request_id: 'req-2',
            execution_id: 'ex-2',
            payload: {
              bento: { layout: 'simple_reply', summary: 'Completed after reconnect.' },
            },
          }],
        }) + '\n'))
        controller.close()
      },
    })

    const fetchSpy = vi.fn()
      .mockResolvedValueOnce(new Response(partialDirectStream, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } }))
      .mockResolvedValueOnce(new Response(resumedStream, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } }))
    vi.stubGlobal('fetch', fetchSpy)

    const received: StreamEvent[] = []
    await api.streamTurn('chat-2', 'Question', 'en', 'req-2', [], ev => received.push(ev))

    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(String(fetchSpy.mock.calls[1][0])).toContain('/api/conversations/chat-2/turns/req-2/events?after_seq=3&transport=ndjson-v1')
    expect(received.map(e => e.type)).toEqual(['bento_snapshot', 'result'])
    expect(received[1].bento?.summary).toBe('Completed after reconnect.')
  })

  it('falls back cleanly to followTurn when POST /turns/stream returns 202 application/json', async () => {
    const encoder = new TextEncoder()
    const replayStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(JSON.stringify({
          turn: { request_id: 'req-202', execution_id: 'ex-202', status: 'completed', event_transport: 'ndjson-v1' },
          events: [{
            seq: 1,
            kind: 'bento_snapshot',
            request_id: 'req-202',
            execution_id: 'ex-202',
            payload: { bento: { layout: 'simple_reply', summary: 'Replayed via 202 fallback.' } },
          }],
        }) + '\n'))
        controller.close()
      },
    })

    const fetchSpy = vi.fn()
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ request_id: 'req-202', execution_id: 'ex-202', status: 'running', event_transport: 'ndjson-v1' }),
        { status: 202, headers: { 'Content-Type': 'application/json' } },
      ))
      .mockResolvedValueOnce(new Response(replayStream, { status: 200, headers: { 'Content-Type': 'application/x-ndjson' } }))
    vi.stubGlobal('fetch', fetchSpy)

    const received: StreamEvent[] = []
    await api.streamTurn('chat-202', 'Hello', 'en', 'req-202', [], ev => received.push(ev))

    expect(fetchSpy).toHaveBeenCalledTimes(2)
    expect(String(fetchSpy.mock.calls[1][0])).toContain('/api/conversations/chat-202/turns/req-202/events?after_seq=0&transport=ndjson-v1')
    expect(received[0].bento?.summary).toBe('Replayed via 202 fallback.')
  })
})
