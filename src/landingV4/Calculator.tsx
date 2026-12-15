import { Select } from '../components/Select'
import { Headline } from './Headline'
import { motionTiming } from '../lib/motion'
import { appLink, shouldHandleAppLink } from '../lib/appLink'
import { stashBenchPrefill } from '../lib/planBench'
import { useRef, useEffect, type CSSProperties } from 'react'
import { Car, Icon, Traveller } from './Car'
import { Tear } from './Tear'
import { money, type Inputs, type Engine, type Play } from './model'

function Count({ amount }: { amount: number }) {
  const ref = useRef<HTMLOutputElement>(null),
    from = useRef(amount)
  useEffect(() => {
    const el = ref.current!,
      duration = motionTiming('--motion-slow').duration,
      start = performance.now(),
      base = from.current
    let frame = 0
    function draw(now: number) {
      const t = el.closest('[data-motion=off]') ? 1 : Math.min(1, (now - start) / duration)
      from.current = base + (amount - base) * (1 - (1 - t) ** 4)
      el.textContent = money(from.current)
      if (t < 1) frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [amount])
  return (
    <output id="price" ref={ref} aria-live="off" aria-label={money(amount)}>
      {money(amount)}
    </output>
  )
}
interface Props {
  inputs: Inputs
  set: (v: Inputs) => void
  preset: string
  calculate: Engine
  startPath: `/${string}`
  play: Play
}
export function Calculator({ inputs, set, preset, calculate, startPath, play }: Props) {
  const { crew, nights, stay, km, kmPerL, inrPerL } = inputs
  const bill = calculate(inputs)
  const start = appLink(startPath)
  const update = (delta: Partial<Inputs>) => set({ ...inputs, ...delta })
  const text =
    preset +
    ' road trip · ' +
    crew +
    (crew === 1 ? ' traveller · ' : ' travellers · ') +
    nights +
    (nights === 1 ? ' night · ' : ' nights · ') +
    km +
    ' km\nFuel ' +
    money(bill.transportCost) +
    ' · Rooms ' +
    money(bill.stayCost) +
    ' · Meals ' +
    money(bill.mealCost) +
    '\nEstimate ' +
    money(bill.total) +
    ' total, ' +
    money(bill.perHead) +
    ' each.\nhttps://www.yatraflow.in/'
  return (
    <section id="estimate" className="budget reveal shell" tabIndex={-1} aria-labelledby="costtitle">
      <div className="sectiontext">
        <span className="smallhead">
          <Icon name="route" />
          Road trip calculator · {preset}
        </span>
        <h2 id="costtitle">
          <Headline>What’s the split?</Headline>
        </h2>
        <div className="crewline">
          <div>
            <b>{crew === 1 ? 'One traveller' : `${crew} travellers`}</b>
            <div className="faces" aria-hidden="true">
              {Array.from({ length: crew }, (_, i) => (
                <Traveller key={i} i={i} />
              ))}
            </div>
          </div>
          <div className="stepper">
            <button
              disabled={crew === 1}
              aria-label="Remove traveller"
              onClick={() => update({ crew: crew - 1 })}
            >
              −
            </button>
            <button
              disabled={crew === 8}
              aria-label="Add traveller"
              onClick={() => {
                update({ crew: crew + 1 })
                play('flip')
              }}
            >
              +
            </button>
          </div>
        </div>
        <div className="fields">
          <div className="calc-choice">
            <span>
              <Icon name="night" />
              Nights
            </span>
            <Select aria-label="Nights" value={String(nights)} onChange={value => { update({ nights: Number(value) }) }}
              options={Array.from({ length: 7 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))} />
          </div>
          <div className="calc-choice">
            <span>
              <Icon name="bed" />
              Room type
            </span>
            <Select aria-label="Room type" value={stay} onChange={value => { update({ stay: value as Inputs['stay'] }) }}
              options={[{ value: 'budget', label: 'Budget' }, { value: 'comfort', label: 'Comfort' }, { value: 'luxury', label: 'Luxury' }]} />
          </div>
          <div className="road">
            <div className="row">
              <b>Total drive</b>
              <strong>{km} km</strong>
            </div>
            <Car value={km} change={(km) => update({ km })} />
            <div className="range-labels">
              <span>100 km</span>
              <span className="live-estimate">{money(bill.perHead)} each</span>
              <span>900 km</span>
            </div>
          </div>
        </div>
        <details>
          <summary>
            <Icon name="settings" />
            Fuel settings
            <Icon name="down" />
          </summary>
          <label>
            Mileage · {kmPerL} km/L
            <input
              type="range" className="yf-range"
              style={{ '--fill': `${(kmPerL - 2) / 78 * 100}%` } as CSSProperties}
              min="2"
              max="80"
              value={kmPerL}
              onChange={(e) => update({ kmPerL: +e.target.value })}
            />
          </label>
          <label>
            Petrol · ₹{inrPerL}/L
            <input
              type="range" className="yf-range"
              style={{ '--fill': `${(inrPerL - 50) / 200 * 100}%` } as CSSProperties}
              min="50"
              max="250"
              value={inrPerL}
              onChange={(e) => update({ inrPerL: +e.target.value })}
            />
          </label>
        </details>
        <a href="/trip-cost-calculators/">Destination calculators →</a>
      </div>
      <div className="receipt">
        <div className="estimate">
          <div className="ticket-top">
            <span className="ticket-brand">
              <svg width="20" height="23" aria-hidden="true">
                <use href="#yfbrand" />
              </svg>
              YatraFlow
            </span>
            <span className="ticket-code">
              YF / {String(crew).padStart(2, '0')} · {String(nights).padStart(2, '0')}N
            </span>
          </div>
          <span className="smallhead">Estimated per person</span>
          <div className="row">
            <Count amount={bill.perHead} />
            <div className="yf-postage" aria-hidden="true" key={preset}>
              <div className="stamp-window" data-place={preset} />
              <span>{preset}</span>
              <svg viewBox="0 0 84 52" fill="none" stroke="currentColor">
                <circle cx="24" cy="26" r="22" />
                <circle cx="24" cy="26" r="18" />
                <g transform="translate(23 26) rotate(-14) scale(.38)">
                  <use href="#plane" />
                </g>
                {[16, 22, 28, 34].map((y) => (
                  <path key={y} d={'M41 ' + y + 'q11 6 22 0t22 0'} />
                ))}
              </svg>
            </div>
          </div>
          <div className="split" aria-hidden="true">
            {[bill.transportCost, bill.stayCost, bill.mealCost].map((amount, i) => (
              <i key={i} style={{ flexGrow: amount / bill.total }} />
            ))}
          </div>
          <div className="row">
            <span className="fare-icon">
              <Icon name="fuel" />
            </span>
            Fuel <b id="fuel">{money(bill.transportCost)}</b>
          </div>
          <div className="row">
            <span className="fare-icon">
              <Icon name="bed" />
            </span>
            {bill.rooms === 1 ? '1 room' : `${bill.rooms} rooms`} ×{' '}
            {nights === 1 ? '1 night' : `${nights} nights`} <b id="rooms">{money(bill.stayCost)}</b>
          </div>
          <div className="row">
            <span className="fare-icon">
              <Icon name="food" />
            </span>
            Meals <b id="meals">{money(bill.mealCost)}</b>
          </div>
          <div className="row">
            Group total <b id="total">{money(bill.total)}</b>
          </div>
          <p className="fine">
            One car · {km} km at {kmPerL} km/L and ₹{inrPerL}/L.{' '}
            {money(bill.stayCost / (bill.rooms * nights))} per room per night. Food at{' '}
            {money(bill.mealCost / (crew * (nights + 1)))} per person each day.
          </p>
          <a
            className="btn"
            href={start.href}
            onClick={(e) => {
              if (shouldHandleAppLink(e)) stashBenchPrefill(bill, inputs)
              start.onClick(e)
            }}
          >
            Start planning free →
          </a>
        </div>
        <Tear key={text} text={text} play={play} />
      </div>
    </section>
  )
}
