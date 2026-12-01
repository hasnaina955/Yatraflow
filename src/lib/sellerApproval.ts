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
 * server says its seller is not approved. Only an explicit false hides the buy button.
 * A missing answer keeps today's buy button. Checkout still refuses an unapproved seller.
 */
export function isNotForSale(p: { priced: boolean; unlocked: boolean; sellerApproved: boolean | undefined }): boolean {
  return p.priced && !p.unlocked && p.sellerApproved === false
}
