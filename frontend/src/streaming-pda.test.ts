import { describe, expect, it } from 'vitest'
import {
  BENTO_REPLY_JSON_SCHEMA,
  validateDynamicForm,
  type BentoReply,
} from '../../supabase/functions/nyay-api/bento-contract.ts'
import { StreamingBentoParser } from '../../supabase/functions/nyay-api/streaming-json-pda.ts'
import { publicIssueQuery, scrubPublicLegalQuery } from '../../supabase/functions/nyay-api/case-context.ts'
import {
  applicablePassages,
  retrieveWithUnconfirmedDateSupport,
  type RetrievedPassage,
} from '../../supabase/functions/nyay-api/retrieval-port.ts'
import { readReplySubmission, validateReply } from '../../supabase/functions/nyay-api/reply-forms.ts'
import {
  buildSafetyEvent,
  DEFAULT_VERIFIED_CONTACTS,
  isContactVerified,
} from '../../supabase/functions/nyay-api/safety.ts'

const SAMPLE_BENTO_REPLY: BentoReply = {
  layout: 'bento_guidance',
  status_badge: 'partial_answer',
  headline: 'Send a statutory "Section 138" demand notice within 30 days',
  summary:
    'चेक बाउंस होने पर बैंक रिटर्न मेमो मिलने के 30 दिनों के भीतर लिखित डिमांड नोटिस भेजना अनिवार्य है [1]। Keep postal receipt safely.',
  caveat: 'Exact 30-day deadline depends on the date you received the bank dishonour memo.',
  callout: {
    icon: 'clock',
    title: 'Do this today',
    body: 'Collect the original bounced cheque and written bank return memo showing the dishonour reason [1].',
  },
  steps_heading: 'Next steps under NI Act Section 138',
  steps: [
    {
      title: 'Send written 30-day demand notice',
      detail: 'Demand the exact cheque amount via Speed Post / Registered Post AD within 30 days of return memo [1].',
    },
    {
      title: 'Wait 15 days from delivery',
      detail: 'If drawer fails to pay within 15 days of receiving notice, file complaint within 1 month before Magistrate.',
    },
  ],
  table: {
    title: 'Section 138 statutory timeline',
    headers: ['Stage', 'Statutory window', 'Legal basis'],
    rows: [
      ['Cheque presentation', 'Within 3 months of cheque date', 'NI Act Sec 138 [1]'],
      ['Written demand notice', 'Within 30 days of bank return memo', 'Sec 138 Proviso (b) [1]'],
      ['Drawer payment window', '15 days from notice receipt', 'Sec 138 Proviso (c) [1]'],
    ],
  },
  drawer: {
    label: 'More options and draft',
    content: 'You may also pursue civil summary recovery under Order 37 CPC alongside criminal Section 138 proceedings.',
    draft: {
      title: 'Draft Section 138 Demand Notice',
      body: 'To: [Drawer Name]\nSubject: Statutory Notice under Section 138 of the Negotiable Instruments Act, 1881.\nLine 2 with "quoted" clause & backslash C:\\docs\\memo.',
    },
  },
  questions_heading: 'A few details to check your exact deadline',
  questions: [
    {
      id: 'memo_received_date',
      kind: 'date',
      label: 'On what date did you receive the bank return memo?',
      why_it_matters: 'Calculates your exact 30-day statutory notice deadline.',
      options: [],
    },
    {
      id: 'dishonour_reason',
      kind: 'single_choice',
      label: 'What reason is written on the return memo?',
      why_it_matters: 'Confirms whether Section 138 applies directly.',
      options: [
        { id: 'insufficient_funds', label: 'Insufficient funds' },
        { id: 'stop_payment', label: 'Payment stopped by drawer' },
        { id: 'account_closed', label: 'Account closed' },
      ],
    },
    {
      id: 'notice_sent',
      kind: 'yes_no',
      label: 'Have you already sent a written demand notice?',
      why_it_matters: 'Determines whether to draft a notice or compute the 30-day filing window.',
      options: [
        { id: 'yes', label: 'Yes' },
        { id: 'no', label: 'No' },
      ],
    },
  ],
  follow_up_chips: ['Explain in Hindi', 'Jurisdiction court in Bengaluru'],
  cited_refs: ['https://www.indiacode.nic.in/handle/123456789/2189'],
}

describe('BENTO_REPLY_JSON_SCHEMA strictness invariants', () => {
  it('enforces top-to-bottom visual key order and OpenAI strict: true rules on every nested object', () => {
    expect(BENTO_REPLY_JSON_SCHEMA.type).toBe('json_schema')
    expect(BENTO_REPLY_JSON_SCHEMA.name).toBe('bento_reply')
    expect(BENTO_REPLY_JSON_SCHEMA.strict).toBe(true)

    const expectedOrder = [
      'turn_type',
      'layout',
      'status_badge',
      'headline',
      'summary',
      'caveat',
      'callout',
      'steps_heading',
      'steps',
      'table',
      'drawer',
      'questions_heading',
      'questions',
      'follow_up_chips',
      'cited_refs',
    ]
    expect(Object.keys(BENTO_REPLY_JSON_SCHEMA.schema.properties)).toEqual(expectedOrder)
    expect(BENTO_REPLY_JSON_SCHEMA.schema.required).toEqual(expectedOrder)

    const assertStrictObjectNodes = (node: Record<string, unknown>, path: string) => {
      const t = node.type
      const isObj = t === 'object' || (Array.isArray(t) && t.includes('object'))
      if (isObj) {
        expect(node.additionalProperties, `${path}.additionalProperties`).toBe(false)
        const props = node.properties as Record<string, Record<string, unknown>>
        expect(props, `${path}.properties`).toBeDefined()
        const propKeys = Object.keys(props)
        expect(node.required, `${path}.required`).toEqual(propKeys)
        for (const [k, child] of Object.entries(props)) {
          assertStrictObjectNodes(child, `${path}.${k}`)
        }
      }
      if (node.items && typeof node.items === 'object') {
        assertStrictObjectNodes(node.items as Record<string, unknown>, `${path}[]`)
      }
    }

    assertStrictObjectNodes(BENTO_REPLY_JSON_SCHEMA.schema as unknown as Record<string, unknown>, 'root')
  })
})

describe('StreamingBentoParser O(N) cursor-incremental PDA', () => {
  it('parses every single-character boundary cleanly, including escaped quotes, backslashes, unicode escapes, and Devanagari', () => {
    const payload = JSON.stringify(SAMPLE_BENTO_REPLY).replace('चेक', '\\u091a\\u0947\\u0915')
    const parser = new StreamingBentoParser()

    let lastSnapshot: Partial<BentoReply> | null = null
    for (let i = 0; i < payload.length; i++) {
      // Force emit at every single character index to verify 100% boundary safety
      const snap = parser.push(payload[i], i * 10, true)
      expect(snap).not.toBeNull()
      if (snap?.steps !== undefined) {
        expect(Array.isArray(snap.steps)).toBe(true)
      }
      if (snap?.questions !== undefined) {
        expect(Array.isArray(snap.questions)).toBe(true)
      }
      lastSnapshot = snap
    }

    expect(parser.getRawText()).toBe(payload)
    expect(lastSnapshot).toEqual(SAMPLE_BENTO_REPLY)
  })

  it('handles Hindi Devanagari combining marks and astral emoji surrogate pairs split across chunks', () => {
    const parser = new StreamingBentoParser()
    const full = JSON.stringify({
      ...SAMPLE_BENTO_REPLY,
      layout: 'simple_reply',
      headline: null,
      summary: 'नमस्ते 🙏 अनुच्छेद 21 जीवन और व्यक्तिगत स्वतंत्रता का अधिकार देता है।',
      caveat: null,
      callout: null,
      steps_heading: null,
      steps: [],
      table: null,
      drawer: null,
      questions_heading: null,
      questions: [],
      follow_up_chips: [],
      cited_refs: [],
    } satisfies BentoReply)

    // Split explicitly right through '🙏' (UTF-16 surrogate pair \uD83D + \uDE4F) and Devanagari virama '्' in 'अनुच्छेद'
    const emojiIdx = full.indexOf('🙏')
    const viramaIdx = full.indexOf('्', emojiIdx)
    expect(emojiIdx).toBeGreaterThan(0)
    expect(viramaIdx).toBeGreaterThan(emojiIdx)

    const chunks = [
      full.slice(0, emojiIdx + 1), // ends with high surrogate \uD83D
      full.slice(emojiIdx + 1, viramaIdx + 1), // starts with low surrogate \uDE4F, ends with virama
      full.slice(viramaIdx + 1),
    ]

    const s1 = parser.push(chunks[0], 100, true)
    expect(s1?.layout).toBe('simple_reply')
    const s2 = parser.push(chunks[1], 200, true)
    expect(s2?.summary).toContain('नमस्ते 🙏')
    const s3 = parser.push(chunks[2], 300, true)
    expect(s3?.summary).toBe('नमस्ते 🙏 अनुच्छेद 21 जीवन और व्यक्तिगत स्वतंत्रता का अधिकार देता है।')
  })

  it('repairs dangling keys, trailing colons, trailing commas, and incomplete primitives without polluting types', () => {
    const p1 = new StreamingBentoParser()
    expect(p1.push('{"layout":"simple_reply", "head', 100)).toEqual({ layout: 'simple_reply' })

    const p2 = new StreamingBentoParser()
    expect(p2.push('{"layout":"simple_reply", "steps": ', 100)).toEqual({ layout: 'simple_reply' })

    const p3 = new StreamingBentoParser()
    expect(p3.push('{"layout":"simple_reply", "caveat": nul', 100)).toEqual({ layout: 'simple_reply' })
    expect(p3.push('l, ', 200)).toEqual({ layout: 'simple_reply', caveat: null })
  })

  it('stabilizes atomic table.rows and questions so half-formed rows and question cards never flicker', () => {
    const parser = new StreamingBentoParser()
    const prefix =
      '{"layout":"comparison","status_badge":null,"headline":"IPC vs Articles","summary":"Overview",' +
      '"caveat":null,"callout":null,"steps_heading":null,"steps":[],' +
      '"table":{"title":"Comparison","headers":["Aspect","IPC / BNS","Constitution"],"rows":[' +
      '["Nature","Criminal code","Supreme law"],' +
      '["Enacted","1860 / 2023","1950"'

    // Second row has all 3 cells typed so far, OR partial 3rd cell, BEFORE its closing `]`!
    const midRow = parser.push(prefix, 100, true)!
    expect(midRow.table?.headers).toEqual(['Aspect', 'IPC / BNS', 'Constitution'])
    expect(midRow.table?.rows).toEqual([['Nature', 'Criminal code', 'Supreme law']])

    // Closing `]` of the second row immediately triggers structural emission and exposes row 2!
    const afterRowClose = parser.push(']', 110, false)!
    expect(afterRowClose).not.toBeNull()
    expect(afterRowClose.table?.rows).toEqual([
      ['Nature', 'Criminal code', 'Supreme law'],
      ['Enacted', '1860 / 2023', '1950'],
    ])

    // Now stream into `questions` mid-object before `}` closes
    const qMid = parser.push(
      ']},"drawer":null,"questions_heading":"Details","questions":[{"id":"incident_state","kind":"location","label":"Which state',
      120,
      true,
    )!
    expect(qMid.questions).toEqual([])

    // Close the question object `}` -> structural boundary emits the complete question atomically!
    const qClosed = parser.push('?","why_it_matters":"State rules","options":[]}', 130, false)!
    expect(qClosed).not.toBeNull()
    expect(qClosed.questions).toHaveLength(1)
    expect(qClosed.questions?.[0].id).toBe('incident_state')
  })

  it('throttles emissions to >= 75ms or structural delimiters and runs in strict O(N) on 1,000+ single-char deltas', () => {
    const longSummary = 'Indian consumer and statutory limitation guidance details. '.repeat(22) // ~1,300 chars
    const json = JSON.stringify({
      ...SAMPLE_BENTO_REPLY,
      layout: 'simple_reply',
      summary: longSummary,
      callout: null,
      steps: [],
      table: null,
      drawer: null,
      questions: [],
    })
    expect(json.length).toBeGreaterThan(1000)

    const parser = new StreamingBentoParser()
    let emitCount = 0
    let nowMs = 100
    const t0 = performance.now()
    let finalSnap: Partial<BentoReply> | null = null

    for (let i = 0; i < json.length; i++) {
      nowMs += 0.5 // ~700ms simulated stream across ~1,400 single-char deltas
      const snap = parser.push(json[i], nowMs, false)
      if (snap) {
        emitCount++
        finalSnap = snap
      }
    }
    const elapsedMs = performance.now() - t0

    // Coalescing gate keeps materializations tiny (~10-25 total instead of 1,400!)
    expect(emitCount).toBeGreaterThanOrEqual(5)
    expect(emitCount).toBeLessThan(40)
    expect(elapsedMs).toBeLessThan(60)
    expect(finalSnap?.summary).toBe(longSummary)
  })
})

describe('validateDynamicForm & domain-agnostic validateReply', () => {
  it('validates 1..3 dynamic questions, strips HTML/URLs/control chars, auto-populates localized yes_no, and skips answered IDs', () => {
    const form = validateDynamicForm(
      '33333333-3333-4333-8333-333333333333',
      '33333333-3333-4333-8333-333333333333',
      '<b>Cheque bounce</b> under Sec 138 https://evil.example',
      'hi',
      [
        {
          id: 'Bad-ID!', // invalid snake_case -> rejected
          kind: 'short_text',
          label: 'Should be skipped',
          why_it_matters: 'Invalid id',
          options: [],
        },
        {
          id: 'already_done', // answered previously -> skipped
          kind: 'date',
          label: 'Already answered date',
          why_it_matters: 'Skip me',
          options: [],
        },
        {
          id: 'notice_sent',
          kind: 'yes_no',
          label: '<script>alert(1)</script>क्या आपने लिखित नोटिस भेजा है?\u0007',
          why_it_matters: '<b>30 दिन</b> की समय-सीमा https://spam.test तय करने के लिए',
          options: [], // empty -> auto-populated in Hindi!
        },
        {
          id: 'dishonour_reason',
          kind: 'single_choice',
          label: 'मेमो में बाउंस का कारण क्या लिखा है? ' + 'क'.repeat(160),
          why_it_matters: 'धारा 138 लागू होने की जाँच',
          options: [
            { id: 'insufficient_funds', label: 'खाते में कम बैलेंस' },
            { id: 'account_closed', label: 'खाता बंद' },
          ],
        },
        {
          id: 'return_memo_date',
          kind: 'date',
          label: 'बैंक रिटर्न मेमो कब मिला?',
          why_it_matters: 'नोटिस की अंतिम तिथि के लिए',
          options: [],
        },
        {
          id: 'fourth_extra_question',
          kind: 'location',
          label: 'Extra 4th question capped out',
          why_it_matters: 'Max 3 enforced',
          options: [],
        },
      ],
      [
        { question_id: 'already_done', status: 'answered' },
        { question_id: 'return_memo_date', status: 'skipped', attempt: 1 },
      ],
    )

    expect(form).toBeDefined()
    expect(form!.topic_summary).toBe('Cheque bounce under Sec 138')
    expect(form!.questions).toHaveLength(3)
    expect(form!.questions.map((q) => q.id)).toEqual(['notice_sent', 'dishonour_reason', 'return_memo_date'])

    expect(form!.questions[0].label).toBe('क्या आपने लिखित नोटिस भेजा है?')
    expect(form!.questions[0].why_it_matters).not.toContain('<b>')
    expect(form!.questions[0].why_it_matters).not.toContain('https://')
    expect(form!.questions[0].options).toEqual([
      { id: 'yes', label: 'हाँ' },
      { id: 'no', label: 'नहीं' },
    ])

    expect(form!.questions[1].label.length).toBeLessThanOrEqual(140)
    expect(form!.questions[2].attempt).toBe(2)
  })

  it('validates dynamic form submissions end-to-end across all dynamic input kinds', () => {
    const formId = '44444444-4444-4444-8444-444444444444'
    const dynamicForm = validateDynamicForm(
      formId,
      formId,
      'Section 138 cheque dishonour',
      'en',
      [
        {
          id: 'cheque_return_date',
          kind: 'date',
          label: 'When did you receive the return memo?',
          why_it_matters: '30-day clock',
          options: [],
        },
        {
          id: 'documents_held',
          kind: 'multi_choice',
          label: 'Which documents do you have?',
          why_it_matters: 'Filing checklist',
          options: [
            { id: 'original_cheque', label: 'Original cheque' },
            { id: 'return_memo', label: 'Bank return memo' },
            { id: 'invoice', label: 'Invoice or contract' },
          ],
        },
        {
          id: 'notice_sent',
          kind: 'yes_no',
          label: 'Have you sent a legal notice?',
          why_it_matters: 'Next step',
          options: [],
        },
      ],
    )!

    const rawBody = {
      form_id: formId,
      revision: 1,
      answers: [
        { question_id: 'documents_held', status: 'answered', value: ['return_memo', 'original_cheque'] },
        { question_id: 'cheque_return_date', status: 'answered', value: '2026-12-05' },
        { question_id: 'notice_sent', status: 'unsure' },
      ],
    }

    const parsedSub = readReplySubmission(rawBody)
    expect(parsedSub).not.toBeNull()

    const validated = validateReply(dynamicForm, parsedSub!, 'Rs 2 lakh cheque bounced', '2026-12-11')
    expect(validated).not.toBeNull()
    expect(validated!.intake.answers).toEqual([
      { question_id: 'cheque_return_date', status: 'answered', value: '2026-12-05', attempt: 1,
        kind: 'date', label: 'When did you receive the return memo?', value_label: '2026-12-05' },
      {
        question_id: 'documents_held',
        status: 'answered',
        value: ['original_cheque', 'return_memo'],
        attempt: 1,
        kind: 'multi_choice',
        label: 'Which documents do you have?',
        value_label: 'Original cheque, Bank return memo',
      },
      { question_id: 'notice_sent', status: 'unsure', attempt: 1, kind: 'yes_no', label: 'Have you sent a legal notice?' },
    ])
    expect(validated!.content).toContain('When did you receive the return memo? — 2026-12-05')
    expect(validated!.content).toContain('Which documents do you have? — Original cheque, Bank return memo')
    expect(validated!.content).toContain('Have you sent a legal notice? — Not sure')

    // Rejects unknown dynamic question ID, invalid option, future date, and unsafe question_id in readReplySubmission
    expect(
      readReplySubmission({
        form_id: formId,
        revision: 1,
        answers: [{ question_id: 'BAD-ID', status: 'skipped' }],
      }),
    ).toBeNull()

    expect(
      validateReply(
        dynamicForm,
        {
          form_id: formId,
          revision: 1,
          answers: [{ question_id: 'cheque_return_date', status: 'answered', value: '2026-12-25' }],
        },
        'Cheque bounce',
        '2026-12-11',
      ),
    ).toBeNull()
  })
})

describe('14-domain PII-scrubbed RAG unlock, unconfirmed-date retrieval, and refreshed helplines', () => {
  it('scrubs PII (emails, phones, Aadhaar, bank accounts, PAN, rupee amounts, names) in O(n) while preserving statutory numbers', () => {
    const raw =
      'I am Rajesh Sharma. Email rajesh@example.com, PAN ABCDE1234F, Aadhaar 1234 5678 9012, phone +91 98765-43210, A/c 001122334455. Client cheque for Rs. 2,50,000 bounced under Section 138 NI Act and Article 21 / BNS 2023.'
    const scrubbed = scrubPublicLegalQuery(raw)

    for (const secret of [
      'Rajesh Sharma',
      'rajesh@example.com',
      'ABCDE1234F',
      '1234 5678 9012',
      '98765',
      '001122334455',
      '2,50,000',
    ]) {
      expect(scrubbed).not.toContain(secret)
    }
    expect(scrubbed).toContain('Section 138')
    expect(scrubbed).toContain('Article 21')
    expect(scrubbed).toContain('BNS 2023')
    expect(scrubbed.length).toBeLessThanOrEqual(350)

    const overlong = scrubPublicLegalQuery('Section 138 NI Act cheque dishonour demand notice procedure '.repeat(15))
    expect(overlong.length).toBeLessThanOrEqual(350)
  })

  it('produces non-empty PII-free retrieval queries across all 14 Indian legal domains while ignoring non-legal trivia', () => {
    const domainPrompts: Array<[string, string]> = [
      ['police_criminal', 'How to file Zero FIR under BNSS 173 when police station refuses?'],
      ['constitutional_rights', 'What is difference between IPC and Constitution Article 21, side by side?'],
      ['civil_contracts', "A client's Rs 2 lakh cheque bounced last week in Bengaluru under Section 138."],
      ['tenancy_rera', 'My landlord kept ₹75,000 security deposit and cut water supply without eviction notice.'],
      ['land_property', 'दाखिल खारिज (mutation) और खतौनी में हिस्से का विवाद कैसे सुलझाएं?'],
      ['labour_wages', 'Employer terminated me without paying 3 months salary, PF, and gratuity.'],
      ['family_vulnerable', 'How to seek domestic violence protection order and interim maintenance?'],
      ['consumer_protection', 'Returned defective laptop of ₹64,999 on e-commerce app, refund overdue.'],
      ['banking_cyber_fraud', 'Unauthorized UPI debit from account 998877665544 after phishing link, called 1930.'],
      ['government_welfare', 'My NFSA ration card and Ayushman Bharat treatment were denied without reason.'],
      ['rti_governance', 'PIO did not reply to my RTI application within 30 days under Section 7.'],
      ['electricity_utilities', 'Received inflated smart meter electricity bill with disconnection threat under Sec 56.'],
      ['motor_accident', 'How to claim MACT compensation after a hit and run road accident?'],
      ['legal_aid_adr', 'Am I eligible for a free lawyer through DLSA / NALSA or Lok Adalat settlement?'],
    ]

    for (const [domainName, prompt] of domainPrompts) {
      const q = publicIssueQuery(prompt, [], 'unknown')
      expect(q.length, `Domain ${domainName} produced empty query`).toBeGreaterThan(10)
      // Each prompt's own private values must not leave it. Public vocabulary may carry a statutory
      // amount (hit-and-run compensation is "2 lakh") that is not the user's.
      for (const value of ['998877665544', '64,999', '75,000', '2 lakh'].filter(value => prompt.includes(value))) {
        expect(q, `${domainName} leaked ${value}`).not.toContain(value)
      }
    }

    // Non-legal celebrity trivia remains empty so fast-route standalone public detection stays intact
    expect(publicIssueQuery('Who is MS Dhoni', [], 'unknown')).toBe('')
  })

  it('preserves passages with limitation notes when incident date is unconfirmed in v3 mode', async () => {
    const bnsPassage: RetrievedPassage = {
      passageId: 'bns_cheating_318',
      documentId: 'bns_2023',
      title: 'BNS Section 318 — Cheating',
      text: 'Whoever cheats shall be punished under BNS 2023.',
      locator: 'Section 318',
      officialUrl: 'https://www.indiacode.nic.in/bns',
      authority: 'Parliament of India',
      region: 'India',
      validFrom: '2024-07-01',
      validUntil: null,
      version: 'v2.0',
      acquiredAt: '2026-12-11',
      reviewState: 'approved',
      limitations: [],
      relatedPassageIds: [],
    }

    // Legacy default (`allowUnconfirmedDate` omitted) keeps strict gating for backwards compatibility
    const legacy = applicablePassages(
      { passages: [bnsPassage], limitations: [] },
      {
        query: 'I was cheated in a property deal',
        region: null,
        incidentDate: null,
        asOfDate: '2026-12-11',
        dateBasis: 'incident_date_required',
        limit: 5,
        signal: new AbortController().signal,
      },
    )
    expect(legacy).toEqual([])

    // v3 unconfirmed-date support retains the statutory passage and attaches limitation warning
    const v3Result = await retrieveWithUnconfirmedDateSupport(
      async () => ({ passages: [bnsPassage], limitations: [] }),
      {
        query: 'I was cheated in a property deal',
        message: 'I was cheated in a property deal',
        region: null,
        incidentDate: null,
        asOfDate: '2026-12-11',
        limit: 5,
        signal: new AbortController().signal,
      },
    )
    expect(v3Result.dateUnconfirmed).toBe(true)
    expect(v3Result.passages).toHaveLength(1)
    expect(v3Result.passages[0].dateUnconfirmed).toBe(true)
    expect(v3Result.passages[0].limitations.some((l) => l.includes('Incident date unconfirmed'))).toBe(true)
    expect(v3Result.limitations.some((l) => l.includes('Incident date is unconfirmed'))).toBe(true)
  })

  it('keeps the source-checked emergency contacts within the quarterly review window', async () => {
    for (const contact of Object.values(DEFAULT_VERIFIED_CONTACTS)) {
      expect(contact.checked_at).toBe('2026-12-12')
      expect(contact.revalidate_after).toBe('2027-03-12')
      expect(isContactVerified(contact, '2026-12-12')).toBe(true)
      expect(isContactVerified(contact, '2027-03-12')).toBe(true)
      expect(isContactVerified(contact, '2027-03-13')).toBe(false)
    }

    const cyber = await buildSafetyEvent({
      language: 'en',
      today: '2026-12-12',
      india: true,
      category: 'financial_cyber_fraud',
    })
    expect(cyber.text).toContain('1930')
    expect(cyber.sources).toEqual([DEFAULT_VERIFIED_CONTACTS.financial_cyber_fraud.official_source_url])
  })
})
