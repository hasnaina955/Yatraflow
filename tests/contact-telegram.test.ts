// The contact page gives the public Telegram channel.
import { describe, it, expect } from 'vitest'
import { CONTACT_POLICY } from '../src/lib/contactContent'

describe('the contact page Telegram link', () => {
  const text = CONTACT_POLICY.flatMap(block => (block.kind === 'p' ? block.lines : []))

  it('links the channel under its own heading', () => {
    expect(CONTACT_POLICY).toContainEqual({ kind: 'h2', text: 'Updates on Telegram' })
    expect(text.join('\n')).toContain('[t.me/yatraflow](https://t.me/yatraflow)')
  })
})
