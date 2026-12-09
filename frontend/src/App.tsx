import type { Session } from '@supabase/supabase-js'
import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import {
  FileText,
  Languages,
  MapPin,
  Menu,
  MoreHorizontal,
  PanelRight,
  Pencil,
  Plus,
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
import { LiquidGlassDefs, NyayLogoMark } from './components/NyayArt'
import PracticePanel from './components/PracticePanel'
import Sidebar from './components/Sidebar'
import UtilityPage, { type UtilityPageName } from './components/UtilityPage'
import { CASES_COPY } from './cases-copy'
import { getTopicMeta } from './icons'
import { CHAT_COPY, detectLanguage, LANGUAGE_TAG, WELCOME_CONTENT } from './language'
import { getSupabaseClient } from './supabase-session'
import { getSafeErrorMessage } from './errors'
import { deriveCaseTitleFromQuery, isDefaultCaseTitle } from './utils/caseTitle'
import {
  buildIncidentElsewhereMessage,
  buildIncidentHereMessage,
  formatCoarseLocation,
  shouldShowInlineLocationPrompt,
  type CoarseUserLocation,
} from './utils/locationPrompt'
import type { Conversation, Detail, Language, Message, Source, SafetyMessage, StreamEvent } from './types'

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

function policyPageAt(pathname: string): 'terms' | 'privacy' | null {
  const path = pathname.replace(/\/$/, '')
  if (path === '/terms') return 'terms'
  if (path === '/privacy') return 'privacy'
  return null
}

function chatIdAt(pathname: string) {
  const encoded = pathname.match(/^\/chat\/([^/]+)\/?$/)?.[1]
  if (!encoded) return undefined
  try { return decodeURIComponent(encoded) } catch { return encoded }
}

function PolicyPage({ kind, onBack }: { kind: 'terms' | 'privacy'; onBack: () => void }) {
  const isTerms = kind === 'terms'
  return (
    <div className="ns-policy-shell">
      <div className="ns-ambient-canvas" aria-hidden="true" />
      <main className="ns-policy-card">
        <div className="ns-policy-top">
          <span className="brand-lockup">
            <NyayLogoMark size={28} />
            <b className="brand-text">Nyay Saathi</b>
          </span>
          <button type="button" className="ns-policy-back" onClick={onBack}>
            ← Back
          </button>
        </div>
        <h1>{isTerms ? 'Terms of Use' : 'Privacy Policy'}</h1>
        {isTerms ? (
          <>
            <p>Nyay Saathi provides general Indian legal information and practical procedural guidance to help everyday citizens understand their options. It is an AI assistant—not a law firm, advocate, or government portal.</p>
            <h2>What Nyay Saathi can and cannot do</h2>
            <ul>
              <li>It explains common Indian laws (BNS, BNSS, Consumer Protection Act, RBI rules) in plain Hindi, English, and Hinglish.</li>
              <li>It helps you organize your facts, checklists, and draft letters that you review before sending.</li>
              <li>It does not file complaints, police reports, or court petitions on your behalf, and it does not replace representation by a qualified advocate.</li>
            </ul>
            <h2>Your responsibility</h2>
            <p>Always verify dates, names, amounts, and local state portal rules before submitting any official complaint. For arrest, bail, or court representation, consult a local advocate or your District Legal Services Authority (DLSA).</p>
          </>
        ) : (
          <>
            <p>Your conversations, case notes, and uploaded documents remain private to your account. We do not sell your personal data or mix your private files into the public legal library.</p>
            <h2>What we store</h2>
            <ul>
              <li>Your account sign-in identifier (Google/Gmail) so your saved chats and cases stay accessible to you.</li>
              <li>Messages, drafts, and files you explicitly attach inside a case—accessible only under your authenticated account.</li>
              <li>Coarse city/state location only if you optionally tap &ldquo;Add location&rdquo;; exact GPS coordinates are discarded in your browser and never stored.</li>
            </ul>
            <h2>Deletion &amp; control</h2>
            <p>You can delete any chat and its attachments at any time from the chat menu, or contact us at <a href="mailto:nyaysathi.ai@gmail.com">nyaysathi.ai@gmail.com</a> for account support.</p>
          </>
        )}
      </main>
    </div>
  )
}

export default function App() {
  const cfg = useMemo(() => backendConfig(), [])
  const isSupabaseMode = cfg.mode === 'supabase' && Boolean(cfg.url && cfg.key)
  const [checkingSession, setCheckingSession] = useState(isSupabaseMode)
  const [authSession, setAuthSession] = useState<SignedInSession | null>(null)
  const [pathname, setPathname] = useState(() => location.pathname)
  const page = utilityPageAt(pathname)
  const policyPage = policyPageAt(pathname)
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
    if ((utilityPageAt(nextPath) || policyPageAt(nextPath)) && !utilityPageAt(location.pathname) && !policyPageAt(location.pathname)) {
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
    if (utilityPageAt(location.pathname) || policyPageAt(location.pathname)) return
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
      <LiquidGlassDefs />
      {policyPage ? (
        <PolicyPage kind={policyPage} onBack={() => navigateTo(returnHref || '/')} />
      ) : (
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
            ) : <AuthPage supabaseUrl={cfg.url!} supabaseKey={cfg.key!} onAuthenticated={applySession} onOpenPolicy={kind => navigateTo(`/${kind}`)} />
          )}
        </>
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
  const [items, setItems] = useState<Conversation[]>([])
  const [active, setActive] = useState('')
  const [detail, setDetail] = useState<Detail | null>(null)
  const [sidebar, setSidebar] = useState(false)
  const [panel, setPanel] = useState<'case' | 'sources' | 'drafts' | 'roleplay' | null>(null)
  const [sources, setSources] = useState<Source[]>([])
  const [sourceFocus, setSourceFocus] = useState<number | undefined>()
  const [languageModal, setLanguageModal] = useState<'initial' | 'open' | 'closed'>('initial')
  const [sending, setSending] = useState(false)
  const [streamingContent, setStreamingContent] = useState('')
  const [streamingThinking, setStreamingThinking] = useState('')
  const [streamingWebSearch, setStreamingWebSearch] = useState(false)
  const [streamingSources, setStreamingSources] = useState<Source[]>([])
  const [error, setError] = useState('')
  const [menu, setMenu] = useState(false)
  const pending = useRef<{ text: string; id: string; caseId: string; language: Language; attachments: string[] } | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const draftAttachments = useRef(new Map<string, ComposerAttachment[]>())
  const [safety, setSafety] = useState<SafetyMessage[]>([])
  const [restoreStatus, setRestoreStatus] = useState<'loading' | 'failed' | 'ready'>('loading')
  const initialized = useRef(false)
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

  function onStreamEvent(event: StreamEvent) {
    if (event.type === 'delta' && typeof event.delta === 'string') {
      setStreamingContent(prev => prev + event.delta)
    } else if (event.type === 'thinking' && typeof event.delta === 'string') {
      setStreamingThinking(prev => prev + event.delta)
    } else if (event.type === 'status' && event.phase === 'searching_web') {
      setStreamingWebSearch(true)
    } else if (event.type === 'sources' && Array.isArray(event.rich_sources)) {
      setStreamingSources(event.rich_sources)
    } else if (event.type === 'safety' && event.content_id && event.text && event.request_id) {
      const item: SafetyMessage = {
        type: 'safety',
        content_id: event.content_id,
        text: event.text,
        request_id: event.request_id,
        sources: event.sources || [],
      }
      setSafety(previous =>
        previous.some(x => x.content_id === item.content_id && x.request_id === item.request_id)
          ? previous
          : [...previous, item],
      )
    }
  }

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
    if (visible && (detail?.messages.length || streamingContent || streamingThinking)) {
      bottom.current?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [visible, detail?.messages, sending, streamingContent, streamingThinking])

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
      const [, list] = await Promise.all([api.bootstrap(), api.list()])
      if (!current()) return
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

  async function refresh() {
    const list = await api.list()
    setItems(list)
  }

  async function makeNew() {
    if (restoreStatus !== 'ready') return
    if (active.startsWith('pending-')) {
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
    setItems(prev => [tempConv, ...prev])
    setSafety([])
    setActive(tempId)
    setDetail(buildEmptyDetail(tempConv))
    setComposerKey(tempId)
    setSidebar(false)
    setPanel(null)
    setError('')

    const createPromise = api.create(language)
    pendingCreateRef.current = { tempId, promise: createPromise }
    try {
      const created = await createPromise
      if (pendingCreateRef.current?.tempId === tempId) {
        pendingCreateRef.current = null
      }
      if (workspaceClosed.current) return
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

  async function send(text: string, files: string[] = []) {
    if (!active || sending) return false
    const activeLang = languageChosen ? language : detectLanguage(text) ?? language
    let cid = active
    const req = crypto.randomUUID()
    setSending(true)
    setStreamingContent('')
    setStreamingThinking('')
    setStreamingWebSearch(false)
    setStreamingSources([])
    setError('')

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

    const optimistic: Message = {
      id: req,
      role: 'user',
      content: text,
      status: 'sending',
      created_at: new Date().toISOString(),
      metadata: { attachment_ids: files },
    }
    setDetail(d => d ? { ...d, messages: [...d.messages, optimistic] } : d)

    if (cid.startsWith('pending-') && pendingCreateRef.current?.tempId === cid) {
      try {
        const created = await pendingCreateRef.current.promise
        cid = created.id
      } catch (e) {
        setError(getSafeErrorMessage(e, activeLang, 'turn_failed'))
        setSending(false)
        return false
      }
    }

    pending.current = { text, id: req, caseId: cid, language: activeLang, attachments: files }
    if (derivedTitle) {
      void api.rename(cid, derivedTitle).catch(() => undefined)
    }
    try {
      await (userLocation
        ? api.streamTurn(cid, text, activeLang, req, files, onStreamEvent, 0, userLocation)
        : api.streamTurn(cid, text, activeLang, req, files, onStreamEvent))
      pending.current = null
      draftAttachments.current.delete(cid)
      const result = await api.detail(cid)
      if (derivedTitle && isDefaultCaseTitle(result.conversation.title)) {
        result.conversation = { ...result.conversation, title: derivedTitle }
      }
      setDetail(d => d?.conversation.id === cid ? result : d)
      await refresh()
      return true
    } catch (e) {
      if (!textDrafts.current.get(cid)) textDrafts.current.set(cid, text)
      setError(getSafeErrorMessage(e, activeLang, 'turn_failed'))
      setDetail(d => d ? { ...d, messages: d.messages.map(m => m.id === req ? { ...m, status: 'failed' } : m) } : d)
      return false
    } finally {
      setSending(false)
      setStreamingContent('')
      setStreamingThinking('')
      setStreamingWebSearch(false)
      setStreamingSources([])
    }
  }

  async function renameCase(id: string, title: string) {
    try {
      await api.rename(id, title)
      setDetail(d => d?.conversation.id === id ? { ...d, conversation: { ...d.conversation, title } } : d)
      await refresh()
    } catch (e) {
      setError(getSafeErrorMessage(e, language))
    }
  }

  async function deleteCase(id: string) {
    if (!confirm('Delete this chat, its uploaded documents, and drafts? This cannot be undone.')) return
    try {
      const index = items.findIndex(c => c.id === id)
      const rest = items.filter(c => c.id !== id)
      await api.remove(id)
      setItems(rest)
      if (id === active) {
        setDetail(null)
        setActive('')
        const next = rest[index] || rest[index - 1]
        if (next) await select(next.id)
        else await makeNew()
      }
      await refresh()
    } catch (e) {
      setError(getSafeErrorMessage(e, language))
    }
  }

  async function remove() { setMenu(false); if (active) await deleteCase(active) }
  async function rename() { setMenu(false); if (!active || !detail) return; const title = prompt('Rename this chat', detail.conversation.title)?.trim(); if (title) await renameCase(active, title) }
  async function exportCase(format: 'docx' | 'pdf' | 'json') { setMenu(false); if (!active) return; try { await api.downloadCaseExport(active, format) } catch (e) { setError(getSafeErrorMessage(e, language)) } }

  async function retry() {
    const p = pending.current
    if (!p || p.caseId !== active || sending) return
    setSending(true)
    setStreamingContent('')
    setStreamingThinking('')
    setStreamingWebSearch(false)
    setStreamingSources([])
    setError('')
    try {
      await api.streamTurn(p.caseId, p.text, p.language, p.id, p.attachments, onStreamEvent)
      const result = await api.detail(p.caseId)
      setDetail(d => d?.conversation.id === p.caseId ? result : d)
      pending.current = null
      await refresh()
    } catch (e) {
      setError(getSafeErrorMessage(e, p.language, 'turn_failed'))
    } finally {
      setSending(false)
      setStreamingContent('')
      setStreamingThinking('')
      setStreamingWebSearch(false)
      setStreamingSources([])
    }
  }

  async function speech(m: Message) {
    const response = await apiFetch(`/api/conversations/${active}/messages/${m.id}/speech`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'X-CSRF-Token': decodeURIComponent(document.cookie.split('; ').find(x => x.startsWith('nyay_csrf='))?.split('=')[1] || '') },
    })
    if (!response.ok) {
      setError('Audio could not be created. The text answer is still available.')
      return
    }
    new Audio(URL.createObjectURL(await response.blob())).play()
  }

  const changingChat = Boolean(requestedChatId && requestedChatId !== active && requestedChatId !== deletedChatId)
  const isNewChat = changingChat || !detail?.messages.length
  const messages = detail?.messages || []
  const copy = CHAT_COPY[language]
  const utilityCopy = ACCOUNT_HELP_COPY[language]
  const welcome = WELCOME_CONTENT[language]
  const languageTag = LANGUAGE_TAG[language]
  const showLanguageModal = visible && (languageModal === 'open' || (languageModal === 'initial' && !languageChosen))
  const hasSufficientContext = Boolean(
    !changingChat && detail &&
    detail.messages.some(m => m.role === 'assistant' && m.status === 'complete') &&
    (Object.keys(detail.case_memory?.facts || {}).length > 0 || detail.messages.length >= 2),
  )

  const liveStreamingMessage: Message | null = sending && (streamingContent || streamingThinking || streamingWebSearch)
    ? {
        id: 'streaming-assistant',
        role: 'assistant',
        content: streamingContent,
        status: 'streaming',
        created_at: new Date().toISOString(),
        metadata: {
          sources: streamingSources,
          ...(streamingThinking ? { thinking_summary: streamingThinking } : {}),
          ...(streamingWebSearch ? { used_web_search: true } : {}),
        },
      }
    : null

  const waitingCopy =
    language === 'hi'
      ? 'जवाब तैयार हो रहा है…'
      : language === 'hinglish'
        ? 'Jawab taiyaar ho raha hai…'
        : 'Preparing your guidance…'

  return (
    <div className="app-shell" hidden={!visible}>
      <div className="ns-ambient-canvas" aria-hidden="true" />
      <Sidebar
        open={sidebar}
        items={items}
        active={active}
        onNew={makeNew}
        onSelect={select}
        onClose={() => setSidebar(false)}
        onRename={renameCase}
        onDelete={deleteCase}
        language={language}
        utilityLinks={{
          languageTag,
          cases: CASES_COPY[language].title,
          account: utilityCopy.account,
          help: utilityCopy.help,
          label: utilityCopy.navigation,
          onNavigate: navigateFromChat,
        }}
      />
      {sidebar && <div className="scrim" onClick={() => setSidebar(false)} />}
      <main className={`chat-shell ${isNewChat ? 'welcome-mode' : ''}`}>
        <header className="topbar ns-glass-topbar" lang={languageTag}>
          <button className="menu-button" onClick={() => setSidebar(true)} aria-label="Open chat history"><Menu size={20} /></button>
          <button className="mobile-new" onClick={makeNew} aria-label="New chat"><Plus size={20} /></button>
          <div className="case-title">
            <div className="case-title-row">
              <b>{isNewChat ? 'Nyay Saathi' : detail?.conversation.title || 'Nyay Saathi'}</b>
              {!changingChat && !isNewChat && detail?.case_memory?.domain && detail.case_memory.domain !== 'unknown' && (() => {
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
                title="Shared coarse location for state-specific legal portals (click to clear)."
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
                <span>{locating ? (language === 'hi' ? 'खोज रहे हैं…' : 'Locating…') : (language === 'hi' ? 'लोकेशन' : 'Location')}</span>
              </button>
            )}
            <div className="language-pill" title="Response language / भाषा">
              <Languages size={15} aria-hidden="true" style={{ cursor: 'pointer', color: 'var(--primary)' }} onClick={() => setLanguageModal('open')} />
              <select aria-label="Response language" value={language} onChange={e => handleLanguageSelect(e.target.value as Language)}>
                <option value="en">English</option>
                <option value="hi">हिन्दी</option>
                <option value="hinglish">Hinglish</option>
              </select>
            </div>
            {hasSufficientContext && (
              <button onClick={() => setPanel('roleplay')} className="topbar-roleplay-btn unlocked" aria-label="Roleplay" title="Practice answering tough questions">
                <Swords size={15} aria-hidden="true" /> <span>Practice</span>
              </button>
            )}
            {!isNewChat && (
              <button onClick={() => setPanel('case')} className="topbar-case-btn" aria-label={copy.case} title={copy.case} disabled={!detail || changingChat}>
                <PanelRight size={16} aria-hidden="true" /> <span>{copy.case}</span>
              </button>
            )}
            {!isNewChat && (
              <div className="menu-wrap">
                <button aria-label="Case menu" disabled={changingChat} onClick={() => setMenu(!menu)}><MoreHorizontal size={18} /></button>
                {menu && (
                  <div className="dropdown">
                    <button onClick={rename}><Pencil size={15} /> Rename chat</button>
                    <button onClick={() => exportCase('docx')}><FileText size={15} /> Export DOCX</button>
                    <button onClick={() => exportCase('pdf')}><FileText size={15} /> Export PDF</button>
                    <button onClick={() => exportCase('json')}><FileText size={15} /> Export JSON</button>
                    <button className="danger" onClick={remove}><Trash2 size={15} /> Delete chat</button>
                  </div>
                )}
              </div>
            )}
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
          <section className="messages" aria-live="polite">
            <div className="message-column">
              {isNewChat && (
                <div className="welcome-copy" lang={languageTag}>
                  <div className="welcome-emblem-row">
                    <NyayLogoMark size={44} />
                    <div className="welcome-lang-selector" role="group" aria-labelledby="welcome-language-label">
                      <span id="welcome-language-label" className="sr-only">Language</span>
                      <button type="button" className="welcome-lang-btn" lang="hi" aria-pressed={language === 'hi'} onClick={() => handleLanguageSelect('hi')}>हिन्दी</button>
                      <button type="button" className="welcome-lang-btn" lang="en" aria-pressed={language === 'en'} onClick={() => handleLanguageSelect('en')}>English</button>
                      <button type="button" className="welcome-lang-btn" lang="en" aria-pressed={language === 'hinglish'} onClick={() => handleLanguageSelect('hinglish')}>Hinglish</button>
                    </div>
                  </div>
                  <p className="welcome-greeting">{welcome.badge}</p>
                  <h1>{welcome.headline}</h1>
                  <p className="welcome-description">{welcome.description}</p>
                </div>
              )}

              {messages.map(m => (
                <MessageView
                  key={m.id}
                  message={m}
                  onSources={(s, focus) => { setSources(s); setSourceFocus(focus); setPanel('sources') }}
                  onRetry={m.status === 'failed' ? retry : undefined}
                  onSpeech={m.role === 'assistant' ? () => speech(m) : undefined}
                  onOpenCase={() => setPanel('case')}
                />
              ))}

              {liveStreamingMessage && (
                <MessageView
                  message={liveStreamingMessage}
                  onSources={(s, focus) => { setSources(s); setSourceFocus(focus); setPanel('sources') }}
                />
              )}

              {safety
                .filter(item => !messages.some(m => m.metadata?.safety_messages?.some(s => s.request_id === item.request_id && s.content_id === item.content_id)))
                .map(item => (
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
                                ? 'अधिकार-क्षेत्र घटना के स्थान पर निर्भर करता है।'
                                : language === 'hinglish'
                                  ? 'Jurisdiction incident ki jagah par depend karta hai.'
                                  : 'Police station and court jurisdiction depend on where the incident occurred.'}
                            </p>
                          </>
                        ) : (
                          <>
                            <strong>
                              {language === 'hi'
                                ? 'अपने राज्य के आधिकारिक पोर्टल चाहिए?'
                                : language === 'hinglish'
                                  ? 'Apne state ke official portals chahiye?'
                                  : 'Want state-specific portals & helplines?'}
                            </strong>
                            <p>
                              {language === 'hi'
                                ? 'केवल शहर/राज्य उपयोग होता है — GPS सेव नहीं होता।'
                                : language === 'hinglish'
                                  ? 'Sirf city/state use hota hai — exact GPS save nahi hota.'
                                  : 'Only approximate city/state is used; exact GPS is never stored.'}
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
                                  ? (language === 'hi' ? 'लोकेशन खोज रहे हैं…' : 'Detecting…')
                                  : (language === 'hi' ? 'लोकेशन शेयर करें' : language === 'hinglish' ? 'Location share karein' : 'Share location')}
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
                              ? 'जैसे: कानपुर, उत्तर प्रदेश'
                              : language === 'hinglish'
                                ? 'e.g. Kanpur, UP'
                                : 'e.g. Kanpur, Uttar Pradesh'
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

              {sending && !streamingContent && !streamingThinking && !streamingWebSearch && (
                <div className="thinking ns-calm-pulse" role="status">
                  <span className="thinking-pulse-track" aria-hidden="true">
                    <span className="thinking-dot" />
                    <span className="thinking-dot" />
                    <span className="thinking-dot" />
                  </span>
                  <span>{waitingCopy}</span>
                </div>
              )}

              {error && <div className="inline-error" role="alert">{error}</div>}
              <div ref={bottom} />
            </div>
          </section>

          <Composer
            key={composerKey}
            conversationId={active.startsWith('pending-') ? '' : active}
            welcome={isNewChat}
            language={language}
            disabled={sending || !active || changingChat}
            initial={textDrafts.current.get(active)}
            initialAttachments={draftAttachments.current.get(active)}
            suspended={!visible || changingChat}
            onDraftChange={value => { if (active) textDrafts.current.set(active, value) }}
            onSend={send}
            onUpload={(id, name, status) => {
              draftAttachments.current.set(active, [...(draftAttachments.current.get(active) ?? []), { id, name, status }])
              if (active) void api.detail(active).then(d => setDetail(cur => cur?.conversation.id === active ? d : cur)).catch(() => {})
            }}
            onRemove={id => draftAttachments.current.set(active, (draftAttachments.current.get(active) ?? []).filter(file => file.id !== id))}
          />
        </div>
      </main>

      {showLanguageModal && (
        <LanguageIntroModal
          currentLanguage={language}
          onSelect={handleLanguageSelect}
          onClose={() => setLanguageModal('closed')}
        />
      )}

      {panel && (
        <Drawer
          title={panel === 'case' ? copy.case : panel === 'sources' ? 'Sources' : panel === 'roleplay' ? 'Practice' : 'Drafts'}
          hideHeader={panel === 'roleplay'}
          onClose={() => setPanel(null)}
        >
          {panel === 'roleplay' && detail ? (
            <PracticePanel caseId={active} language={language} onClose={() => setPanel(null)} />
          ) : panel === 'case' && detail ? (
            <CasePanel detail={detail} onRefresh={() => { if (active) void select(active) }} onImported={cid => { void refresh().then(() => select(cid)) }} />
          ) : panel === 'sources' ? (
            <Sources sources={sources} focus={sourceFocus} />
          ) : (
            <div className="panel-content">
              {detail?.drafts.map(d => (
                <section className="draft" key={d.id}>
                  <h3>{d.title}</h3>
                  <small>{d.status} · version {d.version}</small>
                  <textarea defaultValue={d.content} />
                </section>
              ))}
              {!detail?.drafts.length && <p>No drafts yet. Ask me to draft a factual complaint or letter.</p>}
            </div>
          )}
        </Drawer>
      )}
    </div>
  )
}
