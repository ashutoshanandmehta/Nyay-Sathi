import { afterEach, expect, it, vi } from 'vitest'
import { backendConfig } from './backend'
import { canonicalEdgeRequest } from '../../supabase/functions/nyay-api/edge-entry'

afterEach(() => vi.unstubAllEnvs())

it('limits the optional function override to the known preview and production APIs', () => {
  vi.stubEnv('VITE_BACKEND', 'supabase')
  vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co')
  vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_example')
  vi.stubEnv('VITE_SUPABASE_FUNCTION_NAME', 'nyay-api-ui-preview')
  expect(backendConfig().functionName).toBe('nyay-api-ui-preview')
  vi.stubEnv('VITE_SUPABASE_FUNCTION_NAME', '../other')
  expect(() => backendConfig()).toThrow('Unsupported API function')
})

it('preserves method, authorization, query and body when adapting a preview request', async () => {
  const request = new Request('https://example.supabase.co/functions/v1/nyay-api-ui-preview/api/conversations/c1/guided-actions?test=1', {
    method: 'POST', headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'completed' }),
  })
  const adapted = canonicalEdgeRequest(request)
  expect(new URL(adapted.url).pathname).toBe('/functions/v1/nyay-api/api/conversations/c1/guided-actions')
  expect(new URL(adapted.url).search).toBe('?test=1')
  expect(adapted.method).toBe('POST')
  expect(adapted.headers.get('Authorization')).toBe('Bearer test-session')
  expect(await adapted.json()).toEqual({ status: 'completed' })
})

it('supports the stripped gateway path without changing production or similar-looking paths', () => {
  expect(new URL(canonicalEdgeRequest(new Request('https://example.supabase.co/nyay-api-ui-preview/api/bootstrap')).url).pathname)
    .toBe('/functions/v1/nyay-api/api/bootstrap')
  for (const path of ['/functions/v1/nyay-api/api/bootstrap', '/functions/v1/nyay-api-ui-preview-unrelated/api/bootstrap']) {
    const request = new Request('https://example.supabase.co' + path)
    expect(canonicalEdgeRequest(request)).toBe(request)
  }
})
