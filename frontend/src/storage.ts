import { backendConfig } from './backend'
import { SafeAppError, toSafeError } from './errors'
import { getSupabaseClient } from './supabase-session'

const PRIVATE_FILE_COLUMNS =
  'id,owner_id,bucket_id,storage_path,purpose,case_id,document_id,ticket_id,filename,mime_type,byte_length,sha256,created_at,updated_at'

export type PrivateBucketId = 'nyay-case-evidence' | 'nyay-user-uploads'
export type PrivateFilePurpose = 'case_evidence' | 'avatar' | 'support_attachment' | 'case_export'

export interface PrivateFileRecord {
  id: string
  owner_id: string
  bucket_id: PrivateBucketId
  storage_path: string
  purpose: PrivateFilePurpose
  case_id: string | null
  document_id: string | null
  ticket_id: string | null
  filename: string
  mime_type: string
  byte_length: number
  sha256: string | null
  metadata: Record<string, unknown>
  created_at: string
  updated_at: string
}

export const PRIVATE_BUCKET_RULES: Record<
  PrivateBucketId,
  { maxBytes: number; allowedMimeTypes: readonly string[] }
> = {
  'nyay-case-evidence': {
    maxBytes: 15 * 1024 * 1024, // 15 MB
    allowedMimeTypes: [
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'text/plain',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ],
  },
  'nyay-user-uploads': {
    maxBytes: 10 * 1024 * 1024, // 10 MB
    allowedMimeTypes: [
      'image/png',
      'image/jpeg',
      'image/webp',
      'application/pdf',
      'text/plain',
    ],
  },
}

function requireSupabase() {
  const cfg = backendConfig()
  if (cfg.mode !== 'supabase' || !cfg.url || !cfg.key) {
    throw new SafeAppError('storage_unavailable')
  }
  return getSupabaseClient(cfg.url, cfg.key)
}

async function requireSignedInUserId(): Promise<string> {
  const sb = requireSupabase()
  const { data, error } = await sb.auth.getUser()
  if (error || !data.user || data.user.is_anonymous) {
    throw new SafeAppError('auth_required')
  }
  return data.user.id
}

export function sanitizeStorageFilename(filename: string): string {
  const base = filename.split(/[\\/]/).pop()?.trim() || 'file'
  const cleaned = base
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '.')
    .replace(/^[._-]+/, '')
  return (cleaned || 'file').slice(0, 140)
}

export function validatePrivateFile(file: File, bucket: PrivateBucketId): void {
  const rules = PRIVATE_BUCKET_RULES[bucket]
  if (!file || file.size <= 0) {
    throw new SafeAppError('upload_empty')
  }
  if (file.size > rules.maxBytes) {
    const mb = Math.round(rules.maxBytes / (1024 * 1024))
    throw new SafeAppError('upload_too_large', 'en', `This file is too large (maximum ${mb} MB). Please upload a smaller file.`)
  }
  const mime = file.type || 'application/octet-stream'
  if (!rules.allowedMimeTypes.includes(mime)) {
    const allowed = bucket === 'nyay-case-evidence' ? 'PDF, PNG, JPEG, WebP, TXT, or DOCX' : 'PDF, PNG, JPEG, WebP, or TXT'
    throw new SafeAppError('unsupported_file_type', 'en', `This file format is not supported. Allowed types: ${allowed}.`)
  }
}

export async function computeFileSha256(file: File): Promise<string | null> {
  try {
    if (typeof crypto === 'undefined' || !crypto.subtle) return null
    const buf = typeof file.arrayBuffer === 'function'
      ? await file.arrayBuffer()
      : await new Response(file).arrayBuffer()
    const digest = await crypto.subtle.digest('SHA-256', buf)
    return Array.from(new Uint8Array(digest))
      .map(b => b.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return null
  }
}

export async function uploadPrivateFile(params: {
  bucket: PrivateBucketId
  purpose: PrivateFilePurpose
  file: File
  caseId?: string | null
  documentId?: string | null
  ticketId?: string | null
  metadata?: Record<string, unknown>
  upsert?: boolean
}): Promise<PrivateFileRecord> {
  validatePrivateFile(params.file, params.bucket)
  const sb = requireSupabase()
  const userId = await requireSignedInUserId()

  const safeName = sanitizeStorageFilename(params.file.name)
  const uniquePrefix = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

  const subFolder = params.caseId
    ? `${params.purpose}/${params.caseId}`
    : params.ticketId
      ? `${params.purpose}/${params.ticketId}`
      : params.purpose

  // First path segment MUST equal auth.uid() to satisfy storage.objects RLS
  const storagePath = `${userId}/${subFolder}/${uniquePrefix}-${safeName}`
  const sha256 = await computeFileSha256(params.file)
  const mimeType = params.file.type || 'application/octet-stream'

  const { error: uploadError } = await sb.storage
    .from(params.bucket)
    .upload(storagePath, params.file, {
      contentType: mimeType,
      upsert: Boolean(params.upsert),
    })

  if (uploadError) {
    throw toSafeError(uploadError, 'storage_upload_failed')
  }

  const { data, error: dbError } = await sb
    .from('nyay_private_files')
    .insert({
      owner_id: userId,
      bucket_id: params.bucket,
      storage_path: storagePath,
      purpose: params.purpose,
      case_id: params.caseId ?? null,
      document_id: params.documentId ?? null,
      ticket_id: params.ticketId ?? null,
      filename: params.file.name || safeName,
      mime_type: mimeType,
      byte_length: params.file.size,
      sha256,
      metadata: params.metadata ?? {},
    })
    .select(PRIVATE_FILE_COLUMNS)
    .single()

  if (dbError || !data) {
    // Roll back Storage object so we never leave orphaned private blobs
    await sb.storage.from(params.bucket).remove([storagePath]).catch(() => undefined)
    throw toSafeError(dbError, 'storage_upload_failed')
  }

  return data as PrivateFileRecord
}

export async function getPrivateFileSignedUrl(
  bucket: PrivateBucketId,
  storagePath: string,
  expiresInSeconds = 300,
): Promise<string> {
  const sb = requireSupabase()
  await requireSignedInUserId()
  const ttl = Math.max(30, Math.min(3600, Math.floor(expiresInSeconds)))
  const { data, error } = await sb.storage.from(bucket).createSignedUrl(storagePath, ttl)
  if (error || !data?.signedUrl) {
    throw toSafeError(error, 'storage_link_failed')
  }
  return data.signedUrl
}

export async function listMyPrivateFiles(filters?: {
  purpose?: PrivateFilePurpose
  caseId?: string
  ticketId?: string
}): Promise<PrivateFileRecord[]> {
  const sb = requireSupabase()
  const userId = await requireSignedInUserId()
  let query = sb
    .from('nyay_private_files')
    .select(PRIVATE_FILE_COLUMNS)
    .eq('owner_id', userId)
    .order('created_at', { ascending: false })

  if (filters?.purpose) query = query.eq('purpose', filters.purpose)
  if (filters?.caseId) query = query.eq('case_id', filters.caseId)
  if (filters?.ticketId) query = query.eq('ticket_id', filters.ticketId)

  const { data, error } = await query
  if (error) {
    throw toSafeError(error, 'storage_list_failed')
  }
  return (data ?? []) as PrivateFileRecord[]
}

export async function deletePrivateFile(file: Pick<PrivateFileRecord, 'id' | 'bucket_id' | 'storage_path'>): Promise<void> {
  const sb = requireSupabase()
  const userId = await requireSignedInUserId()

  const { error: storageError } = await sb.storage.from(file.bucket_id).remove([file.storage_path])
  if (storageError) {
    throw toSafeError(storageError, 'storage_delete_failed')
  }

  const { error: dbError } = await sb
    .from('nyay_private_files')
    .delete()
    .eq('id', file.id)
    .eq('owner_id', userId)

  if (dbError) {
    throw toSafeError(dbError, 'storage_delete_failed')
  }
}
