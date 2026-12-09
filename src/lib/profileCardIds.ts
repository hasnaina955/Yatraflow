/**
 * Member ids whose public profile card the client has not seen yet.
 *
 * @example
 * missingCardIds(['a', 'b', 'a', ''], new Set(['b'])) // => ['a']
 */
export function missingCardIds(memberIds: readonly string[], knownIds: ReadonlySet<string>): string[] {
  const seen = new Set<string>()
  const missing: string[] = []
  for (const id of memberIds) {
    if (!id || !id.trim() || knownIds.has(id) || seen.has(id)) continue
    seen.add(id)
    missing.push(id)
  }
  return missing
}
