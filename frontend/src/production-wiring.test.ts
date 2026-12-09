import { afterEach, expect, it, vi } from 'vitest'
import { api } from './api'
import { apiFetch } from './byok'
import type { StreamEvent } from './types'

vi.mock('./backend', async importOriginal => ({
  ...await importOriginal<typeof import('./backend')>(),
  backendConfig: () => ({ mode: 'supabase', url: 'https://example.supabase.co', key: 'sb_publishable_fixture' }),
}))
vi.mock('./supabase-session', () => ({ supabaseAccessToken: async () => 'fixture-session' }))
vi.mock('./byok', () => ({ apiFetch: vi.fn() }))

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear() })

it('keeps production API traffic on nyay-api rather than the older UI preview function', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('{}'))
  vi.stubGlobal('fetch', fetch)
  const transport = await vi.importActual<typeof import('./byok')>('./byok')
  await transport.apiFetch('/api/bootstrap')
  const [request, options] = fetch.mock.calls[0]
  expect(request.url).toBe('https://example.supabase.co/functions/v1/nyay-api/api/bootstrap')
  expect(options.headers.get('Authorization')).toBe('Bearer fixture-session')
  expect(options.credentials).toBe('omit')
})

it('delivers v31 reasoning summaries, status, sources and text through the streaming UI contract', async () => {
  const source = { title: 'Official source', canonical_url: 'https://example.gov.in/rule' }
  const frames = [
    ['status', { phase: 'researching', detail: 'Searching official sources' }],
    ['thinking', { delta: 'Checking the relevant public sources.' }],
    ['sources', { sources: [source] }],
    ['delta', { delta: 'Here are the supported next steps.' }],
    ['result', { content: 'Here are the supported next steps.' }],
  ].map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('')
  vi.mocked(apiFetch).mockResolvedValue(new Response(frames, { headers: { 'Content-Type': 'text/event-stream' } }))
  const events: StreamEvent[] = []
  await api.streamTurn('fixture-chat', 'General legal question', 'en', 'fixture-request', [], event => events.push(event))
  expect(events.map(event => event.type)).toEqual(['status', 'thinking', 'sources', 'delta'])
  expect(events[1].delta).toBe('Checking the relevant public sources.')
  expect(events[2].rich_sources).toEqual([source])
})
