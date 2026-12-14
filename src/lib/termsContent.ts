// The revised eligibility wording awaits legal review (#1237).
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

export const TERMS_TITLE = 'Terms and Conditions · YatraFlow'
export const TERMS_DESCRIPTION = 'The terms that apply when you use YatraFlow. They cover accounts, acceptable use, paid itinerary unlocks, payments, liability and contact details.'
export const TERMS_HEADING = 'Terms and Conditions'
export const TERMS_UPDATED = 'Effective date: 14 December 2026'

export const TERMS_POLICY: readonly PolicyBlock[] = [
  { kind: 'h2', text: '1. About YatraFlow' },
  { kind: 'p', lines: [
    `YatraFlow is a collaborative trip-planning service for India. It is available at [www.yatraflow.in](https://www.yatraflow.in). ${LEGAL_NAME}, operates it from ${OPERATING_ADDRESS}.`,
  ] },
  { kind: 'p', lines: [
    'These Terms and Conditions apply when you use YatraFlow. If you do not agree, do not use the service.',
  ] },

  { kind: 'h2', text: '2. Eligibility' },
  { kind: 'p', lines: [
    'To create or use a YatraFlow account, you must be at least 18 years old. You must also be legally able to enter into a binding contract under the Indian Contract Act, 1872.',
    'By creating an account, you confirm that you meet both conditions. You must give accurate information about your eligibility. We may restrict, suspend or close your account if we reasonably determine that you do not meet these conditions.',
  ] },

  { kind: 'h2', text: '3. Accounts and security' },
  { kind: 'p', lines: [
    `You may need an account to save trips, plan with others, or unlock paid itineraries. Give accurate details and keep your login secure. You are responsible for all activity under your account. Tell us at ${SUPPORT_EMAIL} if you suspect unauthorised access.`,
  ] },

  { kind: 'h2', text: '4. Acceptable use' },
  { kind: 'p', lines: ['You agree to use YatraFlow only for lawful personal or authorised planning. You must not:'] },
  { kind: 'ul', items: [
    'Copy, scrape, resell, republish, or redistribute unlocked paid itineraries or site data.',
    'Bypass paywalls, access controls, or security features.',
    'Upload or share content that is illegal, defamatory, obscene, harassing, deceptive, or infringes another person\'s copyright, trademark, or privacy.',
    'Impersonate any person, creator, or organisation.',
    'Disrupt the platform with automated abuse or malware.',
  ] },

  { kind: 'h2', text: '5. Paid itinerary unlocks' },
  { kind: 'p', lines: [
    'Planning your own trips on YatraFlow is free. Some published itineraries need a one-time paid unlock to show every day.',
  ] },
  { kind: 'ul', items: [
    '**What you buy:** digital access to a published India trip itinerary inside YatraFlow. We sell no physical goods, hotel reservations, transport tickets, or travel bookings.',
    '**Price and currency:** the price is shown in Indian Rupees (INR) before you pay. It is between INR 1 and INR 1,00,000.',
    '**Instant access:** access opens after the payment is confirmed.',
    '**No recurring charge:** each unlock is a one-time purchase. There is no subscription or recurring billing.',
  ] },

  { kind: 'h2', text: '6. Payment processing' },
  { kind: 'p', lines: [
    'Razorpay processes all domestic INR payments. YatraFlow does not collect or store your card number, CVV, UPI PIN, or net-banking password. Your payment is also subject to Razorpay\'s terms and your bank or UPI provider\'s rules.',
    'Refunds and payment disputes follow our Refund and Cancellation Policy at [www.yatraflow.in/refund](https://www.yatraflow.in/refund).',
  ] },

  { kind: 'h2', text: '7. Intellectual property' },
  { kind: 'p', lines: [
    'YatraFlow owns the rights in the platform, software, design, branding, and official YatraFlow itineraries. When you buy an unlock, we give you a limited, personal, non-exclusive, non-transferable licence to view and use that itinerary for your own trip planning. You do not own it and you may not resell it.',
  ] },

  { kind: 'h2', text: '8. User and creator content' },
  { kind: 'p', lines: [
    'You keep ownership of the trip plans, notes, and itineraries you create on YatraFlow. When you save, share, or publish content, you confirm that you own the rights or have permission to share it. You give YatraFlow a non-exclusive, royalty-free licence to host, display, and deliver that content as needed to run the service.',
    'If you believe content on YatraFlow infringes your copyright, use our takedown process at [www.yatraflow.in/dmca](https://www.yatraflow.in/dmca).',
  ] },

  { kind: 'h2', text: '9. Disclaimers' },
  { kind: 'p', lines: [
    'YatraFlow provides trip-planning information and tools only. We are not a travel agency, tour operator, transport provider, or booking platform. We do not make bookings or handle travel cancellations.',
    'Road conditions, mountain passes, permits, weather, fuel availability, safety advisories, and local prices in India change without notice. You are responsible for checking live conditions with official local sources. You travel at your own risk. The service and all itineraries are provided as is and as available, without warranties of any kind.',
  ] },

  { kind: 'h2', text: '10. Limitation of liability' },
  { kind: 'p', lines: [
    `To the fullest extent permitted by Indian law, ${LEGAL_NAME}, is not liable for indirect, incidental, special, or consequential damages. This includes personal injury, property loss, travel delays, or third-party actions that arise from your use of the service or an itinerary.`,
    'Our total liability for a claim about a paid unlock will not exceed the INR amount you paid for that unlock in the 12 months before the claim.',
  ] },

  { kind: 'h2', text: '11. Suspension and termination' },
  { kind: 'p', lines: [
    'You may stop using YatraFlow or ask us to close your account at any time. We may suspend or close your account, or remove access, if you breach these Terms, misuse the platform, commit payment fraud, file abusive chargebacks, or if the law requires it.',
    'If we issue a full refund for a paid unlock, access to that itinerary is removed.',
  ] },

  { kind: 'h2', text: '12. Governing law and jurisdiction' },
  { kind: 'p', lines: [
    'These Terms are governed by the laws of India. Any dispute about YatraFlow or these Terms is subject to the exclusive jurisdiction of the competent courts in Kolkata, West Bengal, India.',
  ] },

  { kind: 'h2', text: '13. Changes to these Terms' },
  { kind: 'p', lines: [
    'We may update these Terms. We will post the new Terms on this page with a new effective date. We will tell you about a material change on the site or by email. Continued use after the effective date means you accept the new Terms.',
  ] },

  { kind: 'h2', text: '14. Contact' },
  { kind: 'p', lines: ['For questions about these Terms, contact us:'] },
  { kind: 'ul', items: [
    `**Legal name:** ${LEGAL_NAME}`,
    `**Address:** ${OPERATING_ADDRESS}`,
    `**Support email:** ${SUPPORT_EMAIL}`,
    `**Phone:** ${PHONE}`,
    `**Business hours:** ${BUSINESS_HOURS}`,
    `**Grievance officer:** ${GRIEVANCE_OFFICER}, ${PRIVACY_EMAIL}, ${PHONE} (see [www.yatraflow.in/contact](https://www.yatraflow.in/contact))`,
  ] },
]
