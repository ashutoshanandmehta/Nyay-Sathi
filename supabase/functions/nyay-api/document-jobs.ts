import { readBoundedJson } from './bounded-body.ts'
import { analyzeDocument,joinDocumentPages,validatePreparation,type DocumentAnalysis,type DocumentPreparation } from './document-intelligence.ts'
import { callReserve,usageCost,type RuntimeConfig } from './runtime-config.ts'

export interface DocumentRecord extends Record<string,unknown> {id:string;case_id:string;owner_id:string;filename:string;mime_type:string;extracted_text:string;consent_status:string;version:number;metadata:Record<string,unknown>;analysis?:DocumentAnalysis;analysis_status:string}
export interface StoredFile {id:string;owner_id:string;case_id:string;bucket_id:string;storage_path:string;filename:string;mime_type:string;byte_length:number;sha256:string;created_at:string;metadata:Record<string,unknown>}
export interface DocumentJob {id:string;document_id:string;owner_id:string;case_id:string;version:number;lease_token:string;runtime:RuntimeConfig;preparation:DocumentPreparation;filename:string;source_sha256:string}
export interface DocumentPorts {
  authenticate:(token:string|null)=>Promise<{id:string;is_anonymous?:boolean}|null>
  workerAuthorized:(token:string)=>Promise<boolean>
  caseId:(owner:string,conversation:string)=>Promise<string|null>
  attachment:(owner:string,caseId:string,id:string)=>Promise<DocumentRecord|null>
  privateFile:(owner:string,caseId:string,id:string)=>Promise<StoredFile|null>
  original:(file:StoredFile)=>Promise<{sha256:string}>
  imageUrl:(owner:string,caseId:string,id:string,sourceHash:string)=>Promise<string>
  preview:(owner:string,caseId:string,document:DocumentRecord)=>Promise<string|null>
  rpc:<T>(name:string,args:Record<string,unknown>)=>Promise<T>
  cleanup:()=>Promise<void>
}
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

export async function runDocumentJob(ports:DocumentPorts,key:string):Promise<boolean> {
  const job=await ports.rpc<DocumentJob|null>('nyay_document_claim',{})
  if(!job)return false
  let submitted=false
  let observedCost:number|null=null
  try {
    const document=await ports.attachment(job.owner_id,job.case_id,job.document_id)
    if(!document||document.consent_status!=='consented'||document.version!==job.version)throw new Error('document_changed')
    const images=[]
    for(const page of job.preparation.pages)if(page.image_file_id)images.push({page:page.page,url:await ports.imageUrl(job.owner_id,job.case_id,page.image_file_id,job.source_sha256)})
    // Persist submission intent before network I/O. Stale submitted jobs retain
    // their reservation; no timeout can automatically repeat a paid request.
    if(!await ports.rpc('nyay_document_submitting',{p_id:job.id,p_token:job.lease_token}))return true
    submitted=true
    const response=await analyzeDocument({key,runtime:job.runtime,filename:job.filename,preparation:job.preparation,images,intent:job.id})
    observedCost=response.usage?usageCost(job.runtime,response.usage):null
    const {text,metadataPages}=joinDocumentPages(response.result.pages)
    const status=response.result.analysis.quality_status==='unreadable'?'needs_review':job.preparation.limitations.length||response.result.analysis.quality_notes.length||response.result.analysis.quality_status!=='legible'?'partial':'ready'
    await ports.rpc('nyay_document_finish',{p_id:job.id,p_token:job.lease_token,p_status:status,p_text:text,p_analysis:response.result.analysis,p_pages:metadataPages,p_actual:observedCost,p_response:response.responseId,p_error:null})
  } catch {
    await ports.rpc('nyay_document_finish',{p_id:job.id,p_token:job.lease_token,p_status:'failed',p_text:null,p_analysis:null,p_pages:null,p_actual:observedCost ?? (submitted?null:0),p_response:null,p_error:submitted?'analysis_not_confirmed':'document_not_available'}).catch(()=>undefined)
    console.warn(JSON.stringify({type:'nyay.document_processing_failed',job_id:job.id}))
  }
  return true
}

function visible(document:DocumentRecord) {
  return {...document,stored_path:null,metadata_json:JSON.stringify(document.metadata||{}),size:document.byte_length}
}

export function createDocumentHandler(ports:DocumentPorts,key:string,runtime:RuntimeConfig,fallback:(req:Request)=>Promise<Response>) {
  const documentRuntime={...runtime,maxOutputTokens:8192}
  const start=()=>{
    const task=(async()=>{
      const until=performance.now()+60_000
      for(let n=0;n<2&&performance.now()<until;n++)if(!await runDocumentJob(ports,key))break
      await ports.cleanup()
      await ports.rpc('nyay_request_recovery',{}).catch(()=>undefined)
    })().catch(()=>console.warn(JSON.stringify({type:'nyay.document_worker_interrupted'})))
    ;(globalThis as unknown as {EdgeRuntime?:{waitUntil:(p:Promise<unknown>)=>void}}).EdgeRuntime?.waitUntil(task)
  }
  return async(req:Request):Promise<Response>=>{
    const url=new URL(req.url)
    const path=url.pathname.replace(/^\/(?:functions\/v1\/)?nyay-api/,'')
    const sweep=path==='/internal/documents/sweep'
    const route=path.match(/^\/api\/conversations\/([^/]+)\/attachments\/(context|import|([0-9a-f-]+)(?:\/(status|reanalyze|preview|consent))?)$/i)
    const capabilities=path==='/api/capabilities'
    if((!route&&!sweep&&!capabilities)||req.method==='OPTIONS')return fallback(req)
    const cors=await fallback(new Request(req.url,{method:'OPTIONS',headers:req.headers}))
    const headers=new Headers(cors.headers);headers.set('Content-Type','application/json');headers.set('Cache-Control','no-store')
    const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers})
    try {
      if(sweep) {
        const token=req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]||''
        if(req.method!=='POST'||!token||!await ports.workerAuthorized(token))return json({detail:'Not found'},404)
        if(!key){await ports.cleanup();return json({detail:'Document analysis unavailable'},503)}
        start();return json({accepted:true},202)
      }
      const user=await ports.authenticate(req.headers.get('Authorization')?.match(/^Bearer (.+)$/i)?.[1]||null)
      if(!user)return json({detail:'Authentication required'},401)
      if(capabilities)return json({documents:{accepted_formats:['pdf','png','jpg','jpeg','webp','docx','txt'],analysis:Boolean(key),reanalyze:Boolean(key),preview:true,max_pdf_pages:50,max_visual_pages:2,temporary_original_hours:24},case_context:true,response_blocks:true,fresh_web_research:false})
      const [,chat,action,id,operation]=route!
      if(!uuid.test(chat))return json({detail:'Conversation not found'},404)
      const caseId=await ports.caseId(user.id,chat)
      if(!caseId)return json({detail:'Conversation not found'},404)
      if(action==='context'&&req.method==='GET')return json({case_id:caseId,temporary_original_hours:24})
      if(action==='import'&&req.method==='POST') {
        if(!key)return json({detail:'Document analysis is unavailable. Keep the original and enter the relevant text manually.'},503)
        const body=await readBoundedJson(req,700_000)
        if(!body||typeof body.private_file_id!=='string'||!uuid.test(body.private_file_id))return json({detail:'Invalid original file reference'},422)
        const file=await ports.privateFile(user.id,caseId,body.private_file_id)
        if(!file||file.metadata.kind!=='agent_document_original')return json({detail:'Private original not found'},404)
        const prep=validatePreparation(body.preparation)
        const checked=await ports.original(file)
        for(const page of prep.pages)if(page.image_file_id)await ports.imageUrl(user.id,caseId,page.image_file_id,checked.sha256)
        const joined=joinDocumentPages(prep.pages)
        const result=await ports.rpc<{document?:DocumentRecord;error?:string}>('nyay_document_admit',{
          p_owner:user.id,p_chat:chat,p_file:file.id,p_sha256:checked.sha256,p_preparation:prep,p_runtime:documentRuntime,p_reserve:callReserve(documentRuntime),p_text:joined.text,p_pages:joined.metadataPages,
        })
        if(result.error)return json({detail:result.error},result.error==='budget'?429:409)
        start();return json(visible(result.document!),202)
      }
      if(!id||!uuid.test(id))return json({detail:'Document not found'},404)
      const document=await ports.attachment(user.id,caseId,id)
      if(!document)return json({detail:'Document not found'},404)
      if(req.method==='GET'&&operation==='status')return json(visible(document))
      if(req.method==='GET'&&operation==='preview') {
        const signed=await ports.preview(user.id,caseId,document)
        return signed?json({url:signed,mime_type:document.mime_type,expires_in:120}):json({detail:'The temporary original has expired or was never stored. Upload it again to preview.'},410)
      }
      if(operation==='consent'&&req.method==='POST') {
        const body=await readBoundedJson(req,1000)
        if(typeof body?.consented!=='boolean')return json({detail:'consented is required'},422)
        const result=await ports.rpc('nyay_document_consent',{p_owner:user.id,p_case:caseId,p_document:id,p_consent:body.consented})
        return json(result)
      }
      const correcting=req.method==='PATCH'&&!operation
      if(correcting||req.method==='POST'&&operation==='reanalyze') {
        if(!key)return json({detail:'Document analysis is unavailable'},503)
        if(document.consent_status!=='consented')return json({detail:'Allow AI analysis before re-analyzing this document.'},409)
        const body=await readBoundedJson(req,600_000)
        const text=correcting?body?.extracted_text:document.extracted_text
        if(typeof text!=='string'||!text.trim()||text.length>180_000)return json({detail:'Review the extracted text or upload the original again.'},422)
        const preparation:DocumentPreparation={pages:[{page:1,text,method:correcting?'user_corrected':'plain_text'}],page_count:1,limitations:[correcting?'Text was corrected by the user; original image/PDF remains a separate source.':'This re-analysis uses saved extracted text; it does not re-read visual content.']}
        const result=await ports.rpc<{document?:DocumentRecord;error?:string}>('nyay_document_reanalyze',{p_owner:user.id,p_case:caseId,p_document:id,p_expected_version:document.version,p_preparation:preparation,p_runtime:documentRuntime,p_reserve:callReserve(documentRuntime),p_corrected:correcting})
        if(result.error)return json({detail:result.error},result.error==='budget'?429:409)
        start();return json(visible(result.document!),202)
      }
      return json({detail:'Unsupported document operation'},405)
    } catch {
      return json({detail:'Document processing could not be started. Check the file and retry.'},422)
    }
  }
}
