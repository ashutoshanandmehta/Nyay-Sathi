import { afterEach, describe, expect, it, vi } from 'vitest'
import * as backend from './backend'
import * as supabaseSession from './supabase-session'
import { createSupportTicket, getMyProfile, normalizeIndianMobile } from './db'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('database helpers (profiles and support tickets)', () => {
  it('normalizes valid Indian mobile numbers and rejects invalid ones', () => {
    expect(normalizeIndianMobile('98765 43210')).toBe('+919876543210')
    expect(normalizeIndianMobile('+91 98765-43210')).toBe('+919876543210')
    expect(normalizeIndianMobile('')).toBeNull()
    expect(() => normalizeIndianMobile('1234567890')).toThrow(/valid 10-digit Indian mobile/i)
  })

  it('loads the signed-in user profile from nyay_user_profiles', async () => {
    vi.spyOn(backend, 'backendConfig').mockReturnValue({
      mode: 'supabase',
      url: 'https://example.supabase.co',
      key: 'sb_publishable_test',
    })

    const fakeProfile = {
      user_id: 'user-1',
      email: 'nyaysathi.ai@gmail.com',
      full_name: 'Aarav',
      indian_mobile: '+919876543210',
      preferred_language: 'hi',
      primary_topics: ['upi'],
      city: 'Bengaluru',
      state: 'Karnataka',
      avatar_storage_path: null,
      notification_preferences: { email_updates: true, case_reminders: true },
      created_at: '2026-12-07T00:00:00Z',
      updated_at: '2026-12-07T00:00:00Z',
    }
    const maybeSingle = vi.fn().mockResolvedValue({ data: fakeProfile, error: null })
    const eq = vi.fn().mockReturnValue({ maybeSingle })
    const select = vi.fn().mockReturnValue({ eq })

    vi.spyOn(supabaseSession, 'getSupabaseClient').mockReturnValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-1', email: 'nyaysathi.ai@gmail.com', is_anonymous: false } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({ select }),
    } as never)

    const profile = await getMyProfile()
    expect(profile.email).toBe('nyaysathi.ai@gmail.com')
    expect(eq).toHaveBeenCalledWith('user_id', 'user-1')
  })

  it('validates support ticket subject/message and inserts into nyay_support_tickets', async () => {
    await expect(
      createSupportTicket({ category: 'bug_report', subject: 'Hi', message: 'Valid body text' }),
    ).rejects.toThrow(/Subject must be/i)

    vi.spyOn(backend, 'backendConfig').mockReturnValue({
      mode: 'supabase',
      url: 'https://example.supabase.co',
      key: 'sb_publishable_test',
    })

    const fakeTicket = {
      id: 't-1',
      owner_id: 'user-1',
      case_id: null,
      category: 'case_help',
      subject: 'UPI refund stuck for 12 days',
      message: 'My bank has not reversed the failed transaction yet.',
      status: 'open',
      priority: 'normal',
      attachment_paths: [],
      metadata: {},
      created_at: '2026-12-07T00:00:00Z',
      updated_at: '2026-12-07T00:00:00Z',
    }
    const single = vi.fn().mockResolvedValue({ data: fakeTicket, error: null })
    const select = vi.fn().mockReturnValue({ single })
    const insert = vi.fn().mockReturnValue({ select })

    vi.spyOn(supabaseSession, 'getSupabaseClient').mockReturnValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: 'user-1', email: 'nyaysathi.ai@gmail.com', is_anonymous: false } },
          error: null,
        }),
      },
      from: vi.fn().mockReturnValue({ insert }),
    } as never)

    const res = await createSupportTicket({
      category: 'case_help',
      subject: 'UPI refund stuck for 12 days',
      message: 'My bank has not reversed the failed transaction yet.',
    })
    expect(res.ticket.id).toBe('t-1')
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        owner_id: 'user-1',
        category: 'case_help',
        subject: 'UPI refund stuck for 12 days',
      }),
    )
  })
})
