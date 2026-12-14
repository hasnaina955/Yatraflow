// Chromium can offer installation before any lazy route mounts. Subscribe at
// startup and keep a single, one-shot browser event for every install button.
import { useSyncExternalStore } from 'react'
import { isNative } from './native'

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: InstallPromptEvent | null = null
let installed = false
const listeners = new Set<() => void>()

function emit(): void {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone)')?.matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
}

function isIosSafari(): boolean {
  // iPadOS can request a desktop site and report itself as a Mac.
  const ua = navigator.userAgent
  const ios = /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)
  return ios && /Version\/.+Safari\//.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)
}

export function installMode(): 'prompt' | 'ios' | null {
  if (isNative || installed || typeof window === 'undefined' || isStandalone()) return null
  if (deferred) return 'prompt'
  return isIosSafari() ? 'ios' : null
}

export function useInstallMode() {
  return useSyncExternalStore(subscribe, installMode, () => null)
}

function finishInstall(): void {
  installed = true
  deferred = null
  emit()
}

/** Call directly on a user gesture. The browser owns confirmation and dismissal. */
export async function promptInstall(): Promise<boolean> {
  const event = deferred
  if (!event || installMode() !== 'prompt') return false
  deferred = null
  emit()
  try {
    await event.prompt()
    const choice = await event.userChoice
    if (choice.outcome !== 'accepted') return false
    finishInstall()
    return true
  } catch {
    return false
  }
}

if (!isNative && typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', event => {
    if (installed || isStandalone()) return
    event.preventDefault()
    deferred = event as InstallPromptEvent
    emit()
  })
  window.addEventListener('appinstalled', finishInstall)
  window.matchMedia?.('(display-mode: standalone)')?.addEventListener?.('change', emit)
}
