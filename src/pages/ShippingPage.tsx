// ============ Shipping and Delivery Policy page ============
// The public shipping policy at /shipping. It reads no store data, so it renders
// for signed-out visitors too. The words live in src/lib/shippingContent.ts.
import { PageHeader } from '../components/page/PageHeader'
import { PolicyArticle } from '../components/page/PolicyArticle'
import { SHIPPING_HEADING, SHIPPING_POLICY, SHIPPING_UPDATED } from '../lib/shippingContent'

export function ShippingPage() {
  return (
    <div className="container page-enter yf-page privacy-page">
      <PageHeader headline={{ lead: SHIPPING_HEADING }} lede={SHIPPING_UPDATED} />
      <PolicyArticle blocks={SHIPPING_POLICY} />
    </div>
  )
}
