export interface BackendConfig {
  mode: 'legacy' | 'supabase'
  url?: string
  key?: string
  functionRegion?: string
  functionName?: 'nyay-api-v3-canary'
}

export function backendConfig(): BackendConfig {
  const mode = String(import.meta.env.VITE_BACKEND || 'legacy')
  if (mode !== 'legacy' && mode !== 'supabase') throw new Error('Unsupported VITE_BACKEND setting.')
  if (mode === 'legacy') {
    return { mode }
  }
  const url = String(import.meta.env.VITE_SUPABASE_URL || '').replace(/\/$/, '')
  const key = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '')
  let parsed: URL
  try { parsed = new URL(url) } catch { throw new Error('Set VITE_SUPABASE_URL before building the app.') }
  if (parsed.protocol !== 'https:' || parsed.pathname !== '/' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('VITE_SUPABASE_URL must be the HTTPS project origin.')
  }
  if (!key || key.startsWith('sb_secret_')) throw new Error('Use a Supabase publishable key, never a secret key, in the app.')
  // Legacy service-role JWTs must never be included in a client build either.
  if (key.split('.').length === 3) {
    try {
      const claims = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
      if (claims.role !== 'anon') throw new Error('private key')
    } catch { throw new Error('Use a publishable or legacy anon key in the app.') }
  }
  const functionRegion=String(import.meta.env.VITE_SUPABASE_FUNCTION_REGION||'').trim()
  if(functionRegion&&!['ap-northeast-1','ap-northeast-2','ap-south-1','ap-southeast-1','ap-southeast-2','ca-central-1','us-east-1','us-west-1','us-west-2','eu-central-1','eu-central-2','eu-west-1','eu-west-2','eu-west-3','sa-east-1'].includes(functionRegion))throw new Error('Unsupported function region.')
  const functionName = String(import.meta.env.VITE_SUPABASE_FUNCTION_NAME || '')
  const config: BackendConfig = { mode, url, key }
  if (functionRegion) config.functionRegion = functionRegion
  if (functionName) {
    if (functionName !== 'nyay-api-v3-canary') throw new Error('Unsupported Nyay canary function.')
    config.functionName = functionName
  }
  return config
}

// Only same-origin application requests are translated. Provider URLs and links
// opened from citations never receive application authentication credentials.
export function applicationPath(input: RequestInfo | URL): string | null {
  const value = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  try {
    const url = new URL(value, window.location.origin)
    return url.origin === window.location.origin && url.pathname.startsWith('/api/')
      ? url.pathname + url.search : null
  } catch { return null }
}
