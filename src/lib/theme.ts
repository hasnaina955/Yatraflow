import { useSyncExternalStore } from 'react'
import { setNativeTheme } from './appShell'

const KEY = 'yatraflow_theme'
type Listener = () => void
const listeners = new Set<Listener>()
function emit() {
  listeners.forEach(l => l())
}

/** The page ground in each theme, as the browser bar (theme-color) paints it.
 *  Both values equal --pw-paper in src/styles/tokens.css. The static pages
 *  (index.html, public/404.html, the calculators) repeat them as literals, and
 *  tests/shell-palette-drift.test.ts fails when one side moves alone. */
export const THEME_COLOR = { light: '#F8F5F0', dark: '#13181C' } as const

/** Paints every theme-color meta with the ground of the active theme. */
export function paintThemeColor(dark: boolean): void {
  document.querySelectorAll('meta[name="theme-color"]').forEach(m =>
    m.setAttribute('content', dark ? THEME_COLOR.dark : THEME_COLOR.light))
}

/** The currently applied theme (true = dark). Reads localStorage, no DOM. */
export function getTheme(): boolean {
  return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === 'dark'
}

/**
 * Apply + persist a theme and notify every subscriber (so App and the Profile
 * card — which live in different render trees — stay in step). Also paints the
 * browser bar and, in the Android shell, the system bars via the appShell helper.
 */
export function setTheme(dark: boolean): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, dark ? 'dark' : 'light')
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    paintThemeColor(dark)
  }
  void setNativeTheme(dark)
  emit()
}

/** Subscribe a component to the active theme; re-renders on any setTheme(). */
export function useTheme(): boolean {
  return useSyncExternalStore(
    cb => {
      const l: Listener = () => cb()
      listeners.add(l)
      return () => listeners.delete(l)
    },
    getTheme,
    () => false,
  )
}
