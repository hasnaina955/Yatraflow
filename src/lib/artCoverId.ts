// ============ Artwork cover URL — the scene id, and nothing else ============
// A generated-art cover is stored as `https://<origin>/art/<id>.webp`, so a
// stored URL alone cannot say whether the traveller chose a photo or the app
// chose a scene. This module answers only the second question: is this URL one
// of our scene addresses, and which id does it name?
//
// It reads no manifest and imports nothing. `artCover.ts` adds the manifest
// check (the id must still exist), and `regionArt.ts` uses the bare answer to
// keep an old scene from outranking the trip's current artwork. Keeping the
// pattern here means those two modules never disagree about what a scene URL
// looks like, and neither has to import the other.
const ART_PATH_RE = /\/art\/([a-z0-9][a-z0-9-]*)\.webp(?:[?#]\S*)?$/i

/** The scene id inside a generated-art cover URL, or null for every other URL. */
export function artIdFromUrl(url: string | null | undefined): string | null {
  const value = (url ?? '').trim()
  if (!/^https:\/\/\S+$/.test(value)) return null
  return ART_PATH_RE.exec(value)?.[1] ?? null
}
