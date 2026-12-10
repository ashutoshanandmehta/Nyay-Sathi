import type { Session } from '@supabase/supabase-js'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import App from './App'
import { api } from './api'
import * as backend from './backend'
import * as supabaseSession from './supabase-session'
import type { Conversation, Detail } from './types'

const conversation: Conversation = {
  id: 'refund-chat',
  title: 'Headphones refund',
  language: 'en',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-02T09:00:00Z',
}
const detail: Detail = {
  conversation,
  messages: [],
  attachments: [],
  drafts: [],
  summary: '',
  case_memory: { version: 1, domain: '', facts: {}, contradictions: [], unknowns: [], actions_completed: [], evidence: [] },
}
const exampleUser = {
  id: 'owner-one',
  email: 'user@example.test',
  is_anonymous: false,
  app_metadata: { provider: 'email' },
  user_metadata: { full_name: 'Case user' },
  aud: 'authenticated',
  created_at: '2026-12-01T10:00:00Z',
}

beforeEach(() => {
  localStorage.setItem('nyay_language_chosen', 'true')
  localStorage.setItem('nyay_preferred_language', 'hinglish')
  vi.spyOn(backend, 'backendConfig').mockReturnValue({ mode: 'legacy' })
})

afterEach(() => {
  cleanup()
  localStorage.clear()
  history.replaceState({}, '', '/')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function useAuthFixture(session: Session | null) {
  vi.mocked(backend.backendConfig).mockReturnValue({
    mode: 'supabase', url: 'https://example.supabase.co', key: 'sb_publishable_example',
  })
  const signOut = vi.fn().mockResolvedValue({ error: null })
  vi.spyOn(supabaseSession, 'getSupabaseClient').mockReturnValue({
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session }, error: null }),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
      signOut,
    },
  } as never)
  return signOut
}

it('opens Help while signed out without requesting private data', async () => {
  history.replaceState({}, '', '/help')
  useAuthFixture(null)
  const list = vi.spyOn(api, 'list')
  const start = vi.spyOn(api, 'bootstrap')
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.spyOn(window, 'navigator', 'get').mockReturnValue({
    ...navigator, clipboard: { writeText },
  } as unknown as Navigator)
  render(<App />)

  expect(screen.getByRole('heading', { name: 'Madad', level: 1 })).toBeVisible()
  fireEvent.click(screen.getByText('Sign-in code nahi mila', { exact: true }))
  expect(screen.getByText(/Email address aur Spam folder check karein/)).toBeVisible()

  const email = screen.getByRole('link', { name: 'Support ko email karein' })
  expect(email.getAttribute('href')).toMatch(/^mailto:nyaysathi\.ai@gmail\.com\?subject=/)
  fireEvent.click(screen.getByRole('button', { name: 'Report ka template copy karein' }))
  expect(await screen.findByText('Template copy ho gaya.')).toBeVisible()
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining('Page ya feature:'))

  fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), { target: { value: 'hi' } })
  expect(screen.getByRole('heading', { name: 'मदद', level: 1 })).toBeVisible()
  fireEvent.click(screen.getByRole('link', { name: 'आपका खाता' }))
  expect(await screen.findByText('खाता देखने के लिए साइन इन करें।')).toBeVisible()
  expect(screen.getByRole('heading', { name: 'आपका खाता', level: 1 })).toBeVisible()
  expect(list).not.toHaveBeenCalled()
  expect(start).not.toHaveBeenCalled()
})

it('uses the signed-in identity and clears private data only after a successful local sign-out', async () => {
  history.replaceState({}, '', '/account')
  const signOut = useAuthFixture({
    user: exampleUser,
    access_token: 'fixture-access-token',
    refresh_token: 'fixture-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
  })
  signOut.mockResolvedValueOnce({ error: new Error('Offline') })
  const create = vi.spyOn(api, 'create')
  vi.spyOn(api, 'list').mockResolvedValue([conversation])
  render(<App />)

  expect(await screen.findByText(exampleUser.email)).toBeVisible()
  expect(await screen.findByText(conversation.title)).toBeVisible()
  expect(create).not.toHaveBeenCalled()
  const signOutButton = screen.getByRole('button', { name: 'Is device se sign out karein' })
  fireEvent.click(signOutButton)
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign out nahi ho paaya')
  expect(screen.getByText(exampleUser.email)).toBeVisible()

  fireEvent.click(signOutButton)
  expect(await screen.findByText('Account dekhne ke liye sign in karein.')).toBeVisible()
  expect(screen.queryByText(exampleUser.email)).not.toBeInTheDocument()
  expect(screen.queryByText(conversation.title)).not.toBeInTheDocument()
  expect(signOut).toHaveBeenCalledWith({ scope: 'local' })
})

it('downloads the chosen chat and requires both confirmation and a backend receipt to show deletion', async () => {
  history.replaceState({}, '', '/account')
  vi.spyOn(api, 'list').mockResolvedValue([conversation])
  const download = vi.spyOn(api, 'downloadCaseExport').mockResolvedValue('case.json')
  const remove = vi.spyOn(api, 'remove').mockResolvedValueOnce({}).mockResolvedValueOnce({ deleted: true })
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
  render(<App />)

  const row = await screen.findByRole('listitem')
  fireEvent.click(within(row).getByRole('button', { name: /JSON download karein/ }))
  expect(await screen.findByRole('status')).toHaveTextContent('Aapki chat file taiyaar hai.')
  expect(download).toHaveBeenCalledWith(conversation.id, 'json')

  const deleteButton = within(row).getByRole('button', { name: /Delete karein/ })
  fireEvent.click(deleteButton)
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining(conversation.title))
  expect(remove).not.toHaveBeenCalled()

  fireEvent.click(deleteButton)
  expect(await screen.findByRole('alert')).toHaveTextContent('Pata nahi chal paaya')
  expect(screen.getByText(conversation.title)).toBeVisible()
  expect(screen.queryByText('Chat history se hata di gayi.')).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Phir try karein' }))
  const afterRetry = await screen.findByRole('button', { name: /Delete karein/ })
  fireEvent.click(afterRetry)
  expect(await screen.findByText('Chat history se hata di gayi.')).toBeVisible()
  expect(screen.queryByText(conversation.title)).not.toBeInTheDocument()
  expect(remove).toHaveBeenLastCalledWith(conversation.id)
})

it('retains an unsent chat draft when navigating and keeps the chosen language for new replies', async () => {
  vi.spyOn(api, 'bootstrap').mockResolvedValue({ ai_configured: true, privacy_notice: '', disclaimer: '' })
  vi.spyOn(api, 'list').mockResolvedValue([conversation])
  vi.spyOn(api, 'detail').mockResolvedValue(detail)
  const streamTurn = vi.spyOn(api, 'streamTurn').mockResolvedValue(undefined)
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
  localStorage.setItem('nyay_preferred_language', 'en')
  render(<App />)

  const findDraft = () => screen.getByRole('textbox', { name: 'Message' })
  await waitFor(() => expect(findDraft()).toBeEnabled())
  const draft = findDraft()
  fireEvent.change(draft, { target: { value: 'I returned a purchase and need a refund.' } })
  fireEvent.click(screen.getByRole('link', { name: 'Your account' }))
  expect(screen.getByRole('heading', { name: 'Your account', level: 1 })).toBeVisible()
  expect(screen.queryByRole('textbox', { name: 'Message' })).not.toBeInTheDocument()

  fireEvent.change(screen.getByRole('combobox', { name: 'Language' }), { target: { value: 'hinglish' } })
  fireEvent.click(screen.getByRole('link', { name: 'Chat par laut jaiye' }))
  expect(screen.getByRole('heading', { name: 'Bataiye, kya hua?', level: 1 })).toBeVisible()
  expect(draft).toHaveValue('I returned a purchase and need a refund.')
  fireEvent.click(screen.getByRole('button', { name: 'Bhejein' }))
  expect(streamTurn).toHaveBeenCalledWith(
    conversation.id, 'I returned a purchase and need a refund.', 'hinglish', expect.any(String), [], expect.any(Function), 0, null, expect.any(AbortSignal),
  )
  await waitFor(() => expect(draft).toBeEnabled())
  expect(localStorage.getItem('nyay_preferred_language')).toBe('hinglish')
})
