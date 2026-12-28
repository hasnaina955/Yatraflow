// ============ "Who's in?" at the end of the page ============
// Six friends take their seats in the Start a trip button. The button is a
// plain link from the first moment, and the words read the same without the
// motion. The friends are decoration, so assistive tech gets one line instead.
import { useEffect, useRef } from 'react'
import { appLink } from '../lib/appLink'
import { signupThenCreatePath } from '../lib/routes'
import { attachFooterCrew } from './footerCrewStage'

/** Sample names. Nobody in the app is behind them. */
const FRIENDS = [
  { name: 'Aman', tone: 'sea' },
  { name: 'Ria', tone: 'marigold' },
  { name: 'Meera', tone: 'plum' },
  { name: 'Kabir', tone: 'lagoon' },
  { name: 'Sana', tone: 'bloom' },
  { name: 'Joel', tone: 'deep' },
]
/** Sora's question mark without its dot. The dot is the one that travels. */
const HOOK = 'M178 245V419H271Q324 419 350 447.5Q376 476 376 517Q376 546 364.5 567.5Q353 589 331.5 601.5Q310 614 280 614Q248 614 226 600.5Q204 587 192 565Q180 543 180 515H27Q27 581 56.5 634.5Q86 688 144 720Q202 752 284 752Q360 752 415 723.5Q470 695 500 645Q530 595 530 530V518Q530 454 499.5 405.5Q469 357 411 329.5Q353 302 270 300L339 355L337 245Z'

/** One face of the button. The filled face lies over the open one and is uncovered from the last seat. */
function Face({ filled = false }: { filled?: boolean }) {
  return (
    <span className={filled ? 'footer-crew-face is-filled' : 'footer-crew-face'} aria-hidden={filled || undefined}>
      <span className="footer-crew-seats">{FRIENDS.map(({ name }) => <i key={name} />)}</span>
      <span>Start a trip</span>
      <svg className="footer-crew-arrow" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 12h16m-6-6 6 6-6 6" /></svg>
    </span>
  )
}

export function FooterCrew() {
  const ref = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const root = ref.current
    if (!root || typeof IntersectionObserver === 'undefined' || typeof ResizeObserver === 'undefined') return
    try {
      return attachFooterCrew(root)
    } catch {
      // Decoration must not take the page down. The still picture stays.
      root.removeAttribute('data-live')
    }
  }, [])
  return (
    <section ref={ref} className="footer-crew" aria-label="Start a trip">
      <svg className="footer-crew-thread" aria-hidden="true" focusable="false">
        {FRIENDS.map(({ name }) => <path key={name} pathLength="1" />)}
      </svg>
      <h2 className="footer-crew-line">
        <span className="sr-only">Who’s in? Everyone’s in.</span>
        <span className="footer-crew-plain" aria-hidden="true">Everyone’s in.</span>
        <span className="footer-crew-words" aria-hidden="true">
          <span className="footer-crew-mask">
            <span className="footer-crew-who">Who</span>
            <span className="footer-crew-everyone">Everyone</span>
          </span>
          <span className="footer-crew-tail">’s in</span>
          <svg className="footer-crew-hook" viewBox="0 0 563 1240" focusable="false">
            <path transform="translate(0 960) scale(1 -1)" d={HOOK} />
          </svg>
        </span>
      </h2>
      <p className="footer-crew-count" aria-hidden="true">
        <b className="footer-crew-number">{FRIENDS.length}</b> of {FRIENDS.length} going<span className="footer-crew-news" />
      </p>
      <a className="footer-crew-button" {...appLink(signupThenCreatePath())}>
        <Face />
        <Face filled />
      </a>
      <button type="button" className="footer-crew-again">
        <span aria-hidden="true">↻</span>Ask again
      </button>
      <div className="footer-crew-people" aria-hidden="true">
        {FRIENDS.map(({ name, tone }) => (
          <span key={name} className={`footer-crew-friend is-${tone}`} data-name={name}>{name[0]}</span>
        ))}
        <span className="footer-crew-dot" />
      </div>
    </section>
  )
}
