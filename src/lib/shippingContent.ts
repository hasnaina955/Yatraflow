// The shipping and delivery policy. It states that YatraFlow sells digital access only.
// The words live here, not in the page.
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

export const SHIPPING_TITLE = 'Shipping and Delivery Policy · YatraFlow'
export const SHIPPING_DESCRIPTION = 'How YatraFlow delivers paid itinerary unlocks. Delivery is digital and instant, with no physical shipping and no delivery fee.'
export const SHIPPING_HEADING = 'Shipping and Delivery Policy'
export const SHIPPING_UPDATED = `Effective date: ${POLICY_EFFECTIVE_DATE}`

export const SHIPPING_POLICY: readonly PolicyBlock[] = [
  { kind: 'h2', text: '1. What we deliver' },
  { kind: 'p', lines: [
    'YatraFlow sells digital access to published India trip itineraries. We ship no physical goods.',
    'We do not sell hotel or transport bookings, or travel packages.',
  ] },

  { kind: 'h2', text: '2. How delivery works' },
  { kind: 'p', lines: [
    'After we confirm your payment, the itinerary unlocks in your YatraFlow account. This is normally instant. A slow payment confirmation can cause a short delay.',
    'You open the unlocked itinerary from your account. No delivery address is needed.',
  ] },

  { kind: 'h2', text: '3. Delivery cost' },
  { kind: 'p', lines: [
    'We charge no shipping or delivery fee. The price you see at checkout is the price you pay.',
    'Your bank or card issuer may charge its own fees, for example for currency conversion. We do not control these fees.',
  ] },

  { kind: 'h2', text: '4. Delivery area' },
  { kind: 'p', lines: [
    'Delivery is online. No courier, pincode or delivery address applies.',
  ] },

  { kind: 'h2', text: '5. If your itinerary does not unlock' },
  { kind: 'p', lines: [
    `If your payment succeeded but the itinerary did not unlock, email ${SUPPORT_EMAIL} with your Razorpay Payment ID. The payment ID starts with "pay_".`,
    'We fix the access, or we refund you under our [Refund and Cancellation Policy](https://www.yatraflow.in/refund).',
  ] },

  { kind: 'h2', text: '6. Contact' },
  { kind: 'ul', items: [
    `**Legal name:** ${LEGAL_NAME}`,
    `**Address:** ${OPERATING_ADDRESS}`,
    `**Support email:** ${SUPPORT_EMAIL}`,
    `**Phone:** ${PHONE}`,
    `**Business hours:** ${BUSINESS_HOURS}`,
    `**Grievance officer:** ${GRIEVANCE_OFFICER}, ${PRIVACY_EMAIL}, ${PHONE} (see [www.yatraflow.in/contact](https://www.yatraflow.in/contact))`,
  ] },
]
