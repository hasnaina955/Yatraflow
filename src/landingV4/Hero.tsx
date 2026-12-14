import { Download } from 'lucide-react'
import { useInstallAction } from '../components/useInstallAction'
import { appLink } from '../lib/appLink'
function Speaker({ muted }: { muted: boolean }) {
  return (
    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3 9v6h4l5 4V5L7 9Z" />
      <path d={muted ? 'M16 10l5 5m-5 0 5-5' : 'M16 9q3 3 0 6M19 6q6 6 0 12'} />
    </svg>
  )
}
function Chat() {
  const threads = [
    ['N', 'Nia', 'Goa or Kerala?', 'Where', 'Kerala'],
    ['K', 'Kabir', 'Free after the 15th!', 'When', '16–19 Jan'],
    ['A', 'Anu', '₹9k each?', 'Budget', '₹9,000 each'],
    ['R', 'Ravi', 'I can drive!', 'Ride', 'Ravi’s car'],
  ]
  return (
    <div className="thread" aria-hidden="true">
      <div className="organise">
        <span className="smallhead">The group has spoken</span>
        <h2>
          We’re going to <em>Kerala!</em>
        </h2>
      </div>
      {threads.map(([letter, name, text, title, value]) => (
        <div className="bubble" key={letter}>
          <span className="ask">
            <i>{letter}</i>
            <span>
              <b>{name}</b>
              {text}
            </span>
          </span>
          <span className="answer">
            <b>{title}</b>
            {value}
            <i>✓</i>
          </span>
        </div>
      ))}
    </div>
  )
}
interface HeroProps {
  signedIn: boolean
  startPath: `/${string}`
  sound: boolean
  toggleSound: () => void
  headline: string
  support: string
}
export function Hero({ signedIn, startPath, sound, toggleSound, headline, support }: HeroProps) {
  const { mode, install, guide } = useInstallAction()
  const parts = headline.match(/^(.+?) (together) (.+?) (chaotic group chat\.)$/)
  return (
    <>
      {guide}
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="0"
        height="0"
        style={{ position: 'absolute' }}
        aria-hidden="true"
      >
        <symbol id="yfbrand" viewBox="4.25 5.5 55.5 56.5">
          <path d="M15 6C15 26 32 24 32 40" fill="none" strokeWidth="11" stroke="#0B6B63" />
          <path d="M49 6C49 26 32 24 32 40V46" fill="none" strokeWidth="11" stroke="#0D8D82" />
          <circle cx="32" cy="56" r="5.5" fill="#F59E2D" />
        </symbol>
        <symbol id="arrow" viewBox="0 0 24 24">
          <path d="M3 12h17m-7-7 7 7-7 7" />
        </symbol>
        <symbol id="ticket" viewBox="0 0 24 24">
          <path d="M2 5h20v4a3 3 0 0 0 0 6v4H2v-4a3 3 0 0 0 0-6Z M15 5v2m0 4v2m0 4v2" />
        </symbol>
        <symbol id="pin" viewBox="0 0 24 24">
          <path d="M20 10q0 5-8 12-8-7-8-12a8 8 0 0 1 16 0Z" />
          <circle cx="12" cy="10" r="2.8" />
        </symbol>
        <symbol id="route" viewBox="0 0 24 24">
          <circle cx="5" cy="18" r="3" />
          <circle cx="19" cy="6" r="3" />
          <path d="M8 18h10a3 3 0 1 0 0-6H6a3 3 0 1 1 0-6h10" />
        </symbol>
        <symbol id="people" viewBox="0 0 24 24">
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2 20v-1a6.5 5 0 0 1 13 0v1M16 5a3.5 3.5 0 0 1 0 6.5m2 3Q22 15 22 20" />
        </symbol>
        <symbol id="cal" viewBox="0 0 24 24">
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M7 3v4m10-4v4M3 10h18" />
        </symbol>
      </svg>
      <div id="journey" tabIndex={-1}>
        <div id="pinboard">
          <div id="yfmain">
            <div className="shell stage">
              <div className="copy">
                <div className="smallhead">
                  <svg className="sun" viewBox="0 0 32 24" aria-hidden="true">
                    <path d="M2 18h28M7 22h18M9 18a7 7 0 0 1 14 0M16 2v5M6 6l3 3m14 0 3-3M2 13l3 1m22 0 3-1" />
                  </svg>
                  Built for Indian travellers
                </div>
                <h1 id="headline" aria-label={headline}>
                  {parts ? (
                    <>
                      <span>{parts[1]}</span>{' '}
                      <span>
                        <em>
                          {parts[2]}
                          <svg viewBox="0 0 250 17" aria-hidden="true">
                            <path d="M2 11Q96 -6 246 8Q253 9 246 11Q147 5 6 17Z" fill="#f6a634" />
                          </svg>
                        </em>{' '}
                        {parts[3]}
                      </span>{' '}
                      <span>{parts[4]}</span>
                    </>
                  ) : (
                    <span>{headline}</span>
                  )}
                </h1>
                <p>{support}</p>
                <div className="actions">
                  <a className="btn primary" {...appLink(startPath)}>
                    {signedIn ? 'Plan a new trip' : 'Start a trip plan'}{' '}
                    <svg className="i" aria-hidden="true">
                      <use href="#arrow" />
                    </svg>
                  </a>
                  <a className="btn outline" href="#sample">
                    <svg className="i" viewBox="0 0 24 24" aria-hidden="true">
                      <circle cx="12" cy="12" r="9.5" />
                      <path d="M10 8l6 4-6 4Z" strokeWidth="1.2" fill="currentColor" />
                    </svg>
                    Try a sample trip
                  </a>
                </div>
                {mode && (
                  <button type="button" className="install-link" onClick={install} aria-haspopup={mode === 'ios' ? 'dialog' : undefined}>
                    <Download size={16} aria-hidden /> Install YatraFlow
                  </button>
                )}
              </div>
              <div className="detail" id="details" inert={true}>
                <div>
                  <h3 id="dayTitle" aria-live="polite"></h3>
                  <p>Tap a photo to pick a day. Tap again to flip it.</p>
                  <div className="stop">
                    <time>9:00 am</time>
                    <i className="point"></i>
                    <span id="early"></span>
                  </div>
                  <div className="stop">
                    <time>1:00 pm</time>
                    <i className="point"></i>
                    <span id="lunch"></span>
                  </div>
                  <div className="stop">
                    <time>3:00 pm</time>
                    <i className="point"></i>
                    <span id="late"></span>
                  </div>
                </div>
                <div className="poll">
                  <h3>Where should we go at 3?</h3>
                  <p>Three friends voted. Add your vote.</p>
                  <div id="votes" role="group" aria-label="Vote for the afternoon stop">
                    <button className="choice" aria-pressed="false">
                      <i></i>
                      <span></span>
                      <small></small>
                    </button>
                    <button className="choice" aria-pressed="false">
                      <i></i>
                      <span></span>
                      <small></small>
                    </button>
                  </div>
                  <p id="result" role="status"></p>
                </div>
              </div>
              <div className="intro">
                <div className="smallhead">
                  <svg className="i" aria-hidden="true">
                    <use href="#route" />
                  </svg>{' '}
                  Sample trip <i></i> 4 friends
                </div>
                <h2 id="triptitle">
                  Four days in <em>Kerala</em>
                </h2>
              </div>
              <svg id="airway" aria-hidden="true">
                <defs>
                  <mask id="draw">
                    <path id="drawline" stroke="white" strokeWidth="9" fill="none" />
                  </mask>
                  <g id="plane">
                    <path
                      d="M-26-22 34 0-26 20-17 0Z"
                      fill="#228e82"
                      stroke="#086a63"
                      strokeLinejoin="round"
                      strokeWidth="1.4"
                    />
                    <path d="M-26-22 34 0-17 0Z" fill="#66cbb5" />
                    <path d="M-17 0 34 0-23 7Z" fill="#074e49" />
                    <path d="M-23 7 34 0-11 11Z" fill="#ffbf5c" />
                  </g>
                </defs>
                <path
                  id="air"
                  stroke="#34897d"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeDasharray="4 7"
                  fill="none"
                  mask="url(#draw)"
                />
              </svg>
              <svg className="foreground" aria-hidden="true">
                <use id="jet" href="#plane" />
              </svg>
              <Chat />
              <div className="photographs" role="group" aria-label="Kerala in four days">
                <button className="photo" aria-label="Day 1, Kochi" aria-pressed="false">
                  <span className="note">
                    <small>Day 01</small>
                    <b>Cast a line in Fort Kochi</b>✧
                  </span>
                  <span className="print">
                    <span className="snapshot image0"></span>
                    <span className="label">
                      Kochi<span className="day">Day 01</span>
                    </span>
                    <span className="tape"></span>
                    <svg className="heart" viewBox="0 0 42 42" aria-hidden="true">
                      <path
                        d="M22 36C15 30 0 20 5 9c4-8 14-1 15 8C23 8 34 0 37 11 41 23 26 32 19 37"
                        fill="none"
                        stroke="#ea614b"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </span>
                </button>
                <button className="photo" aria-label="Day 2, Munnar" aria-pressed="false">
                  <span className="note">
                    <small>Day 02</small>
                    <b>Walk the tea trails</b>✧
                  </span>
                  <span className="print">
                    <span className="snapshot image1"></span>
                    <span className="label">
                      Munnar<span className="day">Day 02</span>
                    </span>
                    <span className="tape"></span>
                    <svg className="heart" viewBox="0 0 42 42" aria-hidden="true">
                      <path
                        d="M22 36C15 30 0 20 5 9c4-8 14-1 15 8C23 8 34 0 37 11 41 23 26 32 19 37"
                        fill="none"
                        stroke="#ea614b"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </span>
                </button>
                <button className="photo" aria-label="Day 3, Thekkady" aria-pressed="false">
                  <span className="note">
                    <small>Day 03</small>
                    <b>Spot elephants at Periyar</b>✧
                  </span>
                  <span className="print">
                    <span className="snapshot image2"></span>
                    <span className="label">
                      Thekkady<span className="day">Day 03</span>
                    </span>
                    <span className="tape"></span>
                    <svg className="heart" viewBox="0 0 42 42" aria-hidden="true">
                      <path
                        d="M22 36C15 30 0 20 5 9c4-8 14-1 15 8C23 8 34 0 37 11 41 23 26 32 19 37"
                        fill="none"
                        stroke="#ea614b"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </span>
                </button>
                <button className="photo" aria-label="Day 4, Alleppey" aria-pressed="false">
                  <span className="note">
                    <small>Day 04</small>
                    <b>Drift through the canals</b>✧
                  </span>
                  <span className="print">
                    <span className="snapshot image3"></span>
                    <span className="label">
                      Alleppey<span className="day">Day 04</span>
                    </span>
                    <span className="tape"></span>
                    <svg className="heart" viewBox="0 0 42 42" aria-hidden="true">
                      <path
                        d="M22 36C15 30 0 20 5 9c4-8 14-1 15 8C23 8 34 0 37 11 41 23 26 32 19 37"
                        fill="none"
                        stroke="#ea614b"
                        strokeWidth="3.2"
                        strokeLinecap="round"
                      />
                    </svg>
                  </span>
                </button>
              </div>
              <div id="postmark" aria-hidden="true">
                <svg viewBox="0 0 170 128" fill="none" stroke="currentColor">
                  <defs>
                    <path id="round" d="M25 65a40 40 0 1 1 80 0a40 40 0 1 1 -80 0" />
                  </defs>
                  <circle cx="65" cy="65" r="57" strokeWidth="2.4" />
                  <circle cx="65" cy="65" r="53" />
                  <circle cx="65" cy="65" r="34" />
                  <text
                    fill="currentColor"
                    stroke="none"
                    fontFamily="Sora"
                    fontWeight="750"
                    fontSize="13"
                    letterSpacing="3.1"
                  >
                    <textPath href="#round" startOffset="1%">
                      Kerala • India • Kerala • India •{' '}
                    </textPath>
                  </text>
                  <path
                    d="M43 81Q68 85 85 81M51 76h29M58 76q-2-20 13-27M62 76q-4-18 9-27M51 58Q55 44 71 49Q57 50 51 58ZM55 40Q65 37 71 49Q63 41 55 40ZM71 49Q80 34 86 45Q78 41 71 49Q89 43 87 61Q81 50 71 49ZM71 49Q80 58 74 65Q76 59 71 49Z"
                    strokeWidth="2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  <path
                    d="M102 60c24 10 34-10 65-3M103 67c24 10 34-10 65-3M102 74c24 10 34-10 65-3"
                    strokeWidth="1.7"
                  />
                </svg>
              </div>
              <div className="switcher" aria-label="Preview another photo">
                <button type="button" aria-label="Previous photo" id="prev">
                  <svg className="i" aria-hidden="true">
                    <use href="#arrow" />
                  </svg>
                </button>
                <span id="caption" aria-live="polite">
                  Munnar, Kerala
                </span>
                <button type="button" aria-label="Next photo" id="next">
                  <svg className="i" aria-hidden="true">
                    <use href="#arrow" />
                  </svg>
                </button>
              </div>
              <a className="unfold" href="#sample">
                <span className="mouse"></span>Scroll to unpack
              </a>
              <a className="down" href="#road">
                Edit the route <span>↓</span>
              </a>
            </div>
          </div>
          <div className="tools">
            <button
              type="button"
              className="audio"
              aria-pressed={sound}
              aria-label={sound ? 'Mute sounds' : 'Enable sounds'}
              title={sound ? 'Mute sounds' : 'Enable sounds'}
              onClick={toggleSound}
            >
              <Speaker muted={!sound} />
            </button>
            <button type="button" id="motion" aria-label="Pause motion" title="Pause motion">
              <svg className="i" aria-hidden="true" viewBox="0 0 24 24">
                <path d="M9 6v12M15 6v12" strokeWidth="3" />
              </svg>
            </button>
          </div>
        </div>
        <div id="sample" tabIndex={-1} aria-label="Sample trip"></div>
      </div>
      <div className="rail" aria-hidden="true"></div>
    </>
  )
}
