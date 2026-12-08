// ============ Contact page ============
// The public contact page at /contact. It reads no store data, so it renders
// for signed-out visitors too. The words live in src/lib/contactContent.ts.
import { PageHeader } from '../components/page/PageHeader'
import { PolicyArticle } from '../components/page/PolicyArticle'
import { CONTACT_HEADING, CONTACT_LEDE, CONTACT_POLICY } from '../lib/contactContent'

export function ContactPage() {
  return (
    <div className="container page-enter yf-page privacy-page">
      <PageHeader headline={{ lead: CONTACT_HEADING }} lede={CONTACT_LEDE} />
      <PolicyArticle blocks={CONTACT_POLICY} />
    </div>
  )
}
