import { describe, expect, it, vi } from 'vitest'
import { createCanaryHandler, readCanaryOwners } from '../../supabase/functions/nyay-api/canary-http'

const id = '5d3dc893-4aaa-4536-9124-a536d87fca89'
const url = 'https://test.supabase.co/functions/v1/nyay-api-v3-canary'

describe('private v3 canary gateway', () => {
  it('keeps the canary closed unless the request has a verified, allowlisted non-anonymous owner', async () => {
    const serve = vi.fn(async () => Response.json({ status: 'ok' }))
    const authenticate = vi.fn()
      .mockResolvedValueOnce({ id: '2eddb06a-23b9-4b51-9708-66580639d101' })
      .mockResolvedValueOnce({ id, is_anonymous: true })
      .mockResolvedValueOnce({ id })
    const handle = createCanaryHandler(readCanaryOwners(id), authenticate, serve)

    expect((await handle(new Request(url + '/api/health'))).status).toBe(401)
    const check = () => handle(new Request(url + '/api/health', { headers: { Authorization: 'Bearer test-token' } }))
    for (let count = 0; count < 2; count++) {
      const denied = await check()
      expect(denied.status).toBe(403)
      expect(denied.headers.has('X-Nyay-V3-Canary')).toBe(false)
      expect(denied.headers.has('X-Nyay-V3-Budget-Mode')).toBe(false)
    }
    expect(serve).not.toHaveBeenCalled()

    const allowed = await check()
    expect(allowed.status).toBe(200)
    expect(allowed.headers.get('X-Nyay-V3-Canary')).toBe('1')
    expect(allowed.headers.get('X-Nyay-V3-Budget-Mode')).toBe('per-call-v1')
    expect(allowed.headers.get('Cache-Control')).toBe('no-store')
    expect(authenticate).toHaveBeenLastCalledWith('test-token')
  })

  it('preserves the body and signal for an admitted stream request and excludes internal routes', async () => {
    const controller = new AbortController()
    let forwardedSignal: AbortSignal | undefined
    const serve = vi.fn(async (request: Request) => {
      expect(new URL(request.url).pathname).toBe('/api/conversations/case/turns/stream')
      expect(new URL(request.url).search).toBe('?after_seq=2')
      expect(request.headers.get('Authorization')).toBe('Bearer test-token')
      expect(await request.json()).toEqual({ message: 'test' })
      forwardedSignal = request.signal
      return new Response('{"ok":true}\n', { headers: { 'Content-Type': 'application/x-ndjson' } })
    })
    const handle = createCanaryHandler(readCanaryOwners(id), vi.fn().mockResolvedValue({ id }), serve)
    const headers = { Authorization: 'Bearer test-token' }
    expect((await handle(new Request(url + '/internal/resumable/sweep', { headers }))).status).toBe(404)

    const response = await handle(new Request(url + '/api/conversations/case/turns/stream?after_seq=2', {
      method: 'POST',
      headers,
      body: JSON.stringify({ message: 'test' }),
      signal: controller.signal,
    }))
    expect(response.headers.get('Content-Type')).toBe('application/x-ndjson')
    expect(await response.text()).toBe('{"ok":true}\n')
    expect(serve).toHaveBeenCalledOnce()
    controller.abort()
    expect(forwardedSignal?.aborted).toBe(true)
    expect(readCanaryOwners('').size).toBe(0)
    expect(readCanaryOwners(id + ',invalid').size).toBe(0)
  })
})
