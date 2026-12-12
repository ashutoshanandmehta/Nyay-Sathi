import type { Session } from '@supabase/supabase-js'
import { useEffect, useRef, useState } from 'react'
import { AlertCircle, LoaderCircle, Mail } from 'lucide-react'
import { AUTH_COPY } from '../auth-copy'
import { LANGUAGE_TAG } from '../language'
import type { Language } from '../types'
import { getSafeErrorMessage } from '../errors'
import { NyayLogoMark } from './NyayArt'
import AuthShowcase, { LOGIN_SHOWCASE_COPY } from './AuthShowcase'
import './AuthPage.css'

interface AuthPageProps {
  supabaseUrl: string
  supabaseKey: string
  onAuthenticated: (session: Session) => void
  onOpenPolicy?: (kind: 'terms' | 'privacy') => void
  language?: Language
  onLanguageChange?: (language: Language) => void
}

function isValidGmail(email: string): boolean {
  return /^[a-zA-Z0-9._%+-]+@(gmail\.com|googlemail\.com)$/i.test(email.trim())
}

// The production email template sends eight digits. Other Supabase projects
// can specify their email OTP length at build time.
const configuredOtpLength = Number(import.meta.env.VITE_SUPABASE_EMAIL_OTP_LENGTH || 8)
const otpLength = Number.isInteger(configuredOtpLength) && configuredOtpLength >= 6 && configuredOtpLength <= 10
  ? configuredOtpLength
  : 8
const resendDelayMs = 60_000

// Loaded on demand so the Supabase client stays out of the first JavaScript download.
async function supabaseClient(url: string, key: string) {
  const { getSupabaseClient } = await import('../supabase-session')
  return getSupabaseClient(url, key)
}

function stripDigits(value: string): string {
  return value.normalize('NFKC')
    .replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x0966))
    .replace(/[^0-9]/g, '')
}

function readOAuthError(): 'cancelled' | 'failed' | null {
  const query = new URLSearchParams(window.location.search)
  const hash = new URLSearchParams(window.location.hash.slice(1))
  const error = query.get('error') ?? hash.get('error')
  const code = query.get('error_code') ?? hash.get('error_code')
  if (error === 'access_denied' || code === 'access_denied') return 'cancelled'
  return error || code || query.has('code') ? 'failed' : null
}

function formatIndianMobile(digits: string): string {
  const clean = digits.slice(0, 10)
  return clean.length > 5 ? `${clean.slice(0, 5)} ${clean.slice(5)}` : clean
}

function GoogleIcon() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z" />
      <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24Z" />
      <path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09Z" />
      <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96Z" />
    </svg>
  )
}

function ErrorBadge({ message, id }: { message: string; id?: string }) {
  return <p id={id} className="ns-auth-error" role="alert"><AlertCircle size={17} aria-hidden="true"/><span>{message}</span></p>
}

export default function AuthPage({ supabaseUrl, supabaseKey, onAuthenticated, onOpenPolicy, language = 'en', onLanguageChange }: AuthPageProps) {
  const copy = AUTH_COPY[language]
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [view, setView] = useState<'auth' | 'otp'>('auth')

  // Form fields
  const [fullName, setFullName] = useState('')
  const [gmail, setGmail] = useState('')
  const [mobile, setMobile] = useState('')
  const [selectedTopics, setSelectedTopics] = useState<string[]>([])

  // Validation errors
  const [nameError, setNameError] = useState('')
  const [gmailError, setGmailError] = useState('')
  const [mobileError, setMobileError] = useState('')
  const [otpError, setOtpError] = useState('')

  const [operation, setOperation] = useState<'send' | 'resend' | 'verify' | 'google' | null>(null)
  const operationRef = useRef<typeof operation>(null)
  const [googleStatus, setGoogleStatus] = useState<'checking' | 'enabled' | 'disabled' | 'unknown'>('checking')
  const [googleError, setGoogleError] = useState(readOAuthError)
  const [otpEmail, setOtpEmail] = useState('')
  const [otp, setOtp] = useState('')
  const [resendAt, setResendAt] = useState(0)
  const [otpSeconds, setOtpSeconds] = useState(0)
  const otpInput = useRef<HTMLInputElement>(null)

  function begin(next: NonNullable<typeof operation>) {
    if (operationRef.current) return false
    operationRef.current = next
    setOperation(next)
    return true
  }

  function finish() {
    operationRef.current = null
    setOperation(null)
  }

  useEffect(() => {
    if (!readOAuthError()) return
    const cleaned = new URL(window.location.href)
    for (const key of ['error', 'error_code', 'error_description', 'code']) cleaned.searchParams.delete(key)
    const hash = new URLSearchParams(cleaned.hash.slice(1))
    if (hash.has('error') || hash.has('error_code')) cleaned.hash = ''
    window.history.replaceState(window.history.state, '', cleaned)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => {
      controller.abort()
      setGoogleStatus('unknown')
    }, 5000)
    void fetch(supabaseUrl + '/auth/v1/settings', { headers: { apikey: supabaseKey }, signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Provider settings unavailable')
        const settings = await response.json() as { external?: { google?: boolean } }
        if (!controller.signal.aborted) setGoogleStatus(settings.external?.google ? 'enabled' : 'disabled')
      }).catch(() => { if (!controller.signal.aborted) setGoogleStatus('unknown') })
      .finally(() => window.clearTimeout(timeout))
    return () => {
      controller.abort()
      window.clearTimeout(timeout)
    }
  }, [supabaseUrl, supabaseKey])

  useEffect(() => {
    function restoreFromGoogle(event: PageTransitionEvent) {
      if (event.persisted && operationRef.current === 'google') finish()
    }
    window.addEventListener('pageshow', restoreFromGoogle)
    return () => window.removeEventListener('pageshow', restoreFromGoogle)
  }, [])

  useEffect(() => {
    if (view === 'otp') otpInput.current?.focus()
  }, [view])

  useEffect(() => {
    if (view !== 'otp' || !resendAt) return
    function tick() {
      const remaining = Math.max(0, Math.ceil((resendAt - Date.now()) / 1000))
      setOtpSeconds(remaining)
      if (!remaining) window.clearInterval(timer)
    }
    const timer = window.setInterval(tick, 1000)
    tick()
    return () => window.clearInterval(timer)
  }, [view, resendAt])

  const trimmedGmail = gmail.trim()
  const gmailSuggestion =
    trimmedGmail && !trimmedGmail.includes('@') && /^[a-zA-Z0-9._%+-]+$/.test(trimmedGmail)
      ? `${trimmedGmail}@gmail.com`
      : ''

  const mobileDigits = stripDigits(mobile)

  function validateForm(): boolean {
    let ok = true
    if (mode === 'signup') {
      const n = fullName.trim()
      if (!n) {
        setNameError(copy.nameRequired)
        ok = false
      } else if (n.length < 2) {
        setNameError(copy.nameShort)
        ok = false
      } else {
        setNameError('')
      }

      if (mobile.trim()) {
        if (mobileDigits.length !== 10) {
          setMobileError(copy.mobileLength)
          ok = false
        } else if (!/^[6-9]/.test(mobileDigits)) {
          setMobileError(copy.mobilePrefix)
          ok = false
        } else {
          setMobileError('')
        }
      } else {
        setMobileError('')
      }
    } else {
      setNameError('')
      setMobileError('')
    }

    if (!trimmedGmail) {
      setGmailError(copy.emailRequired)
      ok = false
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedGmail)) {
      setGmailError(copy.emailInvalid)
      ok = false
    } else if (!isValidGmail(trimmedGmail)) {
      setGmailError(copy.emailDomain)
      ok = false
    } else {
      setGmailError('')
    }
    return ok
  }

  async function requestOtp(email: string) {
    const sb = await supabaseClient(supabaseUrl, supabaseKey)
    const data: Record<string, unknown> = {}
    if (mode === 'signup') {
      if (fullName.trim()) data.full_name = fullName.trim()
      if (mobileDigits.length === 10) data.indian_mobile = '+91' + mobileDigits
      if (selectedTopics.length) data.primary_topics = selectedTopics
    }
    const { error } = await sb.auth.signInWithOtp({
      email,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: new URL('/', window.location.origin).href,
        ...(Object.keys(data).length ? { data } : {}),
      },
    })
    if (error) throw error
    setResendAt(Date.now() + resendDelayMs)
    setOtpSeconds(resendDelayMs / 1000)
  }

  async function handleAuthSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (operationRef.current || !validateForm() || !begin('send')) return
    const email = trimmedGmail.toLowerCase()
    try {
      await requestOtp(email)
      setOtpEmail(email)
      setOtp('')
      setOtpError('')
      setView('otp')
    } catch (error) {
      setGmailError(getSafeErrorMessage(error, language, 'auth_otp_failed'))
    } finally {
      finish()
    }
  }

  async function handleGoogleSignIn() {
    if (googleStatus === 'checking' || googleStatus === 'disabled' || !begin('google')) return
    setGoogleError(null)
    try {
      const { data, error } = await (await supabaseClient(supabaseUrl, supabaseKey)).auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: new URL('/', window.location.origin).href,
          queryParams: { prompt: 'select_account' },
        },
      })
      if (error || !data.url) throw error || new Error('OAuth redirect unavailable')
    } catch {
      setGoogleError('failed')
      finish()
    }
  }

  async function verifyOtp(event: React.FormEvent) {
    event.preventDefault()
    if (operationRef.current) return
    if (otp.length !== otpLength) {
      setOtpError(copy.codeLength(otpLength))
      otpInput.current?.focus()
      return
    }
    if (!begin('verify')) return
    setOtpError('')
    try {
      const { data, error } = await (await supabaseClient(supabaseUrl, supabaseKey)).auth.verifyOtp({
        email: otpEmail,
        token: otp,
        type: 'email',
      })
      if (error || !data.session) throw error || new Error('Code could not be verified')
      onAuthenticated(data.session)
    } catch (error) {
      setOtpError(getSafeErrorMessage(error, language, 'auth_verify_failed'))
    } finally {
      finish()
    }
  }

  async function handleResendOtp() {
    if (!otpEmail || Date.now() < resendAt || !begin('resend')) return
    setOtpError('')
    try {
      await requestOtp(otpEmail)
      setOtp('')
    } catch (error) {
      setOtpError(getSafeErrorMessage(error, language, 'auth_otp_failed'))
    } finally {
      finish()
    }
  }

  function toggleTopic(topicId: string) {
    setSelectedTopics(prev => prev.includes(topicId) ? prev.filter(id => id !== topicId) : [...prev, topicId])
  }

  const timerMins = String(Math.floor(otpSeconds / 60)).padStart(2, '0')
  const timerSecs = String(otpSeconds % 60).padStart(2, '0')

  return (
    <div className="ns-auth-root" lang={LANGUAGE_TAG[language]}>
      <header className="ns-auth-header">
        <a className="ns-auth-brand" href="/"><NyayLogoMark size={36} /><span>Nyay Saathi <b>· न्याय साथी</b><small>{LOGIN_SHOWCASE_COPY[language].tagline}</small></span></a>
        {onLanguageChange && <label className="ns-auth-language"><span>{copy.language}</span>
          <select aria-label={copy.language} value={language} onChange={e => onLanguageChange(e.target.value as Language)}>
            <option value="hi">हिन्दी</option><option value="en">English</option><option value="hinglish">Hinglish</option>
          </select>
        </label>}
      </header>
      <main className="ns-auth-layout">
        <AuthShowcase language={language} />
        <section className="ns-auth-card auth-glass-panel" aria-labelledby="auth-form-heading">
          <div className="ns-auth-card-brand"><span><NyayLogoMark size={32} /></span><div><strong>Nyay Saathi <b>· न्याय साथी</b></strong><small>{LOGIN_SHOWCASE_COPY[language].tagline}</small></div></div>
          {view === 'auth' ? <>
            <div className="ns-auth-switcher" data-mode={mode} role="group" aria-label="Authentication mode">
              <button type="button" disabled={Boolean(operation)} aria-pressed={mode === 'login'} onClick={() => { setMode('login'); setNameError(''); setMobileError('') }}>{copy.login}</button>
              <button type="button" disabled={Boolean(operation)} aria-pressed={mode === 'signup'} onClick={() => setMode('signup')}>{copy.signup}</button>
            </div>
            <div className="ns-auth-view" key={mode}>
            <h2 id="auth-form-heading">{mode === 'signup' ? copy.create : copy.welcome}</h2>
            <p className="ns-auth-subcopy">{mode === 'signup' ? copy.signupHelp : copy.loginHelp}</p>
            <form className="ns-auth-form" onSubmit={handleAuthSubmit} noValidate>
              {mode === 'signup' && <div className="ns-auth-field">
                <label htmlFor="ns-input-name">{copy.name}</label>
                <input id="ns-input-name" value={fullName} autoComplete="name" maxLength={100} aria-invalid={!!nameError} aria-describedby={nameError ? 'auth-name-error' : undefined} onChange={e => { setFullName(e.target.value); setNameError('') }}/>
                {nameError && <ErrorBadge id="auth-name-error" message={nameError}/>}
              </div>}
              <div className="ns-auth-field">
                <label htmlFor="ns-input-gmail">{copy.email}</label>
                <input id="ns-input-gmail" placeholder="yourname@gmail.com" type="email" value={gmail} autoComplete="email" inputMode="email" autoCapitalize="none" spellCheck={false}
                  aria-invalid={!!gmailError} aria-describedby={gmailError ? 'auth-email-error' : undefined} onChange={e => { setGmail(e.target.value); setGmailError('') }}/>
                {gmailSuggestion && <button type="button" className="ns-auth-link-btn" onClick={() => { setGmail(gmailSuggestion); setGmailError('') }}>+ {gmailSuggestion}</button>}
                {gmailError && <ErrorBadge id="auth-email-error" message={gmailError}/>}
              </div>
              {mode === 'signup' && <>
                <div className="ns-auth-field"><label htmlFor="ns-input-mobile">{copy.mobile} <span>({copy.optional})</span></label>
                  <div className="ns-auth-phone"><span>+91</span><input id="ns-input-mobile" type="tel" value={formatIndianMobile(mobileDigits)} autoComplete="tel-national"
                    aria-invalid={!!mobileError} aria-describedby={mobileError ? 'auth-mobile-error' : undefined} onChange={e => { setMobile(stripDigits(e.target.value).slice(0,10)); setMobileError('') }}/></div>
                  {mobileError && <ErrorBadge id="auth-mobile-error" message={mobileError}/>}
                </div>
                <fieldset className="ns-auth-topics"><legend>{copy.topics} <span>({copy.optional})</span></legend>
                  {([['ecommerce','consumer'], ['upi','banking'], ['travel','travel'], ['telecom','telecom']] as const).map(([id, topic]) => <button type="button" key={id} aria-pressed={selectedTopics.includes(id)} onClick={() => toggleTopic(id)}>{copy[topic]}</button>)}
                </fieldset>
              </>}
              <button type="submit" className="ns-auth-cta" disabled={Boolean(operation)}>
                {operation === 'send' ? <LoaderCircle size={18} className="ns-auth-spin" aria-hidden="true"/> : <Mail size={18} aria-hidden="true"/>}
                {operation === 'send' ? copy.sending : mode === 'signup' ? copy.createSend : copy.send}
              </button>
            </form>
            <div className="ns-auth-divider"><span>{copy.or}</span></div>
            <button type="button" className="ns-auth-google-btn" disabled={Boolean(operation) || googleStatus === 'checking' || googleStatus === 'disabled'}
              aria-describedby={googleStatus === 'disabled' ? 'google-provider-status' : undefined} onClick={() => void handleGoogleSignIn()}>
              <GoogleIcon/><span>{operation === 'google' ? copy.connecting : copy.google}</span>
            </button>
            {googleStatus === 'disabled' && <p id="google-provider-status" className="ns-auth-note">{copy.googleUnavailable}</p>}
            {googleStatus === 'enabled' && <p className="ns-auth-note">{copy.googlePermissions}</p>}
            {googleError && <ErrorBadge message={googleError === 'cancelled' ? copy.googleCancelled : copy.googleFailed} />}
            <p className="ns-auth-note">{copy.secure}</p>
            </div>
          </> : <div className="ns-auth-view" key="otp">
            <div className="ns-auth-otp-top"><button type="button" className="ns-auth-link-btn" disabled={Boolean(operation)} onClick={() => { setView('auth'); setOtpError('') }}>{copy.changeEmail}</button>
              <a href="https://mail.google.com/mail/u/0/#inbox" target="_blank" rel="noopener noreferrer">{copy.openEmail}</a></div>
            <h2 id="auth-form-heading">{copy.checkEmail}</h2>
            <p className="ns-auth-subcopy">{copy.codeHelp} <strong>{otpEmail}</strong></p>
            <form className="ns-auth-form" onSubmit={verifyOtp} noValidate>
              <div className="ns-auth-field">
                <label htmlFor="ns-input-otp">{copy.code} <span>({copy.digits(otpLength)})</span></label>
                <input id="ns-input-otp" ref={otpInput} className="ns-auth-code-input" name="one-time-code"
                  type="text" inputMode="numeric" autoComplete="one-time-code" spellCheck={false}
                  aria-invalid={Boolean(otpError)} aria-describedby={otpError ? 'auth-otp-error auth-otp-tip' : 'auth-otp-tip'}
                  value={otp} disabled={Boolean(operation)}
                  onChange={e => { setOtp(stripDigits(e.target.value).slice(0, 10)); setOtpError('') }}
                  onPaste={e => {
                    e.preventDefault()
                    setOtp(stripDigits(e.clipboardData.getData('text')).slice(0, 10))
                    setOtpError('')
                  }} />
                {otpError && <ErrorBadge id="auth-otp-error" message={otpError} />}
              </div>
              <button type="submit" className="ns-auth-cta" disabled={Boolean(operation)}>
                {operation === 'verify' && <LoaderCircle className="ns-auth-spin" size={18} aria-hidden="true" />}
                {operation === 'verify' ? copy.verifying : copy.verify}
              </button>
            </form>
            <div className="ns-auth-resend-row">{otpSeconds > 0 ? <p>{copy.resendWait} <strong>{timerMins}:{timerSecs}</strong></p> :
              <button type="button" className="ns-auth-link-btn" disabled={Boolean(operation)} onClick={() => void handleResendOtp()}>{operation === 'resend' ? copy.resending : copy.resend}</button>}</div>
            <p id="auth-otp-tip" className="ns-auth-note">{copy.inboxTip}</p>
          </div>}
          <nav className="ns-auth-help" aria-label={copy.help}><a href="/help">{copy.help}</a><a href="mailto:nyaysathi.ai@gmail.com">{copy.support}</a>{onOpenPolicy && <><button type="button" className="ns-auth-link-btn" onClick={() => onOpenPolicy('terms')}>{language === 'hi' ? 'शर्तें' : 'Terms'}</button><button type="button" className="ns-auth-link-btn" onClick={() => onOpenPolicy('privacy')}>{language === 'hi' ? 'निजता नीति' : 'Privacy'}</button></>}</nav>
        </section>
      </main>
    </div>
  )
}
