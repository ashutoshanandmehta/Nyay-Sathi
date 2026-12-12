import type { Session } from '@supabase/supabase-js'
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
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
import Composer, { type ComposerAttachment } from './components/Composer'
import HelpPage from './components/HelpPage'
import LanguageIntroModal from './components/LanguageIntroModal'
import MessageView from './components/MessageView'
import { formatReplySubmission, type ReplyDraft } from './components/ReplyQuestions'
import { NyayLogoMark } from './components/NyayArt'
import Sidebar from './components/Sidebar'
import UtilityPage, { type UtilityPageName } from './components/UtilityPage'

import { CASES_COPY } from './cases-copy'
import { getTopicMeta } from './icons'
import { CHAT_COPY, detectLanguage, LANGUAGE_TAG, WELCOME_CONTENT } from './language'
import { getSafeErrorMessage, SafeAppError } from './errors'
import { deriveCaseTitleFromQuery, isDefaultCaseTitle } from './utils/caseTitle'
import {
  buildNaturalLocationReply,
  formatCoarseLocation,
  shouldShowLocationChip,
  type CoarseUserLocation,
} from './utils/locationPrompt'
import type { AnyReplyForm, AnyReplySubmission, Conversation, Detail, Language, Message, ResolutionBlock, Source, SafetyMessage, StreamEvent } from './types'
import type { BentoReply } from '../../supabase/functions/nyay-api/bento-contract'

const CasesPage = lazy(() => import('./components/CasesPage'))
const PracticePanel = lazy(() => import('./components/PracticePanel'))
const Drawer = lazy(() => import('./components/Drawer').then(m => ({ default: m.Drawer })))
const CasePanel = lazy(() => import('./components/Drawer').then(m => ({ default: m.CasePanel })))
const Sources = lazy(() => import('./components/Drawer').then(m => ({ default: m.Sources })))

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
              <li>If you choose to share location, your browser sends rounded coordinates to OpenStreetMap to look up your city or state. Your chat receives the city, district, or state.</li>
            </ul>
            <h2>Deletion &amp; control</h2>
            <p>You can delete a chat from its menu. Case records, including documents and drafts saved to the case, are managed in My cases. You can also contact us at <a href="mailto:nyaysathi.ai@gmail.com">nyaysathi.ai@gmail.com</a> for account support.</p>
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
  const chatEvents = useRef<BroadcastChannel | null>(null)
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

  useEffect(() => {
    if (!owner || typeof BroadcastChannel === 'undefined') return
    const channel = new BroadcastChannel('nyay-chat-deletion:' + owner)
    chatEvents.current = channel
    channel.onmessage = ({ data }) => {
      if (typeof data === 'string' && data.length > 0 && data.length <= 100) {
        setDeletedChat({ owner, id: data })
      }
    }
    return () => {
      channel.close()
      chatEvents.current = null
    }
  }, [owner])

  function announceChatDeleted(id: string) {
    if (!owner) return
    setDeletedChat({ owner, id })
    chatEvents.current?.postMessage(id)
  }

  function applySession(session: Session | null) {
    setAuthSession(isSignedInSession(session) ? session : null)
    setCheckingSession(false)
  }

  useEffect(() => {
    if (!isSupabaseMode || !cfg.url || !cfg.key) return
    const { url, key } = cfg
    let current = true
    let receivedAuthEvent = false
    let unsubscribe: (() => void) | undefined
    // The Supabase client is loaded on demand so it stays out of the first JavaScript download.
    void import('./supabase-session').then(({ getSupabaseClient }) => {
      if (!current) return
      const sb = getSupabaseClient(url, key)
      const { data: { subscription } } = sb.auth.onAuthStateChange((_event, session) => {
        if (!current) return
        receivedAuthEvent = true
        applySession(session)
      })
      unsubscribe = () => subscription.unsubscribe()
      return sb.auth.getSession().then(({ data, error }) => {
        if (current && !receivedAuthEvent) applySession(error ? null : data.session)
      })
    }).catch(() => {
      if (current && !receivedAuthEvent) applySession(null)
    })
    return () => {
      current = false
      unsubscribe?.()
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

  function replaceChatPath(id?: string) {
    if (utilityPageAt(location.pathname) || policyPageAt(location.pathname)) return
    const nextPath = id ? '/chat/' + encodeURIComponent(id) : '/'
    if (location.pathname !== nextPath) history.replaceState({}, '', nextPath)
    setPathname(nextPath)
  }

  async function signOut() {
    if (!cfg.url || !cfg.key || !authSession) return
    const { getSupabaseClient } = await import('./supabase-session')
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
      {policyPage ? (
        <PolicyPage kind={policyPage} onBack={() => navigateTo(returnHref || '/')} />
      ) : (
        <>
          {page && (
            <UtilityPage page={page} language={language} chatHref={chatHref} signedOut={!owner}
              standaloneCases={isSupabaseMode} onNavigate={navigate}>
              {page === 'account' ? (
                <AccountPage key={owner ?? 'signed-out'} identity={identity} language={language} onLanguageChange={selectLanguage}
                  onNavigate={navigate} onChatDeleted={announceChatDeleted} />
              ) : page === 'help' ? <HelpPage language={language} onLanguageChange={selectLanguage} />
                : owner ? <Suspense fallback={null}><CasesPage key={owner} standaloneCases={isSupabaseMode} language={language} onNavigate={navigate}
                  onOpenChat={id => navigateTo('/chat/' + encodeURIComponent(id))} /></Suspense>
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
              onChatOpened={replaceChatPath} onChatDeleted={announceChatDeleted} />
          ) : !page && (
            checkingSession ? (
              <div className="ns-auth-loading" role="status" lang={LANGUAGE_TAG[language]}>
                {ACCOUNT_HELP_COPY[language].loadingAccount}
              </div>
            ) : <AuthPage supabaseUrl={cfg.url!} supabaseKey={cfg.key!} onAuthenticated={applySession} language={language} onLanguageChange={selectLanguage} onOpenPolicy={kind => navigateTo(`/${kind}`)} />
          )}
        </>
      )}
    </>
  )
}

type PendingTurn = {
  text: string
  id: string
  caseId: string
  language: Language
  attachments: string[]
  location: CoarseUserLocation | null
  reply?: AnyReplySubmission
}

type ActiveTurn = { conversationId: string; controller: AbortController }

function ChatWorkspace({
  visible, language, languageChosen, onLanguageChange, onNavigate,
  deletedChatId, requestedChatId, onChatOpened, onChatDeleted,
}: {
  visible: boolean
  language: Language
  languageChosen: boolean
  onLanguageChange: (value: Language) => void
  onNavigate: (event: MouseEvent<HTMLAnchorElement>) => boolean
  deletedChatId?: string
  requestedChatId?: string
  onChatOpened: (id?: string) => void
  onChatDeleted: (id: string) => void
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
  const [streamingChat, setStreamingChat] = useState('')
  const turnInFlight = useRef<ActiveTurn | null>(null)
  const [streamingContent, setStreamingContent] = useState('')
  const [streamingThinking, setStreamingThinking] = useState('')
  const [streamingWebSearch, setStreamingWebSearch] = useState(false)
  const [streamingSources, setStreamingSources] = useState<Source[]>([])
  const [streamingBlocks, setStreamingBlocks] = useState<ResolutionBlock[]>([])
  const [streamingBento, setStreamingBento] = useState<Partial<BentoReply>>()
  const [streamingForm, setStreamingForm] = useState<AnyReplyForm>()
  const [streamingStage, setStreamingStage] = useState('understanding')
  const [replyDrafts, setReplyDrafts] = useState<Record<string, ReplyDraft>>({})
  const [error, setError] = useState('')
  const [menu, setMenu] = useState(false)
  const pending = useRef<PendingTurn | null>(null)
  const messagesViewport = useRef<HTMLElement>(null)
  const followLatest = useRef(true)
  const [answerReady, setAnswerReady] = useState(false)
  const draftAttachments = useRef(new Map<string, ComposerAttachment[]>())
  const [safety, setSafety] = useState<SafetyMessage[]>([])
  const [restoreStatus, setRestoreStatus] = useState<'loading' | 'failed' | 'ready'>('loading')
  const initialized = useRef(false)
  const loadSequence = useRef(0)
  const workspaceClosed = useRef(false)
  const textDrafts = useRef(new Map<string, string>())
  const pendingCreations = useRef(new Map<string, Promise<Conversation>>())
  const deletedIds = useRef(new Set<string>())
  const deletingIds = useRef(new Set<string>())
  const [composerKey, setComposerKey] = useState(() => 'draft-' + crypto.randomUUID())
  const selection = useRef({ id: '', composer: composerKey })
  const [userLocation, setUserLocation] = useState<CoarseUserLocation | null>(null)
  const [locating, setLocating] = useState(false)
  const [dismissedLocationChats, setDismissedLocationChats] = useState<Record<string, boolean>>({})

  async function requestDeviceLocation(replyInChat = false) {
    if (locating) return
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError(language === 'hi'
        ? 'इस ब्राउज़र में लोकेशन सेवा उपलब्ध नहीं है। आप सीधे अपने संदेश में शहर/राज्य लिख सकते हैं।'
        : 'Location sharing is not supported in this browser. You can mention your city or state directly in chat.')
      return
    }
    const originalChat = selection.current.id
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
      const nextLoc: CoarseUserLocation = {
        ...(city ? { city } : {}),
        ...(district ? { district } : {}),
        ...(state ? { state } : {}),
        source: 'browser_geolocation',
      }
      setUserLocation(nextLoc)
      if (replyInChat && originalChat === selection.current.id) {
        const locLabel = formatCoarseLocation(nextLoc)
        if (locLabel) {
          if (active) setDismissedLocationChats(prev => ({ ...prev, [active]: true }))
          void send(buildNaturalLocationReply(locLabel, language), [], nextLoc)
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
    if (event.type === 'progress') {
      setStreamingStage(event.stage)
      if (event.question_form) setStreamingForm(event.question_form)
      if (typeof event.approved_text === 'string') setStreamingContent(event.approved_text)
    } else if (event.type === 'delta' && typeof event.delta === 'string') {
      setStreamingContent(prev => prev + event.delta)
    } else if (event.type === 'thinking') {
      if (typeof event.thinking_summary === 'string') setStreamingThinking(event.thinking_summary)
      else if (typeof event.delta === 'string') setStreamingThinking(current => current + event.delta)
    } else if (event.type === 'status' && event.phase === 'searching_web') {
      setStreamingWebSearch(true)
    } else if (event.type === 'sources' && Array.isArray(event.rich_sources)) {
      setStreamingSources(event.rich_sources)
    } else if (event.type === 'answer_block' && event.block) {
      const block = event.block
      if (block.publication_status === 'approved' || block.publication_status === 'partial') {
        setStreamingBlocks(previous => [
          ...previous.filter(item => item.block_id !== block.block_id),
          block,
        ])
      }
    } else if (event.type === 'bento_delta' || event.type === 'bento_snapshot' || event.type === 'result') {
      if (event.bento) {
        const bento = event.bento
        setStreamingBento(current => event.type === 'bento_delta' ? { ...current, ...bento } : bento)
        setStreamingForm(undefined)
      }
      if (Array.isArray(event.rich_sources)) setStreamingSources(event.rich_sources)
      if (event.used_web_search) setStreamingWebSearch(true)
      if (typeof event.thinking_summary === 'string') setStreamingThinking(event.thinking_summary)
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
    return () => {
      workspaceClosed.current = true
      turnInFlight.current?.controller.abort()
    }
  }, [])

  useEffect(() => {
    if (deletedChatId) forgetChat(deletedChatId)
  }, [deletedChatId])

  useEffect(() => {
    if (!visible) return
    if (requestedChatId && deletedIds.current.has(requestedChatId)) {
      makeNew()
      setError(CHAT_COPY[language].chatUnavailable)
      return
    }
    const target = requestedChatId
    if (!initialized.current) {
      initialized.current = true
      void initialise(target)
    } else if (target && target !== selection.current.id) {
      void select(target)
    }
  }, [visible, requestedChatId])

  useEffect(() => {
    if (!visible || !followLatest.current) return
    const viewport = messagesViewport.current
    if (!viewport) return
    const frame = requestAnimationFrame(() => {
      if (followLatest.current) viewport.scrollTop = viewport.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [visible, detail?.messages, streamingContent, streamingBento, streamingThinking, streamingBlocks, streamingForm, streamingChat])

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

  function changeSelection(id: string, key: string) {
    if (selection.current.id !== id) {
      followLatest.current = true
      setAnswerReady(false)
    }
    selection.current = { id, composer: key }
    setActive(id)
    setComposerKey(key)
  }

  async function initialise(targetId?: string) {
    const sequence = ++loadSequence.current
    const current = () => !workspaceClosed.current && loadSequence.current === sequence
    setRestoreStatus('loading')
    try {
      const [, list] = await Promise.all([api.bootstrap(), api.list()])
      if (!current()) return
      const available = list.filter(chat => !deletedIds.current.has(chat.id))
      setItems(available)
      const target = targetId ?? available[0]?.id
      if (target) await select(target)
      else {
        setRestoreStatus('ready')
        onChatOpened()
      }
    } catch {
      if (current()) setRestoreStatus('failed')
    }
  }

  async function refresh() {
    const list = await api.list()
    if (!workspaceClosed.current) setItems(list.filter(chat => !deletedIds.current.has(chat.id)))
  }

  function makeNew() {
    initialized.current = true
    loadSequence.current++
    if (!selection.current.id) textDrafts.current.delete(selection.current.composer)
    changeSelection('', 'draft-' + crypto.randomUUID())
    setDetail(null)
    setSafety([])
    setSidebar(false)
    setPanel(null)
    setMenu(false)
    setError('')
    setRestoreStatus('ready')
    onChatOpened()
  }

  function forgetChat(id: string) {
    deletedIds.current.add(id)
    textDrafts.current.delete(id)
    draftAttachments.current.delete(id)
    setItems(current => current.filter(chat => chat.id !== id))
    if (pending.current?.caseId === id) pending.current = null
    const running = turnInFlight.current
    if (running?.conversationId === id) {
      running.controller.abort()
      finishTurn(running)
    }
    if (selection.current.id === id) {
      textDrafts.current.delete(selection.current.composer)
      draftAttachments.current.delete(selection.current.composer)
    }
    if (selection.current.id === id || chatIdAt(location.pathname) === id) makeNew()
  }

  function ensureConversation(key: string, chatLanguage: Language) {
    if (workspaceClosed.current || selection.current.composer !== key) {
      return Promise.reject(new SafeAppError('request_failed'))
    }
    if (selection.current.id) return Promise.resolve(selection.current.id)
    let creation = pendingCreations.current.get(key)
    if (!creation) {
      const sequence = loadSequence.current
      creation = api.create(chatLanguage, undefined, key.slice('draft-'.length)).then(created => {
        if (workspaceClosed.current) return created
        setItems(current => current.some(chat => chat.id === created.id) ? current : [created, ...current])
        if (selection.current.composer === key && loadSequence.current === sequence) {
          textDrafts.current.delete(key)
          changeSelection(created.id, key)
          setDetail(buildEmptyDetail(created))
          onChatOpened(created.id)
        }
        return created
      }).finally(() => pendingCreations.current.delete(key))
      pendingCreations.current.set(key, creation)
    }
    return creation.then(created => {
      if (workspaceClosed.current) throw new SafeAppError('auth_required')
      return created.id
    })
  }

  async function select(id: string) {
    if (deletedIds.current.has(id)) {
      if (chatIdAt(location.pathname) === id) makeNew()
      return
    }
    const sequence = ++loadSequence.current
    const current = () => !workspaceClosed.current && loadSequence.current === sequence
    setRestoreStatus('loading')
    setPanel(null)
    setMenu(false)
    setError('')
    try {
      const d = await api.detail(id)
      if (!current()) return
      if (d.conversation.id !== id) throw new Error('Unexpected chat')
      if (deletedIds.current.has(id)) {
        makeNew()
        return
      }
      const key = selection.current.id === id ? selection.current.composer : id
      changeSelection(id, key)
      setDetail(d)
      setSafety(d.safety_messages || [])
      setItems(previous => previous.some(chat => chat.id === id) ? previous : [d.conversation, ...previous])
      setSidebar(false)
      setRestoreStatus('ready')
      onChatOpened(id)
      if (d.messages.at(-1)?.role === 'user') void recoverRunningTurn(id, sequence)
    } catch (error) {
      if (!current()) return
      if (error instanceof SafeAppError && error.code === 'not_found') {
        forgetChat(id)
        setRestoreStatus('ready')
        setError(CHAT_COPY[language].chatUnavailable)
      } else {
        setRestoreStatus('failed')
      }
    }
  }

  function startTurn() {
    if (turnInFlight.current) return null
    const turn = { conversationId: selection.current.id, controller: new AbortController() }
    turnInFlight.current = turn
    followLatest.current = true
    setAnswerReady(false)
    setSending(true)
    setStreamingContent('')
    setStreamingThinking('')
    setStreamingWebSearch(false)
    setStreamingSources([])
    setStreamingBlocks([])
    setStreamingBento(undefined)
    setStreamingForm(undefined)
    setStreamingStage('understanding')
    setError('')
    return turn
  }

  function finishTurn(turn: ActiveTurn) {
    if (turnInFlight.current !== turn) return
    turnInFlight.current = null
    setSending(false)
    setStreamingChat('')
    setStreamingContent('')
    setStreamingThinking('')
    setStreamingWebSearch(false)
    setStreamingSources([])
    setStreamingBlocks([])
    setStreamingBento(undefined)
    setStreamingForm(undefined)
  }

  async function recoverRunningTurn(id: string, sequence: number) {
    if (turnInFlight.current) return
    let turn: ActiveTurn | null = null
    try {
      const saved = await api.activeTurn(id)
      if (!saved || workspaceClosed.current || loadSequence.current !== sequence || selection.current.id !== id) return
      turn = startTurn()
      if (!turn) return
      setStreamingChat(id)
      await api.resumeTurn(id, saved.request_id, event => {
        if (turn?.controller.signal.aborted || workspaceClosed.current) return
        if (event.type !== 'safety' || selection.current.id === id) onStreamEvent(event)
      }, 0, false, turn.controller.signal, saved.event_transport)
      if (turn.controller.signal.aborted || workspaceClosed.current) return
      const result = await api.detail(id)
      if (turn.controller.signal.aborted || workspaceClosed.current) return
      setDetail(current => current?.conversation.id === id ? result : current)
      if (selection.current.id === id) setAnswerReady(true)
    } catch (error) {
      if (turn && !turn.controller.signal.aborted && !workspaceClosed.current && selection.current.id === id) {
        if (error instanceof SafeAppError && error.code === 'not_found') forgetChat(id)
        else setError(getSafeErrorMessage(error, language, 'turn_failed'))
      }
    } finally {
      if (turn) finishTurn(turn)
    }
  }

  async function deliverTurn(turn: ActiveTurn, request: PendingTurn, derivedTitle?: string | null) {
    const cid = request.caseId
    pending.current = request
    setStreamingChat(cid)
    try {
      let directCommit: StreamEvent | null = null
      const onProgress = (event: StreamEvent) => {
        if (turn.controller.signal.aborted || workspaceClosed.current) return
        if (event.type === 'result' && event.assistant_message) directCommit = event
        if (event.type !== 'safety' || selection.current.id === cid) onStreamEvent(event)
      }
      const intake: [AnyReplySubmission?] = request.reply ? [request.reply] : []
      await api.streamTurn(cid, request.text, request.language, request.id, request.attachments,
        onProgress, 0, request.location, turn.controller.signal, ...intake)
      if (turn.controller.signal.aborted || workspaceClosed.current) return false
      const committed = directCommit as StreamEvent | null
      const assistant = committed?.assistant_message
      if (committed && assistant) {
        setDetail(current => {
          if (current?.conversation.id !== cid) return current
          const optimistic = current.messages.find(message => message.id === request.id)
          const receipt = committed.user_message ?? optimistic
          const messages = current.messages.filter(message => message.id !== request.id &&
            message.id !== receipt?.id && message.id !== assistant.id)
          if (receipt) {
            messages.push({
              ...receipt,
              status: 'complete',
              metadata: {
                ...receipt.metadata,
                ...(request.reply ? { reply_form_id: request.reply.form_id } : {}),
              },
            })
          }
          messages.push(assistant)
          return {
            ...current,
            conversation: derivedTitle && isDefaultCaseTitle(current.conversation.title)
              ? { ...current.conversation, title: derivedTitle }
              : current.conversation,
            case_memory: committed.case_memory ?? current.case_memory,
            messages,
          }
        })
      } else {
        const result = await api.detail(cid)
        if (turn.controller.signal.aborted || workspaceClosed.current) return false
        if (derivedTitle && isDefaultCaseTitle(result.conversation.title)) {
          result.conversation = { ...result.conversation, title: derivedTitle }
        }
        setDetail(current => current?.conversation.id === cid ? result : current)
        void refresh().catch(() => undefined)
      }
      if (pending.current === request) pending.current = null
      if (request.reply) {
        const formId = request.reply.form_id
        setReplyDrafts(previous => {
          const next = { ...previous }
          delete next[formId]
          return next
        })
      } else {
        draftAttachments.current.delete(cid)
        if (selection.current.id === cid) draftAttachments.current.delete(selection.current.composer)
      }
      if (selection.current.id === cid) setAnswerReady(true)
      return true
    } catch (error) {
      if (turn.controller.signal.aborted || workspaceClosed.current) return false
      if (!request.reply && error instanceof SafeAppError && error.code === 'not_found') forgetChat(cid)
      if (request.reply && selection.current.id === cid) {
        const saved = await api.detail(cid).catch(() => null)
        if (turn.controller.signal.aborted || workspaceClosed.current) return false
        if (saved?.messages.some(message => message.metadata?.reply_form_id === request.reply?.form_id)) {
          setDetail(current => current?.conversation.id === cid ? saved : current)
        }
      }
      if (selection.current.id === cid || !selection.current.id) {
        setError(getSafeErrorMessage(error, request.language, 'turn_failed'))
      }
      setDetail(d => d?.conversation.id === cid ? {
        ...d,
        messages: d.messages.map(m => m.id === request.id ? { ...m, status: 'failed' } : m),
      } : d)
      return false
    }
  }

  async function send(text: string, files: string[] = [], locationOverride?: CoarseUserLocation | null, reply?: AnyReplySubmission) {
    if (restoreStatus === 'loading') return false
    const turn = startTurn()
    if (!turn) return false
    const key = selection.current.composer
    const activeLang = languageChosen ? language : detectLanguage(text) ?? language
    try {
      const cid = selection.current.id || await ensureConversation(key, activeLang)
      if (turn.controller.signal.aborted || deletedIds.current.has(cid)) return false
      turn.conversationId = cid
      const prior = pending.current
      const request = !reply && !prior?.reply && prior?.caseId === cid && prior.text === text
        && prior.attachments.length === files.length && prior.attachments.every((id, i) => id === files[i])
        ? prior
        : {
            id: reply ? `reply_${reply.form_id}` : crypto.randomUUID(), text, caseId: cid, language: activeLang, attachments: files, reply,
            location: locationOverride !== undefined ? locationOverride : userLocation,
          }
      const currentConv = items.find(c => c.id === cid) || detail?.conversation
      const derivedTitle = !reply && isDefaultCaseTitle(currentConv?.title) ? deriveCaseTitleFromQuery(text) : null
      const snippet = text.trim().replace(/\s+/g, ' ').slice(0, 90)
      setItems(previous => previous.map(item => item.id === cid ? {
        ...item,
        ...(derivedTitle ? { title: derivedTitle } : {}),
        last_message: snippet,
        updated_at: new Date().toISOString(),
      } : item))
      const optimistic: Message = {
        id: request.id, role: 'user', content: text, status: 'sending',
        created_at: new Date().toISOString(), metadata: { attachment_ids: files },
      }
      setDetail(d => d?.conversation.id === cid ? {
        ...d,
        conversation: derivedTitle ? { ...d.conversation, title: derivedTitle } : d.conversation,
        messages: [...d.messages.filter(m => m.id !== request.id), optimistic],
      } : d)
      if (derivedTitle) void api.rename(cid, derivedTitle).catch(() => undefined)
      return await deliverTurn(turn, request, derivedTitle)
    } catch (error) {
      if (!workspaceClosed.current && selection.current.composer === key) {
        setError(getSafeErrorMessage(error, activeLang, 'turn_failed'))
      }
      return false
    } finally {
      finishTurn(turn)
    }
  }

  function openCasePanel() {
    setPanel('case')
    const id = selection.current.id
    if (!id || turnInFlight.current) return
    const sequence = loadSequence.current
    void api.detail(id).then(result => {
      if (workspaceClosed.current || loadSequence.current !== sequence || turnInFlight.current) return
      setDetail(current => current?.conversation.id === id ? result : current)
    }).catch(() => undefined)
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
    if (deletingIds.current.has(id) || !confirm(ACCOUNT_HELP_COPY[language].confirmRemove)) return
    deletingIds.current.add(id)
    const selectionAtRequest = loadSequence.current
    try {
      await api.remove(id)
      if (!workspaceClosed.current) {
        const index = items.findIndex(chat => chat.id === id)
        const available = items.filter(chat => chat.id !== id && !deletedIds.current.has(chat.id))
        const next = selection.current.id === id && loadSequence.current === selectionAtRequest
          ? available[index] ?? available[index - 1]
          : undefined
        forgetChat(id)
        onChatDeleted(id)
        if (next) await select(next.id)
      }
    } catch (error) {
      if (error instanceof SafeAppError && error.code === 'not_found') forgetChat(id)
      else setError(ACCOUNT_HELP_COPY[language].removeError)
    } finally {
      deletingIds.current.delete(id)
    }
  }

  async function remove() { setMenu(false); if (active) await deleteCase(active) }
  async function rename() { setMenu(false); if (!active || !detail) return; const title = prompt('Rename this chat', detail.conversation.title)?.trim(); if (title) await renameCase(active, title) }
  async function exportCase(format: 'docx' | 'pdf' | 'json') { setMenu(false); if (!active) return; try { await api.downloadCaseExport(active, format) } catch (e) { setError(getSafeErrorMessage(e, language)) } }

  async function retry() {
    const request = pending.current
    if (!request || request.caseId !== selection.current.id) return
    const turn = startTurn()
    if (!turn) return
    try {
      await deliverTurn(turn, request)
    } finally {
      finishTurn(turn)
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

  const activeStream = sending && streamingChat === active
  const hasStreamingBento = Boolean(
    streamingBento && (
      streamingBento.headline ||
      streamingBento.summary ||
      streamingBento.caveat ||
      streamingBento.callout ||
      streamingBento.steps?.length ||
      streamingBento.table ||
      streamingBento.drawer ||
      streamingBento.questions?.length
    ),
  )
  const liveStreamingMessage: Message | null = activeStream && (streamingContent || hasStreamingBento || streamingThinking || streamingWebSearch || streamingBlocks.length || streamingForm)
    ? {
        id: 'streaming-assistant',
        role: 'assistant',
        content: streamingContent,
        status: 'streaming',
        created_at: new Date().toISOString(),
        metadata: {
          sources: streamingSources,
          resolution_blocks: streamingBlocks,
          ...(streamingBento ? { bento: streamingBento } : {}),
          question_form: streamingBento ? undefined : streamingForm,
          ...(streamingThinking ? { thinking_summary: streamingThinking } : {}),
          ...(streamingWebSearch ? { used_web_search: true } : {}),
        },
      }
    : null

  const sentForms = new Set(messages.flatMap(message => message.metadata?.reply_form_id ? [message.metadata.reply_form_id] : []))
  const visibleMessages = liveStreamingMessage && (!streamingForm || !messages.some(message => message.metadata?.question_form?.id === streamingForm.id))
    ? [...messages, liveStreamingMessage] : messages
  const progressCopy: Record<Language, Record<string,string>> = {
    en: { understanding: 'Reading your question…', researching: 'Checking relevant sources…', verifying: 'Reviewing the answer…', preparing: 'Preparing your reply…' },
    hi: { understanding: 'आपका सवाल पढ़ रहे हैं…', researching: 'संबंधित स्रोत जाँच रहे हैं…', verifying: 'जवाब की समीक्षा हो रही है…', preparing: 'जवाब तैयार हो रहा है…' },
    hinglish: { understanding: 'Aapka sawaal padh rahe hain…', researching: 'Sambandhit sources check kar rahe hain…', verifying: 'Jawab review ho raha hai…', preparing: 'Jawab taiyaar ho raha hai…' },
  }
  const waitingCopy = progressCopy[language][streamingStage] ?? progressCopy[language].preparing

  return (
    <div className="app-shell" lang={languageTag} hidden={!visible}>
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
              <button onClick={openCasePanel} className="topbar-case-btn" aria-label={copy.case} title={copy.case} disabled={!detail || changingChat}>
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
          <section
            className="messages"
            aria-label={copy.conversation}
            ref={messagesViewport}
            onScroll={event => {
              const viewport = event.currentTarget
              followLatest.current = viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight < 72
            }}
          >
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

              {visibleMessages.map(m => {
                const form = m.metadata?.question_form
                return (
                  <MessageView
                    key={form?.id ?? m.id}
                    message={m}
                    language={language}
                    onSources={(s, focus) => { setSources(s); setSourceFocus(focus); setPanel('sources') }}
                    onRetry={m.status === 'failed' ? retry : undefined}
                    onSpeech={m.role === 'assistant' && m.status === 'complete' ? () => speech(m) : undefined}
                    onOpenCase={openCasePanel}
                    replyDraft={form ? replyDrafts[form.id] : undefined}
                    replySent={Boolean(form && sentForms.has(form.id))}
                    replyBusy={sending || changingChat}
                    onReplyDraft={form ? draft => setReplyDrafts(previous => ({...previous, [form.id]:draft})) : undefined}
                    onSubmitReply={form ? reply => {
                      const prompt = formatReplySubmission(form, reply)
                      void send(prompt, [], null, reply)
                    } : undefined}
                    onChipClick={!sending && !changingChat ? prompt => { void send(prompt) } : undefined}
                  />
                )
              })}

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
                if (lastAssistantMsg?.metadata?.question_form || !shouldShowLocationChip({
                  lastUserText: lastUserMsg?.content || '',
                  lastAssistantText: lastAssistantMsg?.content || '',
                  userLocation,
                  dismissed: Boolean(active && dismissedLocationChats[active]),
                })) return null
                return (
                  <div className="ns-adaptive-loc-row">
                    <button
                      type="button"
                      className="ns-adaptive-loc-chip"
                      disabled={locating}
                      onClick={() => void requestDeviceLocation(true)}
                    >
                      <MapPin size={14} aria-hidden="true" />
                      <span>
                        {locating
                          ? (language === 'hi' ? 'लोकेशन खोज रहे हैं…' : 'Detecting location…')
                          : (language === 'hi' ? 'अपना शहर/राज्य साझा करें' : language === 'hinglish' ? 'Apna city/state share karein' : 'Share my city/state')}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="ns-adaptive-loc-dismiss"
                      aria-label={language === 'hi' ? 'बंद करें' : 'Dismiss'}
                      onClick={() => { if (active) setDismissedLocationChats(prev => ({ ...prev, [active]: true })) }}
                    >
                      ×
                    </button>
                  </div>
                )
              })()}

              {activeStream && !streamingContent && !hasStreamingBento && !streamingThinking && !streamingWebSearch && !streamingBlocks.length && (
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
              <div className="sr-only" role="status">{answerReady ? copy.answerReady : ""}</div>
            </div>
          </section>

          <Composer
            key={composerKey}
            conversationId={active}
            resolveUploadTarget={() => ensureConversation(composerKey, language)}
            welcome={isNewChat}
            language={language}
            disabled={sending || restoreStatus === 'loading' || changingChat}
            allowDraftWhileBusy={activeStream && Boolean(streamingForm) && restoreStatus === 'ready' && !changingChat}
            initial={textDrafts.current.get(active || composerKey)}
            initialAttachments={draftAttachments.current.get(active || composerKey)}
            suspended={!visible || changingChat}
            onDraftChange={value => {
              if (value) textDrafts.current.set(active || composerKey, value)
              else textDrafts.current.delete(active || composerKey)
            }}
            onSend={send}
            onUpload={(id, name, status, uploadedChatId) => {
              if (deletedIds.current.has(uploadedChatId) || workspaceClosed.current) return
              draftAttachments.current.set(uploadedChatId, [...(draftAttachments.current.get(uploadedChatId) ?? []), { id, name, status }])
              if (selection.current.id === uploadedChatId) {
                void api.detail(uploadedChatId).then(d => {
                  if (!turnInFlight.current) setDetail(cur => cur?.conversation.id === uploadedChatId ? d : cur)
                }).catch(() => undefined)
              }
            }}
            onRemove={id => draftAttachments.current.set(active || composerKey, (draftAttachments.current.get(active || composerKey) ?? []).filter(file => file.id !== id))}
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
        <Suspense fallback={null}>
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
        </Suspense>
      )}
    </div>
  )
}
