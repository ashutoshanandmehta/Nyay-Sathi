import { getDocument, GlobalWorkerOptions, OPS } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import type { DocumentPreparation,PreparedPage } from './document-preparation'
import { MAX_VISUAL_PAGES } from './document-preparation'

GlobalWorkerOptions.workerSrc=workerUrl

export async function readPdf(file:File,onStage?:(stage:string)=>void):Promise<DocumentPreparation> {
  // Core text/render APIs do not execute document JavaScript or embedded actions.
  const task=getDocument({data:new Uint8Array(await file.arrayBuffer()),useSystemFonts:true})
  const pdf=await task.promise
  const pages:PreparedPage[]=[],limitations:string[]=[]
  let visuals=0,totalText=0
  try {
    if(pdf.numPages>50)throw new Error('PDFs are limited to 50 pages. Upload the relevant pages.')
    for(let n=1;n<=pdf.numPages;n++) {
      onStage?.(`Reading page ${n} of ${pdf.numPages}`)
      const page=await pdf.getPage(n)
      const content=await page.getTextContent()
      const text=content.items.map(item=>'str' in item?item.str+('hasEOL' in item&&item.hasEOL?'\n':' '):'').join('').trim()
      totalText+=text.length
      if(totalText>180_000)throw new Error('PDF text exceeds the processing limit. Upload the relevant sections.')
      // A substantial image may contain a screenshot, signature or missing text
      // even when the page has a text layer. Keep its visual coverage explicit.
      const operators=await page.getOperatorList()
      const hasImage=operators.fnArray.some(op=>[OPS.paintImageXObject,OPS.paintInlineImageXObject,OPS.paintImageMaskXObject].includes(op))
      if((text.length<40 || hasImage) && visuals<MAX_VISUAL_PAGES) {
        const base=page.getViewport({scale:1})
        const view=page.getViewport({scale:Math.min(2,1600/Math.max(base.width,base.height))})
        const canvas=document.createElement('canvas');canvas.width=Math.ceil(view.width);canvas.height=Math.ceil(view.height)
        const context=canvas.getContext('2d');if(!context)throw new Error('PDF preview is unavailable in this browser.')
        await page.render({canvas,canvasContext:context,viewport:view}).promise
        const image=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error('Could not render PDF page')),'image/jpeg',0.9))
        if(image.size>1_000_000)throw new Error('A PDF page is too large to analyze safely. Upload a crop of the relevant area.')
        pages.push({page:n,text,method:'image',image});visuals++
      } else {
        pages.push({page:n,text,method:text.length>=40?'pdf_text':'not_processed'})
        if(text.length<40 || hasImage) limitations.push(`Page ${n}: visual content was not analyzed. Only ${MAX_VISUAL_PAGES} visual pages are processed per upload; upload remaining pages separately.`)
      }
      page.cleanup()
    }
    return {pages,page_count:pdf.numPages,limitations}
  } finally {await task.destroy()}
}
