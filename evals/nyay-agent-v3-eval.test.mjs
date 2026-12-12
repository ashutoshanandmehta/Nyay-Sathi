import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'

const owner = '12345678-1234-1234-1234-123456789abc'
const origin = 'https://daojcrxjjkqoirqbvhjn.supabase.co'
const marker = '2026-12-12-standard-web-v3-per-call'
const runner = new URL('./nyay-agent-v3-eval.mjs', import.meta.url)

// Exercise the actual CLI with synthetic transport and usage receipts. Every
// fetch is intercepted here, including health checks and conversation cleanup.
async function evaluate({ receipt = {}, budget = '0.5', oldGateway = false, reserve, status = 'completed', pendingReads = 0 } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'nyay-v3-budget-'))
  try {
    const mock = join(directory, 'transport.mjs')
    const log = join(directory, 'requests.jsonl')
    const report = join(directory, 'report.json')
    await writeFile(mock, `
      import { appendFileSync } from 'node:fs'
      let pendingReads = Number(process.env.TEST_PENDING_READS)
      globalThis.fetch = async (url, init) => {
        appendFileSync(process.env.TEST_REQUESTS, JSON.stringify({url, method:init.method, headers:init.headers})+'\\n')
        const headers = {'X-Nyay-V3-Canary':'1',
          ...(process.env.TEST_OLD_GATEWAY !== 'true' && {'X-Nyay-V3-Budget-Mode':'per-call-v2'})}
        const json = value => Response.json(value, {headers})
        const id = '${owner}'
        if (url.endsWith('/health')) return json({status:'ok'})
        if (init.method === 'DELETE') return json({deleted:true})
        if (url.endsWith('/conversations')) return json({id})
        if (url.endsWith('/turns/stream')) {
          const request_id = JSON.parse(init.body).request_id
          const turn = {request_id, execution_id:id, status:process.env.TEST_TURN_STATUS}
          const assistant_message = {content:'Hello and thanks',metadata:{bento:{layout:'simple_reply',summary:'Hello and thanks'}}}
          const event = {...turn,seq:1,kind:'result',payload:{assistant_message}}
          return new Response(JSON.stringify({turn,events:[event]})+'\\n', {
            headers:{...headers,'Content-Type':'application/x-ndjson'}})
        }
        if (url.endsWith('/metrics')) {
          const receipt = JSON.parse(process.env.TEST_RECEIPT)
          // A call started after the answer still holds its reserve until it settles.
          if (pendingReads-- > 0) return json({...receipt,accounted_usd:0.35,calls:[...receipt.calls,{usage_confirmed:false,web_search_limit:0}]})
          return json(receipt)
        }
        throw Error('Unexpected synthetic request')
      }
    `)
    const claims = Buffer.from(JSON.stringify({role:'authenticated',sub:owner,
      iss:origin+'/auth/v1',exp:Math.floor(Date.now()/1000)+3600})).toString('base64url')
    const args = ['--import', mock, runner.pathname, '--stage-url', origin+'/functions/v1/nyay-api-v3-canary',
      '--confirm-production-canary', '--max-turns', '2', '--max-accounted-usd', budget,
      '--only', 'greeting', '--only', 'thanks', '--report', report, '--answer-evidence', report+'.jsonl']
    if (reserve !== undefined) args.push('--per-turn-reserve-usd', reserve)
    const result = spawnSync(process.execPath, args, {encoding:'utf8', env:{...process.env,
      NYAY_V3_EVAL_PUBLISHABLE_KEY:'sb_publishable_fixture',
      NYAY_V3_EVAL_USER_TOKEN:'fixture.'+claims+'.fixture', NYAY_V3_EVAL_SYNTHETIC_USER_ID:owner,
      TEST_REQUESTS:log, TEST_OLD_GATEWAY:String(oldGateway),
      TEST_TURN_STATUS:status,
      NYAY_V3_EVAL_SETTLE_POLL_MS:'1', TEST_PENDING_READS:String(pendingReads),
      TEST_RECEIPT:JSON.stringify({terminal:true,accounted_usd:0.1,reserved_usd:0.22144,
        pricing_version:marker,calls:[{usage_confirmed:true,web_search_limit:0}],embedding_calls:[],...receipt})}})
    assert.ifError(result.error)
    const requests = (await readFile(log, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean).map(JSON.parse)
    const data = await readFile(report, 'utf8').then(JSON.parse).catch(() => null)
    return {result, requests, data, starts:requests.filter(x => x.url.endsWith('/turns/stream'))}
  } finally {
    await rm(directory, {recursive:true,force:true})
  }
}

test('canary starts below the old turn reserve and forwards the declining total budget', async () => {
  const {data, starts} = await evaluate()
  assert.equal(data.stopReason, null)
  assert.equal(data.turnsStarted, 2)
  assert.equal(data.accountedUsd, 0.2)
  assert.deepEqual(starts.map(x => x.headers['X-Nyay-Eval-Remaining-Usd']), ['0.500000000','0.400000000'])
  assert.equal(data.limits.perTurnReserveUsd, null)
})

test('an old gateway stops the CLI before any writes', async () => {
  const {data, requests, result} = await evaluate({oldGateway:true})
  assert.equal(data, null)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].method, 'GET')
  assert.match(result.stderr, /Missing authenticated per-call/)
})

test('zero-call safety results can complete with zero reserved dollars', async () => {
  const {data} = await evaluate({receipt:{accounted_usd:0,reserved_usd:0,calls:[]},budget:'0.000000001'})
  assert.equal(data.stopReason, null)
  assert.equal(data.turnsStarted, 2)
  assert.equal(data.accountedUsd, 0)
})

test('waits for a call that settles after the answer before judging usage', async () => {
  const {data, starts} = await evaluate({pendingReads:2})
  assert.equal(data.stopReason, null)
  assert.equal(starts.length, 2)
  assert.equal(data.accountedUsd, 0.2)
})

test('missing usage, search receipts and unsettled runs stop the next turn', async () => {
  for (const receipt of [
    {calls:[{usage_confirmed:false,web_search_limit:0}]},
    {calls:[{usage_confirmed:true,web_search_limit:2,web_search_receipt_complete:false}]},
    {terminal:false},
    {embedding_calls:[{usage_confirmed:false,input_tokens:null}]},
    {embedding_calls:null},
  ]) {
    const {data, starts} = await evaluate({receipt})
    assert.equal(starts.length, 1)
    assert.match(data.stopReason, /unconfirmed/)
    assert.equal(data.accountedUsd, 0.1)
    assert.equal(data.accountingComplete, false)
  }
})

test('an exhausted total budget stops the next turn', async () => {
  const {data, starts} = await evaluate({budget:'0.1'})
  assert.equal(starts.length, 1)
  assert.match(data.stopReason, /before admission/)
})

test('wrong accounting mode and an exceeded call ceiling stop evaluation', async () => {
  for (const receipt of [{pricing_version:'old'}, {accounted_usd:0.6,reserved_usd:0.7}]) {
    const {data, starts} = await evaluate({receipt})
    assert.equal(starts.length, 1)
    assert.match(data.stopReason, /Missing per-call|exceeded/)
  }
})

test('an optional operator ceiling is sent to the server without a turn availability check', async () => {
  const {data, starts} = await evaluate({reserve:'0.2'})
  assert.equal(data.stopReason, null)
  assert.deepEqual(starts.map(x => x.headers['X-Nyay-Eval-Remaining-Usd']), ['0.200000000','0.200000000'])
})

test('a failed turn retains its metered spend before stopping evaluation', async () => {
  const {data, starts} = await evaluate({status:'failed'})
  assert.equal(starts.length, 1)
  assert.match(data.stopReason, /Turn ended with status failed/)
  assert.equal(data.accountedUsd, 0.1)
  assert.equal(data.accountingComplete, true)
})

test('an embedding-only failure keeps confirmed spend in the report', async () => {
  const {data, starts} = await evaluate({status:'failed',receipt:{calls:[],accounted_usd:0.000002,
    reserved_usd:0.00001,embedding_calls:[{usage_confirmed:true,input_tokens:100}]}})
  assert.equal(starts.length, 1)
  assert.match(data.stopReason, /Turn ended with status failed/)
  assert.equal(data.accountedUsd, 0.000002)
  assert.equal(data.accountingComplete, true)
})
