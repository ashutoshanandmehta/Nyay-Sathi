import { expect,it } from 'vitest'
import { zipSync,strToU8 } from 'fflate'
import { extractDocx } from './document-preparation'
import { validateDocumentResult,validatePreparation,joinDocumentPages,privacyFlags } from '../../supabase/functions/nyay-api/document-intelligence.ts'

const analysis=()=>({document_type:'invoice_receipt',title:'Invoice',summary:'The invoice states INR 1200.',language_detected:'en',quality_status:'legible',quality_notes:[],extracted_fields:[{key:'amount',label:'Amount',value:'1200',category:'amount',page:1,verbatim_quote:'INR 1200',confidence:'high'}],visual_cues:[],may_support:['payment'],checklist_tags:[],deadlines_or_dates:[],key_clauses:[],missing_information:[]})
const wire=(value:unknown)=>({id:'resp_fixture',status:'completed',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:JSON.stringify(value)}]}]})

it('reads compressed DOCX paragraphs and table text while rejecting embedded active objects',()=>{
 const xml='<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>भुगतान INR 1200</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Reference ABC123</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>'
 expect(extractDocx(zipSync({'word/document.xml':strToU8(xml)}))).toBe('भुगतान INR 1200\nReference ABC123')
 expect(()=>extractDocx(zipSync({'word/document.xml':strToU8(xml),'word/embeddings/payload.bin':strToU8('x')}))).toThrow('unsupported embedded')
})

it('preserves page boundaries and marks unmatched quotes as uncertain',()=>{
 const prep=validatePreparation({page_count:2,pages:[{page:1,text:'Invoice INR 1200',method:'pdf_text'},{page:2,text:'Clause: subject to inspection.',method:'pdf_text'}],limitations:[]})
 const valid=validateDocumentResult(wire({analysis:analysis(),visual_pages:[]}),prep)
 expect(valid.analysis.extracted_fields[0].confidence).toBe('high')
 expect(joinDocumentPages(valid.pages).metadataPages[1].start).toBe(17)
 const wrong=analysis();wrong.extracted_fields[0].value='9000'
 const uncertain=validateDocumentResult(wire({analysis:wrong,visual_pages:[]}),prep)
 expect(uncertain.analysis.extracted_fields[0].confidence).toBe('low')
 expect(uncertain.analysis.quality_notes.join(' ')).toContain('exact quote/value')
})

it('requires each visual page exactly once and refuses fabricated page provenance',()=>{
 const prep=validatePreparation({page_count:1,pages:[{page:1,text:'',method:'image',image_file_id:'11111111-1111-4111-8111-111111111111'}],limitations:[]})
 expect(()=>validateDocumentResult(wire({analysis:analysis(),visual_pages:[]}),prep)).toThrow('Missing visual')
 expect(()=>validateDocumentResult(wire({analysis:analysis(),visual_pages:[{page:2,text:'INR 1200'}]}),prep)).toThrow('provenance')
 const result=validateDocumentResult(wire({analysis:analysis(),visual_pages:[{page:1,text:'INR 1200'}]}),prep)
 expect(result.pages[0].text).toBe('INR 1200');expect(result.analysis.analysis_source).toBe('llm_vision')
})

it('enforces bounded visual work and masks identifiers in privacy warnings',()=>{
 expect(()=>validatePreparation({page_count:3,pages:[1,2,3].map(page=>({page,text:'',method:'image',image_file_id:'11111111-1111-4111-8111-111111111111'})),limitations:[]})).toThrow('limits')
 const flags=privacyFlags([{page:1,text:'Contact private@example.com and 9876543210',method:'plain_text'}])
 expect(JSON.stringify(flags)).not.toContain('private@example.com');expect(JSON.stringify(flags)).not.toContain('9876543210')
 expect(()=>validateDocumentResult(wire({analysis:{...analysis(),extracted_fields:Array(25).fill(analysis().extracted_fields[0])},visual_pages:[]}),{page_count:1,pages:[{page:1,text:'INR 1200',method:'plain_text'}],limitations:[]})).toThrow('invalid array')
})
