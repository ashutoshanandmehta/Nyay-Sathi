import type { Session } from '@supabase/supabase-js'
import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Check, LoaderCircle, Mail } from 'lucide-react'
import { AUTH_COPY } from '../auth-copy'
import { LANGUAGE_TAG } from '../language'
import type { Language } from '../types'
import { getSupabaseClient } from '../supabase-session'
import { getLocalizedError, getSafeErrorMessage } from '../errors'
import logo from '../assets/nyay-sathi-logo.svg'
import AuthShowcase, { LOGIN_SHOWCASE_COPY } from './AuthShowcase'
import '../styles/nyay-sathi-kit.css'
import './AuthPage.css'

interface ToastItem {
  id: number
  title: string
  message: string
  type: 'info' | 'success' | 'error'
}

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

function stripDigits(val: string): string {
  return val.replace(/\D/g, '')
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

  // Async states
  const [sendingOtp, setSendingOtp] = useState(false)
  const [googleLoading, setGoogleLoading] = useState(false)
  const [googleStatus, setGoogleStatus] = useState<'checking' | 'enabled' | 'disabled' | 'unknown'>('checking')
  const [otpEmail, setOtpEmail] = useState('')
  const [otpLength, setOtpLength] = useState<6 | 8>(6)
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(6).fill(''))
  const [otpSeconds, setOtpSeconds] = useState(60)
  const [verifyingOtp, setVerifyingOtp] = useState(false)
  const [otpVerified, setOtpVerified] = useState(false)
  const [resendingOtp, setResendingOtp] = useState(false)

  // Toasts
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const toastIdRef = useRef(1)
  const otpRefs = useRef<Array<HTMLInputElement | null>>([])

  const pushToast = (title: string, message: string, type: 'info' | 'success' | 'error' = 'info') => {
    const id = toastIdRef.current++
    setToasts(prev => [...prev, { id, title, message, type }])
    window.setTimeout(() => {
      setToasts(prev => prev.filter(t => t.id !== id))
    }, 4200)
  }

  useEffect(() => {
    const controller = new AbortController()
    void fetch(`${supabaseUrl}/auth/v1/settings`, { headers: { apikey: supabaseKey }, signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Provider settings unavailable')
        const settings = await response.json() as { external?: { google?: boolean } }
        if (!controller.signal.aborted) setGoogleStatus(settings.external?.google ? 'enabled' : 'disabled')
      }).catch(() => { if (!controller.signal.aborted) setGoogleStatus('unknown') })
    return () => controller.abort()
  }, [supabaseUrl, supabaseKey])

  // OTP countdown timer
  useEffect(() => {
    if (view !== 'otp' || otpSeconds <= 0) return
    const timer = window.setInterval(() => {
      setOtpSeconds(prev => (prev > 0 ? prev - 1 : 0))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [view, otpSeconds])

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
        setNameError('Please enter your full name.')
        ok = false
      } else if (n.length < 2) {
        setNameError('Name must be at least 2 characters.')
        ok = false
      } else {
        setNameError('')
      }

      if (mobile.trim()) {
        if (mobileDigits.length !== 10) {
          setMobileError('Enter all 10 digits or leave optional field blank.')
          ok = false
        } else if (!/^[6-9]/.test(mobileDigits)) {
          setMobileError('Indian mobile numbers start with 6, 7, 8, or 9.')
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
      setGmailError('Please enter your Gmail address.')
      ok = false
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmedGmail)) {
      setGmailError('Enter a valid Gmail address (e.g. aarav@gmail.com).')
      ok = false
    } else if (!isValidGmail(trimmedGmail)) {
      setGmailError('Please use a @gmail.com address to receive your Gmail OTP.')
      ok = false
    } else {
      setGmailError('')
    }
    return ok
  }

  async function sendGmailOtp(targetEmail: string, isResend = false): Promise<boolean> {
    const sb = getSupabaseClient(supabaseUrl, supabaseKey)
    const options: { shouldCreateUser: boolean; emailRedirectTo: string; data?: Record<string, unknown> } = {
      shouldCreateUser: true,
      emailRedirectTo: window.location.origin + window.location.pathname,
    }
    if (mode === 'signup') {
      const meta: Record<string, unknown> = {}
      if (fullName.trim()) meta.full_name = fullName.trim()
      if (mobileDigits.length === 10) meta.indian_mobile = `+91${mobileDigits}`
      if (selectedTopics.length > 0) meta.primary_topics = selectedTopics
      if (Object.keys(meta).length > 0) options.data = meta
    }

    const { error } = await sb.auth.signInWithOtp({ email: targetEmail, options })
    if (error) {
      const msg = getSafeErrorMessage(error, language, 'auth_otp_failed')
      if (isResend) setOtpError(msg)
      else setGmailError(msg)
      pushToast('Could not send OTP', msg, 'error')
      return false
    }
    return true
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!validateForm()) {
      pushToast('Check your details', 'Please fix the highlighted fields to continue.', 'error')
      return
    }
    const normalized = trimmedGmail.toLowerCase()
    setSendingOtp(true)
    const ok = await sendGmailOtp(normalized, false)
    setSendingOtp(false)
    if (!ok) return

    setOtpEmail(normalized)
    setOtpLength(6)
    setOtpDigits(Array(6).fill(''))
    setOtpError('')
    setOtpVerified(false)
    setOtpSeconds(60)
    setView('otp')
    pushToast('OTP Sent to Gmail', `Check ${normalized} for your verification code.`, 'success')
    window.setTimeout(() => otpRefs.current[0]?.focus(), 140)
  }

  async function handleGoogleSignIn() {
    setGoogleLoading(true)
    try {
      const res = await fetch(`${supabaseUrl}/auth/v1/settings`, {
        headers: { apikey: supabaseKey },
      })
      if (res.ok) {
        const settings = (await res.json()) as { external?: { google?: boolean } }
        if (!settings?.external?.google) {
          setGoogleLoading(false)
          pushToast(
            'Google Sign-In Unavailable',
            getLocalizedError('auth_google_unavailable'),
            'info',
          )
          return
        }
      }
    } catch {
      // Proceed to OAuth attempt if pre-check network call fails
    }

    const sb = getSupabaseClient(supabaseUrl, supabaseKey)
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin + window.location.pathname },
    })
    if (error) {
      setGoogleLoading(false)
      pushToast('Google Sign-In Failed', getSafeErrorMessage(error, language, 'auth_google_failed'), 'error')
    }
  }

  async function verifyOtp(codeOverride?: string) {
    const code = codeOverride ?? otpDigits.join('')
    if (code.length < otpLength) {
      setOtpError(`Please enter all ${otpLength} digits from your Gmail.`)
      return
    }
    if (verifyingOtp) return
    setVerifyingOtp(true)
    setOtpError('')

    const sb = getSupabaseClient(supabaseUrl, supabaseKey)
    const { data, error } = await sb.auth.verifyOtp({
      email: otpEmail,
      token: code,
      type: 'email',
    })

    setVerifyingOtp(false)
    if (error || !data?.session) {
      const msg = getSafeErrorMessage(error, language, 'auth_verify_failed')
      setOtpError(msg)
      pushToast('Verification Failed', msg, 'error')
      return
    }

    setOtpVerified(true)
    pushToast('Gmail Verified', `Signed in securely as ${data.session.user.email}`, 'success')
    const verifiedSession = data.session
    window.setTimeout(() => {
      onAuthenticated(verifiedSession)
    }, 450)
  }

  function handleOtpChange(idx: number, raw: string) {
    const digit = raw.replace(/\D/g, '').slice(-1)
    const next = [...otpDigits]
    next[idx] = digit
    setOtpDigits(next)
    setOtpError('')
    if (digit && idx < otpLength - 1) {
      otpRefs.current[idx + 1]?.focus()
    }
    const joined = next.join('')
    if (joined.length === otpLength) {
      void verifyOtp(joined)
    }
  }

  function handleOtpKeyDown(idx: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
      const next = [...otpDigits]
      next[idx - 1] = ''
      setOtpDigits(next)
      otpRefs.current[idx - 1]?.focus()
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault()
      otpRefs.current[idx - 1]?.focus()
    } else if (e.key === 'ArrowRight' && idx < otpLength - 1) {
      e.preventDefault()
      otpRefs.current[idx + 1]?.focus()
    }
  }

  function handleOtpPaste(e: React.ClipboardEvent<HTMLInputElement>) {
    e.preventDefault()
    const digits = e.clipboardData.getData('text').replace(/\D/g, '')
    if (!digits) return
    const targetLen: 6 | 8 = digits.length === 8 ? 8 : otpLength
    if (targetLen !== otpLength) setOtpLength(targetLen)
    const clipped = digits.slice(0, targetLen)
    const next = Array.from({ length: targetLen }, (_, i) => clipped[i] || '')
    setOtpDigits(next)
    setOtpError('')
    window.setTimeout(() => {
      otpRefs.current[Math.min(clipped.length, targetLen - 1)]?.focus()
    }, 10)
    if (clipped.length === targetLen) {
      void verifyOtp(clipped)
    }
  }

  async function handleResendOtp() {
    if (!otpEmail || resendingOtp) return
    setResendingOtp(true)
    const ok = await sendGmailOtp(otpEmail, true)
    setResendingOtp(false)
    if (ok) {
      setOtpDigits(Array(otpLength).fill(''))
      setOtpError('')
      setOtpSeconds(60)
      pushToast('OTP Resent', `Fresh verification code sent to ${otpEmail}`, 'success')
      window.setTimeout(() => otpRefs.current[0]?.focus(), 50)
    }
  }

  function toggleOtpLength() {
    const nextLen: 6 | 8 = otpLength === 6 ? 8 : 6
    setOtpLength(nextLen)
    setOtpDigits(Array(nextLen).fill(''))
    setOtpError('')
    window.setTimeout(() => otpRefs.current[0]?.focus(), 30)
  }

  function toggleTopic(topicId: string) {
    setSelectedTopics(prev => prev.includes(topicId) ? prev.filter(id => id !== topicId) : [...prev, topicId])
  }

  const timerMins = String(Math.floor(otpSeconds / 60)).padStart(2, '0')
  const timerSecs = String(otpSeconds % 60).padStart(2, '0')

  return (
    <div className="ns-auth-root" lang={LANGUAGE_TAG[language]}>
      <header className="ns-auth-header">
        <a className="ns-auth-brand" href="/"><img src={logo} alt="" width="36" height="30"/><span>Nyay Sathi <b>· न्याय साथी</b><small>{LOGIN_SHOWCASE_COPY[language].tagline}</small></span></a>
        {onLanguageChange && <label className="ns-auth-language"><span>{copy.language}</span>
          <select aria-label={copy.language} value={language} onChange={e => onLanguageChange(e.target.value as Language)}>
            <option value="hi">हिन्दी</option><option value="en">English</option><option value="hinglish">Hinglish</option>
          </select>
        </label>}
      </header>
      <div className="ns-auth-toasts" aria-live="polite">
        {toasts.map(t => <div key={t.id} className={`ns-auth-toast ${t.type}`}>
          <strong>{t.title}</strong><p>{t.message}</p>
        </div>)}
      </div>
      <main className="ns-auth-layout">
        <AuthShowcase language={language} />
        <section className="ns-auth-card auth-glass-panel" aria-labelledby="auth-form-heading">
          <div className="ns-auth-card-brand"><span><img src={logo} alt="" width="32" height="28"/></span><div><strong>Nyay Saathi <b>· न्याय साथी</b></strong><small>{LOGIN_SHOWCASE_COPY[language].tagline}</small></div></div>
          {view === 'auth' ? <>
            <div className="ns-auth-switcher" data-mode={mode} role="group" aria-label="Authentication mode">
              <button type="button" aria-pressed={mode === 'login'} onClick={() => { setMode('login'); setNameError(''); setMobileError('') }}>{copy.login}</button>
              <button type="button" aria-pressed={mode === 'signup'} onClick={() => setMode('signup')}>{copy.signup}</button>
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
              <button type="submit" className="ns-auth-cta" disabled={sendingOtp}>
                {sendingOtp ? <LoaderCircle size={18} className="ns-auth-spin" aria-hidden="true"/> : <Mail size={18} aria-hidden="true"/>}
                {sendingOtp ? copy.sending : mode === 'signup' ? copy.createSend : copy.send}
              </button>
            </form>
            <div className="ns-auth-divider"><span>{copy.or}</span></div>
            <button type="button" className="ns-auth-google-btn" disabled={googleLoading || googleStatus === 'checking' || googleStatus === 'disabled'}
              aria-describedby={googleStatus === 'disabled' ? 'google-provider-status' : undefined} onClick={() => void handleGoogleSignIn()}>
              <GoogleIcon/><span>{googleLoading ? copy.connecting : copy.google}</span>
            </button>
            {googleStatus === 'disabled' && <p id="google-provider-status" className="ns-auth-note">{copy.googleUnavailable}</p>}
            <p className="ns-auth-note">{copy.secure}</p>
            </div>
          </> : <div className="ns-auth-view" key="otp">
            <div className="ns-auth-otp-top"><button type="button" className="ns-auth-link-btn" onClick={() => { setView('auth'); setOtpError('') }}>{copy.changeEmail}</button>
              <a href="https://mail.google.com/mail/u/0/#inbox" target="_blank" rel="noopener noreferrer">{copy.openEmail}</a></div>
            <h2 id="auth-form-heading">{copy.checkEmail}</h2>
            <p className="ns-auth-subcopy">{copy.codeHelp} <strong>{otpEmail}</strong></p>
            <form className="ns-auth-form" onSubmit={e => { e.preventDefault(); void verifyOtp() }} noValidate>
              <div className="ns-auth-label-row"><span>{copy.code}</span><button type="button" className="ns-auth-link-btn" onClick={toggleOtpLength}>{otpLength === 8 ? copy.six : copy.eight}</button></div>
              <div className={`ns-auth-otp-grid len-${otpLength}`}>
                {otpDigits.map((val, i) => <input key={`${otpLength}-${i}`} ref={el => { otpRefs.current[i] = el }} type="text" inputMode="numeric" maxLength={1}
                  autoComplete={i === 0 ? 'one-time-code' : undefined} aria-label={`${copy.digit} ${i + 1}`} aria-invalid={!!otpError} aria-describedby={otpError ? 'auth-otp-error' : undefined}
                  value={val} disabled={verifyingOtp || otpVerified} onChange={e => handleOtpChange(i, e.target.value)} onKeyDown={e => handleOtpKeyDown(i, e)} onPaste={handleOtpPaste}/>) }
              </div>
              {otpError && <ErrorBadge id="auth-otp-error" message={otpError}/>}
              <button type="submit" className="ns-auth-cta" disabled={verifyingOtp || otpVerified}>
                {verifyingOtp && <LoaderCircle className="ns-auth-spin" size={18} aria-hidden="true"/>}{otpVerified && <Check size={18} aria-hidden="true"/>}
                {otpVerified ? copy.verified : verifyingOtp ? copy.verifying : copy.verify}
              </button>
            </form>
            <div className="ns-auth-resend-row">{otpSeconds > 0 ? <p>{copy.resendWait} <strong>{timerMins}:{timerSecs}</strong></p> :
              <button type="button" className="ns-auth-link-btn" disabled={resendingOtp} onClick={() => void handleResendOtp()}>{resendingOtp ? copy.resending : copy.resend}</button>}</div>
            <p className="ns-auth-note">{copy.inboxTip}</p>
          </div>}
          <nav className="ns-auth-help" aria-label={copy.help}><a href="/help">{copy.help}</a><a href="mailto:nyaysathi.ai@gmail.com">{copy.support}</a>{onOpenPolicy && <><button type="button" className="ns-auth-link-btn" onClick={() => onOpenPolicy('terms')}>{language === 'hi' ? 'शर्तें' : 'Terms'}</button><button type="button" className="ns-auth-link-btn" onClick={() => onOpenPolicy('privacy')}>{language === 'hi' ? 'निजता नीति' : 'Privacy'}</button></>}</nav>
        </section>
      </main>
    </div>
  )
}
