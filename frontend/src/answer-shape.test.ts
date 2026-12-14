import { describe, expect, it } from 'vitest'
import { applyTurnShape, coerceRawToBentoReply, composeCaveat, repeatsEarlier, resolveAndSanitizeTextCitations,
  type GroundedNumberedSource } from '../../supabase/functions/nyay-api/agent-v3-turn.ts'
import type { BentoReply } from '../../supabase/functions/nyay-api/bento-contract.ts'

// Shapes taken from the owner-reviewed unauthorised-debit conversation: the first answer was right
// to be full; every follow-up rebuilt the whole case.
const full = (turn_type: BentoReply['turn_type'], extra: Partial<BentoReply> = {}): BentoReply => coerceRawToBentoReply({
  turn_type, layout: 'bento_guidance', status_badge: 'general_info', headline: 'File with the RBI Ombudsman',
  summary: 'File your complaint on the RBI portal.', caveat: 'If the bank has not replied yet, wait 30 days.',
  callout: {icon: 'alert', title: 'Report the fraud now', body: 'Call 1930 now and file a financial-fraud complaint at cybercrime.gov.in.'},
  steps_heading: 'Next steps',
  steps: [1, 2, 3, 4].map(n => ({title: `Step ${n}`, detail: `Do part ${n}.`})),
  table: {title: 'Dates', headers: ['What', 'When'], rows: [['Reply', '30 days']]},
  drawer: {label: 'Draft', content: 'Paste it.', draft: {title: 'Complaint', body: 'I complain.'}},
  questions_heading: 'Details', questions: [
    {id: 'q_one', kind: 'yes_no', label: 'Did the bank reply?', why_it_matters: 'Timing.', options: []},
    {id: 'q_two', kind: 'short_text', label: 'What did it say?', why_it_matters: 'Grounds.', options: []},
  ],
  follow_up_chips: ['One', 'Two', 'Three'],
  ...extra,
})

const earlier = 'Report the fraud now. Call 1930 now and file a financial-fraud complaint at cybercrime.gov.in with the transaction reference.'

describe('answer shape follows the kind of turn', () => {
  it('keeps the full layout for a new problem', () => {
    const {bento, trimmed} = applyTurnShape(full('new_issue'), earlier)
    expect(trimmed).toEqual([])
    expect(bento.table).not.toBeNull()
    expect(bento.steps).toHaveLength(4)
  })

  it('answers a quick lookup without tables, callouts or drafts', () => {
    const {bento, trimmed} = applyTurnShape(full('quick_lookup'), earlier)
    expect([bento.table, bento.callout, bento.drawer]).toEqual([null, null, null])
    expect(bento.steps).toHaveLength(3)
    expect(bento.questions).toHaveLength(1)
    expect(trimmed).toEqual(expect.arrayContaining(['table', 'callout', 'drawer', 'steps', 'questions']))
  })

  it('keeps the draft for a draft request but drops the table and a repeated reminder', () => {
    const {bento} = applyTurnShape(full('draft_request'), earlier)
    expect(bento.drawer?.draft?.title).toBe('Complaint')
    expect(bento.table).toBeNull()
    expect(bento.callout).toBeNull()
  })

  it('keeps a follow-up callout that says something new', () => {
    const fresh = {icon: 'clock' as const, title: 'Ombudsman time limit', body: 'File within one year of the bank rejecting your complaint.'}
    expect(applyTurnShape(full('follow_up', {callout: fresh}), earlier).bento.callout).toEqual(fresh)
  })

  it('keeps a comparison table even for a quick lookup', () => {
    expect(applyTurnShape(full('quick_lookup', {layout: 'comparison'}), '').bento.table).not.toBeNull()
  })

  it('replies to thanks in a sentence', () => {
    const {bento} = applyTurnShape(full('acknowledgement'), earlier)
    expect([bento.steps, bento.questions, bento.table, bento.callout, bento.drawer]).toEqual([[], [], null, null, null])
    expect(bento.steps_heading).toBeNull()
    expect(bento.follow_up_chips).toHaveLength(2)
  })

  it('treats an answer without a turn type as a new problem', () => {
    expect(coerceRawToBentoReply({layout: 'simple_reply', summary: 'Hello.'}).turn_type).toBe('new_issue')
  })

  it('labels a complete follow-up answer as general information, not a partial answer', () => {
    expect(applyTurnShape(full('follow_up', {status_badge: 'partial_answer'}), earlier).bento.status_badge).toBe('general_info')
    expect(applyTurnShape(full('reply_to_question', {status_badge: 'partial_answer'}), earlier).bento.status_badge).toBe('partial_answer')
  })

  it('removes the repeated sentence of a caveat and keeps the new one', () => {
    const caveat = 'If anyone is in danger right now, call 1930 now and file a financial-fraud complaint at cybercrime.gov.in. If the bank replied in writing, attach that reply.'
    expect(applyTurnShape(full('follow_up', {caveat}), earlier).bento.caveat).toBe('If the bank replied in writing, attach that reply.')
  })

  it('keeps the reviewer qualification whole when the caveat is too long', () => {
    const base = 'If the agreement fixes a refund date, that date applies. ' + 'If the landlord claims damage, ask for photos and bills before agreeing to any deduction. '.repeat(4)
    const addition = 'If you signed a move-out inspection report, its contents can limit deductions.'
    const caveat = composeCaveat(base, addition)
    expect(caveat.length).toBeLessThanOrEqual(360)
    expect(caveat.endsWith(addition)).toBe(true)
    expect(caveat.startsWith('If the agreement fixes a refund date')).toBe(true)
  })

  it('recognises a repeated reminder but not a new point that shares a few words', () => {
    expect(repeatsEarlier('Call 1930 now and file a financial-fraud complaint at cybercrime.gov.in', earlier)).toBe(true)
    expect(repeatsEarlier('File within one year of the bank rejecting your complaint', earlier)).toBe(false)
  })
})

describe('where to go stays visible', () => {
  const source = (citation_number: number, canonical_url: string): GroundedNumberedSource => ({
    citation_number, passage_id: `p${citation_number}`, source_id: 's', title: 't', locator: 'l', text: 'x', canonical_url,
    retrieved_at: '2026-12-13', limitations: '', origin: 'official_pack', source_type: 'indian_official', verification_status: 'verified_official_source',
  })
  const sources = [source(1, 'https://cybercrime.gov.in/'), source(2, 'https://rbi.org.in/circular')]

  it('names a cited portal instead of replacing it with a chip', () => {
    expect(resolveAndSanitizeTextCitations('File a complaint at https://cybercrime.gov.in with the reference.', sources))
      .toBe('File a complaint at cybercrime.gov.in [1](#cite-1) with the reference.')
  })

  it('keeps a known official portal that no source carries', () => {
    expect(resolveAndSanitizeTextCitations('Go to https://cms.rbi.org.in and select your bank.', []))
      .toBe('Go to cms.rbi.org.in and select your bank.')
  })

  it('removes an unverified address without leaving "Go to." or a dangling "at"', () => {
    expect(resolveAndSanitizeTextCitations('Save the reply. Go to https://rbi-complaints.example.com/form. Check the deadline.', []))
      .toBe('Save the reply. Check the deadline.')
    expect(resolveAndSanitizeTextCitations('Check the filing instructions at https://fake-portal.example.com.', []))
      .toBe('Check the filing instructions.')
  })

  it('does not repeat an address already written next to it', () => {
    expect(resolveAndSanitizeTextCitations('Report it at cybercrime.gov.in (https://cybercrime.gov.in).', sources))
      .toBe('Report it at cybercrime.gov.in ([1](#cite-1)).')
  })

  it('shows each citation once in a run of chips', () => {
    expect(resolveAndSanitizeTextCitations('Call 1930 [2](#cite-2)[1](#cite-1)[2](#cite-2).', sources))
      .toBe('Call 1930 [2](#cite-2)[1](#cite-1).')
  })
})
