import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { api } from './api'
import CasesPage from './components/CasesPage'
import * as backend from './backend'
import * as session from './supabase-session'
import type { CaseRecord, Conversation, Detail } from './types'

const earlier = '2026-12-06T09:00:00Z'
const later = '2026-12-07T09:00:00Z'
const refund: CaseRecord = { id: 'refund-case', title: 'New case', status: 'intake', domain: 'consumer', created_at: earlier, updated_at: earlier }
const bank: CaseRecord = { id: 'bank-case', title: 'Bank payment', status: 'resolved_confirmed', domain: 'banking', created_at: earlier, updated_at: earlier }
const empty: CaseRecord = { id: 'empty-case', title: 'Missing delivery', status: 'open', created_at: earlier, updated_at: earlier }
const olderChat: Conversation = { id: 'older', case_id: refund.id, title: 'New case', language: 'hi', created_at: earlier, updated_at: earlier }
const refundChat: Conversation = { ...olderChat, id: 'latest', title: 'Headphones refund', updated_at: later }
const bankChat: Conversation = { ...olderChat, id: 'bank-chat', case_id: bank.id, title: 'Bank payment' }
const detail = (conversation: Conversation): Detail => ({
  conversation, messages: [], summary: '', attachments: [], drafts: [],
  case_memory: { version: 1, domain: '', facts: {}, contradictions: [], unknowns: [], actions_completed: [], evidence: [] },
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  history.replaceState({}, '', '/')
})

it('groups chats by case, uses the newest chat, and filters on the recorded case status', async () => {
  vi.spyOn(api, 'listCases').mockResolvedValue([bank, refund])
  vi.spyOn(api, 'list').mockResolvedValue([olderChat, bankChat, refundChat])
  render(<CasesPage standaloneCases language="hinglish" onNavigate={() => {}} onOpenChat={() => {}} />)

  const refundLink = await screen.findByRole('link', { name: 'Case jaari rakhein · Headphones refund' })
  expect(refundLink).toHaveAttribute('href', '/chat/latest')
  expect(screen.getAllByRole('listitem')).toHaveLength(2)
  expect(within(screen.getAllByRole('listitem')[0]).getByText('Headphones refund')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Band' }))
  expect(screen.getByText('Sulajh gaya')).toBeVisible()
  expect(refundLink).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('searchbox', { name: 'Case dhoondhein' }), { target: { value: 'headphones' } })
  expect(screen.getByText('Koi match nahi mila')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Search aur filters hataayein' }))
  expect(screen.getByRole('link', { name: 'Case jaari rakhein · Headphones refund' })).toBeVisible()
})

it('does not create a chat on load, and only opens a new chat with a receipt for the requested case', async () => {
  vi.spyOn(api, 'listCases').mockResolvedValue([empty])
  vi.spyOn(api, 'list').mockResolvedValue([])
  const create = vi.spyOn(api, 'create').mockResolvedValueOnce(refundChat)
    .mockResolvedValueOnce({ ...refundChat, case_id: empty.id })
  const open = vi.fn()
  render(<CasesPage standaloneCases language="en" onNavigate={() => {}} onOpenChat={open} />)

  const start = await screen.findByRole('button', { name: 'Start chat for this case · Missing delivery' })
  expect(create).not.toHaveBeenCalled()
  fireEvent.click(start)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not confirm')
  expect(create).toHaveBeenCalledWith('en', empty.id, expect.any(String))
  expect(start).toBeDisabled()
  expect(open).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Refresh list' }))
  const refreshed = await screen.findByRole('button', { name: 'Start chat for this case · Missing delivery' })
  fireEvent.click(refreshed)
  await waitFor(() => expect(open).toHaveBeenCalledWith(refundChat.id))
  expect(create.mock.calls[1][2]).toBe(create.mock.calls[0][2])
})

it('opens the exact case chat and restores the other chat draft on Back', async () => {
  vi.spyOn(backend, 'backendConfig').mockReturnValue({ mode: 'legacy' })
  vi.spyOn(api, 'bootstrap').mockResolvedValue({ ai_configured: true, privacy_notice: '', disclaimer: '' })
  vi.spyOn(api, 'list').mockResolvedValue([refundChat, bankChat])
  const load = vi.spyOn(api, 'detail').mockImplementation(async id => detail(id === refundChat.id ? refundChat : bankChat))
  const upload = vi.spyOn(api, 'upload').mockResolvedValue({ id: 'refund-invoice', filename: 'invoice.txt', extraction_status: 'complete' })
  localStorage.setItem('nyay_language_chosen', 'true')
  localStorage.setItem('nyay_preferred_language', 'hinglish')
  history.replaceState({}, '', '/chat/latest')
  render(<App />)

  const draft = () => screen.getByRole('textbox', { name: 'Message' })
  await waitFor(() => expect(draft()).toBeEnabled())
  fireEvent.change(draft(), { target: { value: 'A draft for the refund case' } })
  const invoice = new File(['refund receipt'], 'invoice.txt', { type: 'text/plain' })
  fireEvent.change(document.querySelector('input[type=file]')!, { target: { files: [invoice] } })
  expect(await screen.findByText('invoice.txt · Ready')).toBeVisible()
  expect(upload).toHaveBeenCalledWith(refundChat.id, invoice, expect.any(Function))
  fireEvent.click(screen.getByRole('link', { name: 'Mere cases' }))
  const bankLink = await screen.findByRole('link', { name: 'Saved chat kholein · Bank payment' })
  fireEvent.click(bankLink)
  await waitFor(() => expect(draft()).toBeEnabled())
  expect(location.pathname).toBe('/chat/bank-chat')
  expect(load).toHaveBeenLastCalledWith(bankChat.id)
  expect(draft()).toHaveValue('')
  expect(screen.queryByText('invoice.txt · Ready')).not.toBeInTheDocument()
  await act(async () => { history.back(); await new Promise(resolve => setTimeout(resolve, 20)) })
  expect(await screen.findByRole('heading', { level: 1, name: 'Saved chats' })).toBeVisible()
  await act(async () => { history.back(); await new Promise(resolve => setTimeout(resolve, 20)) })
  await waitFor(() => expect(draft()).toHaveValue('A draft for the refund case'))
  expect(screen.getByText('invoice.txt · Ready')).toBeVisible()
  expect(location.pathname).toBe('/chat/latest')
})

it('does not request private cases while signed out', async () => {
  vi.spyOn(backend, 'backendConfig').mockReturnValue({ mode: 'supabase', url: 'https://example.supabase.co', key: 'sb_publishable_fixture' })
  vi.spyOn(session, 'getSupabaseClient').mockReturnValue({
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn().mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } }),
    },
  } as never)
  const cases = vi.spyOn(api, 'listCases')
  const chats = vi.spyOn(api, 'list')
  localStorage.setItem('nyay_preferred_language', 'hinglish')
  history.replaceState({}, '', '/cases')
  render(<App />)
  expect(await screen.findByText('Saved chats manage karne ke liye sign in karein.')).toBeVisible()
  expect(cases).not.toHaveBeenCalled()
  expect(chats).not.toHaveBeenCalled()
})

it('exports the selected follow-up date for the open case only', async () => {
  vi.spyOn(api, 'listCases').mockResolvedValue([bank, refund])
  vi.spyOn(api, 'list').mockResolvedValue([refundChat, bankChat])
  const save = vi.spyOn(api, 'downloadCaseFollowUp').mockResolvedValue('follow-up.ics')
  render(<CasesPage standaloneCases language="en" onNavigate={() => {}} onOpenChat={() => {}} />)

  const panel = (await screen.findByText('Calendar follow-up')).closest('details')!
  fireEvent.click(within(panel).getByText('Calendar follow-up'))
  const button = within(panel).getByRole('button', { name: 'Save calendar file' })
  expect(button).toBeDisabled()
  fireEvent.change(within(panel).getByLabelText('Follow-up date'), { target: { value: '2026-12-17' } })
  fireEvent.click(button)
  await waitFor(() => expect(save).toHaveBeenCalledWith(refund.id, '2026-12-17', 'en'))
})

it('rejects dates that would roll over to a different calendar day', async () => {
  await expect(api.downloadCaseFollowUp(refund.id, '2026-02-30', 'en')).rejects.toMatchObject({ code: 'invalid_input' })
})
