import { createDocumentHandler } from './document-jobs.ts'
import { createDocumentPorts } from './document-ports.ts'
import { explicitIncidentDate,explicitIncidentRegion } from './case-context.ts'
import { selectDocumentExcerpts } from './document-context.ts'
// Supabase Edge Function entrypoint for nyay-api (Deno 2 runtime).
// Deployed to project daojcrxjjkqoirqbvhjn (ap-northeast-1).
// Never modifies or connects to the Vercel demo or unrelated projects.

import { createClient } from 'jsr:@supabase/supabase-js@2.119.1'
import type { CaseMemoryModel, Language } from './contracts.ts'
import type { ReplyForm } from './adaptive-contract.ts'
import type { DynamicReplyForm } from './bento-contract.ts'
import { createAgentV3TurnHandler, type AgentV3ClaimResult, type ReplayWireEvent } from './agent-v3-turn.ts'
import { defaultCaseMemory, normalizeCaseMemory } from './contracts.ts'
import type { AdmitTurnResult, AuthenticatedUser, DatabasePort } from './handler.ts'
import { createNyayApiHandler } from './handler.ts'
import { OpenAiResponsesProvider } from './openai-provider.ts'
import { OpenAiBackgroundProvider } from './background-provider.ts'
import { createResumableHandler } from './resumable-http.ts'
import { prepareSafety } from './resumable-turn.ts'
import type { SubmittedIntake } from './reply-forms.ts'
import { DEFAULT_RUNTIME, runtimeConfig } from './runtime-config.ts'
import { createOpenAiQueryEmbedder, createRequiredSemanticRetriever, createVersionedQueryEmbedder } from './semantic-retrieval.ts'
import { LEGAL_CORPUS_COVERAGE_DECLARATION, type SupabaseHybridRpcRow } from './legal-retrieval.ts'
import { DEFAULT_VERIFIED_CONTACTS, type VerifiedContactRecord } from './safety.ts'
import { createCanaryHandler } from './canary-http.ts'

declare const Deno: {
  env: { get(key: string): string | undefined }
  serve(handler: (req: Request) => Promise<Response> | Response): void
}

const DEFAULT_CASE_TITLES = new Set(['', 'new case', 'new chat', 'untitled case', 'untitled chat'])
const LEADING_TITLE_FILLER_RE =
  /^(?:(?:hi|hello|hey|namaste|namaskar|sir|madam|dear|please|pls|plz|kindly|help(?:\s+me)?(?:\s+with)?|i\s+(?:need|want)\s+help(?:\s+with)?|can\s+you\s+(?:please\s+)?(?:tell\s+me|help\s+me(?:\s+with)?|explain)|what\s+should\s+i\s+do\s+(?:about|if)?|mujhe\s+(?:madad\s+chahiye|bataiye|batao|janna\s+hai)|kya\s+aap\s+bata\s+sakte\s+hain|नमस्ते|नमस्कार|कृपया(?:\s+बताएं|\s+बताइए|\s+मदद\s+करें)?|मुझे\s+(?:बताइए|बताएं|जानना\s+है|मदद\s+चाहिए))[\s,.:;!?-]+)+/iu

function deriveCaseTitleFromQuery(rawQuery: string, maxLength = 52): string {
  const normalized = (rawQuery || '').replace(/\s+/g, ' ').replace(/^["'“”‘’(\[]+|["'“”‘’)\]]+$/g, '').trim()
  if (!normalized) return 'Legal inquiry'
  const stripped = normalized.replace(LEADING_TITLE_FILLER_RE, '').replace(/^[,\-–—:;!?.]+\s*/, '').replace(/[?!.।]+$/u, '').trim()
  let candidate = stripped.length >= 4 ? stripped : normalized.replace(/[?!.।]+$/u, '').trim()
  if (!candidate) return 'Legal inquiry'
  if (/^[a-z]/.test(candidate)) candidate = candidate[0].toUpperCase() + candidate.slice(1)
  if (candidate.length <= maxLength) return candidate
  const slice = candidate.slice(0, maxLength - 1)
  const lastSpace = slice.lastIndexOf(' ')
  const cut = lastSpace >= Math.floor(maxLength * 0.55) ? slice.slice(0, lastSpace) : slice
  return `${cut.replace(/[,;:\-–—]+$/, '').trim()}…`
}

const checked = <T>(response: {data:T; error:unknown}):T => {
  if (response.error) throw new Error('Database operation failed')
  return response.data
}

function inferLocationFromQueryText(text: string): { city?: string; district?: string; state?: string; source: 'inferred_from_text' } | null {
  const q = (text || '').toLowerCase()
  const upCities: ReadonlyArray<[RegExp, string]> = [
    [/\b(?:iit\s+kanpur|kanpur)\b|कानपुर/u, 'Kanpur'],
    [/\blucknow\b|लखनऊ/u, 'Lucknow'],
    [/\b(?:varanasi|banaras|kashi)\b|वाराणसी|बनारस/u, 'Varanasi'],
    [/\b(?:prayagraj|allahabad)\b|प्रयागराज|इलाहाबाद/u, 'Prayagraj'],
    [/\bgorakhpur\b|गोरखपुर/u, 'Gorakhpur'],
    [/\bagra\b|आगरा/u, 'Agra'],
    [/\b(?:noida|greater\s+noida|ghaziabad|meerut|bareilly|aligarh|jhansi|ayodhya|mathura)\b/u, ''],
  ]
  for (const [rx, city] of upCities) {
    if (rx.test(q)) return { ...(city ? { city, district: city } : {}), state: 'Uttar Pradesh', source: 'inferred_from_text' }
  }
  if (/\b(?:uttar\s+pradesh|up\s+police|up\s+revenue|bhulekh|khatauni|jansunwai)\b|उत्तर\s+प्रदेश/u.test(q)) {
    return { state: 'Uttar Pradesh', source: 'inferred_from_text' }
  }
  const biharCities: ReadonlyArray<[RegExp, string]> = [
    [/\b(?:iit\s+patna|patna)\b|पटना/u, 'Patna'],
    [/\bgaya\b|गया/u, 'Gaya'],
    [/\bmuzaffarpur\b|मुजफ्फरपुर/u, 'Muzaffarpur'],
    [/\bbhagalpur\b|भागलपुर/u, 'Bhagalpur'],
    [/\bdarbhanga\b|दरभंगा/u, 'Darbhanga'],
  ]
  for (const [rx, city] of biharCities) {
    if (rx.test(q)) return { city, district: city, state: 'Bihar', source: 'inferred_from_text' }
  }
  if (/\b(?:bihar|jamabandi|parimarjan|lok\s+shikayat|rtps)\b|बिहार/u.test(q)) {
    return { state: 'Bihar', source: 'inferred_from_text' }
  }
  const otherCities: ReadonlyArray<[RegExp, string, string]> = [
    [/\b(?:new\s+delhi|delhi|iit\s+delhi)\b|दिल्ली/u, 'Delhi', 'Delhi'],
    [/\b(?:mumbai|pune|nagpur|thane|iit\s+bombay)\b|मुंबई|पुणे/u, 'Mumbai', 'Maharashtra'],
    [/\b(?:bengaluru|bangalore)\b|बेंगलुरु/u, 'Bengaluru', 'Karnataka'],
    [/\b(?:chennai|iit\s+madras)\b/u, 'Chennai', 'Tamil Nadu'],
    [/\b(?:kolkata|howrah)\b/u, 'Kolkata', 'West Bengal'],
    [/\b(?:hyderabad)\b/u, 'Hyderabad', 'Telangana'],
    [/\b(?:jaipur|jodhpur)\b/u, 'Jaipur', 'Rajasthan'],
    [/\b(?:ahmedabad|surat|vadodara)\b/u, 'Ahmedabad', 'Gujarat'],
  ]
  for (const [rx, city, state] of otherCities) {
    if (rx.test(q)) return { city, district: city, state, source: 'inferred_from_text' }
  }
  return null
}

function inferAuthorityCategoryFromText(text: string): string | null {
  const q = (text || '').toLowerCase()
  if (/\b(?:fir|police|arrest|thana|bail|assault|theft|robbery|bribe|harass)\b|पुलिस|थाना|एफआईआर|गिरफ्तार/u.test(q)) return 'police_emergency'
  if (/\b(?:upi|cyber|scam|otp|phishing|fraud|loan\s+app)\b|धोखाधड़ी|साइबर/u.test(q)) return 'cyber_fraud'
  if (/\b(?:domestic\s+violence|dowry|wife|husband|child|pocso|mahila)\b|घरेलू\s+हिंसा|दहेज/u.test(q)) return 'women_child'
  if (/\b(?:land|property|encroach|mutation|khatauni|jamabandi|kabza|partition|tehsil|sdm|rera)\b|जमीन|खतौनी|जमाबंदी|कब्जा|दाखिल/u.test(q)) return 'revenue_land'
  if (/\b(?:salary|wage|epf|gratuity|pf|employer|labour|contractor|posh)\b|वेतन|मजदूरी|ठेकेदार/u.test(q)) return 'labour'
  if (/\b(?:consumer|refund|defective|ecommerce|amazon|flipkart|ejagriti|coaching|hospital)\b|उपभोक्ता|रिफंड/u.test(q)) return 'consumer'
  if (/\b(?:ration|pension|mgnrega|ayushman|pm-kisan|aadhaar|certificate)\b|राशन|पेंशन|आधार/u.test(q)) return 'welfare_ration'
  if (/\b(?:bank|ombudsman|credit\s+card|debit\s+card|recovery\s+agent|insurance)\b|बैंक|लोकपाल/u.test(q)) return 'banking_finance'
  if (/\b(?:electricity|meter|discom|bijli)\b|बिजली/u.test(q)) return 'electricity_utility'
  if (/\b(?:legal\s+aid|free\s+lawyer|nalsa|dlsa|lok\s+adalat)\b|मुफ्त\s+वकील/u.test(q)) return 'legal_aid'
  return null
}

function createSupabaseDatabaseAdapter(supabaseUrl: string, serviceRoleKey: string, anonKey: string): DatabasePort {
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {fetch: (input, init) => fetch(input, {...init, signal: AbortSignal.timeout(9_000)})},
  })

  const userClient = (jwt: string) =>
    createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })

  return {
    async authenticate(token: string | null): Promise<AuthenticatedUser | null> {
      if (!token) return null
      const { data, error } = await admin.auth.getUser(token)
      if (error || !data?.user) return null
      return {
        id: data.user.id,
        is_anonymous: Boolean(data.user.is_anonymous),
        email: data.user.email,
      }
    },

    async createConversation(ownerId: string, language: Language, caseId?: string | null, draftId?: string) {
      const { data, error } = await admin.rpc('nyay_create_conversation_once', {
        p_owner: ownerId,
        p_chat: draftId ?? crypto.randomUUID(),
        p_language: language,
        p_case: caseId ?? null,
      })
      if (error?.code === 'P0002') return null
      if (error || !data) throw new Error('Could not create conversation')
      return data
    },

    async listCases(ownerId: string) {
      const { data } = await admin
        .from('nyay_cases')
        .select('*')
        .eq('owner_id', ownerId)
        .order('updated_at', { ascending: false })
      return data || []
    },

    async getCase(ownerId: string, caseId: string) {
      const { data } = await admin
        .from('nyay_cases')
        .select('*')
        .eq('id', caseId)
        .eq('owner_id', ownerId)
        .maybeSingle()
      return data || null
    },

    async listConversations(ownerId: string, caseId?: string | null) {
      let q = admin.from('nyay_conversations').select('*').eq('owner_id', ownerId)
      if (caseId) q = q.eq('case_id', caseId)
      const data = checked(await q.order('updated_at', { ascending: false }))
      const rows = (data || []) as Array<Record<string, unknown>>
      if (rows.length === 0) return rows
      const convIds = rows.map(r => String(r.id))
      const { data: msgRows } = await admin
        .from('nyay_messages')
        .select('conversation_id,role,content,created_at')
        .eq('owner_id', ownerId)
        .in('conversation_id', convIds)
        .order('created_at', { ascending: false })
        .limit(Math.min(convIds.length * 6, 200))
      const latestByConv = new Map<string, string>()
      const firstUserByConv = new Map<string, string>()
      for (const m of (msgRows || []) as Array<{ conversation_id: string; role: string; content: string }>) {
        const cid = String(m.conversation_id)
        const snippet = String(m.content || '').replace(/\s+/g, ' ').trim().slice(0, 90)
        if (snippet && !latestByConv.has(cid)) {
          latestByConv.set(cid, snippet)
        }
        if (m.role === 'user' && snippet) {
          firstUserByConv.set(cid, String(m.content || ''))
        }
      }
      return rows.map(r => {
        const cid = String(r.id)
        const currentTitle = String(r.title || '')
        const firstUserMsg = firstUserByConv.get(cid)
        let title = currentTitle
        if (DEFAULT_CASE_TITLES.has(currentTitle.trim().toLowerCase()) && firstUserMsg) {
          title = deriveCaseTitleFromQuery(firstUserMsg)
          void admin
            .from('nyay_conversations')
            .update({ title })
            .eq('id', cid)
            .eq('owner_id', ownerId)
        }
        return {
          ...r,
          title,
          last_message: latestByConv.get(cid) || null,
        }
      })
    },

    async getConversation(ownerId: string, conversationId: string) {
      return checked(await admin
        .from('nyay_conversations')
        .select('*')
        .eq('id', conversationId)
        .eq('owner_id', ownerId)
        .maybeSingle())
    },

    async renameConversation(ownerId: string, conversationId: string, title: string) {
      const { data } = await admin
        .from('nyay_conversations')
        .update({ title, updated_at: new Date().toISOString() })
        .eq('id', conversationId)
        .eq('owner_id', ownerId)
        .select('id')
      return Boolean(data && data.length > 0)
    },

    async deleteConversation(ownerId: string, conversationId: string) {
      const rows = checked(await admin
        .from('nyay_conversations')
        .delete()
        .eq('id', conversationId)
        .eq('owner_id', ownerId)
        .select('id'))
      return Boolean(rows?.length)
    },

    async loadCaseMemory(ownerId: string, caseId: string) {
      const { data } = await admin
        .from('nyay_case_memory')
        .select('*')
        .eq('case_id', caseId)
        .eq('owner_id', ownerId)
        .maybeSingle()
      const version = Number(data?.version || 0)
      return {
        version,
        memory: normalizeCaseMemory(data?.memory, version),
        summary: String(data?.summary || ''),
        staged_patches: Array.isArray(data?.staged_patches) ? data.staged_patches : [],
        case_proposals: Array.isArray(data?.case_proposals) ? data.case_proposals : [],
        quality_review_consent: Boolean(data?.quality_review_consent),
      }
    },

    async setQualityReviewConsent(ownerId: string, caseId: string, optedIn: boolean) {
      const { data: existing } = await admin
        .from('nyay_case_memory')
        .select('case_id')
        .eq('case_id', caseId)
        .eq('owner_id', ownerId)
        .maybeSingle()
      if (existing) {
        await admin
          .from('nyay_case_memory')
          .update({ quality_review_consent: optedIn, updated_at: new Date().toISOString() })
          .eq('case_id', caseId)
          .eq('owner_id', ownerId)
      } else {
        await admin
          .from('nyay_case_memory')
          .insert({ case_id: caseId, owner_id: ownerId, quality_review_consent: optedIn })
      }
      return true
    },

    async listMessages(ownerId: string, conversationId: string) {
      const { data } = await admin
        .from('nyay_messages')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true })
      return data || []
    },

    async listSafetyEvents(ownerId: string, conversationId: string) {
      const { data: execs } = await admin
        .from('nyay_turn_executions')
        .select('id')
        .eq('owner_id', ownerId)
        .eq('conversation_id', conversationId)
      const execIds = (execs || []).map(e => e.id)
      if (!execIds.length) return []
      const { data: events } = await admin
        .from('nyay_turn_events')
        .select('payload')
        .eq('owner_id', ownerId)
        .eq('kind', 'safety')
        .in('execution_id', execIds)
        .order('id', { ascending: true })
      return (events || []).map(e => e.payload as Record<string, unknown>)
    },

    async listTurnEvents(ownerId: string, conversationId: string, requestId: string, afterSeq = 0) {
      const { data: exec } = await admin
        .from('nyay_turn_executions')
        .select('id')
        .eq('owner_id', ownerId)
        .eq('conversation_id', conversationId)
        .eq('request_id', requestId)
        .maybeSingle()
      if (!exec) return []
      const { data } = await admin
        .from('nyay_turn_events')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('execution_id', exec.id)
        .gt('seq', afterSeq)
        .order('seq', { ascending: true })
      return data || []
    },

    async listAttachments(ownerId: string, caseId: string) {
      const { data } = await admin
        .from('nyay_case_documents')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('case_id', caseId)
        .order('created_at', { ascending: true })
      return data || []
    },

    async addAttachment(ownerId, record) {
      const { data, error } = await admin
        .from('nyay_case_documents')
        .insert({ ...record, owner_id: ownerId })
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to save attachment')
      return data
    },

    async updateAttachmentText(ownerId, caseId, attachmentId, extractedText) {
      const { data } = await admin
        .from('nyay_case_documents')
        .update({
          extracted_text: extractedText,
          extraction_status: 'user_corrected',
          updated_at: new Date().toISOString(),
        })
        .eq('id', attachmentId)
        .eq('case_id', caseId)
        .eq('owner_id', ownerId)
        .select('id')
      return Boolean(data && data.length > 0)
    },

    async setAttachmentConsent(ownerId, caseId, attachmentId, consentStatus) {
      const { data } = await admin
        .from('nyay_case_documents')
        .update({ consent_status: consentStatus, updated_at: new Date().toISOString() })
        .eq('id', attachmentId)
        .eq('case_id', caseId)
        .eq('owner_id', ownerId)
        .select('id')
      return Boolean(data && data.length > 0)
    },

    async listDrafts(ownerId: string, caseId: string) {
      const { data } = await admin
        .from('nyay_drafts')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('case_id', caseId)
        .order('created_at', { ascending: true })
      return data || []
    },

    async createDraft(ownerId, caseId, title, content, caseVersion) {
      const { data, error } = await admin
        .from('nyay_drafts')
        .insert({
          case_id: caseId,
          owner_id: ownerId,
          title,
          content,
          version: 1,
          case_version: caseVersion,
          status: 'preliminary',
        })
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to create draft')
      return data
    },

    async updateDraft(ownerId, caseId, draftId, title, content, caseVersion, expectedVersion) {
      const { data: existing } = await admin
        .from('nyay_drafts')
        .select('*')
        .eq('id', draftId)
        .eq('case_id', caseId)
        .eq('owner_id', ownerId)
        .maybeSingle()
      if (!existing) throw new Error('Draft not found')
      if (expectedVersion !== undefined && expectedVersion !== null && Number(existing.version) !== expectedVersion) {
        throw new Error('Draft version conflict')
      }
      const { data, error } = await admin
        .from('nyay_drafts')
        .update({
          title,
          content,
          version: Number(existing.version) + 1,
          case_version: caseVersion,
          status: 'preliminary',
          updated_at: new Date().toISOString(),
        })
        .eq('id', draftId)
        .eq('owner_id', ownerId)
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to update draft')
      return data
    },

    async listUserActions(ownerId: string, caseId: string) {
      const { data } = await admin
        .from('nyay_user_actions')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('case_id', caseId)
        .order('created_at', { ascending: true })
      return data || []
    },

    async addUserAction(ownerId, caseId, conversationId, title, status, notes) {
      const { data, error } = await admin
        .from('nyay_user_actions')
        .insert({
          case_id: caseId,
          conversation_id: conversationId,
          owner_id: ownerId,
          title,
          status,
          notes,
        })
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to create user action')
      return data
    },

    async updateUserAction(ownerId, caseId, actionId, status, notes) {
      const patch: Record<string, unknown> = { status, updated_at: new Date().toISOString() }
      if (notes !== undefined && notes !== null) patch.notes = notes
      const { data } = await admin
        .from('nyay_user_actions')
        .update(patch)
        .eq('id', actionId)
        .eq('case_id', caseId)
        .eq('owner_id', ownerId)
        .select('*')
        .maybeSingle()
      return data || null
    },

    async listSubmissionSteps(ownerId: string, caseId: string) {
      const { data } = await admin
        .from('nyay_submission_steps')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('case_id', caseId)
        .order('created_at', { ascending: true })
      return data || []
    },

    async addSubmissionStep(ownerId, caseId, conversationId, targetChannel, step, draftId, receiptReference, notes) {
      const { data, error } = await admin
        .from('nyay_submission_steps')
        .insert({
          case_id: caseId,
          conversation_id: conversationId,
          owner_id: ownerId,
          target_channel: targetChannel,
          step,
          draft_id: draftId || null,
          receipt_reference: receiptReference || '',
          notes: notes || '',
        })
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to record submission step')
      return data
    },

    async getSealedUserKey(ownerId: string) {
      const { data } = await admin
        .from('nyay_user_keys')
        .select('sealed_key, key_hint')
        .eq('owner_id', ownerId)
        .maybeSingle()
      return data || null
    },

    async saveSealedUserKey(ownerId: string, sealedKey: string, hint: string) {
      const { error } = await admin.from('nyay_user_keys').upsert(
        {
          owner_id: ownerId,
          sealed_key: sealedKey,
          key_hint: hint,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'owner_id' }
      )
      if (error) throw new Error(error.message)
    },

    async deleteSealedUserKey(ownerId: string) {
      await admin.from('nyay_user_keys').delete().eq('owner_id', ownerId)
    },

    async listVerifiedContacts(): Promise<VerifiedContactRecord[]> {
      const { data } = await admin
        .from('nyay_verified_contacts')
        .select('*')
        .eq('retired', false)
        .order('id', { ascending: true })
      return (data || []) as VerifiedContactRecord[]
    },

    async listEditorialItems(status?: string | null) {
      let q = admin.from('nyay_editorial_propositions').select('*')
      if (status) q = q.eq('status', status)
      const { data } = await q.order('updated_at', { ascending: false })
      return data || []
    },

    async submitEditorialProposal(ownerId: string, proposal: Record<string, unknown>) {
      const itemId = `ed-${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`
      const { data, error } = await admin
        .from('nyay_editorial_propositions')
        .insert({
          item_id: itemId,
          proposition_id: String(proposal.proposition_id),
          submitted_by: ownerId,
          status: 'pending_editorial_review',
          proposal,
        })
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to submit editorial proposal')
      return data
    },

    async decideEditorialProposal(ownerId, itemId, decision, notes) {
      const { data: reviewer } = await admin
        .from('nyay_editorial_reviewers')
        .select('*')
        .eq('user_id', ownerId)
        .eq('active', true)
        .maybeSingle()
      if (!reviewer) {
        throw new Error('Editorial reviewer role required')
      }
      const { data, error } = await admin
        .from('nyay_editorial_propositions')
        .update({
          status: decision,
          decided_by: ownerId,
          decision: {
            reviewer_id: ownerId,
            reviewer_name: reviewer.reviewer_name,
            bar_enrollment_ref: reviewer.bar_enrollment_ref,
            decision,
            notes,
            decided_at: new Date().toISOString(),
          },
          updated_at: new Date().toISOString(),
        })
        .eq('item_id', itemId)
        .select('*')
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!data) throw new Error('Editorial item not found')
      return data
    },

    async restoreTransferredCase(ownerId: string, snapshot: Record<string, unknown>) {
      const convSnap = (snapshot.conversation || {}) as Record<string, unknown>
      const lang: Language =
        convSnap.language && ['en', 'hi', 'hinglish'].includes(String(convSnap.language))
          ? (String(convSnap.language) as Language)
          : 'en'
      const created = await this.createConversation(ownerId, lang, null)
      if (!created) throw new Error('Could not restore chat')
      const caseId = String(created.case_id)
      const memSnap = (snapshot.case_memory || {}) as CaseMemoryModel
      await admin.from('nyay_case_memory').upsert(
        {
          case_id: caseId,
          owner_id: ownerId,
          version: Number(memSnap.version || 0),
          memory: memSnap,
          summary: String(snapshot.summary || ''),
        },
        { onConflict: 'case_id' }
      )
      for (const d of (snapshot.drafts as Array<Record<string, unknown>> | undefined) || []) {
        await this.createDraft(ownerId, caseId, String(d.title || 'Draft'), String(d.content || ''), Number(memSnap.version || 0))
      }
      return created
    },

    async admitTurn(params): Promise<AdmitTurnResult> {
      const { data, error } = await admin.rpc('nyay_admit_turn', {
        p_owner_id: params.ownerId,
        p_conversation_id: params.conversationId,
        p_request_id: params.requestId,
        p_payload_hash: params.payloadHash,
        p_user_content: params.userContent,
        p_lease_seconds: params.leaseSeconds ?? 90,
        ...(params.nowIso ? { p_now: params.nowIso } : {}),
      })
      if (error) throw new Error(error.message)
      return data as AdmitTurnResult
    },

    async appendTurnEvent(params) {
      const { data, error } = await admin.rpc('nyay_append_turn_event', {
        p_execution_id: params.executionId,
        p_owner_id: params.ownerId,
        p_lease_token: params.leaseToken,
        p_kind: params.kind,
        p_payload: params.payload,
        p_block_id: params.blockId ?? null,
        p_block_revision: params.blockRevision ?? 1,
        p_publication_status: params.publicationStatus ?? 'published',
      })
      if (error) throw new Error(error.message)
      return data as Record<string, unknown>
    },

    async commitTurn(params) {
      const { data, error } = await admin.rpc('nyay_commit_turn', {
        p_execution_id: params.executionId,
        p_owner_id: params.ownerId,
        p_lease_token: params.leaseToken,
        p_expected_case_version: params.expectedCaseVersion,
        p_new_case_version: params.newCaseVersion,
        p_memory: params.memory,
        p_summary: params.summary,
        p_staged_patches: params.stagedPatches,
        p_case_proposals: params.caseProposals,
        p_assistant_content: params.assistantContent,
        p_assistant_metadata: params.assistantMetadata,
        p_drafts: params.drafts,
        p_result: params.result,
      })
      if (error) throw new Error(error.message)
      return data as Record<string, unknown>
    },

    async updateCaseLifecycle(ownerId, caseId, patch) {
      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
      if (patch.domain) updates.domain = patch.domain
      if (patch.incident_date !== undefined) updates.incident_date = patch.incident_date
      if (patch.jurisdiction) updates.jurisdiction = patch.jurisdiction
      if (patch.lifecycle_state) updates.lifecycle_state = patch.lifecycle_state
      const { data } = await admin
        .from('nyay_cases')
        .update(updates)
        .eq('id', caseId)
        .eq('owner_id', ownerId)
        .select('*')
        .maybeSingle()
      return data || null
    },

    async listProviderConnections(ownerId: string) {
      const { data } = await admin
        .from('nyay_provider_connections')
        .select('*')
        .eq('owner_id', ownerId)
        .order('provider', { ascending: true })
      return data || []
    },

    async upsertProviderConnection(params) {
      const nowIso = new Date().toISOString()
      const { data, error } = await admin
        .from('nyay_provider_connections')
        .upsert(
          {
            owner_id: params.ownerId,
            provider: params.provider,
            provider_account_email: params.providerAccountEmail,
            provider_user_id: params.providerUserId,
            granted_scopes: params.grantedScopes,
            status: 'connected',
            reply_monitoring_opted_in: Boolean(params.replyMonitoringOptedIn),
            last_verified_at: nowIso,
            revoked_at: null,
            updated_at: nowIso,
          },
          { onConflict: 'owner_id,provider' }
        )
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to save provider connection')
      await admin.from('nyay_provider_secrets').upsert(
        {
          connection_id: data.id,
          owner_id: params.ownerId,
          sealed_access_token: params.sealedAccessToken,
          sealed_refresh_token: params.sealedRefreshToken || null,
          token_expires_at: params.tokenExpiresAt || null,
          updated_at: nowIso,
        },
        { onConflict: 'connection_id' }
      )
      return data
    },

    async revokeProviderConnection(ownerId, provider) {
      const nowIso = new Date().toISOString()
      const { data: conn } = await admin
        .from('nyay_provider_connections')
        .update({ status: 'revoked', revoked_at: nowIso, updated_at: nowIso })
        .eq('owner_id', ownerId)
        .eq('provider', provider)
        .select('id')
        .maybeSingle()
      if (!conn) return false
      await admin.from('nyay_provider_secrets').delete().eq('connection_id', conn.id).eq('owner_id', ownerId)
      if (provider === 'google_drive') {
        await admin
          .from('nyay_drive_case_folders')
          .update({ sync_status: 'revoked', updated_at: nowIso })
          .eq('owner_id', ownerId)
        await admin
          .from('nyay_drive_manifests')
          .update({
            sync_status: 'revoked',
            status_explanation: 'Google Drive access was revoked by user.',
            updated_at: nowIso,
          })
          .eq('owner_id', ownerId)
      }
      return true
    },

    async setGmailReplyMonitoring(ownerId, optedIn) {
      const { data } = await admin
        .from('nyay_provider_connections')
        .update({ reply_monitoring_opted_in: optedIn, updated_at: new Date().toISOString() })
        .eq('owner_id', ownerId)
        .eq('provider', 'google_gmail')
        .select('*')
        .maybeSingle()
      return data || null
    },

    async getDriveCaseFolder(ownerId, caseId) {
      const { data } = await admin
        .from('nyay_drive_case_folders')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('case_id', caseId)
        .maybeSingle()
      return (data as never) || null
    },

    async upsertDriveCaseFolder(params) {
      const nowIso = new Date().toISOString()
      const { data, error } = await admin
        .from('nyay_drive_case_folders')
        .upsert(
          {
            case_id: params.caseId,
            owner_id: params.ownerId,
            connection_id: params.connectionId,
            provider_account_email: params.providerAccountEmail,
            drive_folder_id: params.driveFolderId,
            opaque_folder_name: params.opaqueFolderName,
            sync_status: 'synced',
            updated_at: nowIso,
          },
          { onConflict: 'case_id,owner_id' }
        )
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to upsert Drive case folder')
      return data as never
    },

    async listDriveManifests(ownerId, caseId) {
      const { data } = await admin
        .from('nyay_drive_manifests')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('case_id', caseId)
        .order('created_at', { ascending: true })
      return (data || []) as never
    },

    async upsertDriveManifestItem(params) {
      const { data: existing } = await admin
        .from('nyay_drive_manifests')
        .select('*')
        .eq('owner_id', params.ownerId)
        .eq('case_id', params.caseId)
        .eq('sha256', params.sha256)
        .maybeSingle()
      if (existing) {
        return { item: existing as never, duplicate_reused: true }
      }
      const { data, error } = await admin
        .from('nyay_drive_manifests')
        .insert({
          case_id: params.caseId,
          owner_id: params.ownerId,
          folder_id: params.folderId,
          document_id: params.documentId || null,
          provider_account_email: params.providerAccountEmail,
          drive_file_id: params.driveFileId,
          filename: params.filename,
          mime_type: params.mimeType,
          byte_length: params.byteLength,
          sha256: params.sha256,
          evidence_type: params.evidenceType,
          provenance: params.provenance,
          sync_status: params.syncStatus,
          original_preserved: params.originalPreserved,
          web_view_link: params.webViewLink || null,
          status_explanation: params.statusExplanation,
        })
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to save Drive manifest item')
      return { item: data as never, duplicate_reused: false }
    },

    async updateDriveManifestSyncStatus(params) {
      const { data } = await admin
        .from('nyay_drive_manifests')
        .update({
          sync_status: params.syncStatus,
          status_explanation: params.statusExplanation,
          last_reconciled_at: params.lastReconciledAt,
          updated_at: params.lastReconciledAt,
        })
        .eq('id', params.itemId)
        .eq('case_id', params.caseId)
        .eq('owner_id', params.ownerId)
        .select('id')
      return Boolean(data && data.length > 0)
    },

    async cleanupTemporaryDocumentText(ownerId, caseId) {
      const { data } = await admin
        .from('nyay_case_documents')
        .update({ extracted_text: '', updated_at: new Date().toISOString() })
        .eq('owner_id', ownerId)
        .eq('case_id', caseId)
        .eq('storage_mode', 'disclosed_temporary_processing')
        .select('id')
      return data ? data.length : 0
    },

    async listGmailEvidenceMessages(ownerId, caseId) {
      const { data } = await admin
        .from('nyay_gmail_evidence_messages')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('case_id', caseId)
        .order('created_at', { ascending: true })
      return (data || []) as never
    },

    async importGmailEvidenceMessage(params) {
      const { data, error } = await admin
        .from('nyay_gmail_evidence_messages')
        .upsert(
          {
            case_id: params.caseId,
            owner_id: params.ownerId,
            gmail_message_id: params.gmailMessageId,
            gmail_thread_id: params.gmailThreadId,
            provider_account_email: params.providerAccountEmail,
            sender: params.sender,
            recipient: params.recipient,
            subject: params.subject,
            snippet: params.snippet,
            body_text: params.bodyText,
            received_at: params.receivedAt || null,
            untrusted_instruction_flags: params.untrustedInstructionFlags,
          },
          { onConflict: 'case_id,owner_id,gmail_message_id' }
        )
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to import Gmail message')
      return data as never
    },

    async listGmailApprovals(ownerId, caseId) {
      const { data } = await admin
        .from('nyay_gmail_approvals')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('case_id', caseId)
        .order('created_at', { ascending: false })
      return (data || []) as never
    },

    async getGmailApproval(ownerId, caseId, approvalId) {
      const { data } = await admin
        .from('nyay_gmail_approvals')
        .select('*')
        .eq('id', approvalId)
        .eq('case_id', caseId)
        .eq('owner_id', ownerId)
        .maybeSingle()
      return (data as never) || null
    },

    async createGmailApproval(params) {
      const { data, error } = await admin
        .from('nyay_gmail_approvals')
        .insert({
          case_id: params.caseId,
          conversation_id: params.conversationId,
          owner_id: params.ownerId,
          provider_account_email: params.providerAccountEmail,
          sender_email: params.senderEmail,
          to_recipients: params.toRecipients,
          cc_recipients: params.ccRecipients,
          bcc_recipients: params.bccRecipients,
          subject: params.subject,
          body: params.body,
          selected_attachment_ids: params.selectedAttachmentIds,
          reply_thread_id: params.replyThreadId || null,
          payload_hash: params.payloadHash,
          status: 'approved',
          expires_at: params.expiresAt,
        })
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to create Gmail approval')
      return data as never
    },

    async updateGmailApprovalStatus(ownerId, caseId, approvalId, status) {
      const { data } = await admin
        .from('nyay_gmail_approvals')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', approvalId)
        .eq('case_id', caseId)
        .eq('owner_id', ownerId)
        .select('id')
      return Boolean(data && data.length > 0)
    },

    async listGmailDispatches(ownerId, caseId) {
      const { data } = await admin
        .from('nyay_gmail_dispatches')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('case_id', caseId)
        .order('created_at', { ascending: false })
      return (data || []) as never
    },

    async getGmailDispatchByApproval(ownerId, caseId, approvalId) {
      const { data } = await admin
        .from('nyay_gmail_dispatches')
        .select('*')
        .eq('approval_id', approvalId)
        .eq('case_id', caseId)
        .eq('owner_id', ownerId)
        .maybeSingle()
      return (data as never) || null
    },

    async upsertGmailDispatch(params) {
      const nowIso = new Date().toISOString()
      const { data, error } = await admin
        .from('nyay_gmail_dispatches')
        .upsert(
          {
            approval_id: params.approvalId,
            case_id: params.caseId,
            owner_id: params.ownerId,
            payload_hash: params.payloadHash,
            provider_account_email: params.providerAccountEmail,
            dispatch_status: params.dispatchStatus,
            gmail_message_id: params.gmailMessageId || null,
            gmail_thread_id: params.gmailThreadId || null,
            event_classification: 'provider_email_sent_not_official_registration',
            reconciliation_notes: params.reconciliationNotes || '',
            updated_at: nowIso,
          },
          { onConflict: 'approval_id' }
        )
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to upsert Gmail dispatch')
      return data as never
    },

    async listLegalProvisions(domain) {
      let q = admin.from('nyay_legal_provisions').select('*')
      if (domain) q = q.eq('domain', domain)
      const { data } = await q.order('provision_id', { ascending: true })
      return data || []
    },

    async invalidateLegalProvisionCache(provisionId, reviewState = 'amended_cache_invalidated') {
      const { data: existing } = await admin
        .from('nyay_legal_provisions')
        .select('cache_epoch')
        .eq('provision_id', provisionId)
        .maybeSingle()
      if (!existing) return null
      const { data } = await admin
        .from('nyay_legal_provisions')
        .update({
          review_state: reviewState,
          cache_epoch: Number(existing.cache_epoch || 1) + 1,
          last_checked_at: new Date().toISOString(),
        })
        .eq('provision_id', provisionId)
        .select('*')
        .maybeSingle()
      return data || null
    },

    async getUsageBudget(ownerId) {
      const todayDate = new Date().toISOString().slice(0, 10)
      const { data } = await admin
        .from('nyay_usage_budgets')
        .select('*')
        .eq('owner_id', ownerId)
        .eq('window_date', todayDate)
        .maybeSingle()
      return data || null
    },

    async recordUsageBudget(params) {
      const todayDate = new Date().toISOString().slice(0, 10)
      const existing = await this.getUsageBudget?.(params.ownerId)
      const nextRequests = Number(existing?.requests_count || 0) + params.requestsDelta
      const nextProviderCalls = Number(existing?.provider_calls_count || 0) + params.providerCallsDelta
      const nextTokens = Number(existing?.total_tokens_used || 0) + params.tokensDelta
      const nextSpend = Number((Number(existing?.estimated_spend_usd || 0) + params.spendUsdDelta).toFixed(4))
      const { data, error } = await admin
        .from('nyay_usage_budgets')
        .upsert(
          {
            owner_id: params.ownerId,
            window_date: todayDate,
            requests_count: nextRequests,
            provider_calls_count: nextProviderCalls,
            total_tokens_used: nextTokens,
            estimated_spend_usd: nextSpend,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'owner_id,window_date' }
        )
        .select('*')
        .single()
      if (error || !data) throw new Error(error?.message || 'Failed to record usage budget')
      return data
    },
  }
}

export function serveNyayApi(canaryOwners?: ReadonlySet<string>) {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || ''
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || ''
  const serverOpenAiKey = Deno.env.get('OPENAI_API_KEY') || Deno.env.get('OPENAI_KEY') || null
  const byokMasterSecret = Deno.env.get('NYAY_BYOK_MASTER_SECRET') || serviceRoleKey || 'nyay-edge-byok-secret'

  const db = createSupabaseDatabaseAdapter(supabaseUrl, serviceRoleKey, anonKey)
  const provider = new OpenAiResponsesProvider({
    chatModel: Deno.env.get('OPENAI_CHAT_MODEL') || 'gpt-4o',
    reviewModel: Deno.env.get('OPENAI_REVIEW_MODEL') || 'gpt-4o',
  })

  const handler = createNyayApiHandler({
    db,
    provider,
    config: {
      serverOpenAiKey,
      byokMasterSecret,
      region: Deno.env.get('SB_REGION') || 'ap-northeast-1',
      allowedOrigins: ['https://nyay-sathi-sage.vercel.app', 'https://localhost', 'http://localhost:5173'],
    },
  })

  const agentV3Enabled = Boolean(canaryOwners) || Deno.env.get('NYAY_AGENT_V3') === 'true'
  const enabled = Deno.env.get('NYAY_RESUMABLE_ENABLED') === 'true' || (agentV3Enabled && Deno.env.get('NYAY_RESUMABLE_ENABLED') !== 'false')
  const runtime=runtimeConfig({
    model:Deno.env.get('NYAY_AGENT_MODEL') || DEFAULT_RUNTIME.model,
    reasoning:Deno.env.get('NYAY_AGENT_REASONING') || DEFAULT_RUNTIME.reasoning,
    maxOutputTokens:Number(Deno.env.get('NYAY_AGENT_MAX_OUTPUT_TOKENS') || DEFAULT_RUNTIME.maxOutputTokens),
  })
  const resumeKey = enabled ? (Deno.env.get('NYAY_RESUMABLE_OPENAI_KEY') || serverOpenAiKey || '') : ''
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: {persistSession:false, autoRefreshToken:false},
    global: {fetch: (input, init) => fetch(input, {
      ...init, signal: init?.signal ? AbortSignal.any([init.signal,AbortSignal.timeout(4_000)]) : AbortSignal.timeout(4_000),
    })},
  })
  const embeddingUrl = Deno.env.get('NYAY_LEGAL_EMBEDDING_URL') || ''
  const embeddingKey = Deno.env.get('NYAY_LEGAL_EMBEDDING_KEY') || ''
  const openAiEmbeddingKey = Deno.env.get('OPENAI_EMBEDDING_API_KEY') || serverOpenAiKey || ''
  let embedder: ReturnType<typeof createVersionedQueryEmbedder> | null = null
  if (openAiEmbeddingKey && LEGAL_CORPUS_COVERAGE_DECLARATION.embeddingModel.startsWith('text-embedding-')) {
    try {
      embedder = createOpenAiQueryEmbedder(openAiEmbeddingKey, canaryOwners ? {
        async begin(budget, maxTokens) {
          return checked(await admin.rpc('nyay_v3_begin_embedding_call', {
            p_owner:budget.ownerId, p_execution:budget.executionId, p_token:budget.leaseToken, p_max_tokens:maxTokens,
          })) as string | null
        },
        async record(budget, intent, inputTokens) {
          checked(await admin.rpc('nyay_v3_record_embedding_usage', {
            p_owner:budget.ownerId, p_execution:budget.executionId, p_intent:intent, p_input_tokens:inputTokens,
          }))
        },
      } : undefined)
    } catch {
      console.warn(JSON.stringify({type:'nyay.legal.openai_embedding_config_invalid'}))
    }
  } else if (!canaryOwners && embeddingUrl && embeddingKey) {
    try {
      embedder = createVersionedQueryEmbedder(embeddingUrl,embeddingKey)
    } catch {
      console.warn(JSON.stringify({type:'nyay.legal.embedding_config_invalid'}))
    }
  }
  const retrieve = createRequiredSemanticRetriever({
    embedder,
    async rpc(name,args,signal) {
      return checked(await admin.rpc(name,args).abortSignal(signal)) as SupabaseHybridRpcRow[]
    },
    async fetchPassagesByIds(ids,signal) {
      const rows = checked(await admin.from('legal_knowledge')
        .select('record_id,source_id,knowledge_type,domain,subdomain,jurisdiction,act_name,section_locator,title,original_text,plain_summary,applicability_conditions,exceptions,related_record_ids,structured_data,effective_from,effective_until,is_active,review_status,last_verified_at,legal_sources!inner(official_url,issuing_authority,authority_tier)')
        .neq('review_status','retired')
        .in('record_id',ids).abortSignal(signal)) as Array<Record<string,unknown>>
      return (rows || []).map((r) => {
        const src = (r.legal_sources || {}) as Record<string,unknown>
        return {
          ...r,
          official_url: String(src.official_url || ''),
          issuing_authority: String(src.issuing_authority || ''),
          authority_tier: Number(src.authority_tier || 2),
          lexical_rank: null,
          semantic_rank: null,
          cosine_score: 0,
          rrf_score: 0,
          matched_vocab_terms: [],
        } as unknown as SupabaseHybridRpcRow
      })
    },
    async cacheGet(cacheKey,signal) {
      const { data, error } = await admin.from('public_retrieval_cache')
        .select('record_ids,expires_at')
        .eq('cache_key', cacheKey)
        .eq('corpus_version', LEGAL_CORPUS_COVERAGE_DECLARATION.corpusVersion)
        .gt('expires_at', new Date().toISOString())
        .abortSignal(signal)
        .maybeSingle()
      if (error || !data || !Array.isArray(data.record_ids)) return null
      return data.record_ids as string[]
    },
    async cachePut(cacheKey,jurisdiction,recordIds,signal) {
      await admin.from('public_retrieval_cache')
        .upsert({
          cache_key: cacheKey,
          corpus_version: LEGAL_CORPUS_COVERAGE_DECLARATION.corpusVersion,
          jurisdiction,
          record_ids: recordIds,
          expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        }, { onConflict: 'cache_key' })
        .abortSignal(signal)
    },
  })
  const lookupVerifiedAuthorities = async (
    topic: string,
    currentLocation: { city?: string; district?: string; state?: string } | null,
    retrievalRegion: string | null,
  ) => {
    const authCategory = inferAuthorityCategoryFromText(topic)
    const authRows = (await Promise.resolve(
      admin.rpc('legal_lookup_authorities', {
        p_category: authCategory,
        p_state: currentLocation?.state || retrievalRegion || null,
        p_district: currentLocation?.district || currentLocation?.city || null,
        p_limit: 4,
      }),
    )
      .then(r => (r.error ? [] : r.data || []))
      .catch(() => [])) as Array<Record<string, unknown>>

    return authRows
      .filter(a => typeof a.official_url === 'string' && String(a.official_url).startsWith('https://'))
      .map(a => {
        const phones =
          Array.isArray(a.phone_numbers) && a.phone_numbers.length
            ? `Helpline: ${(a.phone_numbers as string[]).join(', ')}. `
            : ''
        const svcs =
          Array.isArray(a.services) && a.services.length
            ? `Services: ${(a.services as string[]).join('; ')}. `
            : ''
        const offline = a.offline_channel ? `Offline channel: ${String(a.offline_channel)}. ` : ''
        return {
          passageId: String(a.authority_id),
          documentId: 'verified-legal-authorities-v2',
          title: String(a.name || 'Verified Official Authority'),
          text: `${phones}${svcs}${offline}Official portal: ${String(a.official_url)}. Jurisdiction: ${String(a.jurisdiction || a.state || 'India')}.`.slice(
            0,
            2800,
          ),
          locator: String(a.district ? `${a.state} — ${a.district}` : a.state || 'India'),
          officialUrl: String(a.official_url),
          authority: String(a.name || 'Official Authority'),
          region: String(a.state || 'India'),
          validFrom: '2026-01-01',
          validUntil: null,
          dateIndependent: true,
          version: 'v2.0',
          acquiredAt: String(a.last_verified_at || new Date().toISOString()),
          reviewState: 'approved' as const,
          limitations: [
            'Verified official portal/helpline; confirm local police station/court jurisdiction based on where the incident occurred.',
          ],
          relatedPassageIds: [],
        }
      })
  }

  const agentV3 = agentV3Enabled
    ? createAgentV3TurnHandler({
        apiKey: resumeKey,
        runtime,
        retrieve,
        inferLocation: inferLocationFromQueryText,
        lookupAuthorities: lookupVerifiedAuthorities,
        async lookupSafetyContacts() {
          const initial = Object.values(DEFAULT_VERIFIED_CONTACTS)
          const rows = checked(await admin.from('nyay_verified_contacts')
            .select('*').in('id', initial.map(contact=>contact.id)).abortSignal(AbortSignal.timeout(220))) as VerifiedContactRecord[]
          return Object.fromEntries(rows.flatMap(row => {
            const contact = initial.find(candidate => candidate.id === row.id)
            if (!contact) return []
            return [[contact.category, { ...row, retired: row.retired || row.destination !== contact.destination }]]
          }))
        },
        async beginModelCall(executionId, ownerId, leaseToken, stage, webLimit) {
          return checked(await admin.rpc('nyay_v3_begin_call', {
            p_owner: ownerId, p_execution: executionId, p_token: leaseToken, p_stage: stage, p_web_limit:webLimit,
          })) as string | null
        },
        async recordModelCall(executionId, ownerId, intent, provider, web) {
          if (!provider || typeof provider !== 'object') return
          const receipt = provider as {id?: string; status?: string; usage?: unknown}
          if (!receipt.id || !receipt.status || !['completed','failed','incomplete','cancelled'].includes(receipt.status)) return
          checked(await admin.rpc('nyay_v3_record_model_response', {
            p_owner:ownerId, p_execution:executionId, p_intent:intent,
            p_response:receipt.id, p_status:receipt.status, p_usage:receipt.usage ?? null,
            p_searches_observed:web.searchesObserved, p_receipt_complete:web.complete,
          }))
        },
        async claimTurn(ownerId, executionId) {
          return checked(
            await admin.rpc('nyay_v3_claim_turn', {
              p_owner: ownerId,
              p_execution: executionId,
              p_lease_seconds: 120,
            }),
          ) as AgentV3ClaimResult
        },
        async loadTurnContext({ ownerId, chatId, caseId, requestId, input, isolateCaseContext }) {
          const empty = { data: [], error: null }
          const selectedIds = input.attachment_ids || []
          const [caseResult, memoryResult, historyResult, docsResult, safetyResult, selectedDocsResult] =
            await Promise.all([
              admin.from('nyay_cases').select('jurisdiction,incident_date').eq('id', caseId).eq('owner_id', ownerId).single(),
              admin
                .from('nyay_case_memory')
                .select('memory,version,summary,staged_patches,case_proposals')
                .eq('case_id', caseId)
                .eq('owner_id', ownerId)
                .maybeSingle(),
              isolateCaseContext
                ? empty
                : admin
                    .from('nyay_messages')
                    .select('id,role,content')
                    .eq('conversation_id', chatId)
                    .eq('owner_id', ownerId)
                    .neq('request_id', requestId)
                    .order('created_at', { ascending: false })
                    .limit(8),
              isolateCaseContext
                ? empty
                : admin
                    .from('nyay_case_documents')
                    .select('id,filename,extracted_text,consent_status,metadata,version')
                    .eq('case_id', caseId)
                    .eq('owner_id', ownerId)
                    .eq('consent_status', 'consented')
                    .order('created_at', { ascending: false })
                    .limit(12),
              isolateCaseContext
                ? empty
                : admin
                    .from('nyay_turn_events')
                    .select('payload,nyay_turn_executions!inner(conversation_id)')
                    .eq('owner_id', ownerId)
                    .eq('kind', 'safety')
                    .eq('nyay_turn_executions.conversation_id', chatId)
                    .order('created_at', { ascending: false })
                    .limit(5),
              selectedIds.length
                ? admin
                    .from('nyay_case_documents')
                    .select('id,filename,extracted_text,consent_status,metadata,version')
                    .eq('case_id', caseId)
                    .eq('owner_id', ownerId)
                    .eq('consent_status', 'consented')
                    .in('id', selectedIds)
                : Promise.resolve(empty),
            ])

          const caseRow = checked(caseResult) || { jurisdiction: null, incident_date: null }
          const memoryRow = checked(memoryResult)
          const version = Number(memoryRow?.version || 0)
          const history = ((checked(historyResult) || []) as Array<{ id: string; role: string; content: string }>)
            .reverse()
            .filter(m => m.role === 'user' || m.role === 'assistant')
            .map(m => ({ id: String(m.id), role: m.role as 'user' | 'assistant', content: String(m.content || '') }))

          const documents = [
            ...new Map(
              [...(checked(selectedDocsResult) || []), ...(checked(docsResult) || [])].map(d => [d.id, d]),
            ).values(),
          ]
          const today = new Intl.DateTimeFormat('en-CA', {
            timeZone: 'Asia/Kolkata',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
          }).format(new Date())

          let effectiveIncidentDate = caseRow.incident_date ? String(caseRow.incident_date) : null
          let effectiveJurisdiction =
            caseRow.jurisdiction && caseRow.jurisdiction !== 'India' ? String(caseRow.jurisdiction) : null

          if (!isolateCaseContext && input.submitted_intake) {
            const dateAns = input.submitted_intake.answers.find(a => a.question_id.includes('date') && a.status === 'answered')
            if (!effectiveIncidentDate && dateAns && dateAns.status === 'answered' && typeof dateAns.value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateAns.value)) {
              effectiveIncidentDate = dateAns.value
            }
            const locAns = input.submitted_intake.answers.find(a => a.question_id.includes('location') && a.status === 'answered')
            if (!effectiveJurisdiction && locAns && locAns.status === 'answered' && typeof locAns.value === 'string') {
              effectiveJurisdiction = explicitIncidentRegion(locAns.value, 'In which state did the incident happen?')
            }
          } else if (!isolateCaseContext) {
            const lastAssistant = history.filter(m => m.role === 'assistant').at(-1)?.content || ''
            if (!effectiveIncidentDate) {
              effectiveIncidentDate = explicitIncidentDate(input.content, today, lastAssistant)
            }
            if (!effectiveJurisdiction) {
              effectiveJurisdiction = explicitIncidentRegion(input.content, lastAssistant)
            }
          }

          const excerpts = selectDocumentExcerpts(
            documents,
            [input.content, ...history.filter(m => m.role === 'user').slice(-2).map(m => m.content)].join(' '),
            selectedIds,
          )

          return {
            caseId,
            jurisdiction: effectiveJurisdiction,
            incidentDate: effectiveIncidentDate,
            asOfDate: today,
            memoryVersion: version,
            memory: isolateCaseContext ? defaultCaseMemory() : normalizeCaseMemory(memoryRow?.memory, version),
            summary: isolateCaseContext ? '' : String(memoryRow?.summary || ''),
            stagedPatches: Array.isArray(memoryRow?.staged_patches) ? memoryRow.staged_patches : [],
            caseProposals: Array.isArray(memoryRow?.case_proposals) ? memoryRow.case_proposals : [],
            priorMessages: history,
            expectedRegion: caseRow.jurisdiction && caseRow.jurisdiction !== 'India' ? String(caseRow.jurisdiction) : null,
            expectedIncidentDate: caseRow.incident_date ? String(caseRow.incident_date) : null,
            attachments: excerpts.map(excerpt => ({
              ...excerpt, version: documents.find(document => document.id === excerpt.id)?.version,
            })),
            priorSafetyPayloads: ((checked(safetyResult) || []) as Array<{ payload: Record<string, unknown> }>).map(
              e => e.payload,
            ),
          }
        },
        async appendCheckpointEvent({ executionId, ownerId, leaseToken, seq, kind, payload }) {
          return checked(
            await admin.rpc('nyay_v3_append_event', {
              p_execution_id: executionId,
              p_owner_id: ownerId,
              p_lease_token: leaseToken,
              p_seq: seq,
              p_kind: kind,
              p_payload: payload,
            }),
          ) as number | null
        },
        async commitTurn(params) {
          const result = checked(await admin.rpc('nyay_v3_publish', {
            p_owner: params.ownerId,
            p_execution: params.executionId,
            p_token: params.leaseToken,
            p_expected_version: params.expectedCaseVersion,
            p_expected_region: params.expectedRegion ?? null,
            p_expected_date: params.expectedIncidentDate ?? null,
            p_expected_documents: params.documents,
            p_content: params.assistantContent,
            p_metadata: params.assistantMetadata,
            p_drafts: params.drafts,
            p_result: params.result,
          })) as Record<string,unknown>
          if (!result?.assistant_message) throw new Error('Missing turn publication receipt')
          return result
        },
        async failTurn({ executionId, ownerId, leaseToken, seq, error }) {
          return checked(await admin.rpc('nyay_v3_fail_turn', {
            p_owner: ownerId, p_execution: executionId, p_token: leaseToken,
            p_error: error, p_error_seq: seq,
          })) as boolean
        },
        async loadCompletedReplay(ownerId, chatId, requestId, executionId) {
          const [turnRes, eventsRes] = await Promise.all([
            admin
              .from('nyay_turn_executions')
              .select('result')
              .eq('id', executionId)
              .eq('owner_id', ownerId)
              .eq('conversation_id', chatId)
              .maybeSingle(),
            admin
              .from('nyay_turn_events')
              .select('seq,kind,payload,execution_id,request_id')
              .eq('owner_id', ownerId)
              .eq('execution_id', executionId)
              .eq('publication_status', 'published')
              .order('seq', { ascending: true })
              .limit(30),
          ])
          return {
            result: (turnRes.data?.result as Record<string, unknown> | null) || null,
            events: ((eventsRes.data || []) as ReplayWireEvent[]).filter(e => Boolean(e.request_id || requestId)),
          }
        },
        async saveAsyncCaseMemory({ownerId,caseId,expectedVersion,memory,summary,incidentDate,jurisdiction}) {
          checked(await admin.rpc('nyay_v3_save_case_memory', {
            p_owner:ownerId, p_case:caseId, p_version:expectedVersion, p_memory:memory, p_summary:summary,
            p_date:incidentDate ?? null, p_region:jurisdiction ?? null,
          }))
        },
      })
    : undefined

  const resumable = createResumableHandler({
    key:resumeKey,
    agentV3,
    agentV3Enabled,
    canaryPerCallBudget:canaryOwners !== undefined,
    admissionsPaused:!embedder || Deno.env.get('NYAY_PAUSE_TURN_ADMISSION')==='true',
    scheduleSecret:enabled ? (Deno.env.get('NYAY_WORKER_SECRET') || '') : '',
    webhookSecret:enabled ? (Deno.env.get('NYAY_OPENAI_WEBHOOK_SECRET') || '') : '',
    provider:new OpenAiBackgroundProvider(runtime),
    runtime,
    retrieve,
    authenticate:db.authenticate,
    authenticateWorker:async token=>Boolean(checked(await admin.rpc('nyay_worker_authorized',{p_token:token}))),
    async autoTitle(owner, chat, content) {
      const { data } = await admin
        .from('nyay_conversations')
        .select('title')
        .eq('id', chat)
        .eq('owner_id', owner)
        .maybeSingle()
      const currentTitle = String(data?.title || '')
      if (DEFAULT_CASE_TITLES.has(currentTitle.trim().toLowerCase())) {
        const derived = deriveCaseTitleFromQuery(content)
        await admin
          .from('nyay_conversations')
          .update({ title: derived, updated_at: new Date().toISOString() })
          .eq('id', chat)
          .eq('owner_id', owner)
      }
    },
    rpc:async <T>(name:string,args?:Record<string,unknown>) => checked(await admin.rpc(name,args)) as T,
    async read(owner,chat,requestId) {
      let query=admin.from('nyay_turn_executions')
        .select('id,request_id,status,result,error_detail')
        .eq('owner_id',owner).eq('conversation_id',chat)
      if(requestId) query=query.eq('request_id',requestId)
      else query=query.in('status',['queued','running','reviewed'])
      const row=checked(await query.maybeSingle())
      return row ? {...row,execution_id:row.id} : null
    },
    async readForm(owner, chat, id) {
      const source = checked(await admin.from('nyay_turn_executions').select('result,user_message_id')
        .eq('id', id).eq('owner_id', owner).eq('conversation_id', chat).eq('status', 'completed').maybeSingle())
      if (!source) return null
      const rawForm = (source.result?.assistant_message?.metadata?.question_form ?? source.result?.question_form) as
        | (ReplyForm | DynamicReplyForm)
        | undefined
      if (!rawForm || rawForm.id !== id || rawForm.revision !== 1 || !Array.isArray(rawForm.questions) || !rawForm.questions.length) {
        return null
      }
      const normalizedQuestions = rawForm.questions.map(q => {
        const dyn = q as unknown as Record<string, unknown>
        const reasonText =
          typeof dyn.reason === 'string' && dyn.reason
            ? dyn.reason
            : typeof dyn.why_it_matters === 'string'
              ? dyn.why_it_matters
              : ''
        return {
          ...q,
          attempt: typeof dyn.attempt === 'number' && dyn.attempt >= 1 ? dyn.attempt : 1,
          reason: reasonText,
          why_it_matters: typeof dyn.why_it_matters === 'string' && dyn.why_it_matters ? dyn.why_it_matters : reasonText,
        }
      })
      const form = { ...rawForm, questions: normalizedQuestions } as ReplyForm | DynamicReplyForm
      const root = form.topic_id === id ? source : checked(await admin.from('nyay_turn_executions').select('user_message_id')
        .eq('id', form.topic_id).eq('owner_id', owner).eq('conversation_id', chat).eq('status', 'completed').maybeSingle())
      const topicMessage = root?.user_message_id
        ? admin.from('nyay_messages').select('content')
            .eq('id', root.user_message_id).eq('owner_id', owner).eq('conversation_id', chat).eq('role', 'user').maybeSingle()
        : Promise.resolve({ data: null, error: null })
      const parentAnswers = form.topic_id === id || !source.user_message_id
        ? null
        : admin.from('nyay_messages').select('metadata')
            .eq('id', source.user_message_id).eq('owner_id', owner).eq('conversation_id', chat).eq('role','user').maybeSingle()
      const [topicResult, parentResult] = await Promise.all([topicMessage, parentAnswers])
      const userMessage = checked(topicResult)
      const fallbackTopic = typeof (form as DynamicReplyForm).topic_summary === 'string' ? (form as DynamicReplyForm).topic_summary! : ''
      const topic = userMessage?.content || fallbackTopic
      if (!topic) return null
      const previous = parentResult ? checked(parentResult)?.metadata?.reply_answers as SubmittedIntake['answers'] | undefined : undefined
      return {form, topic, previous}
    },
    async events(owner,id,after) {
      return checked(await admin.from('nyay_turn_events')
        .select('seq,kind,payload,execution_id,request_id,block_id')
        .eq('owner_id',owner).eq('execution_id',id).eq('publication_status','published')
        .gt('seq',after).order('seq').limit(100)) || []
    },
    async prepare(job) {
      const turn=checked(await admin.from('nyay_turn_executions').select('conversation_id,request_id')
        .eq('id',job.execution_id).eq('owner_id',job.owner_id).single())
      if(!turn) throw new Error('Missing turn')
      const chat=checked(await admin.from('nyay_conversations').select('case_id')
        .eq('id',turn.conversation_id).eq('owner_id',job.owner_id).single())
      if(!chat) throw new Error('Missing conversation')
      const caseId=chat.case_id
      const input=job.checkpoint.input
      const intake=input.submitted_intake
      const isolated=job.checkpoint.standalonePublic || Boolean(intake)
      const selectedIds=input.attachment_ids
      const empty = {data:[],error:null}
      const [caseResult, memoryResult, historyResult, docsResult, safetyResult,selectedDocsResult]=await Promise.all([
        admin.from('nyay_cases').select('jurisdiction,incident_date').eq('id',caseId).eq('owner_id',job.owner_id).single(),
        admin.from('nyay_case_memory').select('memory,version,summary,staged_patches,case_proposals,quality_review_consent')
          .eq('case_id',caseId).eq('owner_id',job.owner_id).maybeSingle(),
        isolated ? empty : admin.from('nyay_messages').select('id,role,content').eq('conversation_id',turn.conversation_id)
          .eq('owner_id',job.owner_id).neq('request_id',turn.request_id)
          .order('created_at',{ascending:false}).limit(8),
        isolated ? empty : admin.from('nyay_case_documents').select('id,filename,extracted_text,consent_status,metadata,version,analysis_status,extraction_status')
          .eq('case_id',caseId).eq('owner_id',job.owner_id).eq('consent_status','consented')
          .order('created_at',{ascending:false}).limit(16),
        isolated ? empty : admin.from('nyay_turn_events').select('payload,nyay_turn_executions!inner(conversation_id)')
          .eq('owner_id',job.owner_id).eq('kind','safety')
          .eq('nyay_turn_executions.conversation_id',turn.conversation_id)
          .order('created_at',{ascending:false}).limit(5),
        selectedIds.length?admin.from('nyay_case_documents').select('id,filename,extracted_text,consent_status,metadata,version,analysis_status,extraction_status')
          .eq('case_id',caseId).eq('owner_id',job.owner_id).eq('consent_status','consented').in('id',selectedIds):Promise.resolve({data:[],error:null}),
      ])
      const caseRow=checked(caseResult)
      if(!caseRow) throw new Error('Missing case')
      const memoryRow=checked(memoryResult)
      const version=memoryRow?.version || 0
      let memory={
        version, memory:normalizeCaseMemory(memoryRow?.memory,version),summary:memoryRow?.summary || '',
        staged_patches:memoryRow?.staged_patches || [],case_proposals:memoryRow?.case_proposals || [],
        quality_review_consent:Boolean(memoryRow?.quality_review_consent),
      }
      const history=(checked(historyResult)||[]).reverse()
      const documents=[...new Map([...(checked(selectedDocsResult)||[]),...(checked(docsResult)||[])].map(d=>[d.id,d])).values()]
      const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
      const lastQuestion=history.filter(m=>m.role==='assistant').at(-1)?.content||''
      const literalDate=isolated ? null : explicitIncidentDate(input.content,today,lastQuestion)
      const literalRegion=isolated ? null : explicitIncidentRegion(input.content,lastQuestion)
      const newRegion=literalRegion&&(!caseRow.jurisdiction||caseRow.jurisdiction==='India')?literalRegion:null
      if(literalDate && !caseRow.incident_date || newRegion) {
        const updated=checked(await admin.rpc('nyay_confirm_turn_context',{p_id:job.execution_id,p_token:job.lease_token,p_version:version,p_date:!caseRow.incident_date?literalDate:null,p_region:newRegion}))
        if(!updated) throw new Error('Case context changed while preparing')
        caseRow.incident_date=updated.incident_date
        caseRow.jurisdiction=updated.jurisdiction
        memory={...memory,version:updated.version,memory:normalizeCaseMemory(updated.memory,updated.version)}
      }
      const topic = intake?.topic || input.content
      const locationAnswer = intake?.answers.find(answer => answer.question_id === 'incident_location')
      const reportedLocation = locationAnswer?.status === 'answered' && typeof locationAnswer.value === 'string'
        ? locationAnswer.value : ''
      const intakeRegion = explicitIncidentRegion(reportedLocation, 'In which state did the incident happen?')
      const dateAnswer = intake?.answers.find(answer => answer.question_id === 'incident_date')
      const intakeIncidentDate = intake
        ? dateAnswer?.status === 'answered' && typeof dateAnswer.value === 'string'
          ? dateAnswer.value : explicitIncidentDate(topic, today)
        : undefined
      const textLoc = job.checkpoint.standalonePublic ? null : inferLocationFromQueryText(reportedLocation || topic)
      const currentLocation = job.checkpoint.standalonePublic ? null : textLoc || input.user_location || null
      const caseRegion =
        (caseRow.jurisdiction && caseRow.jurisdiction !== 'India' ? caseRow.jurisdiction : null) ||
        null
      const applicabilityRegion = intake ? intakeRegion || explicitIncidentRegion(topic) : caseRegion
      const retrievalRegion = applicabilityRegion || currentLocation?.state || null

      // Fetch verified official authorities (state + national) from public.legal_authorities
      // so state-specific portals/helplines are grounded evidence that passes verification!
      const authCategory = inferAuthorityCategoryFromText(topic)
      const authRows = job.checkpoint.standalonePublic ? [] : (await Promise.resolve(admin.rpc('legal_lookup_authorities', {
        p_category: authCategory,
        p_state: currentLocation?.state || retrievalRegion || null,
        p_district: currentLocation?.district || currentLocation?.city || null,
        p_limit: 4,
      })).then(r => (r.error ? [] : (r.data || []))).catch(() => [])) as Array<Record<string, unknown>>

      const verifiedAuthorities = authRows
        .filter(a => typeof a.official_url === 'string' && String(a.official_url).startsWith('https://'))
        .map(a => {
          const phones = Array.isArray(a.phone_numbers) && a.phone_numbers.length
            ? `Helpline: ${(a.phone_numbers as string[]).join(', ')}. `
            : ''
          const svcs = Array.isArray(a.services) && a.services.length
            ? `Services: ${(a.services as string[]).join('; ')}. `
            : ''
          const offline = a.offline_channel ? `Offline channel: ${String(a.offline_channel)}. ` : ''
          return {
            passageId: String(a.authority_id),
            documentId: 'verified-legal-authorities-v2',
            title: String(a.name || 'Verified Official Authority'),
            text: `${phones}${svcs}${offline}Official portal: ${String(a.official_url)}. Jurisdiction: ${String(a.jurisdiction || a.state || 'India')}.`.slice(0, 2800),
            locator: String(a.district ? `${a.state} — ${a.district}` : (a.state || 'India')),
            officialUrl: String(a.official_url),
            authority: String(a.name || 'Official Authority'),
            region: String(a.state || 'India'),
            validFrom: '2026-01-01',
            validUntil: null,
            dateIndependent: true,
            version: 'v2.0',
            acquiredAt: String(a.last_verified_at || new Date().toISOString()),
            reviewState: 'approved' as const,
            limitations: ['Verified official portal/helpline; confirm local police station/court jurisdiction based on where the incident occurred.'],
            relatedPassageIds: [],
          }
        })

      return {
        memory, requestId:turn.request_id,
        region:caseRegion,
        applicabilityRegion,
        retrievalRegion,
        currentLocation,
        verifiedAuthorities,
        incidentDate:caseRow.incident_date,intakeIncidentDate,asOfDate:today,
        recentDialogue:history.map(m=>({...m,content:m.content.length>900?m.content.slice(0,350)+'\n[earlier detail omitted]\n'+m.content.slice(-500):m.content})),
        priorMessages:history.filter(m=>m.role==='user').slice(-3).map(m=>({id:m.id,content:m.content.slice(0,1000)})),
        documentStatuses:documents.map(d=>({filename:d.filename,status:d.analysis_status,extraction_status:d.extraction_status})),
        attachments:selectDocumentExcerpts(documents,[input.content,...history.filter(m=>m.role==='user').slice(-2).map(m=>m.content)].join(' '),selectedIds),
        ...await prepareSafety(topic,input.language,isolated ? defaultCaseMemory() : memory.memory,
          (checked(safetyResult) || []).map(e=>e.payload)),
      }
    },
  },handler)
  const application = createDocumentHandler(createDocumentPorts(admin,db.authenticate),resumeKey,runtime,resumable)
  Deno.serve(canaryOwners ? createCanaryHandler(canaryOwners, db.authenticate, application) : application)
}

if (typeof Deno !== 'undefined' && typeof Deno.serve === 'function' && import.meta.main) {
  serveNyayApi()
}
