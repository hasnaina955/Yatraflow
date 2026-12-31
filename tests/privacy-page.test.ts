// ============ The privacy policy page (/privacy) ============
// Source pins for the public policy: its route, its words, the links that reach it,
// and its place in the prerender list and the sitemap. The words live in
// src/lib/privacyContent.ts, so the text checks read that file with the page.
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { pageMeta } from '../src/lib/pageTitle'
import { PRIVACY_POLICY, PRIVACY_UPDATED } from '../src/lib/privacyContent'

const read = (rel: string) => readFileSync(new URL('../' + rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

const app = read('src/App.tsx')
const page = read('src/pages/PrivacyPage.tsx') + read('src/lib/privacyContent.ts') + read('src/components/page/PolicyArticle.tsx')
const auth = read('src/pages/Auth.tsx')

describe('the /privacy route', () => {
  it('is answered before the signed-in switch, beside the DMCA page', () => {
    expect(app).toContain("parts[0] === 'privacy'")
    expect(app).toContain('<PrivacyPage />')
  })

  it('is in the route table and served by a rewrite', () => {
    expect(read('src/lib/routeTable.ts')).toContain("'/privacy',")
    expect(read('vercel.json')).toContain('"/privacy/index.html"')
  })

  it('paints at once as static copy, with no loader', () => {
    expect(app).toContain("'updates', 'privacy', 'terms', 'refund', 'contact', 'shipping', 'delete-account'])")
  })

  it('has its own title and a meta description', () => {
    const meta = pageMeta(['privacy'])
    expect(meta.title).toBe('Privacy Policy · YatraFlow')
    expect(meta.description).toBeTruthy()
  })
})

describe('the policy text', () => {
  it('carries the contact address, the date and the Google limited-use line', () => {
    expect(page).toContain('privacy@yatraflow.in')
    expect(PRIVACY_UPDATED).toBe('Last updated: 31 December 2026')
    expect(page).toContain('Limited Use')
  })

  it('says that Brevo sends product updates, each with an unsubscribe link', () => {
    expect(page).toContain('We can send you product updates and YatraFlow news at your account email.')
    expect(page).toContain('Each of these emails has an unsubscribe link.')
    expect(page).toContain('Brevo sends these emails for us.')
    expect(page).toContain("['Brevo', 'Sends product update emails and our sign-up alerts', 'Your name and email address; sign-up time, sign-in method and campaign link; whether you open an email or click a link']")
  })

  it('says that a sign-up alert goes to us through Brevo, with its fields', () => {
    expect(page).toContain('Brevo also sends us an alert when someone signs up.')
    expect(page).toContain('The alert holds your name, email, sign-up time, sign-in method and campaign link.')
  })

  it('keeps the promise about a sold plan in one piece', () => {
    expect(page).toContain('so the buyer keeps what they paid for. We remove your name, picture and profile from it, and other members lose access to that trip.')
  })

  it('names product updates wherever it says what the email address is for', () => {
    expect(page).toContain('You use these to sign in. We also send product updates to this address.')
    expect(page).toContain('We collect what we need to run your account, plan your trips and send our emails.')
    expect(page).not.toContain('plan your trips. Nothing more.')
  })

  it('leaves a space between two sentences', () => {
    const text = PRIVACY_POLICY.flatMap((block) => {
      if (block.kind === 'p') return [...block.lines]
      if (block.kind === 'ul') return [...block.items]
      if (block.kind === 'table') return block.rows.flat()
      return [block.text]
    })
    expect(text.filter(line => /[a-z]\.[A-Z]/.test(line))).toEqual([])
  })

  it('names the sign-up alert where it says what Google data is for', () => {
    expect(page).toContain('sign you in, tell us that you signed up and send you the emails in this policy.')
  })

  it('tells an existing account what changed, before it agrees', () => {
    expect(read('src/components/PrivacyAcceptancePrompt.tsx')).toContain('The new version covers Ola Maps for road routes and product update emails, which you can unsubscribe from. We keep a record of the version you accept.')
  })

  it('covers the email use in the consent words and in the Google data words', () => {
    expect(page).toContain('It also includes product updates by email. You can unsubscribe from them at any time.')
    expect(page).not.toContain('only to create your YatraFlow account and sign you in.')
    expect(page).toContain('We remove your address from our email list before we send the next update.')
  })

  it('keeps order records in unlinked form after an account deletion', () => {
    expect(page).toContain('we keep order and payment records, even after you delete your account')
    expect(page).toContain('The records hold the amount, currency, item reference, payment status and Razorpay IDs')
    expect(page).toContain('We keep your order records in unlinked form')
    expect(page).toContain('they hold no `user_id`, email or name')
    expect(page).toContain('The DPDP Act (s. 8(7)(a)) allows us to keep data')
  })

  it('says that no scheduled backups exist, because the hosted project is on the free plan (#781)', () => {
    expect(page).toContain('**Backups:** we do not keep scheduled backups of your data.')
    expect(page).toContain('If our database fails, we may not be able to recover recent data.')
    expect(page).not.toMatch(/backups? (expires?|are kept|is kept) /i)
  })

  it('gives an address and a reply time for security reports (#781)', () => {
    expect(page).toContain('To report a security problem, email privacy@yatraflow.in with the subject "Security report".')
    expect(page).toContain('We reply within 3 working days.')
  })

  it('names the in-app delete button and the public delete page, not a missing button (J6)', () => {
    expect(page).not.toContain('there is no delete button in the app yet')
    expect(page).toContain('select Delete account in the Account section of your profile, or email privacy@yatraflow.in')
    expect(page).toContain('[www.yatraflow.in/delete-account](https://www.yatraflow.in/delete-account)')
    expect(page).toContain('We also keep a deletion record for 8 years')
    expect(page).toContain('If a buyer paid for a plan you published, we keep that plan and its trip')
  })

  it('no longer says an account deletion removes order records', () => {
    expect(page).not.toContain('your order records and your creator page')
    expect(page).not.toContain('Purchase records:** while your account is open')
  })

  it('makes the contact address a mailto link', () => {
    expect(page).toContain('mailto:')
  })

  it('carries the Google sentence, the Kolkata address and the Board', () => {
    expect(page).toContain('to any other app')
    expect(page).toContain('Kolkata, West Bengal')
    expect(page).toContain('Data Protection Board of India')
  })

  it('opens the Google policy in a new tab without an opener', () => {
    expect(page).toContain("'_blank'")
    expect(page).toContain("'noopener noreferrer'")
  })

  it('keeps the wide table inside its own scrolling box', () => {
    const css = read('src/styles/pages/content-pages.css')
    expect(css).toContain('.privacy-table-wrap')
    expect(css).toContain('overflow-x: auto')
  })
})

describe('the ways to the page', () => {
  it('links from the public footer', () => {
    expect(app).toContain("{...appLink('/privacy')}>Privacy Policy</a>")
  })

  it('links from the consent line of the auth form', () => {
    expect(auth).toContain('You consent to the use of your personal data to create and manage your account')
    expect(auth).toContain('send you product updates by email')
    expect(auth).toContain("{...appLink('/privacy')}>Privacy Policy</a>")
  })

  it('is in the prerender list and the sitemap', () => {
    expect(read('src/prerender/static-pages.tsx')).toContain("slug: 'privacy'")
    expect(read('api/_sitemap.js')).toContain('/privacy`)}')
  })
})
