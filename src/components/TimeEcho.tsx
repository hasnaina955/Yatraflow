// ============ The echo under a native time input (#1236) ============
// A native time input follows the clock of the device. The echo shows the time
// in the clock of the app, and only when the two clocks differ. With one clock
// the echo repeated the value, and it read as a fault.
import { useTimeEcho } from '../lib/timefmt'

/** `hm` is a stored "HH:MM" clock. The echo renders nothing when the picker
 *  already shows the clock of the app. */
export function TimeEcho({ hm, className }: { hm: string | undefined; className?: string }) {
  const text = useTimeEcho(hm)
  if (!text) return null
  return <span className={className ? `time-preview ${className}` : 'time-preview'}>Shows as {text}</span>
}
