import {expect,it} from 'vitest'
import {defaultCaseMemory,type AgentAnswer,type AgentReview} from '../../supabase/functions/nyay-api/contracts.ts'
import {authorizeCasePatches,EvidenceRegistry} from '../../supabase/functions/nyay-api/verification.ts'

function fixture(message:string,operation:'fact'|'remedy'='fact'){
 const memory=defaultCaseMemory();memory.facts.amount={value:'1000',status:'user_allegation',provenance:[],updated_at:'2026-12-07'};memory.requested_remedy='replacement'
 const registry=new EvidenceRegistry({current_message:message,memory,attachments:[{id:'invoice',filename:'invoice.txt',extracted_text:'Amount: 1200. Refund mentioned.',consent_status:'consented'}]})
 const answer:AgentAnswer={central_question:'Review invoice',tasks:[{task_id:'review',title:'Review',intent:'summary',domain:'consumer',case_link:'existing'}],claims:[],case_patches:[{patch_id:'change',task_id:'review',operation,payload:operation==='fact'?{key:'amount',value:'1200'}:{value:'refund'},source_refs:['document:invoice']}]}
 const review:AgentReview={claims:[],patch_verdicts:[{patch_id:'change',support:'supported',reason:'Document contains this statement'}],primary_question_answered:true,next_action_useful:true,cross_block_coherent:true}
 return {memory,registry,answer,review}
}
it('stages a conflicting document value without converting it into a user-confirmed fact',()=>{
 const f=fixture('Please summarize the invoice')
 const result=authorizeCasePatches({currentMemory:f.memory,registry:f.registry,answer:f.answer,review:f.review})
 expect(result.updatedMemory.facts.amount.value).toBe('1000')
 expect(result.updatedMemory.facts.amount.status).toBe('user_allegation')
 expect(result.stagedPatches).toHaveLength(1)
 expect(result.caseProposals[0].proposed_facts).toMatchObject({amount:{value:'1200',status:'assistant_inference'}})
})
it('allows a reviewed correction that the current user actually states',()=>{
 const f=fixture('The correct amount is 1200')
 f.answer.case_patches![0].source_refs.push(Object.keys(f.registry.entries).find(id=>id.startsWith('segment:'))!)
 const result=authorizeCasePatches({currentMemory:f.memory,registry:f.registry,answer:f.answer,review:f.review})
 expect(result.updatedMemory.facts.amount.value).toBe('1200')
 expect(result.updatedMemory.facts.amount.status).toBe('user_confirmed')
 expect(result.stagedPatches).toHaveLength(0)
})
it('does not let a document replace the remedy requested by the user',()=>{
 const f=fixture('Please summarize the invoice','remedy')
 const result=authorizeCasePatches({currentMemory:f.memory,registry:f.registry,answer:f.answer,review:f.review})
 expect(result.updatedMemory.requested_remedy).toBe('replacement')
 expect(result.stagedPatches).toHaveLength(1)
})
