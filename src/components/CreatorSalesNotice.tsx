export const CREATOR_SALES_PAUSED = true

export function CreatorSalesNotice() {
  if (!CREATOR_SALES_PAUSED) return null

  return (
    <section className="hub-note" aria-labelledby="creator-sales-notice">
      <h2 id="creator-sales-notice">Creator sales are paused</h2>
      <p>YatraFlow is the only seller of paid itineraries for now. We paused creator sales while we complete our tax and legal setup. You can still make a creator profile and publish free plans. We will post an update here when creator sales open again.</p>
    </section>
  )
}
