// The refund and cancellation policy, as approved for the Razorpay launch.
// The words follow the reviewed copy. Change them here, not in the page.
import type { PolicyBlock } from './privacyContent'
import {
  BUSINESS_HOURS,
  GRIEVANCE_OFFICER,
  LEGAL_NAME,
  OPERATING_ADDRESS,
  PHONE,
  POLICY_EFFECTIVE_DATE,
  PRIVACY_EMAIL,
  SUPPORT_EMAIL,
} from './policyContact'

export const REFUND_TITLE = 'Refund and Cancellation Policy · YatraFlow'
export const REFUND_DESCRIPTION = 'How YatraFlow handles refunds for paid itinerary unlocks. It covers the refund window, how to request a refund, processing times and the effect on access.'
export const REFUND_HEADING = 'Refund and Cancellation Policy'
export const REFUND_UPDATED = `Effective date: ${POLICY_EFFECTIVE_DATE}`

export const REFUND_POLICY: readonly PolicyBlock[] = [
  { kind: 'h2', text: '1. Digital content and instant access' },
  { kind: 'p', lines: [
    'YatraFlow sells digital access to published India trip itineraries. We sell no physical goods, hotel or transport bookings, or travel packages. No physical shipping applies.',
    'Unlocked itineraries are delivered instantly after payment. A completed order cannot be cancelled once access is granted, except under the refund grounds below.',
  ] },

  { kind: 'h2', text: '2. Refund window and eligible grounds' },
  { kind: 'p', lines: ['You may ask for a refund within 7 calendar days of your purchase date if one of these applies:'] },
  { kind: 'ul', items: [
    'A verified technical failure on YatraFlow stops you from viewing the unlocked itinerary, and we cannot fix it within 48 hours of your report.',
    'You paid twice for the same itinerary unlock.',
    'A verified unauthorised transaction on your account.',
    'The unlocked itinerary is substantially empty or does not match its stated preview.',
  ] },
  { kind: 'p', lines: [
    'We do not refund a change of mind or a cancelled personal trip after you have accessed the unlocked itinerary.',
  ] },

  { kind: 'h2', text: '3. How to request a refund' },
  { kind: 'p', lines: [
    `Email ${SUPPORT_EMAIL} or call ${PHONE} from Monday to Friday, 10:00 AM to 6:00 PM IST, except public holidays. Include:`,
  ] },
  { kind: 'ul', items: [
    'Your YatraFlow account email address.',
    'The itinerary name or link.',
    'The date and the INR amount you paid.',
    'The Razorpay Order ID and the Razorpay Payment ID. The payment ID starts with "pay_".',
    'A short explanation of the issue and a screenshot if you have one.',
  ] },
  { kind: 'p', lines: [
    'We acknowledge refund and support complaints within 24 hours. We share a ticket reference number and a copy of your recorded complaint.',
  ] },

  { kind: 'h2', text: '4. Review and processing time' },
  { kind: 'p', lines: [
    'We review and issue refunds by hand from the Razorpay dashboard. Once we approve a refund, we start it within 3 to 5 business days.',
    'After we start the refund, Razorpay and your bank, card issuer, or UPI app normally credit the amount to your original payment method within 5 to 7 business days.',
  ] },

  { kind: 'h2', text: '5. Effect of a full refund' },
  { kind: 'p', lines: [
    'When we process a full refund for a paid unlock, your digital access to that itinerary is removed through our payment system. Your own free trip plans are not affected.',
  ] },

  { kind: 'h2', text: '6. Partial refunds' },
  { kind: 'p', lines: [
    'We issue a partial refund only when we agree to it in writing, for example to fix a verified partial billing error. We send an approved partial refund to your original payment method within the same 5 to 7 business day window. Our written approval email will say whether itinerary access stays active.',
  ] },

  { kind: 'h2', text: '7. Failed payments' },
  { kind: 'p', lines: [
    'If your bank, card, or UPI account was debited but the transaction failed and the itinerary did not unlock, Razorpay and your bank normally reverse the money within 5 to 7 business days.',
    `If the reversal does not appear after 7 business days, email ${SUPPORT_EMAIL} with your Razorpay Payment ID or the 12-digit bank UTR.`,
  ] },

  { kind: 'h2', text: '8. Duplicate payments' },
  { kind: 'p', lines: [
    `If you were charged more than once for the same itinerary unlock, email ${SUPPORT_EMAIL} with both Razorpay Payment IDs. After we verify it, we will refund the duplicate charge. We will not remove your access for the valid purchase.`,
  ] },

  { kind: 'h2', text: '9. Chargebacks and payment disputes' },
  { kind: 'p', lines: [
    `Contact ${SUPPORT_EMAIL} before you raise a chargeback with your bank. We can often resolve the issue faster. If a chargeback is filed, we may pause access to the disputed itinerary while we send payment and access logs to Razorpay and your bank.`,
    'If the chargeback is resolved against YatraFlow, access to that itinerary is removed. Repeated fraudulent chargebacks may lead to account suspension.',
  ] },

  { kind: 'h2', text: '10. Contact' },
  { kind: 'ul', items: [
    `**Legal name:** ${LEGAL_NAME}`,
    `**Address:** ${OPERATING_ADDRESS}`,
    `**Support email:** ${SUPPORT_EMAIL}`,
    `**Phone:** ${PHONE}`,
    `**Business hours:** ${BUSINESS_HOURS}`,
    `**Grievance officer:** ${GRIEVANCE_OFFICER}, ${PRIVACY_EMAIL}, ${PHONE} (see [www.yatraflow.in/contact](https://www.yatraflow.in/contact))`,
  ] },
]
