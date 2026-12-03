// ============ Explore — the four labelled facts ============
// Days, Planning budget, Places and Forks, in the order cardColumns() gives
// them. The budget shows its per-person unit on the card.
import type { PublishedItinerary } from '../../data/types'
import { cardColumns } from '../../lib/explorePage'

function shortValue(label: string, value: string): string {
  if (label === 'Days') return value.replace(/\s*days?$/i, '')
  return value
}

export function ExploreFacts({ pub }: { pub: PublishedItinerary }) {
  return (
    <dl className="ex-facts">
      {cardColumns(pub).map(fact => (
        <div key={fact.label}>
          <dt>{fact.label}</dt>
          <dd>{shortValue(fact.label, fact.value)}</dd>
        </div>
      ))}
    </dl>
  )
}
