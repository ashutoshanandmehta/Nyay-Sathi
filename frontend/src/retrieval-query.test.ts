import { describe, expect, it } from 'vitest'
import { publicIssueQuery } from '../../supabase/functions/nyay-api/case-context.ts'
import { rankAuthoritiesByTopic } from '../../supabase/functions/nyay-api/authority-rank.ts'

// Messages from the multi-turn user-journey evaluation (evals/cases/nyay-agent-v3-user-journeys.json).
const query = (current: string, ...prior: string[]) => publicIssueQuery(current, prior.map(content => ({content})), 'unknown', false)
const deposit = 'mera landlord 2 mahine se security deposit wapas nahi kar raha, 30000 tha. maine flat 1 oct ko khali kar diya tha. delhi me hu'
const dowry = 'sasural walo ne mujhe ghar se nikal diya, dahej ke liye pareshan karte the. mere 2 saal ka beta unke paas hai'

describe('library search query', () => {
  it('recognises a deposit dispute typed in its own words, without its private details', () => {
    const q = query(deposit)
    expect(q).toContain('Landlord withholding rental security deposit')
    expect(q).not.toMatch(/land property mutation|30000|delhi|oct/i)
  })

  it('keeps the case subject in short follow-ups', () => {
    for (const followUp of ['notice bana do', 'agar fir bhi na de to?', 'usne bola painting ka paisa katega, kya wo aisa kar sakta hai?']) {
      expect(query(followUp, deposit, 'usne bola painting ka paisa katega', 'notice bana do')).toContain('security deposit')
    }
    expect(query('police FIR nahi likh rahi, bol rahe ghar ka mamla hai', dowry)).toMatch(/Police refusal to register FIR[\s\S]*Dowry harassment/)
  })

  it('reads Hinglish "fir" as "then" unless it is about a police report', () => {
    expect(query('agar fir bhi na de to?')).not.toContain('police')
    expect(query('fir darj nahi kar rahe')).toContain('police criminal law procedure')
    expect(query('FIR nahi likh rahi')).toContain('police criminal law procedure')
  })

  it('matches topic words only where a word starts', () => {
    expect(query('Please help, my parents are worried')).toBe('')
    expect(query('I will first confirm with the bank')).not.toMatch(/police|tenancy/)
  })

  it('recognises Hindi salary words and land disputes after a death in the family', () => {
    expect(query('मालिक ने 3 महीने की तनख्वाह नहीं दी')).toContain('labour wages')
    expect(query('zameen ka problem hai')).toContain('land property')
    expect(query('bhai ne papa ki zameen pe kabza kar liya, papa ki death ho gayi hai')).toMatch(/^inheritance succession/)
  })

  it('does not match vocabulary on a bare number of days', () => {
    expect(query('the service centre says it will take 30 days. is that allowed?', 'I bought a phone online. The seller refuses a refund.'))
      .not.toMatch(/RBI|CIBIL|title deeds/)
  })
})

describe('authority order', () => {
  it('puts the women helpline before the child helpline for a dowry case', () => {
    const rows = [
      {authority_id: 'auth-childline-1098', name: 'Child Helpline (1098)', services: ['Emergency rescue for children in distress']},
      {authority_id: 'auth-women-181', name: 'Women Helpline (All India 181)', services: ['24x7 domestic violence & dowry emergency response']},
    ]
    expect(rankAuthoritiesByTopic(rows, query(dowry)).map(row => row.authority_id)).toEqual(['auth-women-181', 'auth-childline-1098'])
  })
})
