// ============ Privacy policy page ============
// The public privacy policy at /privacy. It reads no store data, so it renders for
// signed-out visitors too. App.tsx answers it before the signed-in switch, beside the
// DMCA page. The words live in src/lib/privacyContent.ts.
import { PageHeader } from '../components/page/PageHeader'
import { PolicyArticle } from '../components/page/PolicyArticle'
import { PRIVACY_HEADING, PRIVACY_POLICY, PRIVACY_UPDATED } from '../lib/privacyContent'

/** The privacy policy page. It takes no props, so the prerender can render it as is. */
export function PrivacyPage() {
  return (
    <div className="container page-enter yf-page privacy-page">
      <PageHeader headline={{ lead: PRIVACY_HEADING }} lede={PRIVACY_UPDATED} />
      <PolicyArticle blocks={PRIVACY_POLICY} />
    </div>
  )
}
