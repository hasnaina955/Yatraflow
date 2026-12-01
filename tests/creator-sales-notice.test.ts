import { expect, it } from 'vitest'
import { HUB_TABS } from '../src/pages/CreatorHubPage'

it('omits Earnings from the creator hub tabs while creator sales are paused', () => {
  expect(HUB_TABS.map(tab => tab.key)).toEqual(['overview', 'profile'])
})
