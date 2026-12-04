import { useState, useSyncExternalStore } from 'react'
import { CalendarDays, Download, MapPin, Wallet } from 'lucide-react'
import { Modal } from './ui'
import { computeTotals, originOf, simulateDay, type LegEstimate } from '../lib/engine'
import { appLink } from '../lib/appLink'
import { browserSupportsOfflinePack, buildTripPack, isOnline, packPath, readTripPacks, saveTripPack, serverOnline, subscribeConnection } from '../lib/tripPacks'
import { getSnapshot, getIdentityGeneration } from '../store/store'
import type { Trip } from '../data/types'

export function SaveTripPack({ trip, ownerId, corrections }: {
  trip: Trip; ownerId: string; corrections?: Record<string, LegEstimate>
}) {
  const online = useSyncExternalStore(subscribeConnection, isOnline, serverOnline)
  const [checking, setChecking] = useState(false)
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null)
  const existing = readTripPacks(ownerId).packs.find(pack => pack.tripId === trip.id)

  async function save() {
    if (checking) return
    if (getSnapshot().sessionUserId !== ownerId || !isOnline()) {
      setNotice({ error: true, text: 'Reconnect to save this trip.' })
      return
    }
    const generation = getIdentityGeneration()
    setChecking(true)
    try {
      if (!await browserSupportsOfflinePack()) {
        setNotice({ error: true, text: 'Offline access is not ready. Reload this page while online and try again.' })
        return
      }
      const current = getSnapshot()
      if (generation !== getIdentityGeneration() || current.sessionUserId !== ownerId || !isOnline()
        || !current.trips.some(item => item.id === trip.id && item.members?.some(member => member.userId === ownerId && member.role === 'owner'))) {
        setNotice({ error: true, text: 'Open your trip online and try again.' })
        return
      }
      const pack = buildTripPack(trip, ownerId, day => simulateDay(day, trip, originOf(trip, day.index), day.index, corrections), computeTotals(trip, corrections).totalCostInr)
      if (!pack || !saveTripPack(ownerId, pack)) throw new Error('Trip pack write failed')
      setNotice({ error: false, text: pack.partial ? 'Saved on this device. Some days are not included.' : 'Saved on this device.' })
      setOpen(false)
    } catch {
      setNotice({ error: true, text: 'Could not save this trip on this device. Try again or check your browser storage.' })
    } finally { setChecking(false) }
  }

  return <div className="offline-pack-actions">
    <button type="button" className="btn btn-outline" disabled={!online} onClick={() => { setNotice(null); setOpen(true) }}>
      <Download size={17} aria-hidden />{existing ? 'Update offline copy' : 'Save for offline'}
    </button>
    {existing && <a className="btn btn-quiet" {...appLink(packPath(trip.id))}>Open offline copy</a>}
    {notice && !open && <p className="small muted" role={notice.error ? 'alert' : 'status'}>{notice.text}</p>}
    <Modal open={open} onClose={() => setOpen(false)} title={existing ? 'Update offline copy' : 'Save for offline'} variant="stop-editor">
      <p className="muted">Keep a read-only copy of {trip.name} on this device.</p>
      <ul className="offline-pack-includes">
        <li><CalendarDays size={17} aria-hidden />Day plans and planned times</li>
        <li><MapPin size={17} aria-hidden />Stops and locations</li>
        <li><Wallet size={17} aria-hidden />Trip budget estimate</li>
      </ul>
      <p className="small muted">Maps and live updates need a connection. Signing out removes saved copies from this browser.</p>
      {notice?.error && <p role="alert">{notice.text}</p>}
      <button type="button" className="btn btn-primary" disabled={checking} onClick={() => { void save() }}><Download size={17} aria-hidden />{checking ? 'Checking offline access…' : 'Save trip pack'}</button>
    </Modal>
  </div>
}
