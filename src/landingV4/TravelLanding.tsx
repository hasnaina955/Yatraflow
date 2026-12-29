import { useEffect, useRef, useState, useCallback } from 'react'
import { Hero } from './Hero'
import { mountDeck } from './deck.js'
import { defaults, type Cue } from './model'
import { RouteLab, Destinations } from './Trips'
import { Calculator } from './Calculator'
import { Suitcase } from './Suitcase'
import '@fontsource-variable/caveat/index.css'
import '@fontsource/dm-serif-display/latin-400-italic.css'
import './landing.css'
import './edition.css'
import { Postcard } from './Postcard'

import { PlanBench } from '../components/PlanBench'
import { appLink } from '../lib/appLink'
import { HERO_HEADLINE, HERO_SUPPORT } from '../lib/positioning'
import { CREATE_PATH, signupThenCreatePath } from '../lib/routes'
import { useDb, currentUser } from '../store/store'
import { useTheme } from '../lib/theme'
import { computeBenchBill as calculate } from '../lib/planBench'
import { lockPageScroll } from '../lib/scrollLock'

function useSound() {
  const audio = useRef<AudioContext | null>(null)
  const [enabled, setEnabled] = useState(false)
  const play = useCallback((cue: Cue) => {
    const ctx = audio.current
    if (!ctx || ctx.state !== 'running') return
    const n = Math.round(ctx.sampleRate * (cue === 'rip' ? 0.37 : cue === 'flip' ? 0.16 : 0.105)),
      buf = ctx.createBuffer(1, n, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < n; i++)
      data[i] =
        (Math.random() * 2 - 1) *
        (cue === 'rip' ? 0.26 + 0.74 * Math.abs(Math.sin((82 * i) / n + 13 * (i / n) ** 2)) ** 6 : 1) *
        Math.sin((Math.PI * i) / n) *
        (cue === 'snap' && i > n * 0.34 && i < n * 0.6 ? 0 : 1)
    const source = ctx.createBufferSource(),
      gain = ctx.createGain(),
      filter = ctx.createBiquadFilter()
    source.buffer = buf
    filter.type = 'bandpass'
    filter.frequency.value = cue === 'rip' ? 3900 : cue === 'flip' ? 2600 : cue === 'stamp' ? 280 : 1250
    gain.gain.value = 0.1
    source.connect(filter).connect(gain).connect(ctx.destination)
    source.start()
  }, [])
  const toggle = () => {
    if (audio.current) {
      void audio.current.close()
      audio.current = null
      setEnabled(false)
      return
    }
    if (!window.AudioContext) return
    const ctx = (audio.current = new AudioContext())
    void ctx.resume().then(() => play('snap'))
    setEnabled(true)
  }
  useEffect(
    () => () => {
      void audio.current?.close()
      audio.current = null
    },
    [],
  )
  return { play, toggle, enabled }
}
export default function TravelLanding({ onNavigate }: { onNavigate: (path: string) => void }) {
  const signedIn = Boolean(currentUser(useDb()))
  const dark = useTheme()
  const href = signedIn ? CREATE_PATH : signupThenCreatePath()
  const [showBench, setShowBench] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const join = useRef<HTMLDialogElement>(null)
  const releaseJoinLock = useRef<(() => void) | null>(null)
  const unlockJoin = useCallback(() => {
    const release = releaseJoinLock.current
    releaseJoinLock.current = null
    release?.()
  }, [])
  const openJoin = () => {
    const dialog = join.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
    if (!releaseJoinLock.current) {
      releaseJoinLock.current = lockPageScroll()
    }
  }
  const closeJoin = () => {
    const dialog = join.current
    if (dialog?.open) dialog.close()
    unlockJoin()
  }
  useEffect(() => unlockJoin, [unlockJoin])
  const { play, toggle, enabled } = useSound()
  const [options, setOptions] = useState(defaults)
  const [preset, setPreset] = useState('Kerala')
  const go = (id: string) => {
    root.current?.querySelector('#' + id)?.scrollIntoView({
      behavior: root.current.dataset.motion === 'off' ? 'instant' : 'smooth',
      block: 'start',
    })
  }
  const choose = (name: string, km: number, nights: number) => {
    setPreset(name)
    setOptions({ ...defaults, km, nights })
    go('estimate')
  }
  useEffect(() => {
    const node = root.current!
    const destroy = mountDeck(node, play)
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) {
            entry.target.classList.add('shown')
            io.unobserve(entry.target)
          }
      },
      { threshold: 0.09 },
    )
    node.querySelectorAll('.reveal').forEach((el) => io.observe(el))
    return () => {
      destroy()
      io.disconnect()
    }
  }, [play])
  const style = 'yf-v4 embedded' + (dark ? ' night' : '')
  return (
    <div className="yf-story" ref={root}>
      <div className={style}>
        <Hero
          signedIn={signedIn}
          startPath={href}
          headline={HERO_HEADLINE}
          support={HERO_SUPPORT}
          sound={enabled}
          toggleSound={toggle}
        />
        <div className="embedlinks">
          <button onClick={openJoin}>Join with a code</button>
          <a {...appLink('/explore')}>Explore itineraries</a>
          <a {...appLink('/how-it-works')}>How it works</a>
        </div>
        <RouteLab play={play} choose={choose} calculate={calculate} />
        <Destinations play={play} choose={choose} calculate={calculate} />
        <Calculator
          inputs={options}
          set={setOptions}
          preset={preset}
          calculate={calculate}
          startPath={href}
          play={play}
        />
      </div>
      <details className="yf-bench yf-disclosure" onToggle={(e) => setShowBench(e.currentTarget.open)}>
        <summary>Full calculator · Car, bike, bus or train</summary>
        {showBench && <PlanBench />}
      </details>
      <div className={style}>
        <Suitcase play={play} href={href} />
        <Postcard play={play} />
        <dialog
          id="join"
          ref={join}
          aria-labelledby="joinTitle"
          onClose={(event) => {
            if (!event.currentTarget.open) unlockJoin()
          }}
        >
          <div className="row">
            <h2 id="joinTitle">Join a trip</h2>
            <button className="close" aria-label="Close" onClick={closeJoin}>
              ×
            </button>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              const code = String(new FormData(event.currentTarget).get('invite') || '').trim()
              if (!code || /^\.{1,2}$/.test(code)) return
              const path = '/join/' + encodeURIComponent(code)
              closeJoin()
              onNavigate(path)
            }}
          >
            <label>
              Trip invite code
              <input
                name="invite"
                placeholder="e.g. GOA-K7QF"
                required
                pattern=".*[^.\s].*"
                autoComplete="off"
              />
            </label>
            <button className="btn primary">Preview on YatraFlow</button>
          </form>
        </dialog>
      </div>
    </div>
  )
}
