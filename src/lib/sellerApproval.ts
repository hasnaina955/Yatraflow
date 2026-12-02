// #1103: the public page's buy decision. The server computes seller_approved
// (public.get_public_seller_approved). The page only reads that answer, so these
// helpers stay pure and the node suite can test them.

/** Reads the server answer. Only a literal true or false counts. Anything else is no answer. */
export function parseSellerApproved(data: unknown): boolean | undefined {
  if (data === true) return true
  if (data === false) return false
  return undefined
}

/**
 * Not for sale right now: the guide is priced, the viewer has not unlocked it, and the
 * server has not approved its seller. The purchase action needs an EXPLICIT true, so a
 * pending read, a timeout and a failed RPC all hide it. The earlier rule hid only on a
 * literal false, which left the button on screen until the answer arrived and left it
 * there for good when the answer never did (#1103). Checkout refuses an unapproved seller
 * either way; this stops the buyer reaching a dead end.
 */
export function isNotForSale(p: { priced: boolean; unlocked: boolean; sellerApproved: boolean | undefined }): boolean {
  return p.priced && !p.unlocked && p.sellerApproved !== true
}

/**
 * Whether the page can say "Not for sale right now." A pending read and a failed read also
 * hide the button, but they are not the same fact: saying the guide is not for sale while
 * the answer is still in flight would tell an approved seller's buyer something untrue.
 * Only a resolved false earns the sentence.
 */
export function isConfirmedNotForSale(sellerApproved: boolean | undefined): boolean {
  return sellerApproved === false
}
