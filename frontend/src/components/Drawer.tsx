import {
  AlertTriangle,
  ArrowDown,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Database,
  ExternalLink,
  FileDown,
  FileText,
  GitBranch,
  ListTree,
  Lock,
  Paperclip,
  Scale,
  Send,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { AgentWorkflow, Detail, EscalationBundle, KnowledgeBase, Source } from '../types'
import { api } from '../api'
import { SECTION_ICONS } from '../icons'
import JourneyPanel from './JourneyPanel'
import DraftEditor from './DraftEditor'

export function Drawer({title,onClose,children,hideHeader=false}:{title:string;onClose:()=>void;children:React.ReactNode;hideHeader?:boolean}){return <div className="panel-backdrop" onMouseDown={e=>{if(e.currentTarget===e.target)onClose()}}><aside className="panel">{!hideHeader&&<header><h2>{title}</h2><button onClick={onClose} aria-label="Close panel"><X/></button></header>}{children}</aside></div>}
// A bare site root means the exact document is not linked; say so instead of implying it opens.
const isSiteRoot=(url:string)=>{try{return new URL(url).pathname.replace(/\/+$/,'')===''}catch{return false}}
export function Sources({sources,focus}:{sources:Source[];focus?:number}){
  const list=useRef<HTMLDivElement>(null)
  useEffect(()=>{if(focus)list.current?.querySelector(`[data-citation="${focus}"]`)?.scrollIntoView?.({block:'start',behavior:'smooth'})},[focus,sources])
  return <div ref={list} className="panel-content source-list">{sources.map(s=>{
    const isOfficial = s.origin === 'official_pack' || s.source_type === 'indian_official'
    const isCertified = s.verification_status === 'official_origin_pending_answer_review'
    const OriginIcon = isOfficial ? SECTION_ICONS.official_source : isCertified ? SECTION_ICONS.certified_source : SECTION_ICONS.web_source
    return <section key={s.passage_id} data-citation={s.citation_number} className={focus&&s.citation_number===focus?'source-focused':undefined}>
      <div className="source-type">
        <OriginIcon size={13} aria-hidden="true" style={{ color: isOfficial ? 'var(--jade-ink)' : 'var(--muted)', flexShrink: 0 }} />
        <span>{s.origin==='official_pack'?'Official source excerpt and context · not reviewed by a lawyer':s.source_type==='indian_official'?'Indian official origin · applicability assessed per claim':s.source_type==='foreign_official'?'Foreign official origin · Indian applicability not established':s.origin==='web'?(s.verification_status==='official_origin_pending_answer_review'?'Official origin · applicability needs review':'Public source · authority not verified'):'Saved official source'}</span>
      </div>
      <h3>{s.citation_number?<span className="citation-badge" aria-label={`Source ${s.citation_number}`}>{s.citation_number}</span>:null}{s.title}</h3>
      <b>{s.locator}</b>
      <blockquote>{s.text}</blockquote>
      <p className="limitation">{s.limitations}</p>
      <small>Retrieved {(() => { const d = new Date(s.retrieved_at); return Number.isNaN(d.getTime()) ? s.retrieved_at : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) })()}{s.effective_date?` · Effective ${s.effective_date}`:''}{s.origin==='web'&&!s.effective_date?' · Effective date unknown':''}</small>
      <a href={s.canonical_url} target="_blank" rel="noreferrer">{isSiteRoot(s.canonical_url)?'Website home page (exact document not linked)':'Open source page'} <ExternalLink size={14}/></a>
    </section>
  })}</div>
}
const readable=(value:unknown)=>typeof value==='string'?value:JSON.stringify(value)
const humanLabel=(value:string)=>value.replaceAll('_',' ').replace(/^./,v=>v.toUpperCase())
const factStatus=(status:string)=>({user_allegation:'You said',user_confirmed:'Confirmed',document_statement:'From a document',assistant_inference:'Needs review'}[status]||humanLabel(status))
const factStatusClass=(status:string)=>{
  if(status==='user_confirmed'||status==='document_statement')return 'confirmed'
  if(status==='user_allegation')return 'reported'
  return 'warning'
}

function formatDocumentStatus(raw?: string): string {
  const s = (raw || '').toLowerCase()
  if (s === 'complete' || s === 'vision_complete' || s === 'ready') return 'Ready'
  if (s === 'partial') return 'Partially read'
  if (s === 'extracted') return 'Text extracted'
  if (s === 'user_corrected') return 'Text corrected'
  if (s === 'ocr_required') return 'Needs readable text'
  if (s === 'pending' || s === 'processing' || s === 'extracting' || s === 'queued') return 'Reading document'
  if (s === 'failed' || s === 'error' || s === 'needs_review') return 'Needs review'
  return 'Not analyzed'
}

function EvidencePreview({attachment,caseId,onRefresh}:{attachment:Detail['attachments'][number];caseId:string;onRefresh?:()=>void}){
  const [text,setText]=useState(attachment.extracted_text),[status,setStatus]=useState(''),[saving,setSaving]=useState(false),[reanalyzing,setReanalyzing]=useState(false)
  const [consent,setConsent]=useState<'consented'|'withheld'>(attachment.consent_status||'consented')
  const [previewFailed,setPreviewFailed]=useState(false)
  const [previewUrl,setPreviewUrl]=useState(''),[previewOpen,setPreviewOpen]=useState(false)
  useEffect(()=>{
    if(!previewOpen)return
    let current=true
    void api.attachmentPreview(caseId,attachment.id).then(result=>{if(current){setPreviewUrl(result.url);setPreviewFailed(false)}}).catch(()=>{if(current)setPreviewFailed(true)})
    return ()=>{current=false}
  },[previewOpen,caseId,attachment.id,attachment.version])
  const metadata=JSON.parse(attachment.metadata_json||'{}') as {pages?:{page:number;start:number;end:number;method?:string}[];embedded_instructions_untrusted?:boolean}
  const analysis=attachment.analysis
  const canPreview=attachment.mime_type.startsWith('image/')||attachment.mime_type==='application/pdf'
  const statusLabel=formatDocumentStatus(attachment.analysis_status||attachment.extraction_status)
  async function save(){setSaving(true);try{await api.correctAttachment(caseId,attachment.id,text);setStatus('Correction saved and document re-analyzed. Dependent drafts need review.');onRefresh?.()}catch(error){setStatus((error as {textSaved?:boolean}).textSaved?'Correction saved; analysis was not confirmed. Review the saved text.':'Could not save. Your changes remain here.')}finally{setSaving(false)}}
  async function reanalyze(){setReanalyzing(true);setStatus('');try{await api.reanalyzeAttachment(caseId,attachment.id);setStatus('Document intelligence refreshed.');onRefresh?.()}catch{setStatus('Could not re-analyze right now.')}finally{setReanalyzing(false)}}
  async function toggleConsent(){
    const next=consent==='consented'?false:true
    try{const res=await api.setAttachmentConsent(caseId,attachment.id,next);setConsent(res.consent_status);onRefresh?.()}catch{setStatus('Could not update document privacy setting.')}
  }
  return <details className="evidence-preview" onToggle={e=>setPreviewOpen(e.currentTarget.open)}><summary>
    <span className="evidence-summary-top">
      <span>{attachment.filename}</span>
      {analysis?.document_type&&analysis.document_type!=='other'&&<span className="doc-type-badge">{humanLabel(analysis.document_type)}</span>}
    </span>
    <small>
      <span>{statusLabel}</span>
      {' · '}
      <span>{consent==='consented'?'AI analysis permitted':'Withheld from AI'}</span>
      {metadata.pages?.length?` · ${metadata.pages.length} page${metadata.pages.length===1?'':'s'}`:''}
      {analysis?.quality_status&&analysis.quality_status!=='legible'?` · ${humanLabel(analysis.quality_status)}`:''}
    </small>
  </summary>
    <div className="workspace-inline-row">
      <span className="muted">AI access to this file: <b>{consent==='consented'?'Permitted':'Withheld'}</b></span>
      <div className="doc-action-group">
        <button type="button" disabled={reanalyzing} onClick={reanalyze}>{reanalyzing?'Analyzing…':'Re-analyze'}</button>
        <button type="button" onClick={toggleConsent}>{consent==='consented'?'Withhold from AI':'Allow AI analysis'}</button>
      </div>
    </div>
    {canPreview&&!previewFailed&&previewUrl&&<div className="doc-preview-thumb-wrap">
      {attachment.mime_type==='application/pdf'?<a href={previewUrl} target="_blank" rel="noreferrer">Open private original PDF</a>:<img className="doc-preview-thumb" src={previewUrl} alt={`Preview of ${attachment.filename}`} loading="lazy" onError={()=>setPreviewFailed(true)}/>}
    </div>}
    {previewFailed&&<p className="muted">Original preview unavailable. Temporary originals expire after 24 hours; upload the file again if needed.</p>}
    {attachment.analysis_error&&<p role="status">Analysis was not confirmed. Saved text can be reviewed or corrected below.</p>}
    {analysis&&<div className="doc-intel-card">
      {analysis.summary&&<p className="doc-intel-summary">{analysis.summary}</p>}
      {!!analysis.extracted_fields?.length&&<div className="doc-fields-grid">
        {analysis.extracted_fields.slice(0,10).map((f,idx)=><div className="doc-field-item" key={`${f.key}-${idx}`}>
          <span className="doc-field-label">{f.label}{f.page?` · p.${f.page}`:''}</span>
          <b className="doc-field-value">{f.value}</b>
        </div>)}
      </div>}
      {!!analysis.visual_cues?.length&&<div className="doc-cue-row">
        {analysis.visual_cues.map((c,idx)=><span className="doc-cue-pill" key={`${c.kind}-${idx}`} title={c.description}>{humanLabel(c.kind)} (p.{c.page})</span>)}
      </div>}
      {!!analysis.quality_notes?.length&&<div className="doc-callout warn">
        <AlertTriangle size={14} aria-hidden="true"/>
        <div>
          <b>Legibility / scan notes</b>
          <ul>{analysis.quality_notes.map((n,i)=><li key={i}>{n}</li>)}</ul>
        </div>
      </div>}
      {!!analysis.missing_information?.length&&<div className="doc-callout info">
        <b>Details not clearly visible</b>
        <ul>{analysis.missing_information.map((n,i)=><li key={i}>{n}</li>)}</ul>
      </div>}
      {!!analysis.privacy_flags?.length&&<div className="doc-callout privacy">
        <ShieldCheck size={14} aria-hidden="true"/>
        <div>
          <b>Sensitive IDs detected (kept private)</b>
          <ul>{analysis.privacy_flags.map((pf,i)=><li key={i}><b>{humanLabel(pf.kind)}</b> ({pf.masked_sample}): {pf.advice}</li>)}</ul>
        </div>
      </div>}
    </div>}
    <p className="muted">Document contents are evidence of what is written, not independent proof of every statement.</p>
    {metadata.pages?.map(page=><details key={page.page}><summary>Page {page.page}</summary><pre>{attachment.extracted_text.slice(page.start,page.end)||'No readable text on this page.'}</pre></details>)}
    <label>Review or correct extracted text<textarea aria-label={`Extracted text from ${attachment.filename}`} value={text} onChange={e=>setText(e.target.value)}/></label>
    {!text&&<p>Text could not be read. You can type the relevant details here or upload a clearer copy.</p>}
    <button disabled={saving||text===attachment.extracted_text} onClick={save}>{saving?'Saving…':'Save correction'}</button><p role="status">{status}</p>
  </details>
}

function BundleList({title,items,ordered=false}:{title:string;items:React.ReactNode[];ordered?:boolean}){
  if (!items.length) return null
  return (
    <section>
      <b>{title}</b>
      {ordered ? (
        <ol className="workspace-numbered-list">
          {items.map((item,i)=><li key={i}>{item}</li>)}
        </ol>
      ) : (
        <ul className="workspace-bullet-list">
          {items.map((item,i)=><li key={i}>{item}</li>)}
        </ul>
      )}
    </section>
  )
}

function BundleCard({bundle,caseId}:{bundle:EscalationBundle;caseId:string}){
  const [download,setDownload]=useState<{busy?:string;text?:string;error?:boolean}>({})
  async function save(format:'pdf'|'docx'){
    setDownload({busy:format})
    try{setDownload({text:`Downloaded ${await api.downloadEscalationBundle(caseId,format)}. Check your Downloads folder.`})}
    catch(e){setDownload({text:(e as Error).message,error:true})}
  }
  return <div className="bundle-card">
    <b>{bundle.escalation_recommended?'A lawyer should look at this':'Ready for a lawyer consultation'}</b>
    <BundleList title="Reasons for review" items={bundle.escalation_reasons}/>
    {bundle.executive_summary&&<section><b>Summary</b><p>{bundle.executive_summary}</p></section>}
    <BundleList title="Chronology" items={bundle.chronology.map(e=><><b>{e.date}:</b> {e.summary}</>)} ordered={true}/>
    <BundleList title="Facts stated by the client" items={bundle.stated_facts}/>
    <BundleList title="Questions for counsel" items={bundle.questions_for_counsel} ordered={true}/>
    <BundleList title="Facts to be established" items={bundle.facts_to_establish}/>
    <BundleList title="Not yet verified by Nyay Saathi" items={bundle.not_confirmed}/>
    <BundleList title="Sources relied on" items={bundle.source_backed_analysis.verified_sources.map(s=>s.canonical_url?<a href={s.canonical_url} target="_blank" rel="noreferrer">{s.title}{s.locator?` · ${s.locator}`:''}</a>:<>{s.title}{s.locator?` · ${s.locator}`:''}</>)}/>
    <BundleList title="Evidence files" items={bundle.evidence_index.map(e=>e.filename)}/>
    <BundleList title="Drafts" items={bundle.generated_drafts.map(d=>`${d.title} (version ${d.version})`)}/>
    <div className="bundle-downloads">Download for your lawyer:
      <button type="button" disabled={!!download.busy} onClick={()=>void save('pdf')}>
        <FileDown size={14} aria-hidden="true"/> {download.busy==='pdf'?'Preparing…':'PDF'}
      </button>
      <button type="button" disabled={!!download.busy} onClick={()=>void save('docx')}>
        <FileDown size={14} aria-hidden="true"/> {download.busy==='docx'?'Preparing…':'Word'}
      </button>
    </div>
    {download.text&&<small role="status" className={download.error?'bundle-error':'muted'}>{download.text}</small>}
    <small className="muted">{bundle.autonomy_notice}</small>
  </div>
}

export function CasePanel({detail,onRefresh,onImported}:{detail:Detail;onRefresh?:()=>void;onImported?:(cid:string)=>void}){
  const m=detail.case_memory, facts=Object.entries(m.facts)
  const conflicts=m.contradictions.filter(x=>!(x as {resolved?:boolean}).resolved)
  const overview=facts.filter(([k])=>!['issue_type','requested_remedy'].includes(k)).slice(0,3).map(([,v])=>v.value).join(' ')||detail.messages.find(message=>message.role==='user'&&message.content.length>20)?.content.slice(0,500)||'Tell me what happened. Your case will take shape as we chat.'
  const latestAssistant=[...detail.messages].reverse().find(x=>x.role==='assistant'&&x.status==='complete')
  const nextStep=latestAssistant?.metadata?.next_action || latestAssistant?.metadata?.resolution_blocks?.find(b=>b.block_type==='immediate_actions'||b.block_type==='recommended_route')?.content
  const stage=latestAssistant?.metadata?.case_stage || (m.journey?.outcome && m.journey.outcome !== 'unknown' ? m.journey.outcome : 'intake')

  const [actionTitle,setActionTitle]=useState(''),[actionBusy,setActionBusy]=useState(false)
  const [subChannel,setSubChannel]=useState('Grievance Officer / Portal'),[subReceipt,setSubReceipt]=useState(''),[subMsg,setSubMsg]=useState('')
  const [bundle,setBundle]=useState<EscalationBundle|null>(null),[bundleLoading,setBundleLoading]=useState(false)
  const [passphrase,setPassphrase]=useState(''),[transferJson,setTransferJson]=useState(''),[transferMsg,setTransferMsg]=useState('')
  const cid=detail.conversation.id

  const isUrgentOrCriminal =
    m.domain === 'criminal' ||
    stage.toLowerCase().includes('custody') ||
    stage.toLowerCase().includes('bail') ||
    stage.toLowerCase().includes('arrest') ||
    !!(latestAssistant?.metadata?.safety_messages?.length) ||
    !!(m.questions_for_legal_review?.length)

  async function logAction(){
    if(!actionTitle.trim()||actionBusy)return
    setActionBusy(true)
    try{await api.addUserAction(cid,actionTitle.trim(),'completed');setActionTitle('');onRefresh?.()}finally{setActionBusy(false)}
  }
  async function toggleAction(id:string,current:string){
    const next=current==='completed'?'pending':'completed'
    await api.updateUserAction(cid,id,next);onRefresh?.()
  }
  async function recordStep(step:'previewed'|'consented'|'submitted_by_user'|'receipt_captured'){
    try{await api.recordSubmissionStep(cid,subChannel,step,detail.drafts[0]?.id,subReceipt);setSubMsg(`Recorded: ${humanLabel(step)}`);onRefresh?.()}catch(e){setSubMsg((e as Error).message)}
  }
  async function loadBundle(){
    setBundleLoading(true)
    try{setBundle(await api.escalationBundle(cid))}finally{setBundleLoading(false)}
  }
  async function exportPackage(){
    try{const pkg=await api.exportTransfer(cid,passphrase);setTransferJson(JSON.stringify(pkg,null,2));setTransferMsg('Encrypted transfer package created. Save both this JSON and your passphrase.')}catch(e){setTransferMsg((e as Error).message)}
  }
  async function importPackage(){
    try{const parsed=JSON.parse(transferJson) as Record<string,unknown>;const res=await api.importTransfer(parsed,passphrase);setTransferMsg('Case restored on this device.');onImported?.(res.conversation.id)}catch(e){setTransferMsg((e as Error).message)}
  }

  const verifiedFacts=facts.filter(([,f])=>f.status==='user_confirmed'||f.status==='document_statement')
  const reportedFacts=facts.filter(([,f])=>f.status!=='user_confirmed'&&f.status!=='document_statement')

  return <div className="panel-content case-workspace">
    {/* TIER 1: IMMEDIATE PRIORITY & ORIENTATION */}
    <div className="case-version">
      <span>Private case · v{m.version}</span>
      {m.domain && <span className={`case-domain-pill ${m.domain}`}>{humanLabel(m.domain)}</span>}
      <span className="case-stage-label">Stage: {humanLabel(stage)}</span>
    </div>

    {nextStep&&<div className="next-step-banner priority">
      <CheckCircle2 size={16}/>
      <div>
        <b>Recommended next step</b>
        <p>{nextStep}</p>
      </div>
    </div>}

    {!!(conflicts.length||m.unknowns.length)&&<section className="case-attention-section">
      <h3>Needs your attention</h3>
      {conflicts.map((x,i)=><p className="workspace-warning" key={i}>{x.description||readable(x)}</p>)}
      {!!m.unknowns.length && (
        <ul className="workspace-bullet-list">
          {m.unknowns.map((x,i)=><li key={i}>{x}</li>)}
        </ul>
      )}
    </section>}

    {isUrgentOrCriminal && (
      <section className="elevated-bundle-section">
        <div className="elevated-bundle-header">
          <Scale size={16}/>
          <div>
            <b>Lawyer Escalation Summary & Documents</b>
            <small>Ready to share with an advocate or DLSA legal-aid clinic</small>
          </div>
        </div>
        {bundle ? (
          <BundleCard bundle={bundle} caseId={cid}/>
        ) : (
          <button type="button" className="workspace-btn" disabled={bundleLoading} onClick={loadBundle}>
            <Scale size={14}/> {bundleLoading?'Preparing bundle…':'Prepare Lawyer Escalation Bundle'}
          </button>
        )}
      </section>
    )}

    {/* TIER 2: THE GROUND TRUTH (FACTUAL CORE & EVIDENCE) */}
    <section className="case-overview">
      <h3>What happened</h3>
      <p>{overview}</p>
      <span className="muted">Based on your account and supplied documents.</span>
      {m.requested_remedy ? (
        <>
          <h3>What you want</h3>
          <p>{m.requested_remedy}</p>
        </>
      ) : null}
    </section>

    {!!m.events?.length&&<details className="case-section" open>
      <summary><span className="section-title-wrap"><CalendarClock size={16} aria-hidden="true"/> Timeline</span> <small>{m.events.length}</small></summary>
      <div className="workspace-numbered-timeline">
        {m.events.map((item,i)=>(
          <div className="timeline-event" key={i}>
            <span className="timeline-step-badge">{i+1}</span>
            <div className="timeline-event-body">
              <small className="timeline-date">{String(item.date||'Date to check')}</small>
              <p className="timeline-desc">{String(item.description||'')}</p>
            </div>
          </div>
        ))}
      </div>
    </details>}

    <details className="case-section" open>
      <summary><span className="section-title-wrap"><Paperclip size={16} aria-hidden="true"/> Evidence</span> <small>{detail.attachments.length}</small></summary>
      {detail.attachments.map(a=><EvidencePreview key={a.id} attachment={a} caseId={cid} onRefresh={onRefresh}/>)}
      {!detail.attachments.length&&<p className="muted">Add an invoice, FIR copy, seizure memo, or screenshot using the attachment button.</p>}
    </details>

    {!!facts.length&&<details className="case-section">
      <summary><span className="section-title-wrap"><ListTree size={16} aria-hidden="true"/> Important facts</span> <small>{facts.length}</small></summary>
      {!!verifiedFacts.length&&<p className="muted"><b>Confirmed / documentary ({verifiedFacts.length})</b> · Reported / pending check ({reportedFacts.length})</p>}
      <div className="workspace-numbered-facts">
        {facts.map(([key,fact], idx)=>(
          <div className="case-fact" key={key}>
            <span className="fact-index-badge">{idx+1}</span>
            <div className="fact-details-wrap">
              <div className="fact-head-row">
                <span className="fact-title-text">{humanLabel(key)}</span>
                <small className={`fact-badge fact-status-${factStatusClass(fact.status)}`}>{factStatus(fact.status)}</small>
              </div>
              <p className="fact-value-text">{fact.value}</p>
              {!!fact.provenance?.length&&<details><summary>Source details</summary>{fact.provenance.map((p,i)=><p className="muted" key={i}>{p.source_type==='document'?(detail.attachments.find(a=>a.id===p.source_id)?.filename||'Document'):'Your message'}{p.page?` · page ${p.page}`:''}{p.span?` · ${p.span}`:''}</p>)}</details>}
            </div>
          </div>
        ))}
      </div>
    </details>}

    {!!(m.parties?.length||m.locations?.length)&&<details className="case-section">
      <summary><span className="section-title-wrap"><Users size={16} aria-hidden="true"/> People and places</span> <small>{(m.parties?.length||0)+(m.locations?.length||0)}</small></summary>
      <ul className="workspace-bullet-list">
        {[...(m.parties||[]),...(m.locations||[])].map((item,i)=>(
          <li key={i}>
            <b>{String(item.name||item.value||'')}</b> <small className="fact-badge">{humanLabel(String(item.role||''))}</small>
          </li>
        ))}
      </ul>
    </details>}

    {/* TIER 3: DOMAIN-AWARE ACTION & PREPARATION */}
    <details className="case-section" open>
      <summary><span className="section-title-wrap"><CheckSquare size={16} aria-hidden="true"/> Action tracker</span> <small>{(detail.user_actions?.length||0)+m.actions_completed.length}</small></summary>
      <p className="muted">Record steps you took outside chat so your strategy adjusts automatically.</p>
      <div className="workspace-form-row">
        <input
          aria-label="Record completed action"
          placeholder={m.domain==='criminal'?'e.g. Visited thana, asked for FIR copy, met advocate':'e.g. Sent grievance email with order screenshot'}
          value={actionTitle}
          onChange={e=>setActionTitle(e.target.value)}
        />
        <button type="button" disabled={actionBusy||actionTitle.trim().length<2} onClick={logAction}>Add</button>
      </div>
      {detail.user_actions?.map(act=><div className="action-item" key={act.id}><label><input type="checkbox" checked={act.status==='completed'} onChange={()=>toggleAction(act.id,act.status)}/><span>{act.title}</span></label><small>{humanLabel(act.status)}</small></div>)}
      {!!m.actions_completed.length && (
        <ul className="workspace-bullet-list">
          {m.actions_completed.map((x,i)=><li key={i}><span className="completed-check">✓</span> {x}</li>)}
        </ul>
      )}
      {!!m.responses_received?.length && (
        <ul className="workspace-bullet-list">
          {m.responses_received.map((x,i)=><li key={`r${i}`}>{String(x.description||x.content||'Response recorded')}</li>)}
        </ul>
      )}
    </details>

    {!!detail.drafts.length&&<details className="case-section">
      <summary><span className="section-title-wrap"><FileText size={16} aria-hidden="true"/> Drafts</span> <small>{detail.drafts.length}</small></summary>
      {detail.drafts.map(d=><details key={d.id}><summary>{d.title} · {humanLabel(d.status)}</summary><DraftEditor draft={d} caseId={cid}/></details>)}
    </details>}

    {m.domain!=='criminal'&&m.journey&&(m.journey.events.length>0||m.journey.recommendations.length>0)&&(
      <JourneyPanel journey={m.journey} caseVersion={m.version}/>
    )}

    {!isUrgentOrCriminal && (
      <details className="case-section">
        <summary><span className="section-title-wrap"><Scale size={16} aria-hidden="true"/> Lawyer escalation bundle</span></summary>
        <p className="muted">A summary to share with a lawyer or legal-aid clinic: what happened, your facts, open questions and the sources used. It contains only what you told us and the sources shown.</p>
        <button type="button" className="workspace-btn" disabled={bundleLoading} onClick={loadBundle}><Scale size={14}/> {bundleLoading?'Preparing bundle…':'Prepare Lawyer Escalation Bundle'}</button>
        {bundle&&<BundleCard bundle={bundle} caseId={cid}/>}
        {!!m.questions_for_legal_review?.length&&m.questions_for_legal_review.map((x,i)=><p key={i}>{x}</p>)}
      </details>
    )}

    {/* TIER 4: ADMINISTRATIVE AUDIT & SYSTEM */}
    {!!detail.case_proposals?.length&&<details className="case-section"><summary>Case details awaiting review</summary><p className="muted">These are proposed details. They have not changed your saved case. Correct or restate the details in chat before using them.</p>{detail.case_proposals.map(proposal=><div key={proposal.message_id}>{proposal.base_version!==m.version&&<small className="muted">Earlier proposal — check against your latest case.</small>}{Object.entries(proposal.proposed_facts).filter(([key,fact])=>m.facts[key]?.value!==fact.value).map(([key,fact])=><p key={key}><b>{humanLabel(key)}</b>: {fact.value}</p>)}</div>)}</details>}
    {!!detail.staged_patches?.length&&<details className="case-section"><summary>Details needing clarification <small>{detail.staged_patches.length}</small></summary><p className="muted">These proposals have not changed your saved case. Correct or clarify them in chat.</p>{detail.staged_patches.map(({patch,reason})=><div className="case-fact" key={patch.patch_id}><b>{humanLabel(patch.payload.key||patch.payload.role||'Proposed detail')}</b><p>{patch.payload.value||patch.payload.description||patch.payload.name}</p><small className="muted">{reason}</small></div>)}</details>}

    <details className="case-section">
      <summary><span className="section-title-wrap"><Send size={16} aria-hidden="true"/> User-confirmed submission tracker</span> <small>{detail.submission_steps?.length||0}</small></summary>
      <p className="muted">Nyay Saathi never files, signs, or pays on your behalf. Confirm each stage yourself and store your acknowledgment reference.</p>
      <div className="workspace-stack">
        <input aria-label="Target forum or channel" value={subChannel} onChange={e=>setSubChannel(e.target.value)} placeholder="Forum / Grievance Officer"/>
        <input aria-label="Submission receipt or ticket reference" value={subReceipt} onChange={e=>setSubReceipt(e.target.value)} placeholder="Docket / NCH / Ticket number (optional)"/>
        <div className="step-buttons">
          <button type="button" onClick={()=>recordStep('previewed')}>1. Previewed</button>
          <button type="button" onClick={()=>recordStep('consented')}>2. Explicit consent</button>
          <button type="button" onClick={()=>recordStep('submitted_by_user')}>3. I submitted</button>
          <button type="button" onClick={()=>recordStep('receipt_captured')}>4. Save receipt</button>
        </div>
        {subMsg&&<small className="muted">{subMsg}</small>}
        {detail.submission_steps?.map(s=><div className="workspace-line" key={s.id}><b>{humanLabel(s.step)}</b> · {s.target_channel}{s.receipt_reference?` · Ref: ${s.receipt_reference}`:''}</div>)}
      </div>
    </details>

    <details className="case-section">
      <summary><span className="section-title-wrap"><Lock size={16} aria-hidden="true"/> Privacy, retention & device transfer</span></summary>
      <div className="workspace-stack">
        <p className="muted"><Lock size={12}/> Per-case envelope encryption: <b>{detail.encryption?.envelope_encrypted?'Active':'Local'}</b> · Auto-purge after <b>{detail.retention?.days_remaining??365} days</b> of inactivity (delete anytime from Case menu).</p>
        <label className="consent-check">
          <input type="checkbox" checked={!!detail.quality_review_consent?.opted_in} onChange={async e=>{await api.setQualityConsent(cid,e.target.checked);onRefresh?.()}}/>
          <span>Optional: allow de-identified quality review sampling (never used for cross-case training or ad profiling)</span>
        </label>
        <p className="workspace-warning">Guest warning: No phone or email is stored. Losing both this browser credential and your encrypted transfer package permanently loses access.</p>
        <input type="password" aria-label="Transfer passphrase" placeholder="Passphrase (min 8 chars)" value={passphrase} onChange={e=>setPassphrase(e.target.value)}/>
        <div className="step-buttons">
          <button type="button" disabled={passphrase.length<8} onClick={exportPackage}>Export encrypted transfer</button>
          <button type="button" disabled={passphrase.length<8||!transferJson.trim()} onClick={importPackage}>Import transfer JSON</button>
        </div>
        {transferJson&&<textarea aria-label="Encrypted transfer JSON" className="transfer-box" value={transferJson} onChange={e=>setTransferJson(e.target.value)}/>}
        {!transferJson&&<button type="button" className="text-action" onClick={()=>setTransferJson(' ')}>Paste an existing transfer package to import…</button>}
        {transferMsg&&<small className="muted">{transferMsg}</small>}
      </div>
    </details>

    <p className="case-privacy">Private to this browser. Your documents are kept outside the shared legal knowledge base.</p>
  </div>
}

type KnowledgeTab='overview'|'procedures'|'sources'|'lawyer'
export function KnowledgeBasePanel({data}:{data:KnowledgeBase}){const [tab,setTab]=useState<KnowledgeTab>('overview');const scopeList=Array.isArray(data.scope)?data.scope:[String(data.scope)];return <div className="panel-content knowledge-panel">
  <div className="knowledge-summary"><Database size={20}/><div><b>Legal Resource Library</b><span>Verified Indian statutes, procedures &amp; court precedents · Updated {data.last_checked}</span></div></div>
  <div className="knowledge-tabs" role="tablist">
    {([
      ['overview', 'Coverage'],
      ['procedures', 'Procedures'],
      ['sources', 'Official Sources'],
      ['lawyer', 'Lawyer Prep'],
    ] as [KnowledgeTab, string][]).map(([id, label])=><button role="tab" aria-selected={tab===id} className={tab===id?'active':''} onClick={()=>setTab(id)} key={id}>{label}</button>)}
  </div>
  {tab==='overview'&&<>
    <div className="review-state"><b>Official-source legal guidance</b><span>Last verified {data.last_checked}{data.jurisdictions?.length?` · ${data.jurisdictions.join(', ')}`:' · India (Central, Uttar Pradesh, Bihar)'}</span></div>
    <div className="knowledge-scope-wrapper">
      <b>Covered legal areas ({scopeList.length}):</b>
      <div className="knowledge-scope-chips">
        {scopeList.map((item, idx) => (
          <span className="scope-chip" key={idx}>
            <span className="chip-num">{idx + 1}.</span> {item.replaceAll('_', ' ')}
          </span>
        ))}
      </div>
    </div>
    <p className="knowledge-note">{data.separation_rule || 'Public legal references are strictly separated from your private case notes and uploaded documents.'}</p>
  </>}
  {tab==='procedures'&&<>
    <p className="knowledge-note">Procedures outline common authorities, required documents, and official steps. Always confirm dates and jurisdiction before filing.</p>
    {data.procedures.map(route=><details className="knowledge-card" key={route.route_id}><summary>{route.title}</summary><p><b>When it may apply:</b> {route.when_may_fit}</p><p><b>Authority:</b> {route.authority}</p><h4>Helpful details to keep ready</h4><ul>{route.required_inputs.map(x=><li key={x}>{x.replaceAll('_',' ')}</li>)}</ul><h4>Prepare and act</h4><ul>{route.instructions.map(x=><li key={x}>{x}</li>)}</ul><p><b>What may follow:</b> {route.what_happens_next}</p><p className="limitation">{route.limitations}</p></details>)}
  </>}
  {tab==='sources'&&<><h3>Verified official legal sources</h3>
  <div className="knowledge-sources">{data.sources.map(source=><section key={source.source_id}>
    <div className="source-head"><span>{source.source_type.replaceAll('_',' ')}</span><b>Official source</b></div>
    <h4>{source.title}</h4><p>{source.issuing_authority} · {source.jurisdiction}</p>
    <p className="limitation">{source.known_limitations}</p>
    <small>Verified {source.retrieved_at}{source.effective_date?` · Effective ${source.effective_date}`:''}</small>
    <a href={source.canonical_url} target="_blank" rel="noreferrer">Open official source <ExternalLink size={14}/></a>
  </section>)}</div><h3>Curated court judgments</h3>{data.selected_judgments.map(item=><section className="judgment-card" key={item.judgment_id}><b>{item.case_name}</b><span>{item.court} · {item.decision_date} · {item.citation}</span><p>{item.holding_summary}</p><blockquote>“{item.exact_excerpt}” — {item.supporting_locator}</blockquote><p><b>Important distinctions:</b> {item.important_distinctions.join(' · ')}</p><p className="limitation">{item.use_rule} {item.treatment_status}.</p><a href={item.official_url} target="_blank" rel="noreferrer">Open official judgment <ExternalLink size={14}/></a></section>)}</>}
  {tab==='lawyer'&&<>
    <h3>Lawyer briefing checklist</h3><ol className="pack-list">{data.lawyer_preparation.pack_sections.map(item=><li key={item}>{item.replaceAll('_',' ')}</li>)}</ol>
    <h3>Questions to ask an advocate</h3><ol className="pack-list">{data.lawyer_preparation.consultation_questions.map((item, idx)=><li key={idx}>{item}</li>)}</ol>
    <h3>Drafting checklists</h3>{data.templates.map(item=><details className="knowledge-card" key={item.template_id}><summary>{item.title}</summary><p><b>Sections:</b> {item.sections.join(' · ').replaceAll('_',' ')}</p><p><b>Confirm first:</b> {item.required_confirmations.join(' · ').replaceAll('_',' ')}</p><p className="limitation"><b>Never guess:</b> {item.must_not_invent.join(' · ')}</p></details>)}
    <h3>Official legal aid &amp; portals</h3>{data.referrals.map(item=><section className="referral-card" key={item.referral_id}><b>{item.title}</b><p>{item.provider}</p><p>Services described: {item.services_described.join(' · ')}</p><p className="limitation">Please note: {item.do_not_promise.join(' · ')}</p><a href={item.official_url} target="_blank" rel="noreferrer">Open official guidance <ExternalLink size={14}/></a></section>)}
  </>}
</div>}

const arrow=<ArrowDown className="flow-arrow" size={16} aria-hidden/>
const HOW_IT_WORKS_STEPS = [
  {
    id: 'understand',
    label: '1. Understand your situation',
    detail: 'Reads your question, timeline, state, and any documents you explicitly allow it to review.',
  },
  {
    id: 'research',
    label: '2. Check applicable Indian laws',
    detail: 'Searches verified Indian statutes, state revenue and citizen-service rules, practical procedures, and court precedents.',
  },
  {
    id: 'verify',
    label: '3. Verify accuracy & highlight limits',
    detail: 'Checks statutory citations, effective dates, and urgent safety helplines, and flags anything that needs confirmation.',
  },
  {
    id: 'guide',
    label: '4. Provide clear, actionable steps',
    detail: 'Shares plain-language guidance, official portals, free legal aid options, and document checklists in English or Hindi.',
  },
]
const HOW_IT_WORKS_COMMITMENTS = [
  'Your case details and uploaded documents remain private to your account and are never mixed into the public legal library.',
  'When an incident date or state-specific rule is uncertain, NyaySaathi states the limitation clearly instead of guessing.',
  'NyaySaathi provides legal information and procedural guidance — it is not a substitute for representation by a qualified advocate.',
]

export function AgentWorkflowPanel({data}:{data?:AgentWorkflow | null}){
  const steps = data?.steps?.length ? data.steps : HOW_IT_WORKS_STEPS
  const commitments = data?.commitments?.length ? data.commitments : HOW_IT_WORKS_COMMITMENTS
  return <div className="panel-content workflow-panel">
    <div className="case-version">How NyaySaathi prepares legal guidance</div>
    <p className="workflow-intro">Every response follows a straightforward four-step process focused on verified Indian legal sources and citizen safety.</p>
    <div className="flow-map">
      {steps.map((step, index) => (
        <div key={step.id}>
          {index > 0 && arrow}
          <div className={`flow-node ${step.id === 'verify' ? 'verify' : ''}`}>
            {step.id === 'verify' ? <ShieldCheck size={17} /> : step.id === 'research' ? <Database size={17} /> : <GitBranch size={17} />}
            <div>
              <b>{step.label}</b>
              <span>{step.detail}</span>
            </div>
          </div>
        </div>
      ))}
    </div>
    <h3>Privacy &amp; accuracy commitments</h3>
    <ul className="pack-list">
      {commitments.map((item, idx) => <li key={idx}>{item}</li>)}
    </ul>
  </div>
}
