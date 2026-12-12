import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AuthPage from './AuthPage'
import * as supabaseSession from '../supabase-session'

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ external: { google: false } })))
})

afterEach(() => {
  window.history.replaceState({}, '', '/')
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('AuthPage (Passwordless Gmail OTP + Supabase Auth)', () => {
  it('validates Gmail domains and supports quick-complete', async () => {
    const onAuthenticated = vi.fn()
    render(
      <AuthPage
        supabaseUrl="https://example.supabase.co"
        supabaseKey="sb_publishable_test"
        onAuthenticated={onAuthenticated}
      />,
    )

    const input = screen.getByLabelText('Gmail Address')
    fireEvent.change(input, { target: { value: 'aarav.sharma' } })
    const quickBtn = screen.getByRole('button', { name: '+ aarav.sharma@gmail.com' })
    fireEvent.click(quickBtn)
    expect((input as HTMLInputElement).value).toBe('aarav.sharma@gmail.com')

    fireEvent.change(input, { target: { value: 'aarav@yahoo.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send OTP to Gmail' }))
    expect(await screen.findByText(/Please use a @gmail\.com address/i)).toBeInTheDocument()
  })

  it('sends Gmail OTP via Supabase and verifies an eight-digit code into an authenticated session', async () => {
    const fakeSession = {
      access_token: 'tok',
      user: { id: 'u1', email: 'nyaysathi.ai@gmail.com', is_anonymous: false },
    }
    const signInWithOtp = vi.fn().mockResolvedValue({ data: { user: null, session: null }, error: null })
    const verifyOtp = vi.fn().mockResolvedValue({ data: { session: fakeSession, user: fakeSession.user }, error: null })
    vi.spyOn(supabaseSession, 'getSupabaseClient').mockReturnValue({
      auth: { signInWithOtp, verifyOtp },
    } as never)

    const onAuthenticated = vi.fn()
    render(
      <AuthPage
        supabaseUrl="https://example.supabase.co"
        supabaseKey="sb_publishable_test"
        onAuthenticated={onAuthenticated}
      />,
    )

    fireEvent.change(screen.getByLabelText('Gmail Address'), { target: { value: 'nyaysathi.ai@gmail.com' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send OTP to Gmail' }))

    await waitFor(() => expect(signInWithOtp).toHaveBeenCalledTimes(1))
    expect(signInWithOtp).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'nyaysathi.ai@gmail.com' }),
    )

    const code = await screen.findByLabelText('Gmail code (8 digits)')
    expect(code).toHaveAttribute('autocomplete', 'one-time-code')
    expect(code).toHaveAttribute('inputmode', 'numeric')

    fireEvent.change(code, { target: { value: '482916' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verify Gmail OTP' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Enter all 8 digits')
    expect(verifyOtp).not.toHaveBeenCalled()

    fireEvent.paste(code, { clipboardData: { getData: () => '०४८२ ९१६५' } })
    expect(code).toHaveValue('04829165')
    const form = code.closest('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)

    await waitFor(() => expect(verifyOtp).toHaveBeenCalledWith({
      email: 'nyaysathi.ai@gmail.com',
      token: '04829165',
      type: 'email',
    }))
    expect(verifyOtp).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledWith(fakeSession))
  })

  it('shows a helpful notice instead of redirecting when Google OAuth is disabled in Supabase', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ external: { google: false } }), { status: 200 })),
    )
    const signInWithOAuth = vi.fn()
    vi.spyOn(supabaseSession, 'getSupabaseClient').mockReturnValue({
      auth: { signInWithOAuth },
    } as never)

    render(
      <AuthPage
        supabaseUrl="https://example.supabase.co"
        supabaseKey="sb_publishable_test"
        onAuthenticated={vi.fn()}
      />,
    )

    expect(await screen.findByText('Google sign-in is currently unavailable. Use a Gmail code to sign in.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue with Google' })).toBeDisabled()
    expect(screen.queryByText(/Supabase/i)).toBeNull()
    expect(signInWithOAuth).not.toHaveBeenCalled()
  })
  it('returns from a cancelled Google sign-in and removes callback details from the URL', async () => {
    window.history.replaceState({}, '', '/?error=access_denied&error_description=provider-detail')
    render(<AuthPage supabaseUrl="https://example.supabase.co" supabaseKey="sb_publishable_test" onAuthenticated={vi.fn()} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Google sign-in was cancelled')
    expect(window.location.search).toBe('')
    expect(screen.queryByText(/provider-detail/)).toBeNull()
  })

  it('requests Google sign-in with the app origin and no Gmail or Calendar scopes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ external: { google: true } })))
    const signInWithOAuth = vi.fn().mockResolvedValue({ data: { url: 'https://example.supabase.co/auth/v1/authorize' }, error: null })
    vi.spyOn(supabaseSession, 'getSupabaseClient').mockReturnValue({ auth: { signInWithOAuth } } as never)
    render(<AuthPage supabaseUrl="https://example.supabase.co" supabaseKey="sb_publishable_test" onAuthenticated={vi.fn()} />)
    await screen.findByText(/Gmail and Calendar access are managed separately/)
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }))
    await waitFor(() => expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: window.location.origin + '/', queryParams: { prompt: 'select_account' } },
    }))
  })

})
