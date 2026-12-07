import type { Session } from '@supabase/supabase-js'
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import {
  BookOpen,
  Cpu,
  FileText,
  Languages,
  Lock,
  Menu,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Siren,
  Swords,
  Trash2,
} from 'lucide-react'
import { ACCOUNT_HELP_COPY } from './account-help-copy'
import { api } from './api'
import { backendConfig } from './backend'
import { apiFetch } from './byok'
import AccountPage, { type AccountIdentity } from './components/AccountPage'
import AuthPage from './components/AuthPage'
import CasesPage from './components/CasesPage'
import Composer, { type ComposerAttachment } from './components/Composer'
import { CasePanel, Drawer, Sources } from './components/Drawer'
import HelpPage from './components/HelpPage'
import LanguageIntroModal from './components/LanguageIntroModal'
import MessageView from './components/MessageView'
import PracticePanel from './components/PracticePanel'
import SettingsPanel, { type SettingsTab } from './components/SettingsPanel'
import Sidebar from './components/Sidebar'
import UtilityPage, { type UtilityPageName } from './components/UtilityPage'
import { CASES_COPY } from './cases-copy'
import { getTopicMeta } from './icons'
import { CHAT_COPY, detectLanguage, LANGUAGE_TAG, WELCOME_CONTENT } from './language'
import { getSupabaseClient } from './supabase-session'
import type { AgentWorkflow, Conversation, Detail, KnowledgeBase, Language, Message, Source, SafetyMessage, StreamEvent } from './types'

type SignedInSession = Session & { user: Session['user'] & { email: string } }

function isSignedInSession(session: Session | null): session is SignedInSession {
  return Boolean(session?.user && !session.user.is_anonymous && session.user.email)
}

function utilityPageAt(pathname: string): UtilityPageName | null {
  const path = pathname.replace(/\/$/, '')
  if (path === '/account') return 'account'
  if (path === '/help') return 'help'
  if (path === '/cases') return 'cases'
  return null
}

function chatIdAt(pathname: string) {
  const encoded = pathname.match(/^\/chat\/([^/]+)\/?$/)?.[1]
  if (!encoded) return undefined
  try { return decodeURIComponent(encoded) } catch { return encoded }
}

export default function App() {
  const cfg = useMemo(() => backendConfig(), [])
  const isSupabaseMode = cfg.mode === 'supabase' && Boolean(cfg.url && cfg.key)
  const [checkingSession, setCheckingSession] = useState(isSupabaseMode)
  const [authSession, setAuthSession] = useState<SignedInSession | null>(null)
  const [pathname, setPathname] = useState(() => location.pathname)
  const page = utilityPageAt(pathname)
  const [deletedChat, setDeletedChat] = useState<{ owner: string; id: string } | null>(null)
  const returnChat = useRef<{ owner: string | null; href: string }>({ owner: null, href: '/' })
  const [language, setLanguage] = useState<Language>(() => {
    try {
      const stored = localStorage.getItem('nyay_preferred_language')
      if (stored === 'hi' || stored === 'en' || stored === 'hinglish') return stored
    } catch {}
    return 'hi'
  })
  const [languageChosen, setLanguageChosen] = useState(() => {
    try { return Boolean(localStorage.getItem('nyay_language_chosen')) } catch { return false }
  })
  const owner = isSupabaseMode ? authSession?.user.id ?? null : 'browser-session'

  function applySession(session: Session | null) {
    setAuthSession(isSignedInSession(session) ? session : null)
    setCheckingSession(false)
  }

  useEffect(() => {
    if (!isSupabaseMode || !cfg.url || !cfg.key) return
    const sb = getSupabaseClient(cfg.url, cfg.key)
    let current = true
    let receivedAuthEvent = false
    void sb.auth.getSession().then(({ data, error }) => {
      if (current && !receivedAuthEvent) applySession(error ? null : data.session)
    }).catch(() => {
      if (current && !receivedAuthEvent) applySession(null)
    })
    const { data: { subscription } } = sb.auth.onAuthStateChange((_event, session) => {
      if (!current) return
      receivedAuthEvent = true
      applySession(session)
    })
    return () => {
      current = false
      subscription.unsubscribe()
    }
  }, [isSupabaseMode, cfg.url, cfg.key])

  useEffect(() => {
    const readLocation = () => setPathname(location.pathname)
    window.addEventListener('popstate', readLocation)
    return () => window.removeEventListener('popstate', readLocation)
  }, [])

  function selectLanguage(value: Language) {
    setLanguage(value)
    setLanguageChosen(true)
    try {
      localStorage.setItem('nyay_preferred_language', value)
      localStorage.setItem('nyay_language_chosen', 'true')
    } catch {}
  }

  function navigateTo(nextPath: string) {
    if (utilityPageAt(nextPath) && !utilityPageAt(location.pathname)) {
      const currentChatPath = /^\/chat\/[^/]+\/?$/.test(location.pathname) ? location.pathname : '/'
      returnChat.current = { owner, href: currentChatPath }
    }
    if (nextPath !== location.pathname) history.pushState({}, '', nextPath)
    setPathname(nextPath)
  }

  function navigate(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
    event.preventDefault()
    navigateTo(event.currentTarget.pathname)
    return true
  }

  function replaceChatPath(id: string) {
    if (utilityPageAt(location.pathname)) return
    const nextPath = '/chat/' + encodeURIComponent(id)
    if (location.pathname !== nextPath) history.replaceState({}, '', nextPath)
    setPathname(nextPath)
  }

  async function signOut() {
    if (!cfg.url || !cfg.key || !authSession) return
    const { error } = await getSupabaseClient(cfg.url, cfg.key).auth.signOut({ scope: 'local' })
    if (error) throw error
    returnChat.current = { owner: null, href: '/' }
    applySession(null)
  }

  const profileName: unknown = authSession?.user.user_metadata?.full_name
  const identity: AccountIdentity = authSession
    ? { kind: 'signed-in', email: authSession.user.email, displayName: typeof profileName === 'string' ? profileName.trim() : undefined, onSignOut: signOut }
    : { kind: isSupabaseMode ? checkingSession ? 'checking' : 'signed-out' : 'browser' }
  const deletedChatId = deletedChat?.owner === owner ? deletedChat.id : undefined
  const returnHref = returnChat.current.owner === owner ? returnChat.current.href : '/'
  const chatHref = owner && (!deletedChatId || chatIdAt(returnHref) !== deletedChatId) ? returnHref : '/'

  return (
    <>
      {page && (
        <UtilityPage page={page} language={language} chatHref={chatHref} signedOut={!owner}
          standaloneCases={isSupabaseMode} onNavigate={navigate}>
          {page === 'account' ? (
            <AccountPage key={owner ?? 'signed-out'} identity={identity} language={language} onLanguageChange={selectLanguage}
              onNavigate={navigate} onChatDeleted={id => {
                if (owner) setDeletedChat({ owner, id })
              }} />
          ) : page === 'help' ? <HelpPage language={language} onLanguageChange={selectLanguage} />
            : owner ? <CasesPage key={owner} standaloneCases={isSupabaseMode} language={language} onNavigate={navigate}
              onOpenChat={id => navigateTo('/chat/' + encodeURIComponent(id))} />
            : <div className="utility-card">
              <p role={checkingSession ? 'status' : undefined}>
                {checkingSession ? ACCOUNT_HELP_COPY[language].loadingAccount : ACCOUNT_HELP_COPY[language].unavailableChats}
              </p>
              {!checkingSession && <a className="utility-button" href="/" onClick={navigate}>{ACCOUNT_HELP_COPY[language].signIn}</a>}
            </div>}
        </UtilityPage>
      )}
      {owner ? (
        <ChatWorkspace key={owner} visible={!page} language={language} languageChosen={languageChosen} onLanguageChange={selectLanguage}
          onNavigate={navigate} deletedChatId={deletedChatId} requestedChatId={chatIdAt(pathname)}
          onChatOpened={replaceChatPath} />
      ) : !page && (
        checkingSession ? (
          <div className="ns-auth-loading" role="status" lang={LANGUAGE_TAG[language]}>
            {ACCOUNT_HELP_COPY[language].loadingAccount}
          </div>
        ) : <AuthPage supabaseUrl={cfg.url!} supabaseKey={cfg.key!} onAuthenticated={applySession} />
      )}
    </>
  )
}

function ChatWorkspace({ visible, language, languageChosen, onLanguageChange, onNavigate, deletedChatId, requestedChatId, onChatOpened }: {
  visible: boolean
  language: Language
  languageChosen: boolean
  onLanguageChange: (value: Language) => void
  onNavigate: (event: MouseEvent<HTMLAnchorElement>) => boolean
  deletedChatId?: string
  requestedChatId?: string
  onChatOpened: (id: string) => void
}) {
  const [items,setItems]=useState<Conversation[]>([]),[active,setActive]=useState(''),[detail,setDetail]=useState<Detail|null>(null)
  const [sidebar,setSidebar]=useState(false),[panel,setPanel]=useState<'case'|'sources'|'drafts'|'roleplay'|'settings'|null>(null),[sources,setSources]=useState<Source[]>([]),[sourceFocus,setSourceFocus]=useState<number|undefined>()
  const [settingsTab,setSettingsTab]=useState<SettingsTab>('devspace')
  const [streamEvents,setStreamEvents]=useState<StreamEvent[]>([])
  const [knowledge,setKnowledge]=useState<KnowledgeBase|null>(null),[workflow,setWorkflow]=useState<AgentWorkflow|null>(null)
  const [languageModal, setLanguageModal] = useState<'initial' | 'open' | 'closed'>('initial')
  const [sending,setSending]=useState(false),[error,setError]=useState(''),[menu,setMenu]=useState(false)
  const [devspace,setDevspace]=useState(false)
  const pending=useRef<{text:string;id:string;caseId:string;language:Language;attachments:string[]}|null>(null),bottom=useRef<HTMLDivElement>(null)
  const draftAttachments = useRef(new Map<string, ComposerAttachment[]>())
  const thinkingStartRef = useRef<number | null>(null)
  const [elapsedThinking, setElapsedThinking] = useState(0)
  const [lastDuration, setLastDuration] = useState<number | null>(null)
  const [progress,setProgress]=useState('Saving your message…')
  const [safety,setSafety]=useState<SafetyMessage[]>([])
  const [restoreStatus, setRestoreStatus] = useState<'loading' | 'failed' | 'ready'>('loading')
  const [roleplayHintOpen, setRoleplayHintOpen] = useState(false)
  const initialized=useRef(false)
  const loadSequence = useRef(0)
  const restoreCaseId = useRef<string | undefined>(undefined)
  const workspaceClosed = useRef(false)
  const textDrafts = useRef(new Map<string, string>())
  function onProgress(event:StreamEvent){
    setStreamEvents(prev=>[...prev,{...event,timestamp:new Date().toLocaleTimeString()}])
    if(event.type==='safety'&&event.content_id&&event.text&&event.request_id){
      const item:SafetyMessage={type:'safety',content_id:event.content_id,text:event.text,request_id:event.request_id,sources:event.sources||[]}
      setSafety(previous=>previous.some(x=>x.content_id===item.content_id&&x.request_id===item.request_id)?previous:[...previous,item])
    }else if(event.status==='running'||event.stage==='saving')setProgress(stageLabels[event.stage]||'Preparing your response…')
  }
  const stageLabels:Record<string,string>={saving:'Saving your message…',triage:'Checking what help you need…',intake:'Organising the facts…',research:'Searching saved legal sources…',assess_information:'Checking whether the sources cover your question…',web_research:'Researching the missing information…',web_search:'Searching official websites…',web_fetch:'Reading official pages and documents…',respond:'Preparing your response…',review:'Checking facts and citations…',revise:'Refining the response after review…',verify:'Finalising the checked response…'}
  useEffect(() => {
    workspaceClosed.current = false
    return () => { workspaceClosed.current = true }
  }, [])
  useEffect(() => {
    if (!deletedChatId) return
    textDrafts.current.delete(deletedChatId)
    draftAttachments.current.delete(deletedChatId)
    setItems(current => current.some(chat => chat.id === deletedChatId)
      ? current.filter(chat => chat.id !== deletedChatId)
      : current)
    if (active !== deletedChatId) return
    setActive('')
    setDetail(null)
    setSafety([])
    setRestoreStatus('loading')
    setError('')
    pending.current = null
    restoreCaseId.current = undefined
    initialized.current = false
  }, [deletedChatId, active])
  useEffect(() => {
    if (!visible) return
    const target = requestedChatId !== deletedChatId ? requestedChatId : undefined
    if (!initialized.current) {
      initialized.current = true
      void initialise(target)
    } else if (target && target !== active) {
      void select(target, true)
    } else if (!target && active && active !== deletedChatId) {
      onChatOpened(active)
    } else if (target && target === active) {
      setRestoreStatus('ready')
      setError('')
    }
  }, [visible, requestedChatId, deletedChatId])
  useEffect(() => {
    if (visible && detail?.messages.length) bottom.current?.scrollIntoView({ behavior: 'smooth' })
  }, [visible, detail?.messages, sending])
  useEffect(() => {
    if (!sending) return
    const timer = setInterval(() => {
      if (thinkingStartRef.current) {
        setElapsedThinking(Math.max(1, Math.floor((Date.now() - thinkingStartRef.current) / 1000)))
      }
    }, 500)
    return () => clearInterval(timer)
  }, [sending])
  stageLabels.plan_resolution='Comparing suitable next steps and preparation…'
  stageLabels.execute_tasks='Working on the parts of your request…'
  stageLabels.web_search='Searching relevant public sources…'
  stageLabels.web_fetch='Reading supporting pages and documents…'
  stageLabels.document_read='Inspecting your uploaded document…'
  function handleLanguageSelect(newLang: Language) {
    onLanguageChange(newLang)
    setLanguageModal('closed')
  }
  function navigateFromChat(event: MouseEvent<HTMLAnchorElement>) {
    if (!onNavigate(event)) return
    setSidebar(false)
    setMenu(false)
    setPanel(null)
  }
  async function initialise(targetId?: string) {
    const sequence = ++loadSequence.current
    const current = () => !workspaceClosed.current && loadSequence.current === sequence
    setRestoreStatus('loading')
    try {
      const boot = await api.bootstrap()
      if (!current()) return
      setDevspace(Boolean(boot.devspace_enabled))
      const list = await api.list()
      if (!current()) return
      setItems(list)
      restoreCaseId.current = targetId ?? restoreCaseId.current ?? list[0]?.id
      if (!restoreCaseId.current) {
        const newChat = await api.create(language)
        if (!current()) return
        restoreCaseId.current = newChat.id
        setItems([...list, newChat])
      }
      const restored = await api.detail(restoreCaseId.current)
      if (!current()) return
      if (restored.conversation.id !== restoreCaseId.current) throw new Error('Unexpected chat')
      openCase(restored)
      restoreCaseId.current = undefined
      setRestoreStatus('ready')
    } catch {
      if (current()) setRestoreStatus('failed')
    }
  }
  async function refresh(){const list=await api.list();setItems(list)}
  async function makeNew(){if(restoreStatus!=='ready')return;try{const c=await api.create(language);await refresh();await select(c.id);setSidebar(false)}catch(e){setError((e as Error).message)}}
  function openCase(d: Detail) {
    setSafety(d.safety_messages || [])
    setActive(d.conversation.id)
    setDetail(d)
    setItems(current => current.some(chat => chat.id === d.conversation.id) ? current : [d.conversation, ...current])
    setSidebar(false)
    setRoleplayHintOpen(false)
    onChatOpened(d.conversation.id)
  }
  async function select(id: string, fromSavedLink = false) {
    const sequence = ++loadSequence.current
    const current = () => !workspaceClosed.current && loadSequence.current === sequence
    if (fromSavedLink) {
      setRestoreStatus('loading')
      setPanel(null)
      setError('')
    }
    try {
      const d = await api.detail(id)
      if (!current()) return
      if (d.conversation.id !== id) throw new Error('Unexpected chat')
      openCase(d)
      setError('')
      setRestoreStatus('ready')
    } catch (e) {
      if (!current()) return
      if (fromSavedLink) setRestoreStatus('failed')
      else setError((e as Error).message)
    }
  }
  async function send(text:string, files: string[] = []){
    if(!active||sending)return false
    const activeLang = languageChosen ? language : detectLanguage(text) ?? language
    const cid=active, req=crypto.randomUUID()
    thinkingStartRef.current = Date.now()
    setElapsedThinking(0)
    setSending(true);setProgress('Saving your message…');setError('')
    setStreamEvents([{stage:'saving',status:'running',timestamp:new Date().toLocaleTimeString()}])
    pending.current={text,id:req,caseId:cid,language:activeLang,attachments:files}
    const optimistic:Message={id:req,role:'user',content:text,status:'sending',created_at:new Date().toISOString(),metadata:{attachment_ids:files}}
    setDetail(d=>d?{...d,messages:[...d.messages,optimistic]}:d)
    try{
      await api.streamTurn(cid,text,activeLang,req,files,onProgress)
      pending.current=null
      draftAttachments.current.delete(cid)
      const result=await api.detail(cid);setDetail(d=>d?.conversation.id===cid?result:d)
      await refresh();return true
    }catch(e){
      if (!textDrafts.current.get(cid)) textDrafts.current.set(cid, text)
      const raw = (e as Error).message || ''
      const msg = raw.toLowerCase().includes('network') || raw.toLowerCase().includes('failed to fetch')
        ? 'Connection interrupted while streaming the response. Your message is saved; please retry.'
        : raw
      setError(msg)
      setDetail(d=>d?{...d,messages:d.messages.map(m=>m.id===req?{...m,status:'failed'}:m)}:d)
      return false
    }
    finally{
      if (thinkingStartRef.current) {
        const secs = Math.max(1, Math.round((Date.now() - thinkingStartRef.current) / 100) / 10)
        setLastDuration(secs)
      }
      thinkingStartRef.current = null
      setSending(false)
    }
  }
  // Shared by the sidebar menu and the topbar menu.
  async function renameCase(id:string,title:string){try{await api.rename(id,title);setDetail(d=>d?.conversation.id===id?{...d,conversation:{...d.conversation,title}}:d);await refresh()}catch(e){setError((e as Error).message)}}
  async function deleteCase(id:string){
    if(!confirm('Delete this chat, its evidence, drafts, and saved graph state? This cannot be undone.'))return
    try{
      const index=items.findIndex(c=>c.id===id),rest=items.filter(c=>c.id!==id)
      await api.remove(id);setItems(rest)
      if(id===active){setDetail(null);setActive('');const next=rest[index]||rest[index-1];if(next)await select(next.id);else await makeNew()}
      await refresh()
    }catch(e){setError((e as Error).message)}
  }
  async function remove(){setMenu(false);if(active)await deleteCase(active)}
  async function rename(){setMenu(false);if(!active||!detail)return;const title=prompt('Rename this chat',detail.conversation.title)?.trim();if(title)await renameCase(active,title)}
  async function exportCase(format:'docx'|'pdf'|'json'){setMenu(false);if(!active)return;try{await api.downloadCaseExport(active,format)}catch(e){setError((e as Error).message||'Export failed. Please try again.')}}
  function showSettings(tab:SettingsTab='devspace'){setSettingsTab(tab);setPanel('settings');setSidebar(false)}
  async function showKnowledge(){showSettings('knowledge');try{setKnowledge(await api.knowledgeBase())}catch(e){setError((e as Error).message)}}
  async function showWorkflow(){showSettings('workflow');try{setWorkflow(await api.agentWorkflow())}catch(e){setError((e as Error).message)}}
  function showDevspace(){showSettings('devspace')}
  async function retry(){const p=pending.current;if(!p||p.caseId!==active||sending)return;thinkingStartRef.current=Date.now();setElapsedThinking(0);setSending(true);setError('');try{await api.streamTurn(p.caseId,p.text,p.language,p.id,p.attachments,onProgress);const result=await api.detail(p.caseId);setDetail(d=>d?.conversation.id===p.caseId?result:d);pending.current=null;await refresh()}catch(e){const raw=(e as Error).message||'';const msg=raw.toLowerCase().includes('network')||raw.toLowerCase().includes('failed to fetch')?'Connection interrupted while streaming the response. Your message is saved; please retry.':raw;setError(msg)}finally{if(thinkingStartRef.current){setLastDuration(Math.max(1,Math.round((Date.now()-thinkingStartRef.current)/100)/10))};thinkingStartRef.current=null;setSending(false)}}
  async function speech(m:Message){const response=await apiFetch(`/api/conversations/${active}/messages/${m.id}/speech`,{method:'POST',credentials:'include',headers:{'X-CSRF-Token':decodeURIComponent(document.cookie.split('; ').find(x=>x.startsWith('nyay_csrf='))?.split('=')[1]||'')}});if(!response.ok){setError('Audio could not be created. The text answer is still available.');return}new Audio(URL.createObjectURL(await response.blob())).play()}
  const changingChat = Boolean(requestedChatId && requestedChatId !== active && requestedChatId !== deletedChatId)
  const isNewChat = changingChat || !detail?.messages.length
  const messages=detail?.messages || []
  const copy = CHAT_COPY[language]
  const utilityCopy = ACCOUNT_HELP_COPY[language]
  const welcome = WELCOME_CONTENT[language]
  const languageTag = LANGUAGE_TAG[language]
  const showLanguageModal = visible && (languageModal === 'open' || (languageModal === 'initial' && !languageChosen))
  const hasSufficientContext = Boolean(
    !changingChat && detail &&
    detail.messages.some(m => m.role === 'assistant' && m.status === 'complete') &&
    (Object.keys(detail.case_memory?.facts || {}).length > 0 || detail.messages.length >= 2)
  )
  return <div className="app-shell" hidden={!visible}>
    <Sidebar open={sidebar} items={items} active={active} onNew={makeNew} onSelect={select} onClose={()=>setSidebar(false)} onKnowledge={showKnowledge} onWorkflow={showWorkflow} onRename={renameCase} onDelete={deleteCase} onDevspace={devspace?showDevspace:undefined} onSettings={showSettings} isStreaming={sending} streamEvents={streamEvents}
      utilityLinks={{ languageTag, cases: CASES_COPY[language].title, account: utilityCopy.account, help: utilityCopy.help, label: utilityCopy.navigation, onNavigate: navigateFromChat }} />
    {sidebar&&<div className="scrim" onClick={()=>setSidebar(false)}/>}
    <main className={`chat-shell ${isNewChat ? 'welcome-mode' : ''}`}>
      <header className="topbar" lang={languageTag}>
        <button className="menu-button" onClick={()=>setSidebar(true)} aria-label="Open chat history"><Menu/></button>
        <button className="mobile-new" onClick={makeNew} aria-label="New chat"><Plus/></button>
        <div className="case-title">
          <div className="case-title-row">
            <b>{isNewChat?'Nyay Saathi':detail?.conversation.title||'Nyay Saathi'}</b>
            {!changingChat && detail?.case_memory?.domain && (() => {
              const topic = getTopicMeta(detail.case_memory.domain)
              const TopicIcon = topic.icon
              return (
                <span className="case-domain-chip" style={{ color: topic.colorVar, background: topic.bgVar }}>
                  <TopicIcon size={12} aria-hidden="true" />
                  <span>{topic.label}</span>
                </span>
              )
            })()}
          </div>
          <span>{copy.subtitle}</span>
        </div>
        <div className="top-actions">
          <div className="language-pill" title="Response language / भाषा">
            <Languages size={15} aria-hidden="true" color="var(--jade-ink)" style={{ cursor: 'pointer' }} onClick={() => setLanguageModal('open')} />
            <select aria-label="Response language" value={language} onChange={e=>handleLanguageSelect(e.target.value as Language)}>
              <option value="en">English</option>
              <option value="hi">हिन्दी</option>
              <option value="hinglish">Hinglish</option>
            </select>
          </div>
          {hasSufficientContext?(
            <button onClick={()=>setPanel('roleplay')} className="topbar-roleplay-btn unlocked" aria-label="Roleplay" title="Practice roleplay with opposing stakeholders">
              <Swords size={16} aria-hidden="true"/> <span>Roleplay</span>
            </button>
          ):(
            <div className="roleplay-help"
              onMouseEnter={() => setRoleplayHintOpen(true)}
              onMouseLeave={e => { if (!e.currentTarget.contains(document.activeElement)) setRoleplayHintOpen(false) }}>
              <button type="button" className="topbar-roleplay-btn locked" aria-label="Roleplay"
                aria-describedby="roleplay-hint" aria-expanded={roleplayHintOpen}
                onFocus={() => setRoleplayHintOpen(true)}
                onBlur={() => setRoleplayHintOpen(false)}
                onClick={() => setRoleplayHintOpen(true)}
                onKeyDown={e => { if (e.key === 'Escape') setRoleplayHintOpen(false) }}>
                <Lock size={15} aria-hidden="true"/> <span>Roleplay</span>
              </button>
              <span className="roleplay-hint" id="roleplay-hint" role="tooltip" hidden={!roleplayHintOpen}>
                {copy.roleplayLocked}
              </span>
            </div>
          )}
          <button onClick={()=>setPanel('case')} className="topbar-case-btn" aria-label={copy.case} title={copy.case} disabled={!detail || changingChat}>
            <PanelRight size={17} aria-hidden="true"/> <span>{copy.case}</span>
          </button>
          <div className="menu-wrap">
            <button aria-label="Case menu" disabled={changingChat} onClick={()=>setMenu(!menu)}><MoreHorizontal/></button>
            {menu&&<div className="dropdown">
              <button onClick={rename}><Pencil size={15}/> Rename chat</button>
              <button onClick={()=>exportCase('docx')}><FileText size={15}/> Export DOCX</button>
              <button onClick={()=>exportCase('pdf')}><FileText size={15}/> Export PDF</button>
              <button onClick={()=>exportCase('json')}><FileText size={15}/> Export JSON</button>
              <button className="danger" onClick={remove}><Trash2 size={15}/> Delete chat</button>
            </div>}
          </div>
        </div>
      </header>
      {restoreStatus === 'failed' && (
        <div className="restore-banner" lang={languageTag}>
          <span role="alert">{copy.restoreError}</span>
          <button type="button" onClick={() => void initialise(requestedChatId)}>{copy.restoreRetry}</button>
        </div>
      )}
      {restoreStatus === 'loading' && <p className="restore-loading" role="status" lang={languageTag}>{copy.restoring}</p>}
      <div className="workspace-conversation" hidden={changingChat}>
      <section className="messages" aria-live="polite"><div className="message-column">
        {isNewChat && (
            <div className="welcome-copy" lang={languageTag}>
              <div className="welcome-lang-selector" role="group" aria-labelledby="welcome-language-label">
                <span id="welcome-language-label"><span lang="hi">भाषा</span> / <span lang="en">Lang:</span></span>
                <button type="button" className="welcome-lang-btn" lang="hi" aria-pressed={language === 'hi'} onClick={() => handleLanguageSelect('hi')}>हिन्दी</button>
                <button type="button" className="welcome-lang-btn" lang="en" aria-pressed={language === 'en'} onClick={() => handleLanguageSelect('en')}>English</button>
                <button type="button" className="welcome-lang-btn" lang="en" aria-pressed={language === 'hinglish'} onClick={() => handleLanguageSelect('hinglish')}>Hinglish</button>
              </div>
              <p className="welcome-greeting">{welcome.badge}</p>
              <h1>{welcome.headline}</h1>
              <p className="welcome-description">{welcome.description}</p>
            </div>
        )}
        {messages.map((m, idx) => {
          const isLatestAssistant = m.role === 'assistant' && idx === messages.length - 1
          return (
            <MessageView
              key={m.id}
              message={m}
              thoughtDuration={isLatestAssistant ? lastDuration : undefined}
              onSources={(s, focus) => { setSources(s); setSourceFocus(focus); setPanel('sources') }}
              onRetry={m.status === 'failed' ? retry : undefined}
              onSpeech={m.role === 'assistant' ? () => speech(m) : undefined}
              onOpenCase={() => setPanel('case')}
            />
          )
        })}
        {safety.filter(item=>!messages.some(m=>m.metadata?.safety_messages?.some(s=>s.request_id===item.request_id&&s.content_id===item.content_id))).map(item=>(
          <div className="safety-alert-card" role="alert" key={`${item.request_id}:${item.content_id}`}>
            <div className="safety-banner">
              <Siren size={18} aria-hidden="true" color="var(--danger)" />
              <div>
                <strong>Immediate Protective Advisory</strong>
                <p>{item.text}</p>
              </div>
            </div>
          </div>
        ))}
        {sending&&(
          <div className="thinking" role="status">
            <span className="thinking-pulse-track" aria-hidden="true">
              <span className="thinking-dot" />
              <span className="thinking-dot" />
              <span className="thinking-dot" />
            </span>
            <span className="thinking-stage-wrap">
              {progress.toLowerCase().includes('research')||progress.toLowerCase().includes('retriev')?(
                <Search size={13} aria-hidden="true" />
              ):progress.toLowerCase().includes('review')||progress.toLowerCase().includes('verif')?(
                <ShieldCheck size={13} aria-hidden="true" />
              ):progress.toLowerCase().includes('rule')||progress.toLowerCase().includes('context')?(
                <BookOpen size={13} aria-hidden="true" />
              ):(
                <Cpu size={13} aria-hidden="true" />
              )}
              <span>{progress}</span>
              <span className="thinking-timer-badge">⏱️ {elapsedThinking}s</span>
            </span>
          </div>
        )}{error&&<div className="inline-error" role="alert">{error}</div>}<div ref={bottom}/>
      </div></section>
      <Composer key={active} conversationId={active} welcome={isNewChat} language={language} disabled={sending||!active||changingChat}
        initial={textDrafts.current.get(active)} initialAttachments={draftAttachments.current.get(active)} suspended={!visible || changingChat}
        onDraftChange={value => { if (active) textDrafts.current.set(active, value) }}
        onSend={send}
        onUpload={(id, name, status) => {
          draftAttachments.current.set(active, [...(draftAttachments.current.get(active) ?? []), { id, name, status }])
          if (active) void api.detail(active).then(d => setDetail(cur => cur?.conversation.id === active ? d : cur)).catch(() => {})
        }}
        onRemove={id => draftAttachments.current.set(active, (draftAttachments.current.get(active) ?? []).filter(file => file.id !== id))} />
      </div>
    </main>
    {showLanguageModal && (
      <LanguageIntroModal
        currentLanguage={language}
        onSelect={handleLanguageSelect}
        onClose={() => setLanguageModal('closed')}
      />
    )}
    {panel&&<Drawer title={panel==='case'?copy.case:panel==='sources'?'Sources':panel==='settings'?(settingsTab==='knowledge'?'Knowledge Base':settingsTab==='workflow'?'Agent Workflow':settingsTab==='key'?'Your OpenAI key':'Settings'):panel==='roleplay'?'Roleplay':'Drafts'} hideHeader={panel==='roleplay'} onClose={()=>setPanel(null)}>{panel==='settings'?<SettingsPanel initialTab={settingsTab} onTabChange={setSettingsTab} knowledge={knowledge} workflow={workflow} devspaceEnabled={devspace} onLoadKnowledge={async()=>{try{setKnowledge(await api.knowledgeBase())}catch(e){setError((e as Error).message)}}} onLoadWorkflow={async()=>{try{setWorkflow(await api.agentWorkflow())}catch(e){setError((e as Error).message)}}} onDevspaceSaved={()=>{}}/>:panel==='roleplay'&&detail?<PracticePanel caseId={active} language={language} onClose={()=>setPanel(null)}/>:panel==='case'&&detail?<CasePanel detail={detail} onRefresh={()=>{if(active)void select(active)}} onImported={cid=>{void refresh().then(()=>select(cid))}}/>:panel==='sources'?<Sources sources={sources} focus={sourceFocus}/>:<div className="panel-content">{detail?.drafts.map(d=><section className="draft" key={d.id}><h3>{d.title}</h3><small>{d.status} · version {d.version}</small><textarea defaultValue={d.content}/></section>)}{!detail?.drafts.length&&<p>No drafts yet. Ask me to draft a factual seller email or complaint.</p>}</div>}</Drawer>}
  </div>
}
