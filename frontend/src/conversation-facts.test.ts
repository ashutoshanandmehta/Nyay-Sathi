import { describe, expect, it } from 'vitest'
import { intakeIncidentFacts } from '../../supabase/functions/nyay-api/case-context.ts'
import { validateReply } from '../../supabase/functions/nyay-api/reply-forms.ts'
import { dropAnsweredQuestions, coerceRawToBentoReply, preferJurisdiction } from '../../supabase/functions/nyay-api/agent-v3-turn.ts'
import type { DynamicReplyForm } from '../../supabase/functions/nyay-api/bento-contract.ts'
import type { RetrievedPassage } from '../../supabase/functions/nyay-api/retrieval-port.ts'

// The form from the owner-reported conversation (alcohol party, Biharsharif, arrest), with ids that
// carry no hint of what they ask: the declared kind and the labels must do the work.
const form: DynamicReplyForm = {
  id: '11111111-1111-4111-8111-111111111111', topic_id: 't', revision: 1, language: 'en',
  questions: [
    {id: 'q1', kind: 'location', label: 'Which state or union territory did this happen in?', why_it_matters: 'Local law.'},
    {id: 'q2', kind: 'short_text', label: 'When did this happen, approximately?', why_it_matters: 'Applicable law.'},
    {id: 'q3', kind: 'single_choice', label: 'What has happened so far?', why_it_matters: 'Next step.',
      options: [{id: 'warned', label: 'Police warned and left'}, {id: 'held', label: 'Someone was taken to the station or is not free to leave'}]},
  ],
}

describe('facts the user gives in a form', () => {
  const reply = validateReply(form, {form_id: form.id, revision: 1, answers: [
    {question_id: 'q1', status: 'answered', value: 'Biharsharif, Bihar'},
    {question_id: 'q2', status: 'answered', value: '9 PM today'},
    {question_id: 'q3', status: 'answered', value: 'held'},
  ]}, 'what to do when police catch an alcohol party at home', '2026-12-13')!

  it('keep what was asked and the displayed answer', () => {
    expect(reply.intake.answers.map(answer => [answer.kind, answer.label, answer.value_label])).toEqual([
      ['location', 'Which state or union territory did this happen in?', 'Biharsharif, Bihar'],
      ['short_text', 'When did this happen, approximately?', '9 PM today'],
      ['single_choice', 'What has happened so far?', 'Someone was taken to the station or is not free to leave'],
    ])
  })

  it('become the confirmed state from the declared kind, not the question id', () => {
    expect(intakeIncidentFacts(reply.intake.answers, '2026-12-13').region).toBe('Bihar')
  })

  it('stop the next form from asking for the state again, whatever the label says', () => {
    const next = {...form, questions: [
      {id: 'q9', kind: 'location' as const, label: 'Please share the place.', why_it_matters: 'Local law.'},
      {id: 'q10', kind: 'short_text' as const, label: 'What section did officers mention?', why_it_matters: 'Release route.'},
    ]}
    const bento = coerceRawToBentoReply({layout: 'bento_guidance', headline: 'Next', summary: 'Contact a lawyer.'})
    expect(dropAnsweredQuestions(bento, next, {location: true, incidentDate: false}).form?.questions.map(q => q.id)).toEqual(['q10'])
  })
})

describe('evidence for a confirmed state', () => {
  const passage = (passageId: string, region: string) => ({passageId, region}) as RetrievedPassage

  it('puts the state\'s own records ahead of national ones', () => {
    const ranked = preferJurisdiction([passage('bns-1', 'India'), passage('bihar-prohibition', 'Bihar'), passage('bnss-2', 'India')], 'Bihar')
    expect(ranked.map(p => p.passageId)).toEqual(['bihar-prohibition', 'bns-1', 'bnss-2'])
  })

  it('leaves the order alone when no state is confirmed', () => {
    const passages = [passage('bns-1', 'India'), passage('bihar-prohibition', 'Bihar')]
    expect(preferJurisdiction(passages, null)).toBe(passages)
  })
})

describe('vocabulary that survives the privacy scrub', () => {
  // data/ seeds public.legal_vocabulary; the Edge copy must match it or personal questions lose
  // their legal subject before retrieval (an "alcohol party" became "police criminal law procedure").
  type Row = {phrase: string; variants: string[]; canonical_concept: string; expansion_terms: string[]}
  const data = Object.values(import.meta.glob<Row[]>('../../data/legal_rag/vocabulary_200.json', {eager: true, import: 'default'}))[0]

  it('is generated from the same data that seeds the database', async () => {
    const { PUBLIC_LEGAL_VOCABULARY } = await import('../../supabase/functions/nyay-api/public-vocabulary.ts')
    const expected = data.map(row => ({phrases: [row.phrase, ...row.variants], concept: row.canonical_concept, terms: row.expansion_terms.slice(0, 4)}))
      .sort((a, b) => a.concept.localeCompare(b.concept))
    expect(PUBLIC_LEGAL_VOCABULARY).toEqual(expected)
  })

  it('keeps the legal subject of a personal question without its personal details', async () => {
    const { publicIssueQuery } = await import('../../supabase/functions/nyay-api/case-context.ts')
    const query = publicIssueQuery('Police caught us at my brother\'s alcohol party at home in Biharsharif', [], 'unknown', false)
    expect(query).toContain('Liquor prohibition and excise offences')
    expect(query).not.toMatch(/brother|Biharsharif/i)
  })
})
