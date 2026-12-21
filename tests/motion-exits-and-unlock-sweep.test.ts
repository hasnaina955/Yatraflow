import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (rel: string) => readFileSync(resolve(process.cwd(), rel), 'utf8')

describe('deferred exit lifecycles and unlock border sweep', () => {
  it('supports configurable exit tokens and immediate reduced motion in usePresence', () => {
    const src = read('src/hooks/usePresence.ts')
    expect(src).toMatch(/durationToken:\s*MotionToken\s*=\s*'--motion-med'/)
    expect(src).toMatch(/setLeaving\(!open && !prefersReducedMotion\(\) && motionExitTiming\(durationToken\)\.duration > 0\)/)
    expect(src).toMatch(/motionExitTiming\(durationToken\)\.duration/)
    expect(src).toMatch(/const timer = window\.setTimeout/)
  })

  it('keeps anchored popovers mounted during exit without re-arming dismiss listeners', () => {
    const src = read('src/hooks/useAnchoredPopover.ts')
    expect(src).toMatch(/leaving\?:\s*boolean/)
    expect(src).toMatch(/const mounted = shown \|\| leaving/)
    expect(src).toMatch(/if \(!shown\) return/)
    expect(src).toMatch(/if \(!menu\.matches\(':popover-open'\)\) menu\.showPopover\(\)/)
    expect(src).toMatch(/\}, \[mounted, setOpen, minWidth, maxWidth, maxHeight, align\]\)/)
  })

  it('wires AiDrawer exit to --motion-med on --ease-exit with reduced-motion opt-out', () => {
    const tsx = read('src/components/AiDrawer.tsx')
    expect(tsx).toMatch(/usePresence\(open, '--motion-med'\)/)
    expect(tsx).toMatch(/is-closing/)
    expect(tsx).toMatch(/inert=\{!open \|\| undefined\}/)

    const css = read('src/styles/legacy/02-select-and-print.css')
    expect(css).toMatch(/\.ai-drawer:not\(\.open\):not\(\.is-closing\)\s*\{\s*display:\s*none;/)
    expect(css).toMatch(/\.ai-drawer\.is-closing\s*\{[^}]*animation:\s*drawerOut var\(--motion-med\) var\(--ease-exit\) forwards;/)
    expect(css).toMatch(/@keyframes drawerOut/)
    expect(css).toMatch(/\.ai-drawer,\s*\.ai-drawer\.is-closing\s*\{\s*animation:\s*none;\s*\}/)
  })

  it('wires popover exits for Select, DateRangeCalendar, notifications, and account menu to --motion-fast', () => {
    const select = read('src/components/Select.tsx')
    expect(select).toMatch(/usePresence\(shown, '--motion-fast'\)/)
    expect(select).toMatch(/is-closing/)
    expect(select).toMatch(/leaving/)

    const cal = read('src/components/DateRangeCalendar.tsx')
    expect(cal).toMatch(/usePresence\(open, '--motion-fast'\)/)
    expect(cal).toMatch(/is-closing/)
    expect(cal).toMatch(/leaving/)

    const app = read('src/App.tsx')
    expect(app).toMatch(/const notifPresence = usePresence\(notifOpen, '--motion-fast'\)/)
    expect(app).toMatch(/const menuPresence = usePresence\(menuOpen, '--motion-fast'\)/)
    expect(app).toMatch(/notif-pop popover\$\{notifPresence\.leaving \? ' is-closing' : ''\}/)
    expect(app).toMatch(/user-menu popover\$\{menuPresence\.leaving \? ' is-closing' : ''\}/)

    const css = read('src/styles/legacy/06-shell-and-consistency.css')
    expect(css).toMatch(/\.popover\.is-closing\s*\{[^}]*animation:\s*popover-out var\(--motion-fast\) var\(--ease-exit\) forwards;/)
    expect(css).toMatch(/@keyframes popover-out/)
    expect(css).toMatch(/\.popover,\s*\.popover\.is-closing\s*\{\s*animation:\s*none;\s*\}/)
  })

  it('adds a single-pass token-based border sweep on UnlockReveal without raw ms values', () => {
    const css = read('src/styles/legacy/07-workspace-and-unlock.css')
    expect(css).toMatch(/@property --unlock-sweep/)
    expect(css).toMatch(/conic-gradient\(/)
    expect(css).toMatch(/var\(--teal\)/)
    expect(css).toMatch(/var\(--saffron\)/)
    expect(css).toMatch(/unlockBorderSweep calc\(var\(--motion-slower\) \* 3\) var\(--ease-glide\) both/)
    expect(css).not.toMatch(/unlockBorderSweep\s+\d+ms/)
    expect(css).not.toMatch(/border-box[^}]*infinite/)
  })

  it('updates MOTION-TOKENS adoption status for the adopted exits and border sweep', () => {
    const doc = read('docs/MOTION-TOKENS.md')
    expect(doc).toMatch(/\| Dropdown and menu exit \| Adopted for Select, DateRangeCalendar, notifications and account menu: 160ms on `--ease-exit`/)
    expect(doc).toMatch(/\| Drawer and sheet exit \| Adopted for the AI drawer \(`AiDrawer`\): 240ms on `--ease-exit`/)
    expect(doc).toMatch(/\| Unlock border sweep \|/)
  })
})
