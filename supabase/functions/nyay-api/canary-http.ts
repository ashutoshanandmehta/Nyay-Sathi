const CANARY = 'nyay-api-v3-canary'
const CANARY_PREFIX = new RegExp(`^/(?:functions/v1/)?${CANARY}(?=/|$)`)

export function readCanaryOwners(value: string): ReadonlySet<string> {
  const ids = value.split(',').map(id => id.trim().toLowerCase()).filter(Boolean)
  if (ids.length < 1 || ids.length > 5 || ids.some(id => !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id))) {
    return new Set()
  }
  return new Set(ids)
}

export function createCanaryHandler(
  ownerIds: ReadonlySet<string>,
  authenticate: (token: string | null) => Promise<{ id: string; is_anonymous?: boolean } | null>,
  serve: (request: Request) => Promise<Response>,
) {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url)
    const path = url.pathname.replace(CANARY_PREFIX, '')
    if (!path.startsWith('/api/')) return new Response(null, { status: 404 })

    if (request.method !== 'OPTIONS') {
      const token = request.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1] ?? null
      if (!token) return Response.json({ detail: 'Authentication required' }, { status: 401 })
      const owner = await authenticate(token)
      if (!owner || owner.is_anonymous || !ownerIds.has(owner.id.toLowerCase())) {
        return Response.json({ detail: 'Canary access is restricted' }, { status: 403 })
      }
    }

    // Rewrite the path while carrying the original stream and cancellation signal.
    url.pathname = path
    const init: RequestInit & { duplex: 'half' } = {
      method: request.method,
      headers: request.headers,
      body: request.body,
      signal: request.signal,
      duplex: 'half',
    }
    const response = await serve(new Request(url, init))
    if (request.method === 'OPTIONS') return response

    const headers = new Headers(response.headers)
    headers.set('X-Nyay-V3-Canary', '1')
    headers.set('X-Nyay-V3-Budget-Mode', 'per-call-v2')
    headers.set('Cache-Control', 'no-store')
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
  }
}
