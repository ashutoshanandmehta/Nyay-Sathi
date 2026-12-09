import type { Session } from '@supabase/supabase-js'
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import {
  BookOpen,
  FileText,
  Languages,
  Lock,
  MapPin,
  Menu,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Plus,
  Scale,
  Search,
  ShieldCheck,
  Siren,
  Swords,
  Trash2,
} from 'lucide-react'
import { ACCOUNT_HELP_COPY } from './account-help-copy'
import { api } from './api'
import type { GuidedStepRef } from '../../supabase/functions/nyay-api/guidance'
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
import { getSafeErrorMessage } from './errors'
import { getEngagingProgressCopy } from './components/AgentFlowWidget'
import { deriveCaseTitleFromQuery, isDefaultCaseTitle } from './utils/caseTitle'
import {
  buildIncidentElsewhereMessage,
  buildIncidentHereMessage,
  formatCoarseLocation,
  shouldShowInlineLocationPrompt,
  type CoarseUserLocation,
} from './utils/locationPrompt'
import type { AgentWorkflow, Conversation, Detail, KnowledgeBase, Language, Message, Source, SafetyMessage, StreamEvent } from './types'

function buildEmptyDetail(conversation: Conversation): Detail {
  return {
    conversation,
    messages: [],
    safety_messages: [],
    case_memory: {
      version: 0,
      domain: 'unknown',
      facts: {},
      contradictions: [],
      unknowns: [],
      actions_completed: [],
      evidence: [],
    },
    summary: '',
    attachments: [],
    drafts: [],
  }
}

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
        ) : <AuthPage supabaseUrl={cfg.url!} supabaseKey={cfg.key!} onAuthenticated={applySession} language={language} onLanguageChange={selectLanguage} />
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
  const [settingsTab,setSettingsTab]=useState<SettingsTab>('key')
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
  const pendingCreateRef = useRef<{ tempId: string; promise: Promise<Conversation> } | null>(null)
  const [composerKey, setComposerKey] = useState('init')
  const [userLocation, setUserLocation] = useState<CoarseUserLocation | null>(null)
  const [locating, setLocating] = useState(false)
  const [dismissedLocationChats, setDismissedLocationChats] = useState<Record<string, boolean>>({})
  const [awaitingIncidentConfirm, setAwaitingIncidentConfirm] = useState(false)
  const [manualPlaceMode, setManualPlaceMode] = useState(false)
  const [manualPlaceInput, setManualPlaceInput] = useState('')
  useEffect(() => {
    setAwaitingIncidentConfirm(false)
    setManualPlaceMode(false)
    setManualPlaceInput('')
  }, [active])

  async function requestDeviceLocation(fromInlinePrompt = false) {
    if (locating) return
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError(language === 'hi'
        ? 'इस ब्राउज़र में लोकेशन सेवा उपलब्ध नहीं है। आप सीधे अपने संदेश में शहर/राज्य लिख सकते हैं।'
        : 'Location sharing is not supported in this browser. You can mention your city or state directly in chat.')
      return
    }
    setLocating(true)
    setError('')
    try {
      const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: false,
          timeout: 8000,
          maximumAge: 300_000,
        })
      })
      // Reverse-geocode coarse city/state only; exact coordinates are immediately discarded and never sent to NyaySaathi
      const resp = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${encodeURIComponent(pos.coords.latitude.toFixed(3))}&lon=${encodeURIComponent(pos.coords.longitude.toFixed(3))}&zoom=10&addressdetails=1`,
        { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(6000) },
      )
      if (!resp.ok) throw new Error('reverse_geocode_failed')
      const geo = await resp.json() as { address?: Record<string, string> }
      const addr = geo.address || {}
      const city = addr.city || addr.town || addr.village || addr.county || addr.state_district || ''
      const district = addr.state_district || addr.county || city
      const state = addr.state || ''
      if (!city && !state) throw new Error('location_unresolved')
      setUserLocation({
        ...(city ? { city } : {}),
        ...(district ? { district } : {}),
        ...(state ? { state } : {}),
        source: 'browser_geolocation',
      })
      if (fromInlinePrompt || (detail?.messages?.length ?? 0) > 0) {
        setAwaitingIncidentConfirm(true)
        setManualPlaceMode(false)
        setManualPlaceInput('')
        if (active) {
          setDismissedLocationChats(prev => ({ ...prev, [active]: false }))
        }
      }
    } catch {
      setError(language === 'hi'
        ? 'लोकेशन प्राप्त नहीं हो सकी। आप अपने संदेश में शहर और राज्य लिख सकते हैं।'
        : 'Could not detect your location. You can type your city and state in your question instead.')
    } finally {
      setLocating(false)
    }
  }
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
      const [boot, list] = await Promise.all([api.bootstrap(), api.list()])
      if (!current()) return
      setDevspace(Boolean(boot.devspace_enabled))
      setItems(list)
      restoreCaseId.current = targetId ?? restoreCaseId.current ?? list[0]?.id
      if (!restoreCaseId.current) {
        const newChat = await api.create(language)
        if (!current()) return
        setItems([newChat, ...list])
        openCase(buildEmptyDetail(newChat))
        setComposerKey(newChat.id)
        restoreCaseId.current = undefined
        setRestoreStatus('ready')
        return
      }
      const restored = await api.detail(restoreCaseId.current)
      if (!current()) return
      if (restored.conversation.id !== restoreCaseId.current) throw new Error('Unexpected chat')
      openCase(restored)
      setComposerKey(restored.conversation.id)
      restoreCaseId.current = undefined
      setRestoreStatus('ready')
    } catch {
      if (current()) setRestoreStatus('failed')
    }
  }
  async function refresh(){const list=await api.list();setItems(list)}
  async function makeNew(){
    if(restoreStatus!=='ready')return
    // Avoid double-creating while a new-chat request is already in flight
    if(active.startsWith('pending-')) {
      setSidebar(false)
      setPanel(null)
      setError('')
      return
    }
    const nowIso = new Date().toISOString()
    const tempId = `pending-${crypto.randomUUID()}`
    const tempConv: Conversation = {
      id: tempId,
      title: 'New case',
      language,
      created_at: nowIso,
      updated_at: nowIso,
    }
    // Open the empty chat IMMEDIATELY (0ms UI latency)
    setItems(prev => [tempConv, ...prev])
    setSafety([])
    setActive(tempId)
    setDetail(buildEmptyDetail(tempConv))
    setComposerKey(tempId)
    setSidebar(false)
    setPanel(null)
    setError('')
    setRoleplayHintOpen(false)

    const createPromise = api.create(language)
    pendingCreateRef.current = { tempId, promise: createPromise }
    try {
      const created = await createPromise
      if (pendingCreateRef.current?.tempId === tempId) {
        pendingCreateRef.current = null
      }
      if (workspaceClosed.current) return
      // Migrate any keystrokes or attachments captured while creation was in flight
      const typedDraft = textDrafts.current.get(tempId)
      if (typedDraft !== undefined) {
        textDrafts.current.set(created.id, typedDraft)
        textDrafts.current.delete(tempId)
      }
      const pendingFiles = draftAttachments.current.get(tempId)
      if (pendingFiles) {
        draftAttachments.current.set(created.id, pendingFiles)
        draftAttachments.current.delete(tempId)
      }
      setItems(prev => prev.map(item => item.id === tempId ? {
        ...created,
        title: isDefaultCaseTitle(item.title) ? created.title : item.title,
        last_message: item.last_message ?? created.last_message,
      } : item))
      setActive(cur => cur === tempId ? created.id : cur)
      setDetail(cur => cur && cur.conversation.id === tempId ? {
        ...cur,
        conversation: {
          ...created,
          title: isDefaultCaseTitle(cur.conversation.title) ? created.title : cur.conversation.title,
        },
      } : cur)
      onChatOpened(created.id)
    } catch (e) {
      if (pendingCreateRef.current?.tempId === tempId) {
        pendingCreateRef.current = null
      }
      setItems(prev => prev.filter(item => item.id !== tempId))
      setActive(cur => cur === tempId ? '' : cur)
      setDetail(cur => cur && cur.conversation.id === tempId ? null : cur)
      setError(getSafeErrorMessage(e, language))
    }
  }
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
    if (id.startsWith('pending-')) return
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
      setComposerKey(d.conversation.id)
      setError('')
      setRestoreStatus('ready')
    } catch (e) {
      if (!current()) return
      if (fromSavedLink) setRestoreStatus('failed')
      else setError(getSafeErrorMessage(e, language))
    }
  }
  async function send(text:string, files: string[] = []){
    if(!active||sending)return false
    const activeLang = languageChosen ? language : detectLanguage(text) ?? language
    let cid = active
    const req = crypto.randomUUID()
    thinkingStartRef.current = Date.now()
    setElapsedThinking(0)
    setSending(true);setProgress('');setError('')
    setStreamEvents([{stage:'understanding',status:'running'}])

    // Optimistically auto-name the case from the user's first query (0ms feedback)
    const currentConv = items.find(c => c.id === cid) || detail?.conversation
    const shouldAutoTitle = isDefaultCaseTitle(currentConv?.title)
    const derivedTitle = shouldAutoTitle ? deriveCaseTitleFromQuery(text) : null
    const snippet = text.trim().replace(/\s+/g, ' ').slice(0, 90)
    setItems(prev => prev.map(item => item.id === cid ? {
      ...item,
      ...(derivedTitle ? { title: derivedTitle } : {}),
      last_message: snippet,
      updated_at: new Date().toISOString(),
    } : item))
    if (derivedTitle) {
      setDetail(d => d && d.conversation.id === cid ? {
        ...d,
        conversation: { ...d.conversation, title: derivedTitle },
      } : d)
    }

    const optimistic:Message={id:req,role:'user',content:text,status:'sending',created_at:new Date().toISOString(),metadata:{attachment_ids:files}}
    setDetail(d=>d?{...d,messages:[...d.messages,optimistic]}:d)

    // If user hit Send while optimistic New chat creation is still in flight, wait for real ID seamlessly
    if (cid.startsWith('pending-') && pendingCreateRef.current?.tempId === cid) {
      try {
        const created = await pendingCreateRef.current.promise
        cid = created.id
      } catch (e) {
        setError(getSafeErrorMessage(e, activeLang, 'turn_failed'))
        setSending(false)
        thinkingStartRef.current = null
        return false
      }
    }

    pending.current={text,id:req,caseId:cid,language:activeLang,attachments:files}
    if (derivedTitle) {
      void api.rename(cid, derivedTitle).catch(() => undefined)
    }
    try{
      await (userLocation
        ? api.streamTurn(cid,text,activeLang,req,files,onProgress,0,userLocation)
        : api.streamTurn(cid,text,activeLang,req,files,onProgress))
      pending.current=null
      draftAttachments.current.delete(cid)
      const result=await api.detail(cid)
      if (derivedTitle && isDefaultCaseTitle(result.conversation.title)) {
        result.conversation = { ...result.conversation, title: derivedTitle }
      }
      setDetail(d=>d?.conversation.id===cid?result:d)
      await refresh();return true
    }catch(e){
      if (!textDrafts.current.get(cid)) textDrafts.current.set(cid, text)
      setError(getSafeErrorMessage(e, activeLang, 'turn_failed'))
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
  async function renameCase(id:string,title:string){try{await api.rename(id,title);setDetail(d=>d?.conversation.id===id?{...d,conversation:{...d.conversation,title}}:d);await refresh()}catch(e){setError(getSafeErrorMessage(e, language))}}
  async function deleteCase(id:string){
    if(!confirm('Delete this chat, its uploaded documents, and drafts? This cannot be undone.'))return
    try{
      const index=items.findIndex(c=>c.id===id),rest=items.filter(c=>c.id!==id)
      await api.remove(id);setItems(rest)
      if(id===active){setDetail(null);setActive('');const next=rest[index]||rest[index-1];if(next)await select(next.id);else await makeNew()}
      await refresh()
    }catch(e){setError(getSafeErrorMessage(e, language))}
  }
  async function remove(){setMenu(false);if(active)await deleteCase(active)}
  async function rename(){setMenu(false);if(!active||!detail)return;const title=prompt('Rename this chat',detail.conversation.title)?.trim();if(title)await renameCase(active,title)}
  async function exportCase(format:'docx'|'pdf'|'json'){setMenu(false);if(!active)return;try{await api.downloadCaseExport(active,format)}catch(e){setError(getSafeErrorMessage(e, language))}}
  function showSettings(tab:SettingsTab='key'){setSettingsTab(tab);setPanel('settings');setSidebar(false)}
  async function showKnowledge(){showSettings('knowledge');try{setKnowledge(await api.knowledgeBase())}catch(e){setError(getSafeErrorMessage(e, language))}}
  async function showWorkflow(){showSettings('workflow');try{setWorkflow(await api.agentWorkflow())}catch(e){setError(getSafeErrorMessage(e, language))}}
  function showDevspace(){showSettings(import.meta.env.DEV ? 'devspace' : 'key')}
  async function retry(){const p=pending.current;if(!p||p.caseId!==active||sending)return;thinkingStartRef.current=Date.now();setElapsedThinking(0);setSending(true);setError('');try{await api.streamTurn(p.caseId,p.text,p.language,p.id,p.attachments,onProgress);const result=await api.detail(p.caseId);setDetail(d=>d?.conversation.id===p.caseId?result:d);pending.current=null;await refresh()}catch(e){setError(getSafeErrorMessage(e, p.language, 'turn_failed'))}finally{if(thinkingStartRef.current){setLastDuration(Math.max(1,Math.round((Date.now()-thinkingStartRef.current)/100)/10))};thinkingStartRef.current=null;setSending(false)}}
  async function speech(m:Message){const response=await apiFetch(`/api/conversations/${active}/messages/${m.id}/speech`,{method:'POST',credentials:'include',headers:{'X-CSRF-Token':decodeURIComponent(document.cookie.split('; ').find(x=>x.startsWith('nyay_csrf='))?.split('=')[1]||'')}});if(!response.ok){setError('Audio could not be created. The text answer is still available.');return}new Audio(URL.createObjectURL(await response.blob())).play()}
  const changingChat = Boolean(requestedChatId && requestedChatId !== active && requestedChatId !== deletedChatId)
  const isNewChat = changingChat || !detail?.messages.length
  async function saveGuidedStep(ref:GuidedStepRef,status:'pending'|'completed'){
    const cid=active
    const saved=await api.saveGuidedAction(cid,ref,status)
    // A late save must never replace the case the user has since opened.
    setDetail(current=>current?.conversation.id===cid?{...current,user_actions:[...(current.user_actions||[]).filter(action=>action.id!==saved.id),saved]}:current)
  }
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
    <Sidebar open={sidebar} items={items} active={active} onNew={makeNew} onSelect={select} onClose={()=>setSidebar(false)} onKnowledge={showKnowledge} onWorkflow={showWorkflow} onRename={renameCase} onDelete={deleteCase} onDevspace={devspace?showDevspace:undefined} onSettings={showSettings} isStreaming={sending} streamEvents={streamEvents} language={language}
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
          {userLocation ? (
            <button
              type="button"
              className="location-pill active"
              onClick={() => setUserLocation(null)}
              title="Shared coarse location for state-specific legal portals (click to clear). NyaySaathi still confirms where the incident occurred."
            >
              <MapPin size={14} aria-hidden="true" />
              <span>{[userLocation.city, userLocation.state].filter(Boolean).join(', ')}</span>
              <span aria-hidden="true">×</span>
            </button>
          ) : (
            <button
              type="button"
              className="location-pill"
              disabled={locating}
              onClick={() => void requestDeviceLocation()}
              title="Optionally share your city/state for local legal portals and helplines"
            >
              <MapPin size={14} aria-hidden="true" />
              <span>{locating ? (language === 'hi' ? 'खोज रहे हैं…' : 'Locating…') : (language === 'hi' ? 'लोकेशन जोड़ें' : 'Add location')}</span>
            </button>
          )}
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
              language={language}
              actions={detail?.user_actions}
              disabled={sending || changingChat}
              onSaveStep={active && !active.startsWith('pending-') ? saveGuidedStep : undefined}
              onAnswer={isLatestAssistant ? text => send(text) : undefined}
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
        {!sending && (() => {
          const lastUserMsg = [...messages].reverse().find(m => m.role === 'user')
          const lastAssistantMsg = [...messages].reverse().find(m => m.role === 'assistant')
          const promptStage = shouldShowInlineLocationPrompt({
            lastUserText: lastUserMsg?.content || '',
            lastAssistantText: lastAssistantMsg?.content || '',
            userLocation,
            dismissed: Boolean(active && dismissedLocationChats[active]),
            awaitingIncidentConfirmation: awaitingIncidentConfirm,
          })
          if (!promptStage) return null
          const locLabel = formatCoarseLocation(userLocation)
          const dismissPrompt = () => {
            setAwaitingIncidentConfirm(false)
            setManualPlaceMode(false)
            setManualPlaceInput('')
            if (active) setDismissedLocationChats(prev => ({ ...prev, [active]: true }))
          }
          const confirmHere = () => {
            if (!locLabel) return
            dismissPrompt()
            void send(buildIncidentHereMessage(locLabel, language), [])
          }
          const submitManualPlace = (e: FormEvent) => {
            e.preventDefault()
            const place = manualPlaceInput.trim()
            if (!place) return
            dismissPrompt()
            void send(buildIncidentElsewhereMessage(locLabel, place, language), [])
          }
          return (
            <div className="location-prompt-card" role="region" aria-label={language === 'hi' ? 'स्थान मार्गदर्शन' : 'Location guidance'}>
              <div className="location-prompt-head">
                <span className="location-prompt-icon" aria-hidden="true"><MapPin size={16} /></span>
                <div className="location-prompt-copy">
                  {promptStage === 'confirm_incident' ? (
                    <>
                      <strong>
                        {language === 'hi'
                          ? `क्या यह घटना ${locLabel} में हुई थी?`
                          : language === 'hinglish'
                            ? `Kya yeh incident ${locLabel} mein hua tha?`
                            : `Did the incident happen in ${locLabel}?`}
                      </strong>
                      <p>
                        {language === 'hi'
                          ? 'अधिकार-क्षेत्र घटना के स्थान पर निर्भर करता है। पुष्टि करें ताकि सही पोर्टल और चरण मिलें।'
                          : language === 'hinglish'
                            ? 'Jurisdiction incident ki jagah par depend karta hai. Confirm karein taaki sahi portals aur steps mil sakein.'
                            : 'Police station and court jurisdiction depend on where the incident occurred.'}
                      </p>
                    </>
                  ) : (
                    <>
                      <strong>
                        {language === 'hi'
                          ? 'अपने राज्य के आधिकारिक पोर्टल और हेल्पलाइन चाहिए?'
                          : language === 'hinglish'
                            ? 'Apne state ke official portals aur helplines chahiye?'
                            : 'Want state-specific portals & jurisdiction guidance?'}
                      </strong>
                      <p>
                        {language === 'hi'
                          ? 'केवल आपका शहर/राज्य उपयोग होता है — सटीक GPS कभी सेव नहीं होता। हम घटना के स्थान की पुष्टि भी करेंगे।'
                          : language === 'hinglish'
                            ? 'Sirf aapka city/state use hota hai — exact GPS save nahi hota. Hum incident ki jagah bhi confirm karenge.'
                            : 'Only your approximate city and state are used—exact GPS is never stored—and we will confirm where the incident occurred.'}
                      </p>
                    </>
                  )}
                </div>
                <button
                  type="button"
                  className="location-prompt-close"
                  aria-label={language === 'hi' ? 'बंद करें' : 'Dismiss location suggestion'}
                  onClick={dismissPrompt}
                >
                  ×
                </button>
              </div>
              {!manualPlaceMode ? (
                <div className="location-prompt-actions">
                  {promptStage === 'confirm_incident' ? (
                    <>
                      <button type="button" className="location-prompt-primary" onClick={confirmHere}>
                        {language === 'hi' ? 'हाँ, यहीं हुई थी' : language === 'hinglish' ? 'Haan, yahin hua tha' : 'Yes, it happened here'}
                      </button>
                      <button type="button" className="location-prompt-secondary" onClick={() => setManualPlaceMode(true)}>
                        {language === 'hi' ? 'नहीं, किसी और जगह' : language === 'hinglish' ? 'Nahi, kahin aur' : 'No, somewhere else'}
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="location-prompt-primary"
                        disabled={locating}
                        onClick={() => void requestDeviceLocation(true)}
                      >
                        <MapPin size={14} aria-hidden="true" />
                        <span>
                          {locating
                            ? (language === 'hi' ? 'लोकेशन खोज रहे हैं…' : 'Detecting location…')
                            : (language === 'hi' ? 'अपनी लोकेशन शेयर करें' : language === 'hinglish' ? 'Current location share karein' : 'Share current location')}
                        </span>
                      </button>
                      <button type="button" className="location-prompt-secondary" onClick={() => setManualPlaceMode(true)}>
                        {language === 'hi' ? 'शहर / राज्य लिखें' : language === 'hinglish' ? 'City / state type karein' : 'Type city / state'}
                      </button>
                    </>
                  )}
                </div>
              ) : (
                <form className="location-prompt-form" onSubmit={submitManualPlace}>
                  <input
                    type="text"
                    value={manualPlaceInput}
                    onChange={e => setManualPlaceInput(e.target.value)}
                    placeholder={
                      language === 'hi'
                        ? 'घटना किस शहर / राज्य में हुई? (जैसे: कानपुर, उत्तर प्रदेश)'
                        : language === 'hinglish'
                          ? 'Incident kis city / state mein hua? (e.g. Kanpur, UP)'
                          : 'Where did the incident happen? (e.g. Kanpur, Uttar Pradesh)'
                    }
                    autoFocus
                  />
                  <button type="submit" className="location-prompt-primary" disabled={!manualPlaceInput.trim()}>
                    {language === 'hi' ? 'भेजें' : 'Confirm'}
                  </button>
                  <button type="button" className="location-prompt-secondary" onClick={() => setManualPlaceMode(false)}>
                    {language === 'hi' ? 'वापस' : 'Back'}
                  </button>
                </form>
              )}
            </div>
          )
        })()}
        {sending&&(() => {
          const lastStage = streamEvents.length ? streamEvents[streamEvents.length - 1].stage : 'understanding'
          const liveCopy = getEngagingProgressCopy(lastStage, elapsedThinking, language)
          return (
            <div className="thinking" role="status">
              <span className="thinking-pulse-track" aria-hidden="true">
                <span className="thinking-dot" />
                <span className="thinking-dot" />
                <span className="thinking-dot" />
              </span>
              <span className="thinking-stage-wrap">
                {liveCopy.stageId === 'researching' ? (
                  <BookOpen size={14} aria-hidden="true" />
                ) : liveCopy.stageId === 'verifying' ? (
                  <ShieldCheck size={14} aria-hidden="true" />
                ) : liveCopy.stageId === 'understanding' ? (
                  <Search size={14} aria-hidden="true" />
                ) : (
                  <Scale size={14} aria-hidden="true" />
                )}
                <span>{liveCopy.message}</span>
                <span className="thinking-timer-badge">⏱️ {elapsedThinking}s</span>
              </span>
            </div>
          )
        })()}{error&&<div className="inline-error" role="alert">{error}</div>}<div ref={bottom}/>
      </div></section>
      <Composer key={composerKey} conversationId={active.startsWith('pending-') ? '' : active} welcome={isNewChat} language={language} disabled={sending||!active||changingChat}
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
    {panel&&<Drawer title={panel==='case'?copy.case:panel==='sources'?'Sources':panel==='settings'?(settingsTab==='knowledge'?'Legal Library':settingsTab==='workflow'?'How It Works':settingsTab==='key'?'Your OpenAI key':'Settings'):panel==='roleplay'?'Roleplay':'Drafts'} hideHeader={panel==='roleplay'} onClose={()=>setPanel(null)}>{panel==='settings'?<SettingsPanel initialTab={settingsTab} onTabChange={setSettingsTab} knowledge={knowledge} workflow={workflow} devspaceEnabled={import.meta.env.DEV && devspace} onLoadKnowledge={async()=>{try{setKnowledge(await api.knowledgeBase())}catch(e){setError(getSafeErrorMessage(e, language))}}} onLoadWorkflow={async()=>{try{setWorkflow(await api.agentWorkflow())}catch(e){setError(getSafeErrorMessage(e, language))}}} onDevspaceSaved={()=>{}}/>:panel==='roleplay'&&detail?<PracticePanel caseId={active} language={language} onClose={()=>setPanel(null)}/>:panel==='case'&&detail?<CasePanel detail={detail} onRefresh={()=>{if(active)void select(active)}} onImported={cid=>{void refresh().then(()=>select(cid))}}/>:panel==='sources'?<Sources sources={sources} focus={sourceFocus}/>:<div className="panel-content">{detail?.drafts.map(d=><section className="draft" key={d.id}><h3>{d.title}</h3><small>{d.status} · version {d.version}</small><textarea defaultValue={d.content}/></section>)}{!detail?.drafts.length&&<p>No drafts yet. Ask me to draft a factual seller email or complaint.</p>}</div>}</Drawer>}
  </div>
}
