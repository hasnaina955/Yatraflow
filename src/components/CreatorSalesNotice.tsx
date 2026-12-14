/** The one switch that keeps creator selling closed. Flip it to reopen the
 *  Earnings tab, the net KPI and the payout line in the creator hub. */
export const CREATOR_SELLING_LOCKED = true

export function CreatorSalesNotice() {
  if (!CREATOR_SELLING_LOCKED) return null

  return (
    <section className="hub-note cr-sales-notice" aria-labelledby="creator-sales-notice">
      <h2 id="creator-sales-notice" className="cr-sales-notice__title">Selling your plans is coming soon</h2>
      <p>You can publish free routes today. We will announce paid plans here when the tax and legal work is complete.</p>
    </section>
  )
}
