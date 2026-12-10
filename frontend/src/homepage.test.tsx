import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { api } from './api'
import type { Conversation, Detail } from './types'

afterEach(()=>{
  cleanup()
  vi.restoreAllMocks()
  localStorage.clear()
  history.replaceState({}, '', '/')
})

const conversation: Conversation = { id: 'home', title: 'New chat', language: 'hi', created_at: '', updated_at: '' }
const detail: Detail = { conversation, messages: [], summary: '', attachments: [], drafts: [], case_memory: { version: 1, domain: '', facts: {}, contradictions: [], unknowns: [], actions_completed: [], evidence: [] } }

it('starts with Liquid Glass welcome composer and Bento topic cards, then collapses into thread view and restores for a new chat', async()=>{
  Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()})
  localStorage.setItem('nyay_language_chosen', 'true')
  vi.spyOn(api,'bootstrap').mockResolvedValue({ai_configured:false,privacy_notice:'',disclaimer:''})
  vi.spyOn(api,'list').mockResolvedValue([conversation])
  vi.spyOn(api,'detail').mockImplementation(async id => ({ ...detail, conversation: { ...conversation, id } }))
  const create=vi.spyOn(api,'create').mockResolvedValue({...conversation,id:'new'})
  let finish!:()=>void
  const stream = vi.spyOn(api,'streamTurn').mockImplementation(()=>new Promise<void>(resolve=>{finish=resolve}))
  const view=render(<App/> )
  const mic=()=>screen.getByRole('button',{name:'बोलने के लिए माइक या स्पेस दबाकर रखें'})
  await waitFor(()=>expect(mic()).not.toBeDisabled())
  expect(mic().closest('.welcome-composer')).not.toBeNull()
  expect(view.container.querySelectorAll('.mic-button')).toHaveLength(1)
  expect(screen.getByRole('heading',{name:'अपना विषय चुनें'})).toBeInTheDocument()
  expect(screen.queryByText(/Add your own OpenAI/)).not.toBeInTheDocument()
  expect(screen.getByRole('heading', { level: 1, name: 'बताइए, क्या हुआ?' })).toBeInTheDocument()
  const draft = screen.getByRole('textbox', { name: 'संदेश' })
  fireEvent.change(draft, { target: { value: 'नमस्ते' } })
  fireEvent.click(screen.getByRole('button',{name:/पुलिस व FIR/}))
  expect(draft).toHaveValue('नमस्ते\nFIR क्या होती है और अगर पुलिस FIR दर्ज करने से मना करे तो क्या करें?')
  expect(stream).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'भेजें' }))
  expect(stream).toHaveBeenCalledWith('home', 'नमस्ते\nFIR क्या होती है और अगर पुलिस FIR दर्ज करने से मना करे तो क्या करें?', 'hi', expect.any(String), [], expect.any(Function), 0, null, expect.any(AbortSignal))
  expect(mic().closest('.composer')).not.toBeNull()
  expect(screen.queryByRole('heading',{name:'अपना विषय चुनें'})).not.toBeInTheDocument()
  expect(view.container.querySelectorAll('.mic-button')).toHaveLength(1)
  await act(async()=>finish())
  fireEvent.click(screen.getAllByRole('button',{name:/नया सवाल पूछें|New chat/})[0])
  await waitFor(()=>expect(mic().closest('.welcome-composer')).not.toBeNull())
  expect(create).not.toHaveBeenCalled()
})

it('retries the requested chat after a failed restore without creating another chat', async () => {
  const requested: Conversation = { ...conversation, id: 'saved', language: 'hinglish' }
  localStorage.setItem('nyay_language_chosen', 'true')
  localStorage.setItem('nyay_preferred_language', 'hinglish')
  history.replaceState({}, '', '/chat/saved')
  vi.spyOn(api, 'bootstrap').mockResolvedValue({ ai_configured: true, privacy_notice: '', disclaimer: '' })
  vi.spyOn(api, 'list').mockResolvedValue([conversation, requested])
  const load = vi.spyOn(api, 'detail').mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValue({ ...detail, conversation: requested })
  const create = vi.spyOn(api, 'create')

  render(<App />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Purani chat load nahi ho paayi. Phir se koshish karein.')
  fireEvent.click(screen.getByRole('button', { name: 'Phir try karein' }))

  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Message' })).toBeEnabled())
  expect(load.mock.calls).toEqual([['saved'], ['saved']])
  expect(create).not.toHaveBeenCalled()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
