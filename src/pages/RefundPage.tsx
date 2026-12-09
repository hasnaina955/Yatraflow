// ============ Refund and Cancellation Policy page ============
// The public refund policy at /refund. It reads no store data, so it renders
// for signed-out visitors too. The words live in src/lib/refundContent.ts.
import { PageHeader } from '../components/page/PageHeader'
import { PolicyArticle } from '../components/page/PolicyArticle'
import { REFUND_HEADING, REFUND_POLICY, REFUND_UPDATED } from '../lib/refundContent'

export function RefundPage() {
  return (
    <div className="container page-enter yf-page privacy-page">
      <PageHeader headline={{ lead: REFUND_HEADING }} lede={REFUND_UPDATED} />
      <PolicyArticle blocks={REFUND_POLICY} />
    </div>
  )
}
