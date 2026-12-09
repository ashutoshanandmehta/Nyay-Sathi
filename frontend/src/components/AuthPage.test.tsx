import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import AuthPage from './AuthPage'
import * as supabaseSession from '../supabase-session'

afterEach(() => {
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

  it('sends Gmail OTP via Supabase and verifies 6-digit code into an authenticated session', async () => {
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

    const box1 = await screen.findByLabelText('OTP digit 1')
    fireEvent.paste(box1, {
      clipboardData: { getData: () => '482916' },
    })

    await waitFor(() => expect(verifyOtp).toHaveBeenCalledWith({
      email: 'nyaysathi.ai@gmail.com',
      token: '482916',
      type: 'email',
    }))
    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledWith(fakeSession), { timeout: 1500 })
  })

  it('disables Google sign-in and explains the Gmail fallback when the provider is unavailable', async () => {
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
})
