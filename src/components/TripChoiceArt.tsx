// Small screen-printed illustrations for the guided choices. The ink and paper
// belong to the artwork. The surrounding control follows the active theme.
import type { ReactElement } from 'react'
import type { StayStyle, TransportMode, TravelStyle } from '../data/types'

const ink = '#203748'
const cream = '#fff5d8'
const gold = '#ffb435'
const coral = '#ed674f'
const sea = '#239a90'
const sky = '#90d6e4'
const blue = '#5077b9'

function Wheel({ x, y = 46, r = 7 }: { x: number; y?: number; r?: number }) {
  return <g transform={`translate(${x} ${y})`}>
    <circle r={r} fill={ink} />
    <circle r={r - 2.5} fill={cream} />
    <circle r={1.2} fill={ink} stroke="none" />
  </g>
}

function Car({ kind }: { kind: 'car' | 'rental' | 'taxi' }) {
  const taxi = kind === 'taxi'
  const rack = kind === 'car'
  return <>
    {rack && <g>
      <path d="M25 21h28m-24 0v3m20-3v3M36 12v-2h8v2" fill="none" />
      <rect x="27" y="12" width="24" height="8" rx="2" fill={gold} />
      <path d="M32 12v8m14-8v8" />
    </g>}
    {taxi && <path d="M36 23l2-6h11l2 6" fill={gold} />}
    <path d="M12 43l1-10 6-2 5-7q2-2 6-2h22q4 0 6 3l9 8 12 2q4 1 4 5v6H12Z" fill={taxi ? gold : rack ? sea : coral} />
    <path d="M22 33l6-8h12v8zm21 0v-8h9q2 0 4 2l6 6z" fill={sky} />
    <path d="M31 27l-3 4m23-4l-3 4" stroke={cream} />
    <path d="M14 38H80V45H14Z" fill={taxi ? ink : cream} stroke="none" />
    {taxi && <path d="M35 40h23m-20 3h20" stroke={gold} strokeDasharray="3 3" strokeWidth="2.5" />}
    <path d="M13 39h4v-4h-4m65 2h5v4h-5zM45 36h4m-14 0h3" fill={cream} />
    <path d="M11 45h73" strokeWidth="3" />
    <Wheel x={26} /><Wheel x={69} />
  </>
}

function Bike({ hire = false }: { hire?: boolean }) {
  return <>
    <Wheel x={24} y={44} r={10} /><Wheel x={71} y={44} r={10} />
    <path d="M14 36q10-10 20 0m27-1q8-8 17-2" fill="none" strokeWidth="3" />
    <path d="M71 44L58 19h-7m10 4l4-10h4M24 44h22l13-16M34 31l11 13L28 29" fill="none" strokeWidth="3" />
    <path d="M62 21h6v7h-6z" fill={gold} />
    {hire ? <g>
      <path d="M13 40q3-12 12-12h16l4 11h8q8-4 3-17h6l5 10-10 13H34l-5-5z" fill={sky} />
      <rect x="22" y="24" width="21" height="5" rx="2" fill={ink} />
      <path d="M19 36h11" stroke={cream} />
    </g> : <g>
      <rect x="35" y="32" width="15" height="11" rx="3" fill={cream} />
      <path d="M21 25l19 2q14-11 18 3l-10 4h-9l-4-4H21Z" fill={coral} />
      <path d="M19 26h19M20 48h26" strokeWidth="4" />
      <path d="M38 36h9m-8 3h7" />
      <rect x="16" y="16" width="15" height="9" rx="2" fill={gold} />
      <path d="M21 16v9m5-9v9" />
    </g>}
  </>
}

function Coach({ train = false }: { train?: boolean }) {
  return <>
    {train ? <path d="M10 55h76M36 20l12-7-8-5h14M11 6h70" fill="none" /> : <rect x="21" y="14" width="32" height="5" rx="2" fill={gold} />}
    <path d={train ? 'M11 47V23q0-4 4-4h44q9 0 14 7l9 12q5 10-6 10z' : 'M12 47V24q0-5 5-5h53q7 0 8 7l3 15v6Z'} fill={train ? blue : coral} />
    <path d="M14 22h45v13H14zM62 23h7l8 12H62Z" fill={sky} />
    <path d="M25 22v13m12-13v13m11-13v13" />
    <path d="M14 39h65" stroke={cream} strokeWidth="3" />
    <path d="M66 26l-2 4m-43-5l-4 6m15-6l-4 6m16-6l-4 6" stroke={cream} />
    <path d="M75 43h5" stroke={gold} strokeWidth="3" />
    <Wheel x={25} y={48} r={5} /><Wheel x={66} y={48} r={5} />
  </>
}

function Spark({ x, y }: { x: number; y: number }) {
  return <path transform={`translate(${x} ${y})`} d="M0-6Q1-1 5 0 1 1 0 6-1 1-5 0-1-1 0-6Z" fill={gold} strokeWidth="1.2" />
}

const transport: Record<TransportMode, ReactElement> = {
  car: <Car kind="car" />, rental: <Car kind="rental" />, taxi: <Car kind="taxi" />,
  motorcycle: <Bike />, 'rented-motorcycle': <Bike hire />,
  train: <Coach train />, bus: <Coach />,
  flight: <g transform="rotate(-15 48 32)">
    <path d="M51 29L31 11h9l25 18" fill={sky} />
    <path d="M13 39L7 20h8l12 10h43q9 0 16 7 0 5-14 5H26Z" fill={cream} />
    <path d="M26 30L15 20H7l4 12Z" fill={coral} />
    <path d="M27 36h39" strokeDasharray="1 5" strokeWidth="3" />
    <path d="M55 38L31 55h11l26-17" fill={sky} />
    <path d="M79 33h-7l2 4h9" fill={blue} />
  </g>,
  mixed: <g>
    <path d="M46 54V11h5v43" fill={cream} />
    <path d="M24 13h43l8 8-8 8H24Z" fill={gold} />
    <path d="M69 32H27l-8 8 8 8h42Z" fill={sea} />
    <path d="M37 21h22m-4-4 4 4-4 4M57 40H35m4-4-4 4 4 4" fill="none" strokeWidth="2.6" />
  </g>,
}

function Tree({ x, y }: { x: number; y: number }) {
  return <g transform={`translate(${x} ${y})`}>
    <path d="M0 0v-10" /><path d="M-7-6l4-7h-2l5-11 6 11H4l4 7Z" fill={sea} />
  </g>
}

function Lodge({ tier }: { tier: StayStyle }) {
  const palace = tier === 'luxury'
  const cottage = tier === 'budget'
  return <>
    <Tree x={17} y={53} /><Tree x={80} y={53} />
    {cottage ? <g>
      <path d="M24 53V32l17-14h19l11 16v19z" fill={cream} />
      <path d="M20 36l19-20h20l16 20H58L39 21 24 36Z" fill={coral} />
      <path d="M35 53V38h9v15m12-12h9v7h-9z" fill={sea} />
      <path d="M50 34v19M32 31h12" />
    </g> : <g>
      <path d="M20 53V25h56v28Z" fill={palace ? '#f7aa83' : '#ffcf77'} />
      <path d="M18 25v-4h60v4z" fill={palace ? coral : sea} />
      <rect x="36" y="17" width="24" height="36" fill={cream} />
      {palace ? <path d="M34 17Q34 10 48 4Q62 10 62 17ZM18 21Q18 15 27 11Q36 15 36 21ZM60 21Q60 15 69 11Q78 15 78 21Z" fill={gold} />
        : <path d="M34 17L48 7l14 10z" fill={sea} />}
      {[25, 65].map(x => <path key={x} transform={`translate(${x} 0)`} d="M0 35v-5q3-4 6 0v5zm0 12v-5q3-4 6 0v5Z" fill={blue} />)}
      <path d="M42 53V41q6-9 12 0v12zM45 23h6v7h-6Z" fill={sea} />
      <path d="M33 33h30M18 38h17m26 0h17" />
    </g>}
    <path d="M10 54h76" />
  </>
}

function Summit() {
  return <>
    <path d="M8 52l21-29 16 29zm45 0 17-26 18 26z" fill={sea} />
    <path d="M20 52l28-40 29 40z" fill={blue} />
    <path d="M34 32l14-20 15 21-10-4-5 8-6-8z" fill={cream} />
    <Tree x={18} y={55} /><Tree x={76} y={56} />
  </>
}

function Party({ count }: { count: number }) {
  return <>{Array.from({ length: count }, (_, n) => {
    const x = 48 + (n - (count - 1) / 2) * 23
    return <g key={n} transform={`translate(${x} ${count === 3 && n === 1 ? 9 : 0})`}>
      <path d="M-13 45v-5a13 13 0 0 1 26 0v5Z" fill={[coral, gold, sea][n]} />
      <circle cy="20" r="8" fill="#d89163" />
      <path d="M-8 21Q-11 10 0 10q9 0 8 10l-6-5q-3 5-10 6Z" fill={ink} />
    </g>
  })}</>
}

const styles: Record<TravelStyle, ReactElement> = {
  relaxed: <>
    <circle cx="52" cy="25" r="12" fill={gold} />
    <path d="M9 51q14-4 26 0t26 0 26 0" fill="none" stroke={sea} strokeWidth="4" />
    <path d="M15 54q14-16 9-36m58 36Q69 36 74 18" fill="none" strokeWidth="4" />
    {[24, 74].map(x => <path key={x} transform={`translate(${x} 18)`} d="M0 0Q-8-13-18 2l13-1q-8 2-7 11L0 3l13 9q-1-9-8-11l12 1Q12-11 2-3L0-12Q-5-8 0 0Z" fill={sea} />)}
    <path d="M24 29q23 14 49 0Q53 64 24 29Z" fill={coral} />
  </>,
  balanced: <>
    <circle cx="48" cy="9" r="6" fill="none" strokeWidth="3" />
    <circle cx="48" cy="34" r="23" fill={gold} /><circle cx="48" cy="34" r="19" fill={cream} />
    <path d="M48 16v4m0 28v4M30 34h4m28 0h4" />
    <path d="M60 22l-7 17-10-10Z" fill={coral} /><path d="M36 46l7-17 10 10Z" fill={sea} />
    <circle cx="48" cy="34" r="2.5" fill={cream} />
  </>,
  packed: <>
    <rect x="37" y="8" width="22" height="14" rx="5" fill="none" strokeWidth="4" />
    <rect x="19" y="17" width="58" height="36" rx="7" fill={coral} />
    <path d="M29 17h6v36h-6zm32 0h6v36h-6z" fill={gold} />
    <path d="M20 32h57" /><rect x="40" y="25" width="16" height="16" rx="3" fill={cream} transform="rotate(-14 48 33)" />
    <path d="M43 37l5-8 6 6" fill={sea} />
    <path d="M28 55h5m30 0h5" strokeWidth="4" />
  </>,
  adventure: <Summit />,
  luxury: <>
    <path d="M46 22v-9h-4V9h12v4h-4v9" fill={gold} />
    <path d="M23 44a25 25 0 0 1 50 0z" fill={gold} />
    <path d="M30 38q2-8 9-11" stroke={cream} strokeWidth="4" fill="none" />
    <rect x="17" y="44" width="62" height="8" rx="4" fill={coral} />
    <Spark x={72} y={15} />
  </>,
  budget: <>
    <path d="M21 26L64 9l6 26-46 13Z" fill={sea} />
    <path d="M22 26L52 8l10 19" fill={cream} />
    <rect x="20" y="23" width="52" height="31" rx="6" fill={coral} />
    <path d="M24 27h43M24 49h43" stroke={cream} strokeWidth="1.5" strokeDasharray="2 4" />
    <rect x="51" y="31" width="24" height="14" rx="4" fill={gold} />
    <circle cx="59" cy="38" r="2" fill={ink} />
  </>,
  family: <Party count={3} />,
  spiritual: <>
    <path d="M48 18V4l15 4-15 4" fill={coral} />
    <path d="M26 52V35h44v17Z" fill={gold} />
    <path d="M18 36l30-12 30 12zM26 27l22-10 22 10zM34 19l14-7 14 7Z" fill={coral} />
    <path d="M42 52V41q6-6 12 0v11" fill={ink} />
    <path d="M33 37v14m30-14v14M20 53h56" strokeWidth="3" />
    <Spark x={22} y={18} />
  </>,
  'food-focused': <>
    <ellipse cx="48" cy="38" rx="36" ry="17" fill={gold} />
    <ellipse cx="48" cy="37" rx="31" ry="13" fill={cream} />
    {[28, 48, 68].map((x, i) => <g key={x}>
      <path d={`M${x - 9} 24q9 27 18 0`} fill={sky} />
      <ellipse cx={x} cy="24" rx="9" ry="4" fill={[coral, gold, sea][i]} />
    </g>)}
    <path d="M34 46q3-18 21-7l5 7Z" fill={gold} />
    <path d="M39 14q5-2 0-7m13 7q5-2 0-7" fill="none" />
  </>,
  creator: <>
    <path d="M26 24V15h9v9m3-2 4-10h15l5 10" fill={ink} />
    <rect x="19" y="20" width="58" height="33" rx="6" fill={sea} />
    <path d="M20 29h56v16H20Z" fill={cream} />
    <circle cx="49" cy="36" r="15" fill={cream} />
    <circle cx="49" cy="36" r="11" fill={ink} />
    <circle cx="46" cy="33" r="4" fill={sky} />
    <circle cx="68" cy="25" r="2" fill={coral} />
    <Spark x={75} y={10} />
  </>,
}

type Choice = { mode: TransportMode } | { stay: StayStyle } | { style: TravelStyle } | { drivers: number }

export function TripChoiceArt(choice: Choice) {
  const drawing = 'mode' in choice ? transport[choice.mode]
    : 'stay' in choice ? <Lodge tier={choice.stay} />
    : 'drivers' in choice ? <Party count={choice.drivers} /> : styles[choice.style]
  return (
    <svg className="ct-choice-art" viewBox="0 0 96 64" aria-hidden="true" focusable="false"
      stroke={ink} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" fill="none">
      <g stroke="none">
        <circle cx="48" cy="32" r="29" fill="currentColor" />
        <ellipse cx="48" cy="55" rx="34" ry="3" fill={ink} opacity=".16" />
      </g>
      <g className="ct-choice-drawing">{drawing}</g>
      <g className="ct-choice-shine"><Spark x={12} y={16} /><Spark x={85} y={30} /></g>
    </svg>
  )
}
