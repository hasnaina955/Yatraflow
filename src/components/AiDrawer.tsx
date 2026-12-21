// ============ Trip Check drawer ============
// Execute-only: five fixed checks a user can run against this trip. There is no
// chat, no free text and no provider/network/provenance code in this component —
// runTripCheck (lib/tripCheck) owns the check and returns either a ready reply
// or an empty result. The dialog shell, focus trap, Escape close, open trigger
// and mascot are kept from the old companion drawer.
import React, { useEffect, useRef, useState } from 'react'
import { InlineIcon } from './icons'
import { AlertTriangle, ClipboardList, X } from 'lucide-react'
import type { Trip } from '../data/types'
import type { LegEstimate } from '../lib/engine'
import { runTripCheck, type TripCheckIntent } from '../lib/tripCheck'
import { scrollBehavior } from '../lib/motion'
import { usePresence } from '../hooks/usePresence'
import { Chip } from './ui'
import { Mascot } from './mascot/Mascot'

/** The only actions this drawer offers. No other shortcuts are added. */
const CHECKS: ReadonlyArray<{ intent: TripCheckIntent; label: string }> = [
  { intent: 'risks', label: 'Biggest risks' },
  { intent: 'rain', label: 'Rain plan' },
  { intent: 'cheaper', label: 'Make it cheaper' },
  { intent: 'tiring', label: 'Lighten the heaviest day' },
  { intent: 'airport', label: 'Check train or flight buffer' },
]

function labelFor(intent: TripCheckIntent): string {
  return CHECKS.find(c => c.intent === intent)?.label ?? 'Trip Check'
}

/** One result at a time: a new check replaces the last one. */
type CheckState =
  | { kind: 'idle' }
  | { kind: 'running'; intent: TripCheckIntent }
  | { kind: 'empty'; intent: TripCheckIntent }
  | { kind: 'ready'; intent: TripCheckIntent; text: string; assumptions?: string }
  | { kind: 'failed'; intent: TripCheckIntent }

export function AiDrawer({ trip, open, onOpen, onClose, legCorrections, fab = true }: {
  trip: Trip
  open: boolean
  /** The floating launcher. Off on phones (#1064), where Trip Check sits in
   *  the universal Add menu and opens this same drawer. */
  fab?: boolean
  onOpen: () => void
  onClose: () => void
  /** The workspace's measured road snapshot, so a check reads the same schedule
   *  the timeline shows. Optional: without it the engine's own estimate stands. */
  legCorrections?: Record<string, LegEstimate>
}) {
  const [state, setState] = useState<CheckState>({ kind: 'idle' })
  const { leaving } = usePresence(open, '--motion-med')
  const scrollRef = useRef<HTMLDivElement>(null)
  const drawerRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  // The parent hands us a fresh onClose on every render. Reading it through a
  // ref keeps it out of the effect's deps, so the dialog contract is armed once
  // per open instead of torn down and re-armed on every parent render — which
  // used to yank focus back into the panel after the user tabbed to a check.
  const onCloseRef = useRef(onClose)
  useEffect(() => { onCloseRef.current = onClose })
  // The desktop FAB unmounts while the drawer is open, so the element captured
  // on open is <body>. Remember a FAB launch and restore focus to the re-mounted
  // launcher on close; phone launches (no FAB) keep the captured trigger below.
  const fabRef = useRef<HTMLButtonElement>(null)
  const openedFromFabRef = useRef(false)

  // The drawer behaves as a dialog (fixed full-height panel), so it gets the
  // dialog contract: focus moves in on open, Tab cycles inside, Escape closes,
  // and focus returns to whatever triggered it (UI audit finding).
  useEffect(() => {
    if (!open) {
      if (openedFromFabRef.current) fabRef.current?.focus()
      openedFromFabRef.current = false
      return
    }
    const openedFromFab = openedFromFabRef.current
    const prev = document.activeElement as HTMLElement | null
    const focusTimer = window.setTimeout(() => {
      const root = drawerRef.current
      const firstCheck = root?.querySelector<HTMLElement>('.ai-quick button:not([disabled])') ?? closeRef.current
      firstCheck?.focus({ preventScroll: true })
    }, 300)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onCloseRef.current(); return }
      if (e.key !== 'Tab') return
      const root = drawerRef.current
      if (!root) return
      const focusables = Array.from(
        root.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'),
      )
      if (!focusables.length) return
      const first = focusables[0]
      const last = focusables[focusables.length - 1]
      const focused = document.activeElement
      // Focus can sit outside the dialog — before the initial focus lands, or
      // when its holder unmounts (e.g. the retry button). Pull it back instead
      // of letting Tab escape the modal.
      if (!root.contains(focused)) {
        e.preventDefault()
        ;(e.shiftKey ? last : first).focus()
      } else if (e.shiftKey && focused === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && focused === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey, true)
    // aria-modal tells assistive tech the rest of the page is inert, so the page
    // behind must not stay scrollable — same lock (and restore) as Modal in ui.tsx.
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey, true)
      window.clearTimeout(focusTimer)
      document.body.style.overflow = prevOverflow
      if (!openedFromFab && prev?.isConnected) prev.focus()
    }
  }, [open])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: scrollBehavior() })
  }, [state, open])

  const running = state.kind === 'running'

  /** Run one fixed check. */
  async function run(intent: TripCheckIntent) {
    if (running) return
    setState({ kind: 'running', intent })
    try {
      const result = runTripCheck(trip, intent, legCorrections)
      if (result.status === 'empty') setState({ kind: 'empty', intent })
      else setState({ kind: 'ready', intent, text: result.reply.text, assumptions: result.reply.assumptions })
    } catch (err) {
      // A thrown check is a distinct, retryable failure — never the empty state.
      console.error('[yatraflow] trip check failed', err)
      setState({ kind: 'failed', intent })
    }
  }

  return (
    <>
      {fab && !open && !running && (
        <button ref={fabRef} className="ai-fab" onClick={() => { openedFromFabRef.current = true; onOpen() }} aria-label="Open Trip Check"><Mascot pose="mark-face" size={38} /></button>
      )}
      <div ref={drawerRef} className={`ai-drawer${open ? ' open' : ''}${leaving ? ' is-closing' : ''}`} role="dialog" aria-modal="true" aria-label="Trip Check" aria-hidden={!open || undefined} inert={!open || undefined}>
        <div className="ai-head">
          <span className="ai-head-icon"><Mascot pose="mark-face" size={28} /></span>
          <div>
            <b>Trip Check</b>
            <div className="ai-head-sub">Grounded in this trip’s plan · estimates only</div>
          </div>
          <button ref={closeRef} className="icon-btn" onClick={onClose} aria-label="Close Trip Check"><X size={16} aria-hidden /></button>
        </div>

        <div className="ai-msgs" ref={scrollRef} role="log" aria-live="polite">
          {state.kind === 'idle' && (
            <div className="ai-bubble bot">Pick a check below to look over this trip.</div>
          )}
          {state.kind === 'running' && (
            // The thinking pose carries its own pulsing dots, so the panel holds
            // one animated thing rather than a mascot beside a second spinner.
            <div className="ai-bubble bot ai-bubble-thinking">
              <span className="sr-only">Running {labelFor(state.intent)}…</span>
              <Mascot pose="thinking" size={64} animated />
            </div>
          )}
          {state.kind === 'empty' && (
            <div className="ai-bubble bot">Add stops to check this trip.</div>
          )}
          {state.kind === 'failed' && (
            <div className="ai-bubble bot" role="alert">
              <InlineIcon icon={AlertTriangle} size={14} gap={5} />Trip Check could not finish.
              <button className="link-btn" onClick={() => void run(state.intent)}>Try again</button>
            </div>
          )}
          {state.kind === 'ready' && (
            <div className="ai-bubble bot">
              <b>{labelFor(state.intent)}</b><br />{state.text}
              {state.assumptions && <div className="ai-assumption"><InlineIcon icon={ClipboardList} size={12} gap={3} />{state.assumptions}</div>}
            </div>
          )}
        </div>

        <div className="ai-quick">
          <div className="ai-quick-scroll">
            {CHECKS.map(c => (
              <Chip key={c.intent} disabled={running} onClick={() => void run(c.intent)}>{c.label}</Chip>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}
