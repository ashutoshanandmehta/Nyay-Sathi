export interface CaseDocument {id:string;filename:string;extracted_text:string;consent_status:string;metadata?:Record<string,unknown>;version?:number}
export interface DocumentExcerpt {id:string;filename:string;extracted_text:string;consent_status:string;evidence_id:string;page?:number;span:string}
const words=(s:string)=>new Set((s.toLowerCase().match(/[\p{L}\p{M}\p{N}]{3,}/gu)||[]).slice(0,100))

// Select complete bounded spans from all consented case documents, not simply
// their opening characters. Page/offset/version remain part of the citation ID.
export function selectDocumentExcerpts(documents:CaseDocument[],query:string,selectedIds:string[]=[],limit=6):DocumentExcerpt[] {
  const terms=words(query)
  const chunks:Array<{item:DocumentExcerpt;score:number}>=[]
  for(const document of documents) {
    if(document.consent_status!=='consented') continue
    const text=document.extracted_text||''
    const pages=Array.isArray(document.metadata?.pages)?document.metadata!.pages as Array<{page:number;start:number;end:number}>:[{page:0,start:0,end:text.length}]
    for(const page of pages) {
      for(let start=page.start;start<Math.min(page.end,text.length);start+=1000) {
        const end=Math.min(start+1200,page.end,text.length)
        const excerpt=text.slice(start,end)
        if(!excerpt.trim()) continue
        const tokens=words(excerpt)
        const relevance=[...terms].filter(t=>tokens.has(t)).length
        chunks.push({score:relevance*10+(selectedIds.includes(document.id)?3:0)+(start===0?1:0),item:{
          id:document.id,filename:document.filename,extracted_text:excerpt,consent_status:document.consent_status,
          evidence_id:`document:${document.id}:v${document.version||1}:p${page.page||0}:s${start}`,
          ...(page.page?{page:page.page}:{}),span:`${start}:${end}`,
        }})
      }
    }
  }
  return chunks.sort((a,b)=>b.score-a.score).slice(0,limit).map(c=>c.item)
}
