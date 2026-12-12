import { describe,expect,it } from 'vitest'
import { defaultCaseMemory } from '../../supabase/functions/nyay-api/contracts.ts'
import { boundedCaseContext,explicitIncidentDate,explicitIncidentRegion,intakeIncidentFacts,publicIssueQuery,updateQuestionLedger } from '../../supabase/functions/nyay-api/case-context.ts'
import { selectDocumentExcerpts } from '../../supabase/functions/nyay-api/document-context.ts'

describe('case continuity and applicability intake',()=>{
  it('projects an explicit incident state, keeping current location and conflicting places separate',()=>{
    expect(explicitIncidentRegion('The incident happened in Bihar')).toBe('Bihar')
    expect(explicitIncidentRegion('Bihar','In which state did the incident happen?')).toBe('Bihar')
    expect(explicitIncidentRegion('घटना बिहार में हुई')).toBe('Bihar')
    expect(explicitIncidentRegion('I am currently in Bihar')).toBeNull()
    expect(explicitIncidentRegion('The incident started in Delhi and ended in Bihar')).toBeNull()
  })
  it('accepts one literal incident date in English, Hindi and a reply to the active question',()=>{
    expect(explicitIncidentDate('My phone was delivered on 1 December 2026.','2026-12-07')).toBe('2026-12-01')
    expect(explicitIncidentDate('भुगतान १ दिसंबर २०२६ को हुआ','2026-12-07')).toBe('2026-12-01')
    expect(explicitIncidentDate('1 December 2026','2026-12-07','On what date was it delivered?')).toBe('2026-12-01')
  })
  it('does not promote ambiguous, conflicting, unrelated, future or invalid dates',()=>{
    for(const text of ['My phone was delivered 03/04/2026','My payment was on 31 February 2026','My payment was on 1 December 2027','My order was bought 1 December 2026 and delivered 2 December 2026','My birthday is 1 December 2026']) expect(explicitIncidentDate(text,'2026-12-07')).toBeNull()
  })
  it('carries the goal, pending question and both sides of recent dialogue',()=>{
    const memory=defaultCaseMemory();memory.requested_remedy='replacement'
    const recentDialogue=[{id:'a',role:'assistant' as const,content:'On what date was the phone delivered?'}]
    const result=boundedCaseContext({requestId:'r',memory:{memory,summary:'seller contacted'},recentDialogue},"I don't know")
    expect(result.requested_remedy).toBe('replacement')
    expect(result.recent_dialogue[0].role).toBe('assistant')
    expect(result.pending_questions[0].status).toBe('declined')
    expect(updateQuestionLedger(memory,recentDialogue,'1 December 2026','r')[0].answer_source_ids).toEqual(['request:r'])
  })
  it('uses prior topic for a short follow-up without embedding private names or identifiers',()=>{
    const query=publicIssueQuery('Yes',[{content:'I am PRIVATE_NAME. UPI payment 999999999999 went to private@example.com and was fraud.'}],'unknown')
    expect(query).toContain('UPI')
    for(const value of ['PRIVATE_NAME','999999999999','private@example.com']) expect(query).not.toContain(value)
  })
  it('retrieves a later relevant document span and excludes revoked documents',()=>{
    const text='Irrelevant opening. '.repeat(220)+'The security deposit refund is due after inspection.'
    const input=[{id:'d',filename:'agreement',extracted_text:text,consent_status:'consented'},{id:'revoked',filename:'other',extracted_text:'security deposit refund',consent_status:'withheld'}]
    const chunks=selectDocumentExcerpts(input,'security deposit refund',[],2)
    expect(chunks[0].extracted_text).toContain('security deposit refund')
    expect(chunks[0].evidence_id).toMatch(/^document:d:v1:p0:s\d+$/)
    expect(chunks.every(c=>c.id==='d')).toBe(true)
  })
})

describe('form answers as confirmed incident facts', () => {
  it('reads a state and a relative date from model-named questions', () => {
    expect(intakeIncidentFacts([
      {question_id:'state_or_ut', status:'answered', value:'Biharsharif, Bihar'},
      {question_id:'incident_time', status:'answered', value:'9 PM today'},
      {question_id:'what_happened', status:'answered', value:'Someone was taken to the station'},
    ], '2026-12-13')).toEqual({date:'2026-12-13', region:'Bihar'})
  })

  it('keeps unknown answers unconfirmed', () => {
    expect(intakeIncidentFacts([
      {question_id:'state', status:'unsure'},
      {question_id:'when', status:'answered', value:'Not sure'},
    ], '2026-12-13')).toEqual({date:null, region:null})
    expect(intakeIncidentFacts([{question_id:'when_happened', status:'answered', value:'yesterday'}], '2026-12-13').date).toBe('2026-12-12')
  })
})
