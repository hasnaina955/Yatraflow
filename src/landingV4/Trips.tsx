import { Headline } from './Headline'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { money, defaults, stops, type Engine, type Play } from './model'
import { panoramaSizes, scenery } from './scenery'

type Props = { play: Play; calculate: Engine; choose: (title: string, km: number, nights: number) => void }
const panoramas = [scenery.ladakh, scenery.rajasthan, scenery.goa, scenery.kerala, scenery.meghalaya]
function MapScene({ optimized }: { optimized: boolean }) {
  const trail = optimized
    ? 'M52 142C80 250 146 45 227 151S286 78 377 105Q431 141 473 60'
    : 'M52 142C160 125 92 50 209 65S348 232 473 60C363 199 275 220 142 213Q68 207 52 142'
  return (
    <svg
      viewBox="0 0 520 260"
      className="sketch"
      role="img"
      aria-label={
        optimized
          ? 'Kochi to Munnar with a short museum stop'
          : 'A long detour to the museum and back to Kochi'
      }
    >
      <defs>
        <g id="yf-tree">
          <path d="M0 0v-22" stroke="#695235" strokeWidth="3" />
          <path fill="#2e7964" d="M0-34L-10-14h4l-8 9h28l-8-9h4Z" />
          <path fill="#80b691" d="M0-34L-10-14h4l-8 9H0Z" />
        </g>
        <pattern id="yf-paper" width="22" height="22" patternUnits="userSpaceOnUse">
          <path d="M0 22v-22h22" fill="none" stroke="#648f8030" strokeWidth="1.3" />
        </pattern>
      </defs>
      <rect width="520" height="260" fill="#eaf3e6" />
      <path fill="#acd8cd" d="M0 0h50Q23 24 43 58T29 131T60 214L92 260H0Z" />
      <path fill="#c9dfb6" d="M193 0q45 9 81 64t99 14q70-42 147-28V0ZM245 260q-20-48 70-83t205-18v101Z" />
      <rect width="520" height="260" fill="url(#yf-paper)" />
      <path
        fill="none"
        stroke="#a2d3ce"
        strokeWidth="7"
        d="M35 160Q160 183 202 110T292 119T397 130T520 190"
      />
      <path fill="#64947e" d="M239 56l41-47 17 19 17-14 36 42Z" />
      <path fill="#fff" d="M263 29 280 9 297 28 281 22 278 27Z" />
      {[
        [80, 85],
        [100, 80],
        [145, 144],
        [126, 158],
        [295, 226],
        [314, 217],
        [405, 228],
        [427, 238],
        [449, 222],
        [359, 93],
        [381, 82],
      ].map(([x, y]) => (
        <use key={x} href="#yf-tree" x={x} y={y} />
      ))}
      <path d={trail} fill="none" stroke="white" strokeWidth="11" strokeLinecap="round" />
      <path
        key={trail}
        d={trail}
        className="maproute"
        pathLength="1"
        stroke={optimized ? '#0d8477' : '#d16938'}
        fill="none"
        strokeWidth="5"
        strokeLinecap="round"
      />
      {[
        [52, 142, 'Kochi'],
        [473, 60, 'Tea Museum'],
        [377, 105, 'Munnar'],
      ].map(([x, y, label], i) => (
        <g key={label} transform={'translate(' + x + ' ' + y + ')'}>
          <circle r="8" stroke="#fff" strokeWidth="3" fill={i === 1 ? '#e97a37' : '#0b6759'} />
          <text
            y={i === 2 ? 28 : -14}
            x={i === 1 ? -60 : 0}
            textAnchor="middle"
            fontSize="17"
            stroke="#eef6ec"
            strokeWidth="4"
            paintOrder="stroke"
            fill="#162d2a"
            fontWeight="800"
          >
            {label}
          </text>
        </g>
      ))}
    </svg>
  )
}
export function RouteLab({ play, calculate, choose }: Props) {
  const [day, setDay] = useState(0),
    [over, setOver] = useState(-1)
  const drag = useRef<{ x: number; y: number; id: number } | null>(null),
    moved = useRef(false)
  const board = useRef<HTMLDivElement>(null)
  const km = day ? 500 : 750,
    bill = calculate({ ...defaults, km })
  const move = (next: number) => {
    if (next !== day) {
      play('stamp')
      setDay(next)
    }
  }
  function target(x: number, y: number) {
    const lanes = board.current!.querySelectorAll('.lane')
    return Array.from(lanes).findIndex((el) => {
      const r = el.getBoundingClientRect()
      return x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 10 && y <= r.bottom + 10
    })
  }
  function start(e: PointerEvent<HTMLButtonElement>) {
    moved.current = false
    if (e.button !== 0) return
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function handle(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const x = e.clientX - d.x,
      y = e.clientY - d.y
    if (Math.hypot(x, y) < 7 && !moved.current) return
    moved.current = true
    e.currentTarget.style.transform = 'translate(' + x + 'px,' + y + 'px) rotate(-4deg)'
    e.currentTarget.style.zIndex = '3'
    setOver(target(e.clientX, e.clientY))
  }
  function release(e: PointerEvent<HTMLButtonElement>) {
    if (!drag.current) return
    drag.current = null
    e.currentTarget.style.transform = ''
    e.currentTarget.style.zIndex = ''
    setOver(-1)
    const hit = target(e.clientX, e.clientY)
    if (e.type === 'pointerup' && moved.current && hit >= 0) move(hit)
  }
  return (
    <section id="road" tabIndex={-1} className="shell workshop reveal" aria-labelledby="labtitle">
      <div className="sectiontext">
        <div className="smallhead">Try the planner</div>
        <h2 id="labtitle">
          <Headline>One stop changes everything.</Headline>
        </h2>
        <p>The Tea Museum is in Munnar. Should you drive there from Kochi or visit when you’re in town?</p>
        <div className="lanes" ref={board}>
          {['Kochi', 'Munnar'].map((name, i) => (
            <div key={name} className={'lane ' + (over === i ? 'target' : '')}>
              <b>
                Day {i + 1} · {name}
              </b>
              {day === i ? (
                <button
                  key="museum"
                  className="grab"
                  onPointerDown={start}
                  onPointerMove={handle}
                  onPointerUp={release}
                  onPointerCancel={release}
                  onClick={(e) => {
                    if (!moved.current || e.detail === 0) move(1 - day)
                    moved.current = false
                  }}
                  aria-label={'Move Tea Museum to day ' + (2 - day)}
                >
                  <span>⠿</span>Tea Museum
                </button>
              ) : (
                <button key="target" className="drop" onClick={() => move(i)}>
                  Move here
                </button>
              )}
            </div>
          ))}
        </div>
        <p className="micro">Tap or drag the museum to the other day.</p>
      </div>
      <div className="mapcard">
        <MapScene optimized={!!day} />
        <div className="mapbody" aria-live="polite">
          <strong className={day ? 'good' : 'warning'}>
            {day ? '✓ Back on track. You save 250 km.' : 'Long first day · 250 km detour'}
          </strong>
          <div className="metrics" key={km}>
            <span>
              Trip distance<b>{km} km</b>
            </span>
            <span>
              Driving time<b>{bill.wheelHours.toFixed(1)} h</b>
            </span>
            <span>
              Per person<b>{money(bill.perHead)}</b>
            </span>
          </div>
          <p className="micro">Example route · 4 friends · 3 nights · estimated costs</p>
          <button className="textlink" onClick={() => choose('Kerala', km, 3)}>
            Use this route in the calculator →
          </button>
        </div>
      </div>
    </section>
  )
}
export function Destinations({ play, calculate, choose }: Props) {
  const [index, setIndex] = useState(0)
  const [target, setTarget] = useState(0)
  const carousel = useRef<HTMLDivElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  const dest = stops[index],
    bill = calculate({ ...defaults, km: dest.km, nights: dest.nights })
  const go = (n: number) => {
    const el = carousel.current!
    setTarget(n)
    el.scrollTo({
      left: el.clientWidth * n,
      behavior: el.closest('[data-motion=off]') ? 'instant' : 'smooth',
    })
  }
  useEffect(() => {
    const track = carousel.current!
    const onScroll = () => {
      const next = Math.max(0, Math.min(4, Math.round(track.scrollLeft / track.clientWidth)))
      setIndex(next)
    }
    track.addEventListener('scroll', onScroll, { passive: true })
    return () => track.removeEventListener('scroll', onScroll)
  }, [])
  useEffect(() => {
    const el = controls.current!,
      btn = el.children[index] as HTMLElement
    el.scrollTo({
      left: btn.offsetLeft - el.clientWidth / 2 + btn.offsetWidth / 2,
      behavior: el.closest('[data-motion=off]') ? 'instant' : 'smooth',
    })
    if (
      carousel.current!.getBoundingClientRect().bottom > 0 &&
      carousel.current!.getBoundingClientRect().top < innerHeight
    )
      play('flip')
  }, [index, play])
  return (
    <section className="destinations reveal" aria-labelledby="destitle">
      <div className="shell">
        <div className="sectiontext">
          <span className="smallhead">Five trips to plan together</span>
          <h2 id="destitle">
            <Headline>Where to next?</Headline>
          </h2>
        </div>
        <div className="regions" ref={controls}>
          {stops.map((d, i) => (
            <button key={d.name} aria-pressed={i === index} onClick={() => go(i)}>
              {d.name}
            </button>
          ))}
        </div>
      </div>
      <div className="cinema">
        <div
          className="panoramas"
          ref={carousel}
          tabIndex={0}
          aria-label="Scenic routes. Swipe or use the left and right arrow keys."
          onKeyDown={(e) => {
            if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
              e.preventDefault()
              go(index + (e.key === 'ArrowRight' ? 1 : -1))
            }
          }}
        >
          {stops.map((d, i) => (
            <div className="panorama" key={d.name}>
              {/* Keep every snap point, but load only nearby art and the chosen destination. */}
              {(Math.abs(index - i) <= 1 || target === i) && (
                <img {...panoramas[i]} sizes={panoramaSizes} alt="" loading="lazy" decoding="async" />
              )}
              <div>
                <b>0{i + 1} / 05</b>
                <h3>{d.name}</h3>
                <span>{d.note}</span>
              </div>
            </div>
          ))}
        </div>
        <div className="turn">
          <button aria-label="Previous destination" onClick={() => go((index + 4) % 5)}>
            ←
          </button>
          <button aria-label="Next destination" onClick={() => go((index + 1) % 5)}>
            →
          </button>
        </div>
      </div>
      <div className="shell tripstub" aria-live="polite">
        <div key={index}>
          <strong>{dest.places}</strong>
          <p>
            {dest.nights + 1} days · {dest.km} km · ~{Math.round(bill.wheelHours)} h on the road
          </p>
        </div>
        <button className="btn primary" onClick={() => choose(dest.name, dest.km, dest.nights)}>
          Adjust {money(bill.perHead)} / person →
        </button>
      </div>
      <p className="shell micro">
        Estimates for four by car with shared rooms and meals. Allow extra time on mountain roads.
      </p>
    </section>
  )
}
