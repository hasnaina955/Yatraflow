import { useCallback, useEffect, useRef, useState } from 'react'
import { ChevronRight, Image as ImageIcon } from 'lucide-react'
import { InlineIcon } from '../../components/icons'
import { Modal } from '../../components/ui'
import type { PublishedItinerary } from '../../data/types'
import { isNative, nativeShareImage } from '../../lib/native'
import { postcardFileName, postcardRibbon, routePostcardGuide } from '../../lib/routePostcard'
import { fetchRoutePostcardPreview } from '../../lib/routePostcardPreview'

type Preview =
  | { status: 'loading' | 'unavailable' | 'empty' | 'failed' }
  | { status: 'ready'; blob: Blob; url: string; title: string; alt: string }

export function RoutePostcardExport({ publication, sourceReady }: { publication: PublishedItinerary | null; sourceReady: boolean }) {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const request = useRef<AbortController | null>(null)
  const saveGuard = useRef(false)
  const url = useRef<string | null>(null)

  const clear = useCallback(() => {
    request.current?.abort()
    request.current = null
    if (url.current) URL.revokeObjectURL(url.current)
    url.current = null
  }, [])
  useEffect(() => clear, [clear])

  const close = useCallback(() => {
    clear()
    setPreview(null)
    setSaveFailed(false)
  }, [clear])

  async function prepare() {
    if (request.current || saveGuard.current) return
    clear()
    setSaveFailed(false)
    if (!publication) {
      setPreview({ status: 'unavailable' })
      return
    }
    const job = new AbortController()
    request.current = job
    setPreview({ status: 'loading' })
    try {
      const rows = await fetchRoutePostcardPreview(publication.id, job.signal)
      if (job.signal.aborted) return
      const guide = routePostcardGuide(rows, publication)
      if (!guide) {
        setPreview({ status: 'empty' })
        return
      }
      const { makeRoutePostcardPng } = await import('../../lib/routePostcardPng')
      const blob = await makeRoutePostcardPng(guide)
      if (job.signal.aborted) return
      const img = URL.createObjectURL(blob)
      url.current = img
      setPreview({ status: 'ready', blob, url: img, title: guide.title, alt: `${guide.title}: ${postcardRibbon(guide.places).join(', ')}` })
    } catch {
      if (!job.signal.aborted) setPreview({ status: 'failed' })
    } finally {
      if (request.current === job) request.current = null
    }
  }

  async function save() {
    if (preview?.status !== 'ready' || saveGuard.current) return
    saveGuard.current = true
    setSaving(true)
    setSaveFailed(false)
    try {
      const result = isNative ? await nativeShareImage(preview.blob, 'Route postcard') : 'downloaded'
      if (url.current === preview.url && result === 'downloaded') {
        const link = document.createElement('a')
        link.href = preview.url
        link.download = postcardFileName(preview.title)
        link.click()
      }
    } catch {
      if (url.current === preview.url) setSaveFailed(true)
    } finally {
      saveGuard.current = false
      setSaving(false)
    }
  }

  return (
    <>
      <button type="button" className="shr-take-row" onClick={() => { void prepare() }}>
        <span className="shr-take-icon"><InlineIcon icon={ImageIcon} size={16} gap={0} /></span>
        <span className="shr-take-text"><b className="small">Route postcard</b><span className="small muted">Save a route image for the group chat</span></span>
        <InlineIcon icon={ChevronRight} size={16} gap={0} />
      </button>
      <Modal open={preview !== null} onClose={close} title="Route postcard">
        <div className="shr-postcard">
          {preview?.status === 'loading' && <p role="status" className="small muted">Preparing the public preview…</p>}
          {preview?.status === 'unavailable' && <p role="status" className="small muted">{sourceReady ? 'This trip has no public preview to export. The PNG export does not publish a trip.' : 'The public preview status is not available. Check the Publish tab.'}</p>}
          {preview?.status === 'empty' && <p role="status" className="small muted">The public preview has no places to put on the postcard.</p>}
          {preview?.status === 'failed' && <>
            <p role="alert" className="small muted">The postcard could not load. Try again.</p>
            <button type="button" className="btn btn-outline" onClick={() => { void prepare() }}>Try again</button>
          </>}
          {preview?.status === 'ready' && <>
            <img className="shr-postcard-image" src={preview.url} alt={preview.alt} width={1080} height={1080} />
            <p className="small muted">Only places from the public preview are shown. The PNG export does not publish or update the trip.</p>
            {saveFailed && <p role="alert" className="small">Could not save the postcard. Try again.</p>}
            <button type="button" className="btn btn-primary" aria-busy={saving} disabled={saving} onClick={() => { void save() }}>
              {saving ? 'Preparing PNG…' : isNative ? 'Save or share PNG' : 'Save PNG'}
            </button>
          </>}
        </div>
      </Modal>
    </>
  )
}
