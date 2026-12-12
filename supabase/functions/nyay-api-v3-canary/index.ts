import { readCanaryOwners } from '../nyay-api/canary-http.ts'
import { serveNyayApi } from '../nyay-api/index.ts'

serveNyayApi(readCanaryOwners(Deno.env.get('NYAY_V3_CANARY_OWNER_IDS') ?? ''))
