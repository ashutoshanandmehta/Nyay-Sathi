import type { Session } from '@supabase/supabase-js'
import { useEffect, useRef, useState } from 'react'
import authHeroImg from '../assets/auth-hero.jpg'
import { getSupabaseClient } from '../supabase-session'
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
}

const STORIES = [
  {
    badge: 'E-Commerce & Refunds',
    tone: 'indigo' as const,
    dotHex: '#818CF8',
    title: 'Wrong item delivered or refund denied? We’ve got your back.',
    body: 'Simply describe what happened in plain English or Hinglish. NyaySaathi drafts clear seller escalations and guides you through National Consumer Helpline claims in minutes.',
  },
  {
    badge: 'UPI & Banking Disputes',
    tone: 'emerald' as const,
    dotHex: '#34D399',
    title: 'Money debited on UPI but stuck in limbo? Escalate smartly.',
    body: 'Get exact, step-by-step bank grievance instructions, NPCI turnaround timelines, and RBI Ombudsman escalation drafts—without decoding dense legal circulars.',
  },
  {
    badge: 'Flight & Travel Rights',
    tone: 'amber' as const,
    dotHex: '#FBBF24',
    title: 'Flight cancelled last minute? Know your instant compensation.',
    body: 'Check your DGCA passenger entitlements for meals, alternate flights, and cash compensation up to ₹10,000, with a ready-to-send airline claim letter.',
  },
]

const PILLS = [
  { index: 0, emoji: '📦', tone: 'indigo' as const, title: 'Defective Delivery?', desc: 'Instant replacement & refund guidance' },
  { index: 1, emoji: '💳', tone: 'emerald' as const, title: 'Stuck UPI Refund?', desc: 'Step-by-step bank escalation' },
  { index: 2, emoji: '✈️', tone: 'amber' as const, title: 'Flight Cancelled?', desc: 'Know your passenger compensation' },
]

const TOPICS = [
  { id: 'ecommerce', emoji: '📦', label: 'E-Commerce & Refunds', slide: 0 },
  { id: 'upi', emoji: '💳', label: 'UPI & Banking', slide: 1 },
  { id: 'travel', emoji: '✈️', label: 'Flight & Travel', slide: 2 },
  { id: 'telecom', emoji: '📶', label: 'Telecom & Broadband', slide: 0 },
]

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

function GmailIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M2 6.5v11A2.5 2.5 0 0 0 4.5 20H6V9.7L2 6.5Z" />
      <path fill="#34A853" d="M18 9.7V20h1.5a2.5 2.5 0 0 0 2.5-2.5v-11L18 9.7Z" />
      <path fill="#FBBC05" d="M18 4v5.7l4-3.2V6a2 2 0 0 0-3.2-1.6L18 4Z" />
      <path fill="#EA4335" d="M6 9.7V4l6 4.5L18 4v5.7l-6 4.5-6-4.5Z" />
      <path fill="#C5221F" d="M2 6v.5l4 3.2V4l-.8-.6A2 2 0 0 0 2 6Z" />
    </svg>
  )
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

function ErrorBadge({ message }: { message: string }) {
  return (
    <p className="ns-auth-error" role="alert">
      <svg width={14} height={14} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
        <path d="M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13ZM8 4.75a.75.75 0 0 1 .75.75v3a.75.75 0 0 1-1.5 0v-3A.75.75 0 0 1 8 4.75Zm0 6.75a.85.85 0 1 1 0-1.7.85.85 0 0 1 0 1.7Z" />
      </svg>
      <span>{message}</span>
    </p>
  )
}

export default function AuthPage({ supabaseUrl, supabaseKey, onAuthenticated }: AuthPageProps) {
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
  const [otpEmail, setOtpEmail] = useState('')
  const [otpLength, setOtpLength] = useState<6 | 8>(6)
  const [otpDigits, setOtpDigits] = useState<string[]>(Array(6).fill(''))
  const [otpSeconds, setOtpSeconds] = useState(60)
  const [verifyingOtp, setVerifyingOtp] = useState(false)
  const [otpVerified, setOtpVerified] = useState(false)
  const [resendingOtp, setResendingOtp] = useState(false)

  // Right showcase carousel
  const [activeSlide, setActiveSlide] = useState(0)
  const [carouselPaused, setCarouselPaused] = useState(false)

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

  // Auto-cycle editorial carousel
  useEffect(() => {
    if (carouselPaused) return
    const timer = window.setInterval(() => {
      setActiveSlide(prev => (prev + 1) % STORIES.length)
    }, 5400)
    return () => window.clearInterval(timer)
  }, [carouselPaused])

  // OTP countdown timer
  useEffect(() => {
    if (view !== 'otp' || otpSeconds <= 0) return
    const timer = window.setInterval(() => {
      setOtpSeconds(prev => (prev > 0 ? prev - 1 : 0))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [view, otpSeconds])

  const trimmedGmail = gmail.trim()
  const gmailReady = isValidGmail(trimmedGmail)
  const gmailSuggestion =
    trimmedGmail && !trimmedGmail.includes('@') && /^[a-zA-Z0-9._%+-]+$/.test(trimmedGmail)
      ? `${trimmedGmail}@gmail.com`
      : ''

  const mobileDigits = stripDigits(mobile)
  const mobileReady = mobileDigits.length === 10 && /^[6-9]/.test(mobileDigits)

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
      const msg = error.message || 'Unable to send Gmail OTP right now.'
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
            'Enable Google in Supabase',
            'Turn on Google under Supabase Dashboard → Authentication → Providers → Google, or sign in with Gmail OTP above.',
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
      pushToast('Google Sign-In Failed', error.message || 'Unable to start Google sign-in.', 'error')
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
      const msg = error?.message || 'Invalid or expired code. Please check your Gmail and try again.'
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

  function toggleTopic(topicId: string, slideIdx: number) {
    setSelectedTopics(prev => {
      if (prev.includes(topicId)) return prev.filter(id => id !== topicId)
      setActiveSlide(slideIdx)
      return [...prev, topicId]
    })
  }

  const currentStory = STORIES[activeSlide]
  const timerMins = String(Math.floor(otpSeconds / 60)).padStart(2, '0')
  const timerSecs = String(otpSeconds % 60).padStart(2, '0')

  return (
    <div className="ns-auth-root">
      {/* Toast Notifications */}
      <div className="ns-auth-toasts" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className={`ns-auth-toast ${t.type}`}>
            <div className={`ns-auth-toast-icon ${t.type}`}>
              <svg width={16} height={16} viewBox="0 0 20 20" fill="none" aria-hidden="true">
                {t.type === 'success' ? (
                  <path d="M5 10.5l3.2 3.2L15 6.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                ) : t.type === 'error' ? (
                  <path d="M10 6v4.5M10 13.75h.01" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                ) : (
                  <>
                    <circle cx="10" cy="6.5" r="1" fill="currentColor" />
                    <path d="M10 9.5v4.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </>
                )}
              </svg>
            </div>
            <div>
              <p className="ns-auth-toast-title">{t.title}</p>
              <p className="ns-auth-toast-msg">{t.message}</p>
            </div>
          </div>
        ))}
      </div>

      {/* LEFT PANEL (~45% Desktop): Crisp Light-Mode Auth Card */}
      <section className="ns-auth-left">
        <div className="ns-auth-top-wash" aria-hidden="true" />
        <div className="ns-auth-center">
          <div className="ns-auth-container">
            {/* Brand Header */}
            <header className="ns-auth-header">
              <div className="ns-auth-brand">
                <div className="ns-auth-logo">
                  <svg width={24} height={24} viewBox="0 0 28 28" fill="none" aria-hidden="true">
                    <path
                      d="M14 2.75L23 6.2V13.2C23 18.85 19.15 23.45 14 25.25C8.85 23.45 5 18.85 5 13.2V6.2L14 2.75Z"
                      stroke="url(#nsShieldGrad)"
                      strokeWidth="1.65"
                      strokeLinejoin="round"
                      fill="rgba(255,255,255,0.06)"
                    />
                    <path d="M14 7.8V19.6" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
                    <path d="M9 11.1H19" stroke="#F59E0B" strokeWidth="1.55" strokeLinecap="round" />
                    <path d="M11.6 19.6H16.4" stroke="#FFFFFF" strokeWidth="1.5" strokeLinecap="round" />
                    <path d="M9 11.1L7.35 15.1C7.35 16.05 8.1 16.65 9 16.65C9.9 16.65 10.65 16.05 10.65 15.1L9 11.1Z" stroke="#E0E7FF" strokeWidth="1.25" strokeLinejoin="round" fill="rgba(224,231,255,0.18)" />
                    <path d="M19 11.1L17.35 15.1C17.35 16.05 18.1 16.65 19 16.65C19.9 16.65 20.65 16.05 20.65 15.1L19 11.1Z" stroke="#A7F3D0" strokeWidth="1.25" strokeLinejoin="round" fill="rgba(16,185,129,0.22)" />
                    <circle cx="14" cy="7.3" r="1.15" fill="#F59E0B" />
                    <defs>
                      <linearGradient id="nsShieldGrad" x1="5" y1="3" x2="23" y2="25" gradientUnits="userSpaceOnUse">
                        <stop stopColor="#F59E0B" />
                        <stop offset="0.52" stopColor="#C7D2FE" />
                        <stop offset="1" stopColor="#10B981" />
                      </linearGradient>
                    </defs>
                  </svg>
                </div>
                <div>
                  <div className="ns-auth-wordmark-row">
                    <span className="ns-auth-wordmark">NyaySaathi</span>
                    <span className="ns-auth-ai-badge">AI</span>
                  </div>
                  <p className="ns-auth-subtitle">Consumer Rights Assistant</p>
                </div>
              </div>
              <span className="ns-auth-edition-pill">
                <span className="ns-auth-dot-emerald" />
                India Edition
              </span>
            </header>

            {/* Auth Card */}
            <div className="ns-auth-card">
              {view === 'auth' ? (
                <div key="view-auth" className="ns-auth-view-enter">
                  {/* Sliding Mode Switcher */}
                  <div className="ns-auth-switcher" role="tablist" aria-label="Authentication mode">
                    <div
                      className="ns-auth-switcher-thumb"
                      style={{ transform: mode === 'signup' ? 'translateX(100%)' : 'translateX(0%)' }}
                    />
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mode === 'login'}
                      className={`ns-auth-switcher-btn ${mode === 'login' ? 'is-active' : ''}`}
                      onClick={() => { setMode('login'); setNameError(''); setMobileError('') }}
                    >
                      Log in
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={mode === 'signup'}
                      className={`ns-auth-switcher-btn ${mode === 'signup' ? 'is-active' : ''}`}
                      onClick={() => setMode('signup')}
                    >
                      Sign up
                    </button>
                  </div>

                  {/* Dynamic Heading */}
                  <div>
                    <div className="ns-auth-eyebrow">
                      <svg width={14} height={14} viewBox="0 0 24 24" aria-hidden="true">
                        <path fill="#EA4335" d="M20 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2Zm0 4-8 5-8-5V6l8 5 8-5v2Z" />
                      </svg>
                      <span>Passwordless Gmail OTP</span>
                    </div>
                    <h1 className="ns-auth-heading">
                      {mode === 'signup' ? 'Create your free account' : 'Welcome back'}
                    </h1>
                    <p className="ns-auth-subcopy">
                      {mode === 'signup'
                        ? 'Verify your Gmail with a one-time code—no password to remember.'
                        : 'Enter your Gmail address and we’ll send a one-time code to sign you in.'}
                    </p>
                  </div>

                  {/* Form */}
                  <form className="ns-auth-form" onSubmit={handleAuthSubmit} noValidate>
                    {/* Full Name (Sign up mode) */}
                    <div className={`ns-auth-collapsible ${mode === 'signup' ? 'is-open' : ''}`}>
                      <div>
                        <label htmlFor="ns-input-name" className="ns-auth-label" style={{ marginBottom: 6 }}>
                          Full Name
                        </label>
                        <div className={`ns-auth-input-shell ${nameError ? 'has-error' : ''}`}>
                          <span className="ns-auth-input-icon" aria-hidden="true">
                            <svg width={17} height={17} viewBox="0 0 20 20" fill="none">
                              <path d="M10 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" stroke="currentColor" strokeWidth="1.5" />
                              <path d="M3.75 16.75a6.25 6.25 0 0 1 12.5 0" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                            </svg>
                          </span>
                          <input
                            id="ns-input-name"
                            type="text"
                            autoComplete="name"
                            placeholder="e.g. Aarav Sharma"
                            value={fullName}
                            onChange={e => { setFullName(e.target.value); if (nameError) setNameError('') }}
                            className="ns-auth-input"
                          />
                        </div>
                        {nameError && <ErrorBadge message={nameError} />}
                      </div>
                    </div>

                    {/* Gmail Address */}
                    <div>
                      <div className="ns-auth-label-row">
                        <label htmlFor="ns-input-gmail" className="ns-auth-label">Gmail Address</label>
                        {gmailSuggestion && (
                          <button
                            type="button"
                            className="ns-auth-quick-pill"
                            onClick={() => { setGmail(gmailSuggestion); setGmailError('') }}
                          >
                            + {gmailSuggestion}
                          </button>
                        )}
                      </div>
                      <div className={`ns-auth-input-shell ${gmailError ? 'has-error' : ''}`}>
                        <span className="ns-auth-input-icon" aria-hidden="true">
                          <GmailIcon size={18} />
                        </span>
                        <input
                          id="ns-input-gmail"
                          type="email"
                          inputMode="email"
                          autoComplete="email"
                          placeholder="yourname@gmail.com"
                          value={gmail}
                          onChange={e => { setGmail(e.target.value); if (gmailError) setGmailError('') }}
                          className="ns-auth-input"
                        />
                        {gmailReady && (
                          <span className="ns-auth-valid-icon" aria-hidden="true">
                            <svg width={16} height={16} viewBox="0 0 20 20" fill="currentColor">
                              <path fillRule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.857-9.809a.75.75 0 0 0-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 1 0-1.06 1.061l2.5 2.5a.75.75 0 0 0 1.137-.089l4-5.5Z" clipRule="evenodd" />
                            </svg>
                          </span>
                        )}
                      </div>
                      {gmailError && <ErrorBadge message={gmailError} />}
                    </div>

                    {/* Optional Indian Mobile Number (Sign up mode) */}
                    <div className={`ns-auth-collapsible ${mode === 'signup' ? 'is-open' : ''}`}>
                      <div>
                        <div className="ns-auth-label-row">
                          <label htmlFor="ns-input-mobile" className="ns-auth-label">
                            Indian Mobile Number <span className="ns-auth-optional">(Optional)</span>
                          </label>
                          {mobileDigits && (
                            <span className={`ns-auth-hint ${mobileReady ? 'is-ready' : 'is-counting'}`}>
                              {mobileReady ? 'Indian mobile ready' : `${mobileDigits.length}/10 digits`}
                            </span>
                          )}
                        </div>
                        <div className={`ns-auth-input-shell ${mobileError ? 'has-error' : ''}`}>
                          <div className="ns-auth-prefix" aria-hidden="true">
                            <span>🇮🇳</span>
                            <span>+91</span>
                          </div>
                          <input
                            id="ns-input-mobile"
                            type="tel"
                            inputMode="numeric"
                            autoComplete="tel-national"
                            placeholder="98765 43210"
                            value={mobile}
                            onChange={e => {
                              setMobile(formatIndianMobile(stripDigits(e.target.value)))
                              if (mobileError) setMobileError('')
                            }}
                            className="ns-auth-input"
                          />
                          {mobileReady && (
                            <span className="ns-auth-valid-icon" aria-hidden="true">
                              <svg width={16} height={16} viewBox="0 0 20 20" fill="currentColor">
                                <path fillRule="evenodd" d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.857-9.809a.75.75 0 0 0-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 1 0-1.06 1.061l2.5 2.5a.75.75 0 0 0 1.137-.089l4-5.5Z" clipRule="evenodd" />
                              </svg>
                            </span>
                          )}
                        </div>
                        {mobileError && <ErrorBadge message={mobileError} />}
                      </div>
                    </div>

                    {/* Quick Onboarding Preview (Sign up mode) */}
                    <div className={`ns-auth-collapsible ${mode === 'signup' ? 'is-open' : ''}`}>
                      <div>
                        <div className="ns-auth-label-row">
                          <span className="ns-auth-label" style={{ fontSize: 12.5 }}>What do you need help with first?</span>
                          <span style={{ fontSize: 11, color: '#A1A1AA' }}>Optional</span>
                        </div>
                        <div className="ns-auth-chips" role="group" aria-label="Primary consumer concern">
                          {TOPICS.map(t => (
                            <button
                              key={t.id}
                              type="button"
                              className={`ns-auth-chip ${selectedTopics.includes(t.id) ? 'is-selected' : ''}`}
                              onClick={() => toggleTopic(t.id, t.slide)}
                            >
                              <span>{t.emoji}</span>
                              <span className="ns-auth-chip-label">{t.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Primary Gradient CTA */}
                    <button type="submit" className="ns-auth-cta" disabled={sendingOtp}>
                      {sendingOtp ? (
                        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" className="ns-auth-spin" aria-hidden="true">
                          <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="2.8" />
                          <path d="M21.5 12A9.5 9.5 0 0 0 12 2.5" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
                        </svg>
                      ) : (
                        <svg width={16} height={16} viewBox="0 0 20 20" fill="none" aria-hidden="true">
                          <rect x="2.5" y="4.25" width="15" height="11.5" rx="2.25" stroke="currentColor" strokeWidth="1.65" />
                          <path d="M3.5 5.75L10 10.5L16.5 5.75" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                      <span>
                        {sendingOtp
                          ? 'Sending OTP to Gmail...'
                          : mode === 'signup'
                            ? 'Create account with Gmail OTP'
                            : 'Send OTP to Gmail'}
                      </span>
                    </button>
                  </form>

                  {/* Divider */}
                  <div className="ns-auth-divider">
                    <span>or continue with</span>
                  </div>

                  {/* Continue with Google */}
                  <button
                    type="button"
                    className="ns-auth-google-btn"
                    disabled={googleLoading}
                    onClick={handleGoogleSignIn}
                  >
                    <GoogleIcon />
                    <span>{googleLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
                  </button>

                  <p className="ns-auth-terms">
                    No password required. Secured via Supabase Auth. By continuing, you agree to NyaySaathi’s{' '}
                    <button type="button" onClick={() => pushToast('Terms of Service', 'Standard Indian consumer privacy & AI usage terms apply.', 'info')}>
                      Terms
                    </button>{' '}
                    &amp;{' '}
                    <button type="button" onClick={() => pushToast('Privacy Policy', 'Your complaints stay private and are never sold to third parties.', 'info')}>
                      Privacy Policy
                    </button>
                    .
                  </p>
                </div>
              ) : (
                /* VIEW 2: REAL GMAIL OTP VERIFICATION */
                <div key="view-otp" className="ns-auth-view-enter" aria-live="polite">
                  <div className="ns-auth-otp-top">
                    <button
                      type="button"
                      className="ns-auth-back-btn"
                      onClick={() => { setView('auth'); setOtpError('') }}
                    >
                      <svg width={16} height={16} viewBox="0 0 20 20" fill="none" aria-hidden="true">
                        <path d="M12.5 5L7.5 10L12.5 15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      Change Gmail
                    </button>
                    <a
                      href="https://mail.google.com/mail/u/0/#inbox"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ns-auth-gmail-link"
                    >
                      <span>Open Gmail</span>
                      <svg width={13} height={13} viewBox="0 0 16 16" fill="none" aria-hidden="true">
                        <path d="M6.5 3.5H4a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 4 13.5h7a1.5 1.5 0 0 0 1.5-1.5V9.5M9.5 2.5h4v4M13.5 2.5 7 9" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </a>
                  </div>

                  <div className="ns-auth-gmail-badge">
                    <GmailIcon size={22} />
                  </div>

                  <h2 className="ns-auth-heading">Check your Gmail inbox</h2>
                  <p className="ns-auth-subcopy">
                    Enter the one-time verification code sent to{' '}
                    <strong style={{ color: '#27272A', wordBreak: 'break-all' }}>{otpEmail}</strong>.
                  </p>

                  <form
                    style={{ marginTop: 20 }}
                    onSubmit={e => { e.preventDefault(); void verifyOtp() }}
                    noValidate
                  >
                    <div className="ns-auth-label-row">
                      <span className="ns-auth-label" style={{ fontSize: 12.5 }}>Gmail OTP code</span>
                      <button type="button" className="ns-auth-link-btn" onClick={toggleOtpLength}>
                        {otpLength === 8 ? 'Switch to 6-digit code' : 'Got an 8-digit code?'}
                      </button>
                    </div>

                    <div className={`ns-auth-otp-grid len-${otpLength}`}>
                      {otpDigits.map((val, i) => (
                        <input
                          key={`${otpLength}-${i}`}
                          ref={el => { otpRefs.current[i] = el }}
                          type="text"
                          inputMode="numeric"
                          maxLength={1}
                          autoComplete={i === 0 ? 'one-time-code' : undefined}
                          aria-label={`OTP digit ${i + 1}`}
                          value={val}
                          onChange={e => handleOtpChange(i, e.target.value)}
                          onKeyDown={e => handleOtpKeyDown(i, e)}
                          onPaste={handleOtpPaste}
                          className={`ns-auth-otp-box ${val ? 'is-filled' : ''} ${otpVerified ? 'is-verified' : ''} ${otpError ? 'has-error' : ''}`}
                        />
                      ))}
                    </div>

                    {otpError && <ErrorBadge message={otpError} />}

                    <button
                      type="submit"
                      className={`ns-auth-cta ${otpVerified ? 'is-success' : ''}`}
                      style={{ marginTop: 20 }}
                      disabled={verifyingOtp || otpVerified}
                    >
                      {verifyingOtp && (
                        <svg width={16} height={16} viewBox="0 0 24 24" fill="none" className="ns-auth-spin" aria-hidden="true">
                          <circle cx="12" cy="12" r="9.5" stroke="currentColor" strokeOpacity="0.28" strokeWidth="2.8" />
                          <path d="M21.5 12A9.5 9.5 0 0 0 12 2.5" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
                        </svg>
                      )}
                      {otpVerified && (
                        <svg width={16} height={16} viewBox="0 0 20 20" fill="none" aria-hidden="true">
                          <path d="M4.5 10.5L8.25 14.25L15.75 6.25" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                      )}
                      <span>{otpVerified ? 'Verified! Opening NyaySaathi...' : verifyingOtp ? 'Verifying Gmail OTP...' : 'Verify Gmail OTP'}</span>
                    </button>
                  </form>

                  <div className="ns-auth-resend-row">
                    {otpSeconds > 0 ? (
                      <span>
                        Didn’t get the email? Resend in{' '}
                        <strong style={{ color: '#27272A', fontVariantNumeric: 'tabular-nums' }}>
                          {timerMins}:{timerSecs}
                        </strong>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="ns-auth-resend-btn"
                        disabled={resendingOtp}
                        onClick={handleResendOtp}
                      >
                        {resendingOtp ? 'Sending...' : 'Resend OTP to Gmail'}
                      </button>
                    )}
                  </div>

                  <div className="ns-auth-inbox-tip">
                    Check <strong>Spam</strong> or <strong>Updates</strong> if it doesn’t appear in Primary. You can paste the full code directly into the first box.
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <footer className="ns-auth-left-footer">
          Need help?{' '}
          <a
            href="mailto:nyaysathi.ai@gmail.com"
            onClick={() => pushToast('Consumer Support', 'Reach us at nyaysathi.ai@gmail.com — average reply under 10 mins.', 'info')}
          >
            nyaysathi.ai@gmail.com
          </a>
        </footer>
      </section>

      {/* RIGHT PANEL (~55% Desktop): Obsidian & Royal Indigo Visual Showcase */}
      <aside className="ns-auth-right">
        <div className="ns-auth-glow ns-auth-glow-1" aria-hidden="true" />
        <div className="ns-auth-glow ns-auth-glow-2" aria-hidden="true" />
        <div className="ns-auth-glow ns-auth-glow-3" aria-hidden="true" />
        <div className="ns-auth-dots" aria-hidden="true" />

        {/* Top Editorial Pill */}
        <div className="ns-auth-right-top">
          <div className="ns-auth-status-pill">
            <span className="ns-auth-ping-wrap" aria-hidden="true">
              <span className="ns-auth-ping" />
              <span className="ns-auth-ping-core" />
            </span>
            <span>Your AI guide for everyday consumer rights</span>
          </div>
          <div className="ns-auth-tricolor">
            <span style={{ width: 6, height: 6, borderRadius: 999, background: '#FBBF24' }} />
            <span style={{ width: 6, height: 6, borderRadius: 999, background: 'rgba(255,255,255,0.82)' }} />
            <span style={{ width: 6, height: 6, borderRadius: 999, background: '#34D399' }} />
            <span style={{ marginLeft: 4 }}>24×7 Guidance</span>
          </div>
        </div>

        {/* Center Hero Stage */}
        <div className="ns-auth-stage-wrap">
          <div className="ns-auth-stage">
            <div className="ns-auth-halo" aria-hidden="true" />
            <div className="ns-auth-artwork-wrap">
              <img
                src={authHeroImg}
                alt="NyaySaathi AI 3D guide helping Indian citizens with e-commerce delivery, UPI payments, flight rights, and scales of justice"
                className="ns-auth-artwork-img"
                draggable={false}
              />
            </div>

            {PILLS.map(p => (
              <button
                key={p.index}
                type="button"
                className={`ns-auth-pill ns-auth-pill-desktop ns-auth-pill-pos-${p.index} ${activeSlide === p.index ? 'is-highlighted' : ''}`}
                onClick={() => setActiveSlide(p.index)}
                onMouseEnter={() => setCarouselPaused(true)}
                onMouseLeave={() => setCarouselPaused(false)}
              >
                <span className={`ns-auth-pill-icon ${p.tone}`}>{p.emoji}</span>
                <div>
                  <p className="ns-auth-pill-title">{p.title}</p>
                  <p className="ns-auth-pill-desc">{p.desc}</p>
                </div>
              </button>
            ))}
          </div>

          {/* Mobile Stacked Pills */}
          <div className="ns-auth-pills-mobile">
            {PILLS.map(p => (
              <button
                key={p.index}
                type="button"
                className={`ns-auth-pill ns-auth-pill-mobile ${activeSlide === p.index ? 'is-highlighted' : ''}`}
                onClick={() => setActiveSlide(p.index)}
              >
                <span className={`ns-auth-pill-icon ${p.tone}`}>{p.emoji}</span>
                <div>
                  <p className="ns-auth-pill-title">{p.title}</p>
                  <p className="ns-auth-pill-desc">{p.desc}</p>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Bottom Editorial Story Carousel + Trust Footer */}
        <div className="ns-auth-bottom">
          <div
            className="ns-auth-carousel"
            onMouseEnter={() => setCarouselPaused(true)}
            onMouseLeave={() => setCarouselPaused(false)}
          >
            <div className="ns-auth-carousel-top">
              <span className={`ns-auth-story-badge ${currentStory.tone}`}>
                <span style={{ width: 6, height: 6, borderRadius: 999, background: currentStory.dotHex }} />
                {currentStory.badge}
              </span>
              <div className="ns-auth-story-dots" role="tablist" aria-label="Consumer stories">
                {STORIES.map((s, idx) => (
                  <button
                    key={s.badge}
                    type="button"
                    role="tab"
                    aria-selected={activeSlide === idx}
                    aria-label={`Story ${idx + 1}: ${s.badge}`}
                    className={`ns-auth-dot ${activeSlide === idx ? 'is-active' : ''}`}
                    onClick={() => setActiveSlide(idx)}
                  />
                ))}
              </div>
            </div>
            <div key={activeSlide} className="ns-auth-story-body">
              <h3 className="ns-auth-story-title">{currentStory.title}</h3>
              <p className="ns-auth-story-text">{currentStory.body}</p>
            </div>
          </div>

          <div className="ns-auth-trust-footer">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 6, height: 6, borderRadius: 999, background: '#FBBF24' }} />
              Built for Indian Consumers
            </span>
            <span className="ns-auth-trust-sep" aria-hidden="true">•</span>
            <span>Simple, Fast &amp; Free to Start</span>
          </div>
        </div>
      </aside>
    </div>
  )
}
