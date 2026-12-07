import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {apiFetch} from './byok'
vi.mock('./supabase-session',()=>({supabaseAccessToken:async()=> 'fixture-token'}))
const fetchMock=vi.fn(async()=>new Response('{}'))
beforeEach(()=>{
 vi.stubEnv('VITE_BACKEND','supabase');vi.stubEnv('VITE_SUPABASE_URL','https://fixture.supabase.co');vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY','sb_publishable_fixture');vi.stubEnv('VITE_SUPABASE_FUNCTION_REGION','ap-northeast-1')
 fetchMock.mockClear();vi.stubGlobal('fetch',fetchMock)
})
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()})
it('routes only application API calls to the configured region without changing the replay cursor',async()=>{
 await apiFetch('/api/conversations/c/turns/r/events?after_seq=42')
 const [request,options]=fetchMock.mock.calls[0] as unknown as [Request,RequestInit]
 const url=new URL(request.url)
 expect(url.hostname).toBe('fixture.supabase.co')
 expect(url.searchParams.get('after_seq')).toBe('42')
 expect(url.searchParams.get('forceFunctionRegion')).toBe('ap-northeast-1')
 expect(new Headers(options.headers).get('Authorization')).toBe('Bearer fixture-token')
 await apiFetch('https://official.example/source')
 expect((fetchMock.mock.calls[1] as unknown[])[0]).toBe('https://official.example/source')
})
it('retains automatic routing when no region is configured',async()=>{
 vi.stubEnv('VITE_SUPABASE_FUNCTION_REGION','')
 await apiFetch('/api/bootstrap')
 expect(new URL((fetchMock.mock.calls[0] as unknown as [Request])[0].url).searchParams.has('forceFunctionRegion')).toBe(false)
})
