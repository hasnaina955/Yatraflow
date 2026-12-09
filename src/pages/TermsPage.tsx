// ============ Terms and Conditions page ============
// The public terms at /terms. It reads no store data, so it renders for
// signed-out visitors too. The words live in src/lib/termsContent.ts.
import { PageHeader } from '../components/page/PageHeader'
import { PolicyArticle } from '../components/page/PolicyArticle'
import { TERMS_HEADING, TERMS_POLICY, TERMS_UPDATED } from '../lib/termsContent'

export function TermsPage() {
  return (
    <div className="container page-enter yf-page privacy-page">
      <PageHeader headline={{ lead: TERMS_HEADING }} lede={TERMS_UPDATED} />
      <PolicyArticle blocks={TERMS_POLICY} />
    </div>
  )
}
