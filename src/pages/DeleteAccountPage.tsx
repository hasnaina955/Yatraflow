// ============ Delete account page ============
// The public account deletion page at /delete-account (J6, #1142). Google Play
// links to it. It reads no store data, so it renders for signed-out visitors too.
// The words live in src/lib/deleteAccountContent.ts.
import { PageHeader } from '../components/page/PageHeader'
import { PolicyArticle } from '../components/page/PolicyArticle'
import { DELETE_ACCOUNT_HEADING, DELETE_ACCOUNT_LEDE, DELETE_ACCOUNT_POLICY } from '../lib/deleteAccountContent'

export function DeleteAccountPage() {
  return (
    <div className="container page-enter yf-page privacy-page">
      <PageHeader headline={{ lead: DELETE_ACCOUNT_HEADING }} lede={DELETE_ACCOUNT_LEDE} />
      <PolicyArticle blocks={DELETE_ACCOUNT_POLICY} />
    </div>
  )
}
