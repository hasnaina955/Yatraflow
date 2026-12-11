// The public account deletion page at /delete-account (J6, #1142). Google Play
// links to it from the data deletion field. It must be readable without signing in.
// The words live here, not in the page. Keep them true to delete_my_account
// (supabase/migrations/20261210_account_deletion.sql) and api/_accountDelete.js.
import type { PolicyBlock } from './privacyContent'
import { PRIVACY_EMAIL } from './policyContact'

export const DELETE_ACCOUNT_TITLE = 'Delete your account · YatraFlow'
export const DELETE_ACCOUNT_DESCRIPTION = 'How to delete your YatraFlow account and personal data, in the app or by email, and what we keep after deletion.'
export const DELETE_ACCOUNT_HEADING = 'Delete your YatraFlow account'
export const DELETE_ACCOUNT_LEDE = 'You can delete your account in the app at any time, or ask us by email.'

/** How many years we keep the deletion record. account_deletions.keep_until sets it. */
export const DELETION_RECORD_YEARS = 8

export const DELETE_ACCOUNT_POLICY: readonly PolicyBlock[] = [
  { kind: 'h2', text: '1. Delete your account in the app' },
  { kind: 'ul', items: [
    '**Step 1:** Log in to YatraFlow on the website or in the Android app.',
    '**Step 2:** Open **Profile**, then go to the **Account** section.',
    '**Step 3:** Select **Delete account**.',
    '**Step 4:** Type the email of your account, then select **Delete my account**.',
  ] },
  { kind: 'p', lines: [
    'The deletion starts at once. We sign you out on every device. You cannot undo it.',
  ] },

  { kind: 'h2', text: '2. Ask us by email' },
  { kind: 'p', lines: [
    `If you cannot log in, email ${PRIVACY_EMAIL} from the email address of your account. Write "Delete my account" in the subject.`,
    'We reply within 30 days. We can ask you to confirm that the account is yours before we delete it.',
  ] },

  { kind: 'h2', text: '3. What we delete' },
  { kind: 'ul', items: [
    '**Your profile:** your name, picture, home city, travel styles and creator page.',
    '**Your trips:** every trip you own. A trip you own is deleted for all its members too.',
    '**Your activity:** your trip memberships, suggestions, decisions you raised, notifications and planning preferences.',
    '**Your sign-in:** your account login. You can make a new account later with the same email.',
  ] },

  { kind: 'h2', text: '4. What we keep, and why' },
  { kind: 'ul', items: [
    '**Order records:** we keep order and payment records without your name or email. Indian tax and accounting law, and Razorpay refund and dispute rules, need them.',
    '**Plans you sold:** if a buyer paid for a plan you published, we keep that plan and its trip, so the buyer keeps what they paid for. We remove your name, picture and profile from it. Other members lose access to that trip.',
    `**A deletion record:** we keep a short record for ${DELETION_RECORD_YEARS} years. It holds your account email, the date, and how many trips and plans we deleted or kept. It shows that we did what you asked.`,
    '**Cover pictures:** cover pictures that you uploaded stay in storage until we remove them by hand. Email us to have them removed sooner.',
    '**Copies other people saved:** copies such as snapshot links are outside our control.',
  ] },

  { kind: 'h2', text: '5. Accounts we delete by hand' },
  { kind: 'p', lines: [
    `An admin account, or an approved seller account, cannot use the button. Email ${PRIVACY_EMAIL} and we delete it for you within 30 days.`,
  ] },

  { kind: 'h2', text: '6. More information' },
  { kind: 'p', lines: [
    'Our [Privacy Policy](https://www.yatraflow.in/privacy) gives the full details of the data we hold and your rights.',
    `For questions, email ${PRIVACY_EMAIL}.`,
  ] },
]
