import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2'
import { sha256Hex } from './crypto.ts'
import type { DocumentPorts,DocumentRecord,StoredFile } from './document-jobs.ts'

export function rasterDimensions(bytes:Uint8Array):{width:number;height:number}|null {
  if(bytes.length>24&&bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71) {
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
    return {width:view.getUint32(16),height:view.getUint32(20)}
  }
  if(bytes[0]===255&&bytes[1]===216)for(let i=2;i+8<bytes.length;) {
    if(bytes[i]!==255){i++;continue}
    const marker=bytes[i+1]
    if(marker===255){i++;continue}
    if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker))return {height:bytes[i+5]*256+bytes[i+6],width:bytes[i+7]*256+bytes[i+8]}
    const length=bytes[i+2]*256+bytes[i+3]
    if(length<2)return null
    i+=2+length
  }
  return null
}

export function createDocumentPorts(admin:SupabaseClient,authenticate:DocumentPorts['authenticate']):DocumentPorts {
  const checked=<T>(value:{data:T;error:unknown}):T=>{if(value.error)throw new Error('Document database operation failed');return value.data}
  const privateFile=async(owner:string,caseId:string,id:string)=>checked(await admin.from('nyay_private_files').select('*').eq('id',id).eq('owner_id',owner).eq('case_id',caseId).eq('purpose','case_evidence').maybeSingle()) as StoredFile|null
  const download=async(file:StoredFile)=>{
    if(file.bucket_id!=='nyay-case-evidence'||!file.storage_path.startsWith(file.owner_id+'/')||file.byte_length>15*1024*1024||Date.parse(String(file.created_at||''))<Date.now()-24*3600_000)throw new Error('Original is unavailable')
    const blob=checked(await admin.storage.from(file.bucket_id).download(file.storage_path))
    if(!blob||blob.size>15*1024*1024||blob.size!==file.byte_length)throw new Error('Original size mismatch')
    return new Uint8Array(await blob.arrayBuffer())
  }
  return {
    authenticate,
    workerAuthorized:async token=>Boolean(checked(await admin.rpc('nyay_worker_authorized',{p_token:token}))),
    caseId:async(owner,chat)=>checked(await admin.from('nyay_conversations').select('case_id').eq('id',chat).eq('owner_id',owner).maybeSingle())?.case_id||null,
    attachment:async(owner,caseId,id)=>checked(await admin.from('nyay_case_documents').select('*').eq('id',id).eq('owner_id',owner).eq('case_id',caseId).maybeSingle()) as DocumentRecord|null,
    privateFile,
    async original(file) {
      const bytes=await download(file)
      const header=new TextDecoder().decode(bytes.slice(0,8))
      if(file.mime_type==='application/pdf'&&!header.startsWith('%PDF-')||file.mime_type.endsWith('wordprocessingml.document')&&!(bytes[0]===80&&bytes[1]===75))throw new Error('Document signature mismatch')
      if(bytes[0]===0x4d&&bytes[1]===0x5a||bytes[0]===0x7f&&bytes[1]===0x45||bytes[0]===35&&bytes[1]===33)throw new Error('Executable upload rejected')
      const sha256=await sha256Hex(bytes)
      if(file.sha256&&file.sha256!==sha256)throw new Error('Original hash mismatch')
      return {sha256}
    },
    async imageUrl(owner,caseId,id,sourceHash) {
      const file=await privateFile(owner,caseId,id)
      if(!file||file.metadata.kind!=='agent_document_page'||file.metadata.source_sha256!==sourceHash||file.byte_length>1_000_000)throw new Error('Visual page not found')
      const bytes=await download(file)
      const size=rasterDimensions(bytes)
      if(!size||size.width<1||size.height<1||size.width>1600||size.height>1600)throw new Error('Visual page dimensions exceed limits')
      const result=checked(await admin.storage.from(file.bucket_id).createSignedUrl(file.storage_path,180))
      if(!result?.signedUrl)throw new Error('Preview signing failed')
      return result.signedUrl
    },
    async preview(owner,caseId,document) {
      if(document.owner_id!==owner||document.case_id!==caseId||!document.storage_path||!document.storage_bucket||Date.parse(String(document.processing_expires_at||''))<=Date.now())return null
      const path=String(document.storage_path),bucket=String(document.storage_bucket)
      if(bucket!=='nyay-case-evidence'||!path.startsWith(owner+'/'))return null
      return checked(await admin.storage.from(bucket).createSignedUrl(path,120))?.signedUrl||null
    },
    rpc:async<T>(name:string,args:Record<string,unknown>)=>checked(await admin.rpc(name,args)) as T,
    async cleanup() {
      const expired=checked(await admin.from('nyay_private_files').select('id,owner_id,bucket_id,storage_path').in('metadata->>kind',['agent_document_original','agent_document_page']).lt('created_at',new Date(Date.now()-24*3600_000).toISOString()).limit(10))||[]
      for(const file of expired) {
        if(file.bucket_id!=='nyay-case-evidence'||!file.storage_path.startsWith(file.owner_id+'/'))continue
        const removed=await admin.storage.from(file.bucket_id).remove([file.storage_path])
        if(!removed.error)await admin.from('nyay_private_files').delete().eq('id',file.id).eq('owner_id',file.owner_id)
      }
    },
  }
}
