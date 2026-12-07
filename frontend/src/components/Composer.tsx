import { useEffect, useRef, useState } from 'react'
import { ArrowUp, ChevronRight, Mic, Paperclip, X } from 'lucide-react'
import { api } from '../api'
import { CHAT_COPY, LANGUAGE_TAG, STARTER_CARDS, WELCOME_CONTENT } from '../language'
import type { Language } from '../types'
import { prewarm, startLiveTranscription, type LiveRecording, type VoiceState } from '../voice'
import './voice.css'

// A hold shorter than this is treated as an accidental tap: nothing starts, nothing is spent.
export const HOLD_MS = 250
// Space talks only from the mic button or when nothing is focused, so typing a space and
// pressing Space on other buttons keep working as usual.
const spaceTalks = (el: Element | null) => !el || el === document.body || el.classList.contains('mic-button')

export type ComposerAttachment = { id: string; name: string; status: string }

export default function Composer({disabled, initial='', initialAttachments=[], conversationId, onSend, onUpload, onRemove, onDraftChange, welcome=false, language='en', suspended=false}:{
  welcome?:boolean;disabled:boolean;initial?:string;initialAttachments?:ComposerAttachment[];conversationId?:string;language?:Language;suspended?:boolean;
  onDraftChange?:(text:string)=>void;onSend:(text:string,attachmentIds?:string[])=>Promise<boolean>;onUpload:(id:string,name:string,status:string)=>void;onRemove?:(id:string)=>void
}) {
  const [text,setText]=useState(initial), [uploading,setUploading]=useState(false)
  const [attachments,setAttachments]=useState(initialAttachments), [error,setError]=useState('')
  const [voice,setVoice]=useState<VoiceState|'idle'>('idle'), [live,setLive]=useState({final:'',partial:''})
  const [level,setLevel]=useState(0), [seconds,setSeconds]=useState(0), [hint,setHint]=useState('')
  const input=useRef<HTMLTextAreaElement>(null)
  // 'pending' = pressed but under HOLD_MS; 'active' = recording started (or starting).
  const phase=useRef<'idle'|'pending'|'active'>('idle'), holdTimer=useRef(0), held=useRef(false)
  const recording=useRef<Promise<LiveRecording|null>|null>(null)
  const copy = CHAT_COPY[language]
  const currentContent = WELCOME_CONTENT[language]
  useEffect(()=>{ if(!suspended&&input.current){ input.current.style.height='auto'; input.current.style.height=Math.min(input.current.scrollHeight,180)+'px' } },[text,suspended])
  useEffect(() => { onDraftChange?.(text) }, [text, onDraftChange])
  useEffect(()=>{ if(voice!=='listening')return; setSeconds(0); const t=setInterval(()=>setSeconds(s=>s+1),1000); return ()=>clearInterval(t) },[voice])
  async function submit() {
    if (!text.trim() || disabled || uploading || voice !== 'idle') return
    const snapshot = text.trim()
    const files = attachments
    setError('')
    setText('')
    setAttachments([])
    try {
      const ok = await (files.length ? onSend(snapshot, files.map(file => file.id)) : onSend(snapshot))
      if (!ok) {
        setText(current => current || snapshot)
        setAttachments(files)
      }
    } catch {
      setText(current => current || snapshot)
      setAttachments(files)
      setError(copy.sendError)
    }
  }
  async function upload(file?: File) {
    if (!file || disabled || !conversationId) return
    setUploading(true)
    setError('')
    try {
      const item = await api.upload(conversationId, file)
      setAttachments(current => [...current, { id: item.id, name: item.filename, status: item.extraction_status }])
      onUpload(item.id, item.filename, item.extraction_status)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setUploading(false)
    }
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
  const status = uploading ? copy.uploading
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
      <button type="button" className={`icon-button mic-button ${voice}`} disabled={disabled||voice==='finishing'}
        aria-label={copy.micLabel} title={copy.micLabel}
        style={{['--level' as string]:level}}
        onPointerEnter={()=>{void prewarm()}}
        onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture?.(e.pointerId);press()}}
        onPointerUp={release} onPointerCancel={release}
        onContextMenu={e=>e.preventDefault()} onKeyDown={e=>{if(e.key==='Enter'&&!e.repeat){e.preventDefault();press()}}}
        onKeyUp={e=>{if(e.key==='Enter'){e.preventDefault();release()}}}><Mic size={welcome?36:20}/></button>
  )
  const feedback = status && <div className={`composer-status ${error && !busy && !uploading ? 'error' : ''}`} role="status">{status}</div>
  return <div className={`composer-wrap ${welcome?'welcome-composer':''}`} lang={LANGUAGE_TAG[language]}>
    {welcome && <div className="welcome-voice">
      {micButton}
      <h2>{currentContent.voiceHeading}</h2>
      <p>{copy.micHelper}</p>
      {feedback}
    </div>}
    {attachments.length>0&&<div className="attachment-row">{attachments.map(a=><span className="chip" key={a.id}>{a.name} · {a.status==='complete'?'Ready':a.status.replaceAll('_',' ')}<button aria-label={`Remove ${a.name}`} onClick={()=>{setAttachments(x=>x.filter(v=>v.id!==a.id));onRemove?.(a.id)}}><X size={13}/></button></span>)}</div>}
    {busy && (live.final || live.partial) && <div className="voice-live" aria-live="polite">{live.final}{live.partial && <em> {live.partial}</em>}</div>}
    <div className={`composer ${busy?'recording':''}`}>
      <label className="icon-button attachment-control" title={copy.attach}>
        <Paperclip size={20} aria-hidden="true" />
        <input className="attachment-input" type="file" aria-label={copy.attach} disabled={disabled||uploading} accept=".pdf,.png,.jpg,.jpeg,.txt" onChange={e=>{void upload(e.target.files?.[0]);e.target.value=''}}/>
      </label>
      <textarea ref={input} value={text} disabled={disabled} placeholder={currentContent.placeholder} aria-label={copy.message} rows={1}
        onFocus={()=>{void prewarm()}}
        onChange={e=>setText(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit()}}}/>
      {!welcome&&micButton}
      <button type="button" className="send" disabled={disabled||uploading||busy||!text.trim()} aria-label={copy.send} onClick={submit}><ArrowUp size={19}/></button>
    </div>
    {!welcome && feedback}
    {welcome && <section className="common-problems" aria-labelledby="common-problems-title">
      <h2 id="common-problems-title">{currentContent.problemTitle}</h2>
      <p>{currentContent.problemSub}</p>
      <div className="starters">
        {STARTER_CARDS.map(({ icon: Icon, text: prompt }) => (
          <button key={prompt.en} type="button" disabled={disabled || uploading || busy} onClick={() => useStarter(prompt[language])}>
            <Icon className="starter-icon" aria-hidden="true" />
            <span className="starter-title">{prompt[language]}</span>
            <ChevronRight className="starter-chevron" aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>}
    <footer className="fine-print">{copy.disclaimer}</footer>
  </div>
}
