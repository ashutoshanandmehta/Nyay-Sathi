import { describe, expect, it, vi } from 'vitest'
import { publishAgainstCurrentVersion } from '../../supabase/functions/nyay-api/publish-retry.ts'

describe('saving an answer while case memory moves on', () => {
  it('saves once more against the version the database reports', async () => {
    const publish = vi.fn(async (version: number) => version === 0
      ? {data: null, error: {message: 'CASE_VERSION_CONFLICT: Expected case version 0, found 1'}}
      : {data: {assistant_message: {id: 'm'}}, error: null})
    const response = await publishAgainstCurrentVersion(publish, 0)
    expect(publish.mock.calls.map(([version]) => version)).toEqual([0, 1])
    expect(response.error).toBeNull()
  })

  it('does not retry other failures', async () => {
    const publish = vi.fn(async () => ({data: null, error: {message: 'Direct-stream lease is no longer active'}}))
    await publishAgainstCurrentVersion(publish, 0)
    expect(publish).toHaveBeenCalledTimes(1)
  })

  it('returns a second conflict unchanged', async () => {
    const publish = vi.fn(async (version: number) => ({data: null, error: {message: `CASE_VERSION_CONFLICT: Expected case version ${version}, found ${version + 1}`}}))
    const response = await publishAgainstCurrentVersion(publish, 0)
    expect(publish).toHaveBeenCalledTimes(2)
    expect((response.error as {message: string}).message).toContain('found 2')
  })
})
