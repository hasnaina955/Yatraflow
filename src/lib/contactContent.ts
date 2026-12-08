// The contact page for support, billing, privacy and legal notices.
// It uses the same business details as the terms and refund pages.
import type { PolicyBlock } from './privacyContent'
import {
  BUSINESS_HOURS,
  GRIEVANCE_OFFICER,
  LEGAL_NAME,
  OPERATING_ADDRESS,
  PHONE,
  PRIVACY_EMAIL,
  SUPPORT_EMAIL,
} from './policyContact'

export const CONTACT_TITLE = 'Contact · YatraFlow'
export const CONTACT_DESCRIPTION = 'Contact YatraFlow for support, billing, refunds, privacy or legal notices. Find the business address, phone, email, hours and grievance officer.'
export const CONTACT_HEADING = 'Contact Us'
export const CONTACT_LEDE = 'Support, billing, refunds, privacy and legal notices.'

export const CONTACT_POLICY: readonly PolicyBlock[] = [
  { kind: 'p', lines: [
    `YatraFlow is available at [www.yatraflow.in](https://www.yatraflow.in) and in the YatraFlow Android app. ${LEGAL_NAME}, operates it in India. Contact us for support, billing, refunds, privacy, or legal notices.`,
  ] },

  { kind: 'h2', text: 'Business and legal details' },
  { kind: 'ul', items: [
    `**Legal name:** ${LEGAL_NAME}`,
    '**Brand name:** YatraFlow',
    `**Operating address:** ${OPERATING_ADDRESS}`,
    `**Phone:** ${PHONE}`,
    `**Support email:** ${SUPPORT_EMAIL}`,
    `**Privacy email:** ${PRIVACY_EMAIL}`,
    `**Business hours:** ${BUSINESS_HOURS}`,
  ] },

  { kind: 'h2', text: 'Grievance officer' },
  { kind: 'p', lines: [
    'You may contact our Grievance Officer about an unresolved complaint, a content takedown, or a personal data grievance.',
  ] },
  { kind: 'ul', items: [
    `**Name and designation:** ${GRIEVANCE_OFFICER} (Grievance Officer)`,
    `**Email:** ${PRIVACY_EMAIL}`,
    `**Phone:** ${PHONE}`,
    `**Address:** ${OPERATING_ADDRESS}`,
    '**Response time:** we acknowledge a complaint within 24 hours. We resolve it within 15 days. We handle urgent unlawful-content requests as the law requires.',
  ] },

  { kind: 'h2', text: 'What to include in a support or refund request' },
  { kind: 'p', lines: ['To help us resolve your request quickly, include:'] },
  { kind: 'ul', items: [
    'Your YatraFlow account email address.',
    'The trip or itinerary URL or name.',
    'The date and the exact INR amount paid, for a billing or refund issue.',
    'The Razorpay Order ID and the Razorpay Payment ID. The payment ID starts with "pay_". For a failed payment, include the 12-digit UPI UTR instead.',
    'A clear summary of the problem and a screenshot if you have one.',
  ] },
]
