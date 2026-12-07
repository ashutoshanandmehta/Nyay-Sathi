import { afterEach, describe, expect, it, vi } from 'vitest'
import * as backend from './backend'
import * as supabaseSession from './supabase-session'
import {
  deletePrivateFile,
  getPrivateFileSignedUrl,
  sanitizeStorageFilename,
  uploadPrivateFile,
  validatePrivateFile,
} from './storage'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('private file storage client', () => {
  it('sanitizes filenames safely against path traversal and special chars', () => {
    expect(sanitizeStorageFilename('../../etc/passwd')).toBe('passwd')
    expect(sanitizeStorageFilename('Invoice #123 (Final).pdf')).toBe('Invoice__123__Final_.pdf')
    expect(sanitizeStorageFilename('...hidden.png')).toBe('hidden.png')
  })

  it('rejects empty, oversized, or disallowed MIME files without exposing internal bucket names', () => {
    const empty = new File([], 'empty.pdf', { type: 'application/pdf' })
    expect(() => validatePrivateFile(empty, 'nyay-case-evidence')).toThrow(/empty/i)

    const exe = new File(['abc'], 'payload.exe', { type: 'application/x-msdownload' })
    expect(() => validatePrivateFile(exe, 'nyay-case-evidence')).toThrow(/file format is not supported/i)

    const oversized = new File([new Uint8Array(16 * 1024 * 1024)], 'huge.pdf', { type: 'application/pdf' })
    try {
      validatePrivateFile(oversized, 'nyay-case-evidence')
      expect.fail('Expected oversized file to throw')
    } catch (err) {
      expect((err as Error).message).toMatch(/too large/i)
      expect((err as Error).message).not.toContain('nyay-case-evidence')
    }

    const valid = new File(['invoice'], 'receipt.pdf', { type: 'application/pdf' })
    expect(() => validatePrivateFile(valid, 'nyay-case-evidence')).not.toThrow()
  })

  it('uploads under {uid}/... prefix and rolls back storage blob if metadata insert fails', async () => {
    vi.spyOn(backend, 'backendConfig').mockReturnValue({
      mode: 'supabase',
      url: 'https://example.supabase.co',
      key: 'sb_publishable_test',
    })

    const upload = vi.fn().mockResolvedValue({ error: null })
    const remove = vi.fn().mockResolvedValue({ error: null })
    const single = vi.fn().mockResolvedValue({ data: null, error: { message: 'RLS denied' } })
    const select = vi.fn().mockReturnValue({ single })
    const insert = vi.fn().mockReturnValue({ select })

    vi.spyOn(supabaseSession, 'getSupabaseClient').mockReturnValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-123', is_anonymous: false } },
          error: null,
        }),
      },
      storage: { from: vi.fn().mockReturnValue({ upload, remove }) },
      from: vi.fn().mockReturnValue({ insert }),
    } as never)

    const file = new File(['receipt data'], 'receipt.pdf', { type: 'application/pdf' })
    await expect(
      uploadPrivateFile({
        bucket: 'nyay-case-evidence',
        purpose: 'case_evidence',
        file,
        caseId: 'case-9',
      }),
    ).rejects.toThrow('Could not upload your file right now. Please try again.')

    expect(upload).toHaveBeenCalledTimes(1)
    const uploadedPath = upload.mock.calls[0][0] as string
    expect(uploadedPath.startsWith('user-123/case_evidence/case-9/')).toBe(true)
    expect(remove).toHaveBeenCalledWith([uploadedPath])
  })

  it('creates short-lived signed URLs and deletes both blob and metadata', async () => {
    vi.spyOn(backend, 'backendConfig').mockReturnValue({
      mode: 'supabase',
      url: 'https://example.supabase.co',
      key: 'sb_publishable_test',
    })

    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: 'https://example.supabase.co/storage/v1/object/sign/nyay-case-evidence/x?token=abc' },
      error: null,
    })
    const remove = vi.fn().mockResolvedValue({ error: null })
    const eqOwner = vi.fn().mockResolvedValue({ error: null })
    const eqId = vi.fn().mockReturnValue({ eq: eqOwner })
    const del = vi.fn().mockReturnValue({ eq: eqId })

    vi.spyOn(supabaseSession, 'getSupabaseClient').mockReturnValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-123', is_anonymous: false } },
          error: null,
        }),
      },
      storage: { from: vi.fn().mockReturnValue({ createSignedUrl, remove }) },
      from: vi.fn().mockReturnValue({ delete: del }),
    } as never)

    const url = await getPrivateFileSignedUrl('nyay-case-evidence', 'user-123/case_evidence/a.pdf', 300)
    expect(url).toContain('token=abc')
    expect(createSignedUrl).toHaveBeenCalledWith('user-123/case_evidence/a.pdf', 300)

    await deletePrivateFile({
      id: 'file-1',
      bucket_id: 'nyay-case-evidence',
      storage_path: 'user-123/case_evidence/a.pdf',
    })
    expect(remove).toHaveBeenCalledWith(['user-123/case_evidence/a.pdf'])
    expect(eqId).toHaveBeenCalledWith('id', 'file-1')
    expect(eqOwner).toHaveBeenCalledWith('owner_id', 'user-123')
  })
})
