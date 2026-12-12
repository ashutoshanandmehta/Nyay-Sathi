import type { ReplyForm, ReplyTable } from '../../supabase/functions/nyay-api/adaptive-contract'
import type { BentoReply, DynamicReplyAnswer, DynamicReplyForm, DynamicReplySubmission } from '../../supabase/functions/nyay-api/bento-contract'

export type AnyReplyForm = ReplyForm | DynamicReplyForm
export type AnyReplyAnswer = DynamicReplyAnswer
export type AnyReplySubmission = DynamicReplySubmission

export type Language = 'en' | 'hi' | 'hinglish'
export type BlockType = 'direct_answer' | 'immediate_actions' | 'recommended_route' | 'alternatives' | 'evidence_checklist' | 'document' | 'question' | 'limitation' | 'human_handoff'
export type GroundingLabel = 'reported_by_user' | 'practical_precaution' | 'verified_legal_source' | 'requires_confirmation'
export interface ResolutionBlock { block_id: string; block_type: BlockType; title: string; content: string; items: string[]; claim_ids: string[]; source_ids: string[]; grounding: GroundingLabel; document_title?: string | null; revision?:number; publication_status?:'approved'|'partial'|'withheld'|'superseded'; table?: ReplyTable }
export interface SafetyMessage { type:'safety'; content_id:string; text:string; request_id:string; sources:string[] }
export interface StreamEvent { stage:string; route?:'fast'|'verified'|'research'; previous_route?:string; status?:string; type?:'progress'|'safety'|'answer_block'|'bento_delta'|'bento_snapshot'|'result'|'delta'|'sources'|'thinking'|'status'; delta?:string; bento?:Partial<BentoReply>; rich_sources?:Source[]; question_form?: AnyReplyForm; used_web_search?:boolean; thinking_summary?:string; assistant_message?:Message; user_message?:Message; case_memory?:CaseMemory; verification?:{passed?:boolean;publication_safe?:boolean;legal_certification?:boolean}; approved_text?:string; content_id?:string; text?:string; request_id?:string; sources?:string[]; seq?:number; execution_id?:string; block?:ResolutionBlock; block_id?:string|null; block_revision?:number; round?:number; attempt?:number; phase?:string; detail?:string; duration_ms?:number; passages_count?:number; timestamp?:string; agent?:string; tool?:string; action?:string; result?:string; warning?:string; error?:string; query?:string }
import type { Journey } from './resolution'
export interface Conversation { id: string; case_id?: string; title: string; language: Language; created_at: string; updated_at: string; last_message?: string; domain?: string }
export interface Source { source_id: string; passage_id: string; title: string; locator: string; text: string; canonical_url: string; retrieved_at: string; limitations: string; origin?:string; content_hash?:string; verification_status?:string; source_type?:string; jurisdiction?:string|null; publication_date?:string|null; effective_date?:string|null; citation_number?:number }
export interface Message { id: string; role: 'user'|'assistant'|'system'; content: string; created_at: string; status: string; metadata: { bento?:Partial<BentoReply>; safety_messages?:SafetyMessage[]; resolution_blocks?:ResolutionBlock[]; question_form?:AnyReplyForm; reply_form_id?:string; public_share?:boolean; retrieval_limitations?:string[]; factual_issues?:string[]; legal_issues?:string[]; case_stage?:string|null; next_action?:string|null; engine_version?:string; publication_status?:string; attachment_ids?:string[]; sources?: Source[]; thinking_summary?: string; used_web_search?: boolean; web_queries?: string[]; verification?: {passed?: boolean;publication_safe?:boolean;legal_certification?:boolean}; events?: {stage:string; status:string}[]; request_coverage?:{request_id:string;status:'answered'|'deferred'|'clarification_required';reason?:string|null}[]; error_code?: string } }
export interface DocumentExtractedField { key: string; label: string; value: string; category: string; page?: number | null; verbatim_quote?: string | null; confidence: 'high' | 'medium' | 'low' }
export interface DocumentVisualCue { kind: string; page: number; description: string }
export interface DocumentPrivacyFlag { kind: string; masked_sample: string; page?: number | null; advice: string }
export interface DocumentAnalysis { document_type: string; title: string; summary: string; language_detected: string; quality_status: 'legible' | 'partially_legible' | 'blurry_or_cropped' | 'unreadable'; quality_notes: string[]; extracted_fields: DocumentExtractedField[]; visual_cues: DocumentVisualCue[]; privacy_flags: DocumentPrivacyFlag[]; may_support: string[]; checklist_tags: string[]; deadlines_or_dates: string[]; key_clauses: string[]; missing_information: string[]; analysis_source: 'llm_vision' | 'llm_text' | 'deterministic' }
export interface Attachment { id: string; filename: string; mime_type: string; extraction_status: string; extracted_text: string; metadata_json?: string; consent_status?: 'consented' | 'withheld'; analysis?: DocumentAnalysis | null; analysis_status?:string; analysis_error?:string|null;version?:number }
export interface Draft { id: string; title: string; content: string; version: number; status: string; case_version: number }
export interface CaseFact { value:string; status:string; provenance?:{source_type:string;source_id:string;page?:number|null;span?:string|null}[]; previous_values?:unknown[] }
export interface CaseMemory { version: number; domain: string; parties?:Record<string,unknown>[]; locations?:Record<string,unknown>[]; facts: Record<string, CaseFact>; events?:Record<string,unknown>[]; contradictions: {description?:string}[]; unknowns:string[]; requested_remedy?:string|null; actions_completed:string[]; responses_received?:Record<string,unknown>[]; correspondence_history?:Record<string,unknown>[]; questions_for_legal_review?:string[]; legal_issues_for_review?:string[]; urgent_matters?:Record<string,unknown>[]; pending_questions?:Record<string,unknown>[]; evidence: unknown[]; journey?:Journey }
export interface UserActionItem { id: string; conversation_id: string; title: string; status: 'pending' | 'completed' | 'skipped'; notes: string; occurred_at?: string; created_at: string; updated_at: string }
export interface SubmissionAuditStep { id: string; conversation_id: string; draft_id?: string | null; target_channel: string; step: 'previewed' | 'consented' | 'submitted_by_user' | 'receipt_captured'; receipt_reference: string; notes: string; created_at: string }
export interface RetentionInfo { policy: string; inactivity_retention_days: number; last_active_at: string; expires_at: string; days_remaining: number; user_deletable_anytime: boolean }
export interface EncryptionInfo { envelope_encrypted: boolean; key_id?: string; status: string }
export interface EscalationBundle { bundle_version: string; generated_at: string; case_title: string; domain: string; case_version: number; escalation_recommended: boolean; escalation_reasons: string[]; executive_summary: string; chronology: {date:string;timestamp:string;kind:string;summary:string;status:string}[]; stated_facts: string[]; writing?: 'formal' | 'plain'; facts_partition: {reported_and_consistent:{key:string;value:string;status:string}[];uncertain_or_disputed:{key:string;value:string;status:string}[];contradictions:unknown[]}; evidence_index: {attachment_id:string;filename:string;extraction_status:string;consent_status:string}[]; questions_for_counsel: string[]; facts_to_establish: string[]; not_confirmed: string[]; generated_drafts: {draft_id:string;title:string;version:number;status:string}[]; source_backed_analysis: {findings:{block_type:string;title:string;content:string;grounding:string}[];verified_sources:{source_id:string;title:string;locator:string;canonical_url:string}[]}; autonomy_notice: string }
export interface Detail { conversation: Conversation; messages: Message[]; safety_messages?:SafetyMessage[]; case_memory: CaseMemory; summary: string; attachments: Attachment[]; drafts: Draft[]; user_actions?: UserActionItem[]; submission_steps?: SubmissionAuditStep[]; retention?: RetentionInfo; encryption?: EncryptionInfo; quality_review_consent?: {opted_in:boolean;updated_at?:string|null}; staged_patches?: {patch:{patch_id:string;payload:{key?:string|null;value?:string|null;name?:string|null;role?:string|null;description?:string|null}};reason:string}[]; case_proposals?: {message_id:string;base_version:number;status:string;proposed_facts:Record<string,CaseFact>}[] }
export interface KnowledgeSource { source_id:string; title:string; issuing_authority:string; canonical_url:string; source_type:string; jurisdiction:string; publication_date?:string|null; effective_date?:string|null; version_information?:string|null; retrieved_at:string; verification_status:string; known_limitations:string; passage_count:number; vector_passage_count:number; locators:string[] }
export interface KnowledgeLayer { id:string; label:string; count:number|null; storage:string }
export interface IntakeQuestion { field:string; prompt:string; why:string; required:boolean }
export interface IntakeBranch { if:string; ask:string[]; reason:string }
export interface IntakePlaybook { playbook_id:string; title:string; applies_to:string[]; questions:IntakeQuestion[]; branches:IntakeBranch[]; source_ids:string[] }
export interface EvidencePlaybook { evidence_type:string; request:string; may_support:string[]; does_not_automatically_prove:string[]; authenticity_checks:string[]; common_contradictions:string[]; preservation:string }
export interface ProcedureKnowledge { route_id:string; title:string; when_may_fit:string; authority:string; required_inputs:string[]; instructions:string[]; what_happens_next:string; lawyer_review_triggers:string[]; source_ids:string[]; limitations:string; routing_rules?:{rule:string;inputs:string[];source_id:string;exceptions:string[]}[] }
export interface TemplateKnowledge { template_id:string; title:string; sections:string[]; required_confirmations:string[]; must_not_invent:string[] }
export interface JudgmentKnowledge { judgment_id:string; case_name:string; citation:string; court:string; decision_date:string; official_url:string; material_facts:string; issues:string[]; holding_summary:string; supporting_locator:string; exact_excerpt:string; important_distinctions:string[]; treatment_status:string; last_checked:string; use_rule:string }
export interface LawyerPreparation { pack_sections:string[]; consultation_questions:string[]; source_ids:string[] }
export interface ReferralKnowledge { referral_id:string; title:string; provider:string; official_url:string; services_described:string[]; do_not_promise:string[]; source_ids:string[] }
export interface KnowledgeBase {
  total_passages?: number
  total_sources?: number
  last_checked: string
  review_status: string
  scope: string | string[]
  jurisdictions?: string[]
  separation_rule: string
  intake_playbooks: IntakePlaybook[]
  evidence_playbooks: EvidencePlaybook[]
  procedures: ProcedureKnowledge[]
  templates: TemplateKnowledge[]
  selected_judgments: JudgmentKnowledge[]
  lawyer_preparation: LawyerPreparation
  referrals: ReferralKnowledge[]
  sources: KnowledgeSource[]
  // Optional legacy fields retained only for backwards compatibility with older fixtures
  corpus_version?: string
  collection_name?: string
  vector_index_enabled?: boolean
  vector_passages?: number
  retrieval_pipeline?: string[]
  knowledge_id?: string
  knowledge_version?: string
  layers?: KnowledgeLayer[]
  storage_map?: { store: string; content: string }[]
}
export interface WorkflowNode { id:string; label:string; detail:string }
export interface WorkflowEdge { from:string; to:string; condition:string }
export interface AgentWorkflow {
  name: string
  version: string
  steps?: WorkflowNode[]
  commitments?: string[]
  nodes?: WorkflowNode[]
  edges?: WorkflowEdge[]
  decisions?: { if: string; then: string }[]
  limits?: { model_calls_per_turn: number; retrieval_expansions: number; revision_attempts: number }
}

export interface StatutorySafeguard { section:string; act:string; title:string; relevance:string }
export interface CoachFeedback { assessment:'strong'|'caution'|'risky_admission'; strengths:string[]; vulnerabilities:string[]; statutory_safeguards:StatutorySafeguard[]; suggested_phrasing:string; anti_fabrication_warning?:string|null; is_crisis?:boolean; crisis_text?:string|null }
export interface PracticeScenario { scenario_id:string; title:string; domain:string; opponent_role:string; setting:string; objective:string; opening_statement:string; key_rights:string[]; suggested_first_response?:string|null }
export interface PracticeTurn { id:string; session_id:string; turn_index:number; user_argument:string; opponent_reply:string; coach_feedback:CoachFeedback; created_at:string }
export interface PracticeSession { id:string; conversation_id:string; scenario_id:string; title:string; domain:string; opponent_role:string; setting:string; objective:string; opening_statement:string; status:string; created_at:string; updated_at:string; turns:PracticeTurn[]; turn_count?:number }

export interface RoleplaySetup { case_title: string; case_synopsis: string; stakeholders: string[] }
export interface RoleplayStartResponse { session_id: string; stakeholder: string; case_title: string; case_synopsis: string; opening_message: string }
export type DevspaceValue = string | number | boolean | null
export interface DevspaceField { name: string; value: DevspaceValue; type: 'model' | 'choice' | 'boolean' | 'integer' | 'number' | 'text'; options?: string[]; min?: number; max?: number; restart_required: boolean }
export interface DevspaceData {
  api_key: { configured: boolean; masked: string }
  groups: { title: string; fields: DevspaceField[] }[]
  prompts: Record<'primary' | 'review' | 'roleplay_setup' | 'roleplay_persona' | 'roleplay_reply', string>
  curl: Record<'turn_stream' | 'responses_api' | 'roleplay_chat', string>
}
export interface DevspaceSaveResult { saved: string[]; restart_required: string[]; configured: boolean }
export interface RoleplayChatResponse { reply: string; turn_index: number; in_character?: boolean; notice?: string | null }
// A safety reply replaces the character's line; a notice is a short honesty note beside it.
export interface RoleplayChatMessage { id: string; role: 'opponent' | 'user' | 'safety'; text: string; notice?: string | null }

export interface CaseLifecycleState {
  submissions: Array<Record<string, unknown>>
  promises: Array<Record<string, unknown>>
  processed_refunds: Array<Record<string, unknown>>
  remedy_receipt: Record<string, unknown> | null
  closure: 'open' | 'resolved_confirmed' | 'closed_unresolved' | 'pursuit_stopped' | string
}

export interface CaseRecord {
  id: string
  owner_id?: string
  title: string
  status: string
  domain?: string
  incident_date?: string | null
  jurisdiction?: string
  lifecycle_state?: CaseLifecycleState
  created_at: string
  updated_at: string
}

export interface VerifiedContact {
  id: string
  category: string
  jurisdiction: string
  label: string
  channel_type: 'phone' | 'whatsapp' | 'email' | 'portal'
  destination: string
  official_source_url: string
  checked_at: string
  revalidate_after: string
  retired: boolean
}

export interface GoogleProviderConnection {
  id: string
  provider: 'google_drive' | 'google_gmail'
  provider_account_email: string
  provider_user_id: string
  granted_scopes: string[]
  status: 'connected' | 'expired' | 'revoked' | 'error'
  reply_monitoring_opted_in: boolean
  last_verified_at: string
  revoked_at?: string | null
}

export interface DriveFolderInfo {
  id: string
  case_id: string
  provider_account_email: string
  drive_folder_id: string
  opaque_folder_name: string
  sync_status: 'synced' | 'moved' | 'deleted' | 'revoked'
}

export interface DriveManifestRecord {
  id: string
  case_id: string
  drive_file_id: string
  filename: string
  mime_type: string
  byte_length: number
  sha256: string
  evidence_type: string
  provenance: 'user_uploaded_original' | 'user_selected_drive_file' | 'local_v2_disclosed_explicit'
  sync_status: 'synced' | 'moved' | 'deleted' | 'revoked' | 'local_only'
  original_preserved: boolean
  web_view_link?: string | null
  status_explanation: string
  last_reconciled_at: string
}

export interface GmailEvidenceMessage {
  id: string
  case_id: string
  gmail_message_id: string
  gmail_thread_id: string
  provider_account_email: string
  sender: string
  recipient: string
  subject: string
  snippet: string
  body_text: string
  received_at?: string | null
  untrusted_instruction_flags: string[]
}

export interface GmailApproval {
  id: string
  case_id: string
  conversation_id: string
  provider_account_email: string
  sender_email: string
  to_recipients: string[]
  cc_recipients: string[]
  bcc_recipients: string[]
  subject: string
  body: string
  selected_attachment_ids: string[]
  reply_thread_id?: string | null
  payload_hash: string
  version: number
  status: 'approved' | 'invalidated' | 'dispatched' | 'expired'
  expires_at: string
}

export interface GmailDispatch {
  id: string
  approval_id: string
  case_id: string
  payload_hash: string
  provider_account_email: string
  dispatch_status:
    | 'dispatching'
    | 'sent_confirmed'
    | 'ambiguous_timeout_needs_reconciliation'
    | 'reconciled_sent'
    | 'reconciled_not_sent'
    | 'failed'
  gmail_message_id?: string | null
  gmail_thread_id?: string | null
  event_classification: string
  reconciliation_notes: string
}


