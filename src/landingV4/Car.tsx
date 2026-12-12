import type { CSSProperties } from 'react'

const outlines = {
  fuel: 'M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M2 21h14M7 7h4v3H7zM14 12h1q2 0 2 2v3a2 2 0 0 0 4 0V9l-4-5M21 10l-3-1V6',
  bed: 'M2 20v-9h20v9M2 17h20M4 11V5h16v6M7 11V8h4v3m2 0V8h4v3',
  food: 'M4 3v6q0 4 4 4t4-4V3M8 3v18m12 0V3q-5 3-5 11h5',
  route:
    'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM18 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM9 6h8a3 3 0 1 1 0 6H7a3 3 0 1 0 0 6h8',
  night: 'M19 14a9 9 0 0 1-9-11 9.2 9.2 0 1 0 11 11ZM18 3v5m-2.5-2.5h5',
  copy: 'M9 8h10q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2V9q0-1 1-1ZM14 5V3H3v12h2',
  undo: 'M4 9h10a6 6 0 0 1 0 12h-4M9 4 4 9l5 5',
  check: 'M3 12l6 6L21 5',
  snip: 'M9 6a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM9 18a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM8 8l13 12M8 16 21 4',
  down: 'M5 9l7 7 7-7',
  pin: 'M20 10q0 5-8 12-8-7-8-12a8 8 0 1 1 16 0ZM15 10a3 3 0 1 0-6 0 3 3 0 0 0 6 0Z',
  send: 'M21 3 3 10l8 3 3 8 7-18ZM11 13 21 3',
  arrow: 'M3 12h17m-7-7 7 7-7 7',
  settings:
    'M4 7h5M14 7h6M4 17h9m5 0h2M14 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
}
export function Icon({ name }: { name: keyof typeof outlines }) {
  return (
    <svg
      className="yf-glyph"
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={outlines[name]} />
    </svg>
  )
}

export function Car({ value, change }: { value: number; change: (km: number) => void }) {
  const p = (value - 100) / 800
  return (
    <div className="drive-view" style={{ '--at': p, '--turn': p * 995 + 'deg' } as CSSProperties}>
      <div className="drive-paint" aria-hidden="true">
        <div className="hill-country" />
        <div className="highway" />
        <div className="van-track">
          <div className="wagon">
            <svg
              viewBox="0 0 144 92"
              fill="none"
              stroke="#233636"
              strokeWidth="2.5"
              strokeLinejoin="round"
              strokeLinecap="round"
            >
              <ellipse cx="71" cy="82" rx="66" ry="5" fill="#121c26" opacity=".55" stroke="none" />
              <path d="M23 26v-5h65v6m-67-5h71M41 10V6h11v5" />
              <rect x="27" y="9" width="37" height="13" rx="3.5" fill="#dc6a3f" />
              <path d="M34 10v11m22-11v11" stroke="#ffcc80" />
              <rect x="65" y="11" width="21" height="11" rx="4" fill="#55baa8" />
              <path d="M71 11v10" />
              <g className="van-body">
                <path d="M9 63V41q0-14 12-14h67q9 0 14 8l11 15 17 4q6 1 6 8v11H10Z" fill="#ffc254" />
                <path d="M11 51V38q0-10 12-10h63q10 0 15 8l10 15Z" fill="#fff4ce" stroke="none" />
                <path d="M17 48V38q0-4 5-4h17v14Zm28-14h24v14H45Zm30 0h13q6 0 9 6l5 8H75Z" fill="#28575a" />
                <path
                  d="m19 44 7-8h8L24 46Zm28 1 8-9h9l-9 10H47Zm30-3 5-6h6l-8 10h-3Z"
                  stroke="none"
                  fill="#91d8cd"
                />
                <path d="M11 65h124v7H11z" stroke="none" fill="#cc6126" />
                <path d="M42 53v15m30-15v15m-25-12h6m26 0h6" strokeWidth="2" />
                <rect x="131" y="56" width="6" height="9" rx="2" fill="#fffadb" />
                <path d="M10 54h6v8h-6Z" fill="#dc4526" />
                <path d="M7 69h14v6H7zm115 0h17v6h-17z" fill="#c7d6ca" />
                <path d="M100 49h8v5h-6z" fill="#233636" />
              </g>
              {[34, 108].map((x) => (
                <g key={x} transform={'translate(' + x + ',72)'}>
                  <circle r="12.6" fill="#192f35" />
                  <g className="hub">
                    <circle r="7" fill="#fff3c8" />
                    <path d="M-5 0H5M0-5V5" stroke="#918c76" strokeWidth="2" />
                    <circle r="1.7" fill="#233636" />
                  </g>
                </g>
              ))}
            </svg>
          </div>
        </div>
      </div>
      <div className="drive-line">
        <i />
      </div>
      <input
        id="drive"
        type="range"
        min="100"
        max="900"
        value={value}
        aria-label="Total drive in kilometres"
        aria-valuetext={value + ' kilometres'}
        onChange={(e) => change(+e.target.value)}
      />
    </div>
  )
}

export function Traveller({ i }: { i: number }) {
  const id = i % 4,
    skin = ['#a35f39', '#e9ac78', '#774230', '#d38453'][id],
    ink = '#30252a'
  return (
    <svg viewBox="0 0 48 48" className="friend" width="38" height="38">
      <circle cx="24" cy="24" r="24" fill={['#b7e3cf', '#ffd595', '#ccbfe7', '#ffbfaa'][id]} />
      <path
        d={id % 2 ? 'M8 37Q5 2 24 5Q42 2 42 36Z' : 'M10 22Q6 10 15 9q6-9 13-3 11-3 10 13L33 28H14Z'}
        fill={ink}
      />
      <path d="M5 48q0-15 19-15t19 15" fill={['#19786d', '#be5334', '#38518a', '#8b4274'][id]} />
      <path d="M19 32v4q5 7 10 0v-5" fill={skin} />
      <rect x="12" y="10" width="24" height="25" rx="11" fill={skin} />
      <path
        d={
          id === 1
            ? 'M11 22Q6 5 25 5q15 1 12 16l-8-9q-2 6-18 10Z'
            : 'M11 17q1-12 15-11 13 1 11 15l-7-9q-11 7-19 5'
        }
        fill={ink}
      />
      {id === 2 ? (
        <path d="M9 16Q10 2 23 3q12 0 14 10l7 3Z" fill="#ffc35b" />
      ) : id === 3 ? (
        <path d="M11 18Q23-2 37 18" stroke="#f8947c" strokeWidth="3" fill="none" />
      ) : null}
      {id % 2 ? (
        <path d="M19 22v2m10-2v2" stroke={ink} strokeWidth="2.4" strokeLinecap="round" />
      ) : (
        <g fill={ink}>
          <path d="M13 20h22v3h-2q-1 8-8 2l-1-3-2 3q-6 6-8-2h-1Z" />
          <path d="m17 22 2 0m8 0h2" stroke="#fffae1" />
        </g>
      )}
      <path d="M21 29q3 3 6 0" stroke="#fff9e1" fill="none" strokeLinecap="round" strokeWidth="1.7" />
    </svg>
  )
}
