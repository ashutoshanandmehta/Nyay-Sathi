import { unzipSync } from 'fflate'

export interface PreparedPage {page:number;text:string;image?:Blob;image_file_id?:string;method:'pdf_text'|'image'|'docx_text'|'plain_text'|'not_processed'}
export interface DocumentPreparation {pages:PreparedPage[];page_count:number;limitations:string[]}
const MAX_TEXT=180_000
export const MAX_VISUAL_PAGES=2

async function normalizedImage(blob:Blob):Promise<Blob> {
  const image=await createImageBitmap(blob,{imageOrientation:'from-image'})
  try {
    const ratio=Math.min(1,1600/Math.max(image.width,image.height))
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(image.width*ratio));canvas.height=Math.max(1,Math.round(image.height*ratio))
    const context=canvas.getContext('2d');if(!context)throw new Error('Could not prepare the image. Please use a supported browser.')
    context.fillStyle='white';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height)
    const result=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Could not prepare image')),'image/jpeg',0.9))
    if(result.size>1_000_000) throw new Error('Image remains too large. Crop the relevant area and try again.')
    return result
  } finally {image.close()}
}

export function extractDocx(bytes:Uint8Array):string {
  if(bytes.byteLength>5*1024*1024)throw new Error('DOCX processing is limited to 5 MB. Export a PDF or upload the relevant pages.')
  let total=0,entries=0,unsafe=false
  const files=unzipSync(bytes,{filter:file=>{
    entries++;total+=file.originalSize
    if(entries>5000 || total>20*1024*1024 || /vbaProject|embeddings\/|\.exe$/i.test(file.name)) unsafe=true
    return file.name==='word/document.xml' && file.originalSize<=2*1024*1024
  }})
  if(unsafe || !files['word/document.xml'])throw new Error('This DOCX contains unsupported embedded content or exceeds safe extraction limits. Use a PDF instead.')
  const xml=new TextDecoder().decode(files['word/document.xml'])
  if(xml.length>2*1024*1024 || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsafe DOCX XML rejected.')
  const doc=new DOMParser().parseFromString(xml,'application/xml')
  if(doc.querySelector('parsererror'))throw new Error('This DOCX could not be read.')
  return Array.from(doc.getElementsByTagNameNS('*','p')).map(p=>Array.from(p.getElementsByTagNameNS('*','t')).map(t=>t.textContent||'').join('')).join('\n')
}

export async function prepareDocument(file:File,onStage?:(stage:string)=>void):Promise<DocumentPreparation> {
  if(file.size>15*1024*1024)throw new Error('Documents are limited to 15 MB. Upload the relevant pages or a smaller copy.')
  const name=file.name.toLowerCase()
  onStage?.('Reading document')
  if(file.type.startsWith('image/') || /\.(png|jpe?g|webp)$/.test(name)) return {pages:[{page:1,text:'',method:'image',image:await normalizedImage(file)}],page_count:1,limitations:[]}
  if(name.endsWith('.docx')) {
    const text=extractDocx(new Uint8Array(await file.arrayBuffer()))
    if(text.length>MAX_TEXT)throw new Error('Document text exceeds the processing limit. Upload the relevant sections.')
    return {pages:[{page:1,text,method:'docx_text'}],page_count:1,limitations:['DOCX text and tables were extracted. Embedded images and Word page numbers are not analyzed; use PDF for exact pages.']}
  }
  if(file.type==='application/pdf' || name.endsWith('.pdf')) {
    const {readPdf}=await import('./document-pdf')
    return readPdf(file,onStage)
  }
  if(!name.endsWith('.txt') && file.type!=='text/plain')throw new Error('Supported: PDF, PNG, JPEG, WebP, DOCX and TXT.')
  const text=await file.text()
  if(text.length>MAX_TEXT)throw new Error('Text exceeds the processing limit. Upload a smaller relevant section.')
  return {pages:[{page:1,text,method:'plain_text'}],page_count:1,limitations:[]}
}
