// ============ Home: "Start from a route" (row 27e) ============
// Shown only on a Home with no trips. Each row is one of the create form's own
// templates, so the route, the days and the price figure are the form's, not
// copy typed here. A row opens `/new?template=<id>` and the form loads that
// template. The card reads nothing and writes nothing.
import { useMemo } from 'react'
import { ChevronRight } from 'lucide-react'
import { templateRouteCards } from '../../lib/tripTemplates'

export function StartFromRoute({ onNavigate }: { onNavigate: (route: string) => void }) {
  // The engine prices four templates. It is the same answer on every render.
  const cards = useMemo(() => templateRouteCards(), [])
  return (
    <section className="nh-routes yf-surface" aria-labelledby="nh-routes-title">
      <h2 className="nh-group" id="nh-routes-title">Start from a route</h2>
      <ul className="nh-routes-list">
        {cards.map(card => (
          <li key={card.id}>
            <button type="button" className="nh-route" onClick={() => onNavigate(card.href)}>
              <span className="nh-route-body">
                <span className="nh-route-title">{card.title}</span>
                <span className="nh-route-meta">{card.meta}</span>
              </span>
              <ChevronRight size={18} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
