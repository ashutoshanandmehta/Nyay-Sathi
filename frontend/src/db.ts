import { backendConfig } from './backend'
import { SafeAppError, toSafeError } from './errors'
import { getPrivateFileSignedUrl, uploadPrivateFile, type PrivateFileRecord } from './storage'
import { getSupabaseClient } from './supabase-session'
import type { Language } from './types'

const USER_PROFILE_COLUMNS =
  'user_id,email,full_name,indian_mobile,preferred_language,primary_topics,city,state,avatar_storage_path,notification_preferences,created_at,updated_at'

const SUPPORT_TICKET_COLUMNS =
  'id,owner_id,case_id,category,subject,message,status,priority,attachment_paths,metadata,created_at,updated_at'

export interface UserNotificationPreferences {
  email_updates: boolean
  case_reminders: boolean
}

export interface UserProfile {
  user_id: string
  email: string | null
  full_name: string | null
  indian_mobile: string | null
  preferred_language: Language
  primary_topics: string[]
  city: string | null
  state: string | null
  avatar_storage_path: string | null
  notification_preferences: UserNotificationPreferences
  created_at: string
  updated_at: string
}

export interface UserProfilePatch {
  full_name?: string | null
  indian_mobile?: string | null
  preferred_language?: Language
  primary_topics?: string[]
  city?: string | null
  state?: string | null
  avatar_storage_path?: string | null
  notification_preferences?: Partial<UserNotificationPreferences>
}

export type SupportTicketCategory = 'account' | 'billing' | 'case_help' | 'bug_report' | 'privacy_data' | 'other'
export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed'
export type SupportTicketPriority = 'low' | 'normal' | 'high' | 'urgent'

export interface SupportTicket {
  id: string
  owner_id: string
  case_id: string | null
  category: SupportTicketCategory
  subject: string
  message: string
  status: SupportTicketStatus
  priority: SupportTicketPriority
  attachment_paths: string[]
  metadata: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface CreateSupportTicketInput {
  category: SupportTicketCategory
  subject: string
  message: string
  priority?: SupportTicketPriority
  caseId?: string | null
  attachments?: File[]
  metadata?: Record<string, unknown>
}

function requireSupabase() {
  const cfg = backendConfig()
  if (cfg.mode !== 'supabase' || !cfg.url || !cfg.key) {
    throw new SafeAppError('auth_required')
  }
  return getSupabaseClient(cfg.url, cfg.key)
}

async function requireSignedInUser() {
  const sb = requireSupabase()
  const { data, error } = await sb.auth.getUser()
  if (error || !data.user || data.user.is_anonymous) {
    throw new SafeAppError('auth_required')
  }
  return { sb, user: data.user }
}

export function normalizeIndianMobile(input: string | null | undefined): string | null {
  if (!input || !input.trim()) return null
  const digits = input.replace(/\D/g, '')
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits
  if (!/^[6-9][0-9]{9}$/.test(ten)) {
    throw new SafeAppError('invalid_input', 'en', 'Enter a valid 10-digit Indian mobile number starting with 6-9.')
  }
  return `+91${ten}`
}

export async function getMyProfile(): Promise<UserProfile> {
  const { sb, user } = await requireSignedInUser()
  const { data, error } = await sb
    .from('nyay_user_profiles')
    .select(USER_PROFILE_COLUMNS)
    .eq('user_id', user.id)
    .maybeSingle()

  if (error) {
    throw toSafeError(error, 'profile_load_failed')
  }
  if (data) return data as UserProfile

  const { data: created, error: createErr } = await sb
    .from('nyay_user_profiles')
    .upsert(
      {
        user_id: user.id,
        email: user.email ?? null,
        full_name: typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : null,
      },
      { onConflict: 'user_id' },
    )
    .select(USER_PROFILE_COLUMNS)
    .single()

  if (createErr || !created) {
    throw toSafeError(createErr, 'profile_load_failed')
  }
  return created as UserProfile
}

export async function updateMyProfile(patch: UserProfilePatch): Promise<UserProfile> {
  const { sb, user } = await requireSignedInUser()
  const payload: Record<string, unknown> = {}

  if (patch.full_name !== undefined) payload.full_name = patch.full_name?.trim() || null
  if (patch.indian_mobile !== undefined) payload.indian_mobile = normalizeIndianMobile(patch.indian_mobile)
  if (patch.preferred_language !== undefined) payload.preferred_language = patch.preferred_language
  if (patch.primary_topics !== undefined) payload.primary_topics = patch.primary_topics
  if (patch.city !== undefined) payload.city = patch.city?.trim() || null
  if (patch.state !== undefined) payload.state = patch.state?.trim() || null
  if (patch.avatar_storage_path !== undefined) payload.avatar_storage_path = patch.avatar_storage_path
  if (patch.notification_preferences !== undefined) {
    const existing = await getMyProfile()
    payload.notification_preferences = {
      ...existing.notification_preferences,
      ...patch.notification_preferences,
    }
  }

  const { data, error } = await sb
    .from('nyay_user_profiles')
    .update(payload)
    .eq('user_id', user.id)
    .select(USER_PROFILE_COLUMNS)
    .single()

  if (error || !data) {
    throw toSafeError(error, 'profile_update_failed')
  }
  return data as UserProfile
}

export async function uploadMyAvatar(file: File): Promise<{
  profile: UserProfile
  fileRecord: PrivateFileRecord
  signedUrl: string
}> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Avatar must be a PNG, JPEG, or WebP image.')
  }
  const fileRecord = await uploadPrivateFile({
    bucket: 'nyay-user-uploads',
    purpose: 'avatar',
    file,
    upsert: true,
  })
  const profile = await updateMyProfile({ avatar_storage_path: fileRecord.storage_path })
  const signedUrl = await getPrivateFileSignedUrl('nyay-user-uploads', fileRecord.storage_path, 3600)
  return { profile, fileRecord, signedUrl }
}

export async function listMySupportTickets(): Promise<SupportTicket[]> {
  const { sb, user } = await requireSignedInUser()
  const { data, error } = await sb
    .from('nyay_support_tickets')
    .select(SUPPORT_TICKET_COLUMNS)
    .eq('owner_id', user.id)
    .order('created_at', { ascending: false })

  if (error) {
    throw toSafeError(error, 'ticket_load_failed')
  }
  return (data ?? []) as SupportTicket[]
}

export async function createSupportTicket(input: CreateSupportTicketInput): Promise<{
  ticket: SupportTicket
  uploadedFiles: PrivateFileRecord[]
}> {
  const subject = input.subject.trim()
  const message = input.message.trim()
  if (subject.length < 3 || subject.length > 200) {
    throw new SafeAppError('invalid_input', 'en', 'Subject must be between 3 and 200 characters.')
  }
  if (message.length < 5 || message.length > 5000) {
    throw new SafeAppError('invalid_input', 'en', 'Message must be between 5 and 5000 characters.')
  }

  const { sb, user } = await requireSignedInUser()
  const uploadedFiles: PrivateFileRecord[] = []

  if (input.attachments?.length) {
    for (const file of input.attachments) {
      const uploaded = await uploadPrivateFile({
        bucket: 'nyay-user-uploads',
        purpose: 'support_attachment',
        file,
        caseId: input.caseId ?? null,
      })
      uploadedFiles.push(uploaded)
    }
  }

  const { data, error } = await sb
    .from('nyay_support_tickets')
    .insert({
      owner_id: user.id,
      case_id: input.caseId ?? null,
      category: input.category,
      subject,
      message,
      priority: input.priority ?? 'normal',
      attachment_paths: uploadedFiles.map(f => f.storage_path),
      metadata: input.metadata ?? {},
    })
    .select(SUPPORT_TICKET_COLUMNS)
    .single()

  if (error || !data) {
    throw toSafeError(error, 'ticket_submit_failed')
  }

  const ticket = data as SupportTicket

  if (uploadedFiles.length > 0) {
    await sb
      .from('nyay_private_files')
      .update({ ticket_id: ticket.id })
      .in('id', uploadedFiles.map(f => f.id))
      .eq('owner_id', user.id)
  }

  return { ticket, uploadedFiles }
}

export async function closeSupportTicket(ticketId: string): Promise<SupportTicket> {
  const { sb, user } = await requireSignedInUser()
  const { data, error } = await sb
    .from('nyay_support_tickets')
    .update({ status: 'closed' })
    .eq('id', ticketId)
    .eq('owner_id', user.id)
    .select(SUPPORT_TICKET_COLUMNS)
    .single()

  if (error || !data) {
    throw toSafeError(error, 'ticket_close_failed')
  }
  return data as SupportTicket
}
