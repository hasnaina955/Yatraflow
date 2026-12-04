// ============ Signed-out calculator trip preview (Wave 2, D1) ============
// Client-only preview rendered at /new for signed-out visitors arriving from a
// calculator CTA. Reads stops and coordinates only from the reviewed static
// fixture, marks every coordinate and distance as approximate, labels every
// rupee figure with its source, and keeps empty, failed and loaded states apart.

import { useMemo } from 'react'
import { ArrowRight, Calendar, Compass, MapPin, Route, Users, Wallet } from 'lucide-react'
import { formatInr } from '../lib/engine'
import {
  calcPartyLimitText,
  prefillFromSearch,
  stashCalcPrefill,
  calcAuthPath,
  type CalcPrefill,
} from '../lib/calcPrefillCore'
import { buildCalcPreview, type BuiltCalcPreview } from '../lib/calcPreviewFixture'
import { cap, modeLabel } from '../lib/labels'
import { currentQuery } from '../lib/router'
import { signupThenCreatePath } from '../lib/routes'
import { modeIcon } from '../components/icons'
import { PageHeader } from '../components/page/PageHeader'

type PreviewState =
  | { kind: 'empty' }
  | { kind: 'failed' }
  | { kind: 'loaded'; prefill: CalcPrefill; preview: BuiltCalcPreview }

function resolvePreviewState(search: string): PreviewState {
  const prefill = prefillFromSearch(search)
  if (!prefill || !prefill.calc) return { kind: 'failed' }
  const preview = buildCalcPreview({
    calc: prefill.calc,
    days: prefill.days,
    people: prefill.people ?? prefill.peopleOverLimit,
    mode: prefill.mode,
    localMode: prefill.localMode,
    stay: prefill.stay,
    route: prefill.route,
    stops: prefill.stops,
    mileage: prefill.mileage,
    fuelPrice: prefill.fuelPrice,
    rental: prefill.rental,
    cabRate: prefill.cabRate,
    vehicles: prefill.vehicles,
    km: prefill.km,
  })
  if (!preview) return { kind: 'empty' }
  if (preview.stops.length === 0 || preview.dayOutline.length === 0) return { kind: 'empty' }
  return { kind: 'loaded', prefill, preview }
}

export function CalcPreviewPage({ onNavigate, searchOverride }: { onNavigate: (r: string) => void; searchOverride?: string }) {
  const search = searchOverride ?? (typeof location !== 'undefined' ? currentQuery().toString() : '')
  const state = useMemo(() => resolvePreviewState(search), [search])

  if (state.kind === 'failed') {
    return (
      <div className="container page-enter cpv-page yf-page">
        <section className="cpv-card cpv-state" role="status" aria-label="Preview unavailable">
          <p className="cpv-kicker">Trip preview</p>
          <PageHeader headline={{ lead: 'Could not build this calculator preview' }} />
          <p className="cpv-sub">
            The calculator link missed required destination details. Sign up to set your route directly.
          </p>
          <div className="cpv-actions">
            <button type="button" className="btn btn-primary cpv-cta" onClick={() => onNavigate(signupThenCreatePath())}>
              Start planning free <ArrowRight size={16} aria-hidden />
            </button>
          </div>
        </section>
      </div>
    )
  }

  if (state.kind === 'empty') {
    return (
      <div className="container page-enter cpv-page yf-page">
        <section className="cpv-card cpv-state" role="status" aria-label="Empty trip preview">
          <p className="cpv-kicker">Trip preview</p>
          <PageHeader headline={{ lead: 'No stops loaded yet' }} />
          <p className="cpv-sub">
            Add your starting town and stops after you sign up. Your estimate choices stay ready.
          </p>
          <div className="cpv-actions">
            <button type="button" className="btn btn-primary cpv-cta" onClick={() => onNavigate(signupThenCreatePath())}>
              Start planning free <ArrowRight size={16} aria-hidden />
            </button>
          </div>
        </section>
      </div>
    )
  }

  const { prefill, preview } = state
  const title = `${preview.days}-day ${preview.dest} trip`
  const partyLimit = calcPartyLimitText(prefill)

  function saveAndSignUp() {
    stashCalcPrefill(prefill)
    onNavigate(calcAuthPath(prefill, 'signup'))
  }

  function logInToSave() {
    stashCalcPrefill(prefill)
    onNavigate(calcAuthPath(prefill, 'login'))
  }

  return (
    <div className="container page-enter cpv-page yf-page">
      <header className="cpv-hero">
        <span className="cpv-badge">
          <Compass size={14} aria-hidden />
          <span>Trip preview · Free, no signup</span>
        </span>
        <PageHeader headline={{ lead: title }} />
        <p className="cpv-sub">
          {preview.routeLabel ? `${preview.routeLabel} outline. ` : ''}
          Sign up only when you are ready to save and share with your group.
        </p>
        <div className="cpv-chips" role="list" aria-label="Trip summary">
          <span className="cpv-chip" role="listitem">
            <Calendar size={14} aria-hidden />
            <span>{preview.days} {preview.days === 1 ? 'day' : 'days'}{preview.assumedDays ? ' (assumed)' : ''}</span>
          </span>
          <span className="cpv-chip" role="listitem">
            <Users size={14} aria-hidden />
            <span>{preview.people} {preview.people === 1 ? 'person' : 'people'}{preview.assumedPeople ? ' (assumed)' : ''}</span>
          </span>
          <span className="cpv-chip" role="listitem">
            {modeIcon(preview.mode, 14)}
            <span>{modeLabel(preview.mode)}{preview.assumedMode ? ' (assumed)' : ''}</span>
          </span>
          <span className="cpv-chip" role="listitem">
            <MapPin size={14} aria-hidden />
            <span>{cap(preview.stay)} stay{preview.assumedStay ? ' (assumed)' : ''}</span>
          </span>
        </div>
        {partyLimit && <p className="cpv-note" role="status">{partyLimit}</p>}
      </header>

      <div className="cpv-grid">
        <section className="cpv-card" aria-labelledby="cpv-stops-h">
          <div className="cpv-card-head">
            <h2 id="cpv-stops-h">Route stops</h2>
            <span className="cpv-meta">Approximate town coordinates</span>
          </div>
          <ol className="cpv-stops">
            {preview.stops.map((s, idx) => (
              <li key={s.name} className="cpv-stop">
                <span className="cpv-stop-num" aria-hidden>{idx + 1}</span>
                <div className="cpv-stop-body">
                  <b>{s.name}</b>
                  <span className="cpv-coords">
                    {s.lat.toFixed(2)}° N, {s.lng.toFixed(2)}° E (approximate)
                  </span>
                </div>
              </li>
            ))}
          </ol>
          <p className="cpv-footnote">
            <Route size={14} aria-hidden />
            <span>Road span: ≈ {preview.cost.approxRoadKm.toLocaleString('en-IN')} km (approximate). Add your starting town after signup to measure door-to-door legs.</span>
          </p>
        </section>

        <section className="cpv-card" aria-labelledby="cpv-cost-h">
          <div className="cpv-card-head">
            <h2 id="cpv-cost-h">Estimated cost</h2>
            <span className="cpv-meta">Preview estimate</span>
          </div>
          <div className="cpv-money-hero">
            <span className="cpv-money-label">Preview estimate per person</span>
            <strong className="cpv-money-val">{formatInr(preview.cost.previewPerPersonInr)}</strong>
            <span className="cpv-money-group">
              Group total ({preview.people} {preview.people === 1 ? 'person' : 'people'}): {formatInr(preview.cost.previewGroupTotalInr)}
            </span>
            <span className="cpv-money-group">Excludes travel to {preview.dest}.</span>
          </div>
          <dl className="cpv-cost-rows">
            <div>
              <dt><strong>{preview.cost.transportLabel}</strong><small>Source: {preview.cost.transportSource}</small></dt>
              <dd>{formatInr(preview.cost.transportInr)}</dd>
            </div>
            <div>
              <dt><strong>Stay ({cap(preview.stay)})</strong><small>Source: {preview.cost.staySource}</small></dt>
              <dd>{formatInr(preview.cost.stayInr)}</dd>
            </div>
            <div>
              <dt><strong>Meals</strong><small>Source: {preview.cost.mealSource}</small></dt>
              <dd>{formatInr(preview.cost.mealInr)}</dd>
            </div>
          </dl>
          <p className="cpv-source">
            Source: Preview estimate from approximate stop distances, shared stay and meal rates, and engine transport rates. Excludes tolls, parking and entry tickets.
          </p>
          {prefill.budget != null && (
            <div className="cpv-calc-target">
              <Wallet size={15} aria-hidden />
              <div>
                <b>Calculator budget target: {formatInr(prefill.budget)} per person</b>
                <span>Source: Calculator estimate (rounded to ₹500).</span>
              </div>
            </div>
          )}
        </section>
      </div>

      <section className="cpv-card cpv-outline" aria-labelledby="cpv-days-h">
        <div className="cpv-card-head">
          <h2 id="cpv-days-h">Day outline</h2>
          <span className="cpv-meta">{preview.days} {preview.days === 1 ? 'day' : 'days'} · Dates chosen after signup</span>
        </div>
        <ol className="cpv-days">
          {preview.dayOutline.map(day => (
            <li key={day.dayNumber} className="cpv-day">
              <span className="cpv-day-badge">Day {day.dayNumber}</span>
              <div className="cpv-day-body">
                <b>{day.stops.length > 0 ? day.stops.map(s => s.name).join(' → ') : 'Explore or rest day'}</b>
                <span>{day.approxTravelLabel}</span>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <div className="cpv-save-bar">
        <div className="cpv-save-copy">
          <b>Save this plan for your group</b>
          <span>Your stops, mode, stay tier and budget carry into the trip builder.</span>
        </div>
        <div className="cpv-actions">
          <button type="button" className="btn btn-primary cpv-cta" onClick={saveAndSignUp}>
            Start planning free <ArrowRight size={16} aria-hidden />
          </button>
          <button type="button" className="btn btn-outline cpv-login" onClick={logInToSave}>
            Log in
          </button>
        </div>
      </div>
    </div>
  )
}
