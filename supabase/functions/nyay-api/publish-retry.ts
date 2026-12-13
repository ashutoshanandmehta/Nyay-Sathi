// The previous answer's background case-memory step can bump the case version while the next turn
// runs. Publishing writes no case memory, and that step only records facts from messages the new
// answer already saw, so the answer is saved once against the version the database reports.
// Any other error, or a second conflict, is returned unchanged.
export async function publishAgainstCurrentVersion<T extends {error: unknown}>(
  publish: (version: number) => PromiseLike<T>,
  expectedVersion: number,
): Promise<T> {
  const first = await publish(expectedVersion)
  const conflict = /CASE_VERSION_CONFLICT: Expected case version \d+, found (\d+)/
    .exec(String((first.error as {message?: string} | null)?.message ?? ''))
  return conflict ? await publish(Number(conflict[1])) : first
}
