import { describe, expect, it } from 'vitest'
import {
  getLocalizedError,
  getSafeErrorMessage,
  mapHttpStatusToErrorCode,
  SafeAppError,
  toSafeError,
} from './errors'

describe('centralized bilingual safe error handling', () => {
  it('maps HTTP status codes and server codes without exposing raw backend text', () => {
    expect(mapHttpStatusToErrorCode(401)).toBe('auth_required')
    expect(mapHttpStatusToErrorCode(403)).toBe('forbidden')
    expect(mapHttpStatusToErrorCode(429)).toBe('rate_limited')
    expect(mapHttpStatusToErrorCode(500)).toBe('service_unavailable')
    expect(mapHttpStatusToErrorCode(400, 'transfer_failed')).toBe('transfer_failed')
    expect(mapHttpStatusToErrorCode(400, 'pg_constraint_violation_xyz')).toBe('invalid_input')
  })

  it('never leaks raw Postgres, RLS, or storage details in English or Hindi', () => {
    const rawDbErr = new Error('new row violates row-level security policy for table "nyay_private_files"')
    const safeEn = getSafeErrorMessage(rawDbErr, 'en', 'storage_upload_failed')
    const safeHi = getSafeErrorMessage(rawDbErr, 'hi', 'storage_upload_failed')

    expect(safeEn).toBe(getLocalizedError('storage_upload_failed', 'en'))
    expect(safeEn).not.toContain('nyay_private_files')
    expect(safeEn).not.toContain('row-level security')

    expect(safeHi).toBe(getLocalizedError('storage_upload_failed', 'hi'))
    expect(safeHi).toContain('फ़ाइल')
    expect(safeHi).not.toContain('nyay_private_files')
  })

  it('preserves SafeAppError codes across localization boundaries', () => {
    const err = toSafeError(new Error('JWT expired'), 'request_failed')
    expect(err).toBeInstanceOf(SafeAppError)
    expect(err.code).toBe('auth_required')
    expect(getSafeErrorMessage(err, 'hi')).toContain('Gmail')
  })
})
