import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ArrowUpRight, Mic, Paperclip, X } from 'lucide-react'
import { api } from '../api'
import { CHAT_COPY, LANGUAGE_TAG, STARTER_CARDS, WELCOME_CONTENT } from '../language'
import type { Language } from '../types'
import { prewarm, startLiveTranscription, type LiveRecording, type VoiceState } from '../voice'
import { TopicIllustration } from './NyayArt'
import './voice.css'

// A hold shorter than this is treated as an accidental tap: nothing starts, nothing is spent.
export const HOLD_MS = 250
// Space talks only from the mic button or when nothing is focused, so typing a space and
// pressing Space on other buttons keep working as usual.
const spaceTalks = (el: Element | null) => !el || el === document.body || el.classList.contains('mic-button')

const DEFAULT_ATTACHMENT_PROMPT: Record<Language, string> = {
  en: 'Please review the attached document(s) and explain how they help my case.',
  hi: 'कृपया संलग्न दस्तावेज़ों की जांच करें और बताएं कि वे मेरे मामले में कैसे मदद करते हैं।',
  hinglish: 'Please attached documents check karke batayein ki ye mere case mein kaise help karenge.',
}

export type ComposerAttachment = {
  id: string
  name: string
  status: string
  docType?: string
  qualityStatus?: string
  privacyCount?: number
}

export default function Composer({disabled, allowDraftWhileBusy=false, initial='', initialAttachments=[], conversationId, caseId, resolveUploadTarget, onSend, onUpload, onRemove, onDraftChange, welcome=false, language='en', suspended=false}:{
  welcome?:boolean;disabled:boolean;allowDraftWhileBusy?:boolean;initial?:string;initialAttachments?:ComposerAttachment[];conversationId?:string;caseId?:string;language?:Language;suspended?:boolean;
  resolveUploadTarget?: () => Promise<string>;
  onDraftChange?:(text:string)=>void;onSend:(text:string,attachmentIds?:string[])=>Promise<boolean>;onUpload:(id:string,name:string,status:string,conversationId:string)=>void;onRemove?:(id:string)=>void
}) {
  const [text,setText]=useState(initial), [uploading,setUploading]=useState(false), [dragging,setDragging]=useState(false)
  const [documentStage,setDocumentStage]=useState('')
  const [attachments,setAttachments]=useState<ComposerAttachment[]>(initialAttachments), [error,setError]=useState('')
  const [voice,setVoice]=useState<VoiceState|'idle'>('idle'), [live,setLive]=useState({final:'',partial:''})
  const [level,setLevel]=useState(0), [seconds,setSeconds]=useState(0), [hint,setHint]=useState('')
  const input=useRef<HTMLTextAreaElement>(null)
  const uploadingFiles = useRef(false)
  // 'pending' = pressed but under HOLD_MS; 'active' = recording started (or starting).
  const phase=useRef<'idle'|'pending'|'active'>('idle'), holdTimer=useRef(0), held=useRef(false)
  const recording=useRef<Promise<LiveRecording|null>|null>(null)
  const copy = CHAT_COPY[language]
  const currentContent = WELCOME_CONTENT[language]
  useEffect(()=>{ if(!suspended&&input.current){ input.current.style.height='auto'; input.current.style.height=Math.min(input.current.scrollHeight,180)+'px' } },[text,suspended])
  useEffect(() => { onDraftChange?.(text) }, [text, onDraftChange])
  useEffect(()=>{ if(voice!=='listening')return; setSeconds(0); const t=setInterval(()=>setSeconds(s=>s+1),1000); return ()=>clearInterval(t) },[voice])
  const canSend = (Boolean(text.trim()) || attachments.length > 0) && !disabled && !uploading && voice === 'idle'
  async function submit() {
    if (!canSend) return
    const raw = text.trim()
    const snapshot = raw || DEFAULT_ATTACHMENT_PROMPT[language]
    const files = attachments
    setError('')
    setText('')
    setAttachments([])
    try {
      const ok = await (files.length ? onSend(snapshot, files.map(file => file.id)) : onSend(snapshot))
      if (!ok) {
        setText(current => current || raw)
        setAttachments(files)
      }
    } catch {
      setText(current => current || raw)
      setAttachments(files)
      setError(copy.sendError)
    }
  }
  async function uploadFiles(fileList: FileList | File[] | null | undefined) {
    const files = Array.from(fileList || []).filter(Boolean)
    if (!files.length || disabled || uploadingFiles.current) return
    uploadingFiles.current = true
    setUploading(true)
    setError('')
    try {
      const targetCaseId = conversationId || caseId || await resolveUploadTarget?.()
      if (!targetCaseId) return
      for (const file of files) {
        const item = await api.upload(targetCaseId, file, setDocumentStage)
        setAttachments(current => [
          ...current,
          {
            id: item.id,
            name: item.filename,
            status: item.analysis_status || item.extraction_status,
            docType: item.analysis?.document_type,
            qualityStatus: item.analysis?.quality_status,
            privacyCount: item.analysis?.privacy_flags?.length || 0,
          },
        ])
        onUpload(item.id, item.filename, item.analysis_status || item.extraction_status, targetCaseId)
        if(item.analysis_status==='failed')setError('The file was saved, but analysis was not confirmed. Review or correct its text in Your case.')
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      uploadingFiles.current = false
      setUploading(false)
      setDocumentStage('')
    }
  }
  function handlePaste(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const items = Array.from(e.clipboardData?.items || [])
    const pastedFiles = items
      .filter(it => it.kind === 'file')
      .map(it => it.getAsFile())
      .filter((f): f is File => Boolean(f))
    if (pastedFiles.length) {
      e.preventDefault()
      void uploadFiles(pastedFiles)
    }
  }
  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    setDragging(false)
    if (disabled || uploading) return
    if (e.dataTransfer?.files?.length) void uploadFiles(e.dataTransfer.files)
  }

  function reset(){ phase.current='idle'; recording.current=null; setVoice('idle'); setLive({final:'',partial:''}); setLevel(0) }
  function press(){
    if(disabled||phase.current!=='idle')return
    held.current=true; phase.current='pending'; setHint(''); setError('')
    holdTimer.current=window.setTimeout(()=>{ if(held.current)begin() },HOLD_MS)
  }
  function begin(){
    phase.current='active'
    recording.current=startLiveTranscription({
      onText:(final,partial)=>setLive({final,partial}),
      onState:setVoice,
      onLevel:setLevel,
      onLimit:release,
    }).catch(()=>{ setError(copy.microphoneUnavailable); reset(); return null })
  }
  function release(){
    if(!held.current)return
    held.current=false
    if(phase.current==='pending'){ clearTimeout(holdTimer.current); phase.current='idle'; setHint(copy.micLabel); return }
    if(phase.current==='active')void finish()
  }
  async function finish(){
    const recorder=await recording.current
    if(!recorder)return
    try{
      const transcript=await recorder.stop()
      if(transcript){
        setText(current=>current?`${current}\n${transcript}`:transcript)
        requestAnimationFrame(()=>{ const box=input.current; if(box){ box.focus(); box.setSelectionRange(box.value.length,box.value.length) } })
      }else setError(copy.noSpeech)
    }catch{ setError(copy.transcriptionFailed) }
    finally{ reset() }
  }
  async function cancel(){
    held.current=false; clearTimeout(holdTimer.current)
    const recorder=await recording.current
    recorder?.cancel(); reset()
  }

  // Space to talk; Esc cancels; leaving the window finishes and keeps what was said.
  const handlers=useRef({press,release,cancel}); handlers.current={press,release,cancel}
  useEffect(()=>{
    if(suspended){ handlers.current.release(); return }
    const down=(e:KeyboardEvent)=>{
      if(e.key==='Escape'&&phase.current!=='idle'){ e.preventDefault(); void handlers.current.cancel(); return }
      if(e.code!=='Space'||!spaceTalks(document.activeElement))return
      e.preventDefault()
      if(!e.repeat)handlers.current.press()
    }
    const up=(e:KeyboardEvent)=>{ if(e.code==='Space'&&held.current){ e.preventDefault(); handlers.current.release() } }
    const leave=()=>{ if(held.current)handlers.current.release() }
    const hidden=()=>{ if(document.visibilityState==='hidden')leave() }
    window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',leave);document.addEventListener('visibilitychange',hidden)
    return ()=>{window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',leave);document.removeEventListener('visibilitychange',hidden)}
  },[suspended])

  const busy=voice!=='idle'
  const status = uploading ? documentStage || copy.uploading
    : voice === 'connecting' ? copy.connecting
    : voice === 'listening' ? `${copy.listening} ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')} · ${copy.release}`
    : voice === 'finishing' ? copy.finishing
    : error || (!welcome && hint)
  function useStarter(prompt: string) {
    setText(current => current.trim() ? `${current.trimEnd()}\n${prompt}` : prompt)
    requestAnimationFrame(() => {
      const box = input.current
      if (!box) return
      box.focus()
      box.setSelectionRange(box.value.length, box.value.length)
    })
  }
  const micButton = (
      <button type="button" className={`icon-button mic-button ${voice} ${welcome ? 'welcome-mic-pill' : ''}`} disabled={disabled||voice==='finishing'}
        aria-label={copy.micLabel} title={copy.micLabel}
        style={{['--level' as string]:level}}
        onPointerEnter={()=>{void prewarm()}}
        onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture?.(e.pointerId);press()}}
        onPointerUp={release} onPointerCancel={release}
        onContextMenu={e=>e.preventDefault()} onKeyDown={e=>{if(e.key==='Enter'&&!e.repeat){e.preventDefault();press()}}}
        onKeyUp={e=>{if(e.key==='Enter'){e.preventDefault();release()}}}>
        <Mic size={19} aria-hidden="true" />
        {welcome && <span className="mic-pill-label">{language === 'hi' ? 'बोलें' : language === 'hinglish' ? 'Bolein' : 'Speak'}</span>}
      </button>
  )
  const feedback = status && <div className={`composer-status ${error && !busy && !uploading ? 'error' : ''}`} role="status">{status}</div>
  return <div className={`composer-wrap ${welcome?'welcome-composer':''}`} lang={LANGUAGE_TAG[language]}>
    {attachments.length>0&&<div className="attachment-row">{attachments.map(a=><span className={`chip ${a.qualityStatus==='blurry_or_cropped'||a.qualityStatus==='unreadable'?'chip-warn':''}`} key={a.id}>
      {a.name} · {a.status==='complete'||a.status==='vision_complete'?'Ready':a.status.replaceAll('_',' ')}
      {a.docType&&a.docType!=='other'&&<span className="chip-type">{a.docType.replaceAll('_',' ')}</span>}
      {a.privacyCount? <span className="chip-pii" title="Contains personal IDs; kept private">PII</span> : null}
      <button aria-label={`Remove ${a.name}`} onClick={()=>{setAttachments(x=>x.filter(v=>v.id!==a.id));onRemove?.(a.id)}}><X size={13}/></button>
    </span>)}</div>}
    {busy && (live.final || live.partial) && <div className="voice-live" aria-live="polite">{live.final}{live.partial && <em> {live.partial}</em>}</div>}
    <div
      className={`composer ns-glass-composer ${busy?'recording':''} ${dragging?'dragging':''}`}
      onDragOver={e=>{e.preventDefault();if(!disabled&&!uploading)setDragging(true)}}
      onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setDragging(false)}}
      onDrop={handleDrop}
    >
      <label className="icon-button attachment-control" title={copy.attach}>
        <Paperclip size={19} aria-hidden="true" />
        <input className="attachment-input" type="file" multiple aria-label={copy.attach} disabled={disabled||uploading} accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.txt" onChange={e=>{void uploadFiles(e.target.files);e.target.value=''}}/>
      </label>
      <textarea ref={input} value={text} disabled={disabled && !allowDraftWhileBusy} placeholder={currentContent.placeholder} aria-label={copy.message} rows={1}
        onFocus={()=>{void prewarm()}}
        onPaste={handlePaste}
        onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit()}}}/>
      {micButton}
      <button type="button" className="send" disabled={!canSend} aria-label={copy.send} onClick={submit}><ArrowUp size={19}/></button>
    </div>
    {feedback}
    <small className="document-retention-note">Files: PDF, images, DOCX or TXT. Up to 50 PDF text pages and 2 visual pages per upload. Originals expire after 24 hours; extracted text stays in your case.</small>
    {welcome && <section className="common-problems" aria-labelledby="common-problems-title">
      <div className="bento-section-head">
        <h2 id="common-problems-title">{currentContent.problemTitle}</h2>
        <span className="bento-section-sub">{currentContent.problemSub}</span>
      </div>
      <div className="starters bento-grid">
        {STARTER_CARDS.map(({ art, title, hint, text: prompt }) => (
          <button
            key={prompt.en}
            type="button"
            className="bento-card"
            disabled={disabled || uploading || busy}
            onClick={() => useStarter(prompt[language])}
          >
            <div className="bento-card-top">
              <TopicIllustration kind={art} size={42} />
              <ArrowUpRight size={16} className="bento-arrow" aria-hidden="true" />
            </div>
            <div className="bento-card-copy">
              <strong className="starter-title">{title[language]}</strong>
              <span className="bento-card-hint">{hint[language]}</span>
            </div>
          </button>
        ))}
      </div>
    </section>}
    <footer className="fine-print">{copy.disclaimer}</footer>
  </div>
}
