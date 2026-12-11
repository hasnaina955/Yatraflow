// ============ The public delete account page (/delete-account, J6 slice 5) ============
// Google Play links to this page from the data deletion field, so it must be
// public, prerendered and in the sitemap. Its words must match what the
// deletion does (supabase/migrations/20261210_account_deletion.sql).
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { pageMeta } from '../src/lib/pageTitle'
import { STATIC_PAGES } from '../src/prerender/static-pages'
import { ROUTE_TABLE } from '../src/lib/routeTable'
import { DELETE_ACCOUNT_POLICY, DELETION_RECORD_YEARS } from '../src/lib/deleteAccountContent'
import { SELLER_KEEP_LINE } from '../src/lib/accountDeletion'

const read = (rel: string) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const app = read('src/App.tsx')
const text = DELETE_ACCOUNT_POLICY.map(block =>
  'text' in block ? block.text : 'lines' in block ? block.lines.join('\n') : 'items' in block ? block.items.join('\n') : '').join('\n')

describe('the /delete-account route', () => {
  it('is public, in the route table and served by a rewrite', () => {
    expect(app).toContain("parts[0] === 'delete-account'")
    expect(app).toContain('<DeleteAccountPage />')
    expect(ROUTE_TABLE).toContain('/delete-account')
    expect(read('vercel.json')).toContain('"/delete-account/index.html"')
    expect(read('public/sw.js')).toContain("'/delete-account', '/delete-account/', '/delete-account/index.html'")
  })

  it('is prerendered with its own title and description, and listed in the sitemap', () => {
    expect(STATIC_PAGES.map(page => page.slug)).toContain('delete-account')
    const meta = pageMeta(['delete-account'])
    expect(meta.title).toBe('Delete your account · YatraFlow')
    expect(meta.description?.length ?? 0).toBeGreaterThan(40)
    expect(read('api/_sitemap.js')).toContain('${origin}/delete-account')
  })

  it('is linked from the footer and from the privacy policy', () => {
    expect(app).toContain("appLink('/delete-account')")
    expect(read('src/lib/privacyContent.ts')).toContain('https://www.yatraflow.in/delete-account')
  })
})

describe('the page words', () => {
  it('gives the in-app steps that match the Profile card labels', () => {
    expect(text).toContain('Open **Profile**, then go to the **Account** section.')
    expect(text).toContain('Select **Delete account**.')
    expect(text).toContain('select **Delete my account**')
    const card = read('src/components/profile/DeleteAccountCard.tsx')
    expect(card).toContain('Delete account')
    expect(card).toContain("'Delete my account'")
    expect(card).toContain('label="Account email"')
  })

  it('gives the email route and a response time', () => {
    expect(text).toContain('privacy@yatraflow.in')
    expect(text).toContain('We reply within 30 days.')
  })

  it('says what is kept and why, with the deletion record period from the migration', () => {
    const migration = read('supabase/migrations/20261210_account_deletion.sql')
    expect(migration).toContain(`interval '${DELETION_RECORD_YEARS} years'`)
    expect(text).toContain(`we keep a short record for ${DELETION_RECORD_YEARS} years`)
    expect(text).toContain('Order records:')
    expect(text).toContain('Plans you sold:')
    expect(text).toContain('Cover pictures:')
    // The page and the card agree on what a seller keeps.
    expect(SELLER_KEEP_LINE).toContain('Plans you sold stay for the buyers who paid')
  })

  it('names the two accounts that the button refuses', () => {
    expect(text).toContain('An admin account, or an approved seller account, cannot use the button.')
  })
})
