import { expect, it } from 'vitest'
import { HUB_TABS } from '../src/pages/CreatorHubPage'

it('omits Earnings from the creator hub tabs while selling is not open', () => {
  expect(HUB_TABS.map(tab => tab.key)).toEqual(['overview', 'referrals', 'profile'])
})
