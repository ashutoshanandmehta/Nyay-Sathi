// @vitest-environment node
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import foundation from '../../supabase/migrations/20261119091306_android_backend_foundation.sql?raw'
import actions from '../../supabase/migrations/20261119120000_package1_auth_durable_cases_and_runtime.sql?raw'
import { createNyayApiHandler, type DatabasePort } from '../../supabase/functions/nyay-api/handler'

const ALICE = '11111111-1111-4111-8111-111111111111'
const BOB = '22222222-2222-4222-8222-222222222222'

describe('guided progress Edge API and PostgreSQL', () => {
  let db: PGlite
  beforeAll(async () => {
    db = new PGlite()
    await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
        $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
      grant usage on schema public,auth to authenticated,anon,service_role;
      grant execute on function auth.uid() to authenticated,anon,service_role;
      insert into auth.users values ('${ALICE}'),('${BOB}');
      create schema supabase_migrations;
      create table supabase_migrations.schema_migrations(version text primary key,name text,statements text[]);`)
    await db.exec(foundation)
    await db.exec(actions)
  }, 45_000)
  afterAll(async () => { await db?.close() })

  async function ownerRead(owner: string, sql: string, values: unknown[]) {
    await db.exec('set role authenticated')
    try {
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner])
      return (await db.query<Record<string, unknown>>(sql, values)).rows
    } finally { await db.exec('reset role') }
  }
  // Only the four ports exercised by this endpoint are supplied; no model/provider is configured.
  const port: Pick<DatabasePort, 'authenticate' | 'getConversation' | 'listMessages' | 'addUserAction'> = {
    async authenticate(token) { return token === 'alice' ? { id: ALICE } : token === 'bob' ? { id: BOB } : null },
    async getConversation(owner, cid) { return (await ownerRead(owner, 'select * from public.nyay_conversations where id=$1', [cid]))[0] || null },
    async listMessages(owner, cid) { return ownerRead(owner, 'select * from public.nyay_messages where conversation_id=$1', [cid]) },
    async addUserAction(owner, caseId, conversationId, title, status, notes, id) {
      const result = await db.query<Record<string, unknown>>(`insert into public.nyay_user_actions
        (id,owner_id,case_id,conversation_id,title,status,notes) values ($1,$2,$3,$4,$5,$6,$7)
        on conflict(id) do update set status=excluded.status,updated_at=now()
          where nyay_user_actions.owner_id=excluded.owner_id and nyay_user_actions.case_id=excluded.case_id
        returning *`, [id, owner, caseId, conversationId, title, status, notes])
      return result.rows[0]
    },
  }
  const handler = () => createNyayApiHandler({ db: port as DatabasePort })
  async function fixture() {
    const cid = crypto.randomUUID(), caseId = crypto.randomUUID(), mid = crypto.randomUUID()
    await db.query('insert into public.nyay_cases(id,owner_id) values ($1,$2)', [caseId, ALICE])
    await db.query('insert into public.nyay_conversations(id,case_id,owner_id) values ($1,$2,$3)', [cid, caseId, ALICE])
    await db.query(`insert into public.nyay_messages(id,conversation_id,owner_id,request_id,role,content,metadata)
      values ($1,$2,$3,'fixture','assistant','Offline fixture',$4::jsonb)`, [mid, cid, ALICE, JSON.stringify({
        verification: { publication_safe: true }, resolution_blocks: [{ block_id: 'steps', block_type: 'immediate_actions',
          title: 'Preparation', grounding: 'practical_precaution', source_ids: [], content: '1. Save the receipt.\n2. Keep the reply, if available.' }],
      })])
    return { cid, mid, body: { message_id: mid, block_id: 'steps', item_index: 0, status: 'completed' } }
  }
  function request(cid: string, body: unknown, token: string | null = 'alice') {
    return handler()(new Request(`https://example.supabase.co/functions/v1/nyay-api/api/conversations/${cid}/guided-actions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body),
    }))
  }

  it('saves once across retries, supports undo and creates no filing receipt', async () => {
    const f = await fixture()
    const response = await request(f.cid, { ...f.body, title: 'A forged instruction' })
    expect(response.status).toBe(200)
    const first = await response.json()
    expect(first.title).toBe('Save the receipt.')
    expect((await (await request(f.cid, f.body)).json()).id).toBe(first.id)
    expect((await (await request(f.cid, { ...f.body, status: 'pending' })).json()).status).toBe('pending')
    expect((await db.query('select * from public.nyay_user_actions where conversation_id=$1', [f.cid])).rows).toHaveLength(1)
    expect((await db.query('select * from public.nyay_submission_steps where conversation_id=$1', [f.cid])).rows).toHaveLength(0)
  })
  it('enforces authentication, case ownership and RLS reads', async () => {
    const f = await fixture()
    expect((await request(f.cid, f.body, null)).status).toBe(401)
    expect((await request(f.cid, f.body, 'bob')).status).toBe(404)
    expect(await ownerRead(BOB, 'select * from public.nyay_messages where id=$1', [f.mid])).toHaveLength(0)
  })
  it('rejects unavailable steps, invalid statuses and removed publication approval', async () => {
    const f = await fixture()
    expect((await request(f.cid, { ...f.body, block_id: 'invented' })).status).toBe(409)
    expect((await request(f.cid, { ...f.body, item_index: true })).status).toBe(422)
    expect((await request(f.cid, { ...f.body, status: 'submitted' })).status).toBe(422)
    await db.query("update public.nyay_messages set metadata='{}'::jsonb where id=$1", [f.mid])
    expect((await request(f.cid, f.body)).status).toBe(409)
  })
})
