/** True when the text has the shape of an email address: one "@", text on
 *  both sides, and a dot in the domain part. It is a shape check only. The
 *  server decides whether the address is real. The Auth form uses it because
 *  the form sets noValidate, so the browser no longer checks the field. */
export function looksLikeEmail(text: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim())
}

/** Second-level domains that no person holds. RFC 2606 reserves them for
 *  documentation. */
const RESERVED_SECOND_LEVEL = ['example.com', 'example.org', 'example.net']
/** Top-level names that no person holds. RFC 2606 and RFC 6761 reserve them
 *  for examples and tests. */
const RESERVED_TOP_LEVEL = ['example', 'test', 'invalid']

/** True when the domain of the text is reserved for examples and tests. The
 *  text can be a whole address or a domain: the part after the last "@" is
 *  read. The Auth form refuses such an address before it sends a request, so
 *  the browser never offers to save a password for a made-up address (#1235). */
export function isReservedEmailDomain(text: string): boolean {
  const trimmed = text.trim()
  const at = trimmed.lastIndexOf('@')
  const domain = (at === -1 ? trimmed : trimmed.slice(at + 1)).toLowerCase().replace(/\.$/, '')
  if (!domain) return false
  const labels = domain.split('.')
  if (RESERVED_TOP_LEVEL.includes(labels[labels.length - 1]!)) return true
  return labels.length >= 2 && RESERVED_SECOND_LEVEL.includes(labels.slice(-2).join('.'))
}
