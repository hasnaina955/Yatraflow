/** The one switch that keeps creator selling closed. Flip it to reopen the
 *  Earnings tab, the net KPI and the payout line in the creator hub. */
export const CREATOR_SELLING_LOCKED = true

export function CreatorSalesNotice() {
  if (!CREATOR_SELLING_LOCKED) return null

  return (
    <section className="hub-note cr-sales-notice" aria-labelledby="creator-sales-notice">
      <h2 id="creator-sales-notice" className="cr-sales-notice__title">Selling your plans is coming soon</h2>
      <p>Soon you can sell your trip plans on YatraFlow. We are finishing our tax and legal setup first. Today you can make a creator profile and publish free plans. We will post an update here when selling opens.</p>
    </section>
  )
}
