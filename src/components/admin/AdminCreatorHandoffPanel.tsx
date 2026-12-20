// Masteradmin tab for a private invitation. The API also checks admin rights.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { parseTripImport, type ParsedTripImport } from '../../lib/tripImport'
import { supabase } from '../../lib/supabase'
import { claimTokenFromHash } from '../../lib/routes'
import { nativeCopyText } from '../../lib/native'
import { claimError, record } from '../../lib/creatorClaim'
import {
  CLAIM_BIO_MAX,
  CLAIM_HOME_CITY_MAX,
  CLAIM_LIST_LIMIT,
  CLAIM_NAME_MAX,
  CLAIM_OUTREACH_NOTE_MAX,
  CLAIM_STATUS_FILTERS,
  CLAIM_URL_MAX,
  buildClaimPayload,
  claimListViewState,
  claimStatusLabel,
  claimSubmitBlockReason,
  evaluateClaimBudget,
  filterClaimRows,
  formatBudgetSummary,
  resolveClaimStatus,
  validateClaimForm,
  type ClaimFormField,
  type ClaimFormValues,
  type ClaimSortKey,
  type ClaimStatus,
  type ClaimStatusFilter,
} from '../../lib/creatorClaimAdminForm'
import { Surface } from '../page/Surface'
import { StateBlock } from '../page/StateBlock'
import { Chip, ConfirmDialog, Field } from '../ui'
import { AdminListSelect } from './AdminListSelect'
import { compareAdminNames } from '../../lib/adminDirectory'

const API = '/api/admin-creator-claims'

interface ImportedFile { name: string; parsed: ParsedTripImport }
interface ClaimRow {
  id: string
  target_name: string
  status: ClaimStatus
  expires_at: string
}

function isClaimRow(value: unknown): value is ClaimRow {
  return record(value) && typeof value.id === 'string' && typeof value.target_name === 'string' &&
    (value.status === 'unclaimed' || value.status === 'claimed' || value.status === 'revoked' || value.status === 'expired') &&
    typeof value.expires_at === 'string'
}

async function authorizedHeaders(): Promise<Record<string, string>> {
  const { data, error } = await supabase.auth.getSession()
  if (error || !data.session) throw new Error('Sign in to your admin account.')
  return { authorization: `Bearer ${data.session.access_token}` }
}

function claimLink(value: unknown): string | null {
  if (!record(value) || typeof value.claimUrl !== 'string') return null
  try {
    const url = new URL(value.claimUrl)
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.pathname !== '/claim' || !claimTokenFromHash(url.hash)) return null
    return url.href
  } catch { return null }
}

function importWarnings(parsed: ParsedTripImport): string[] {
  const { report } = parsed
  return [
    ...report.repairs,
    ...report.warnings,
    ...report.droppedStops.map(stop => `Day ${stop.day}: ${stop.title}: ${stop.reason}`),
    ...(parsed.publication || parsed.publicationRefused ? ['The publication will not be imported. The creator can publish after claiming the trip.'] : []),
  ]
}

function rowStatus(row: ClaimRow): ClaimRow['status'] {
  return resolveClaimStatus(row)
}

const claimSorts: ReadonlyArray<readonly [ClaimSortKey, string]> = [
  ['recent', 'Newest first'],
  ['expiry', 'Expires first'],
  ['name', 'Name A–Z'],
]

function FieldCounter({ value, max }: { value: string; max: number }) {
  const over = value.length > max
  return (
    <div className="claim-field-meta">
      <span className={`claim-counter${over ? ' claim-counter--over' : ''}`}>
        {value.length} / {max}
      </span>
    </div>
  )
}

export function AdminCreatorHandoffPanel() {
  const [name, setName] = useState('')
  const [avatarUrl, setAvatarUrl] = useState('')
  const [homeCity, setHomeCity] = useState('')
  const [creatorBio, setCreatorBio] = useState('')
  const [instagramUrl, setInstagramUrl] = useState('')
  const [youtubeUrl, setYoutubeUrl] = useState('')
  const [outreachNote, setOutreachNote] = useState('')
  const [touched, setTouched] = useState<Partial<Record<ClaimFormField, boolean>>>({})
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [files, setFiles] = useState<ImportedFile[]>([])
  const [parsing, setParsing] = useState(false)
  const [reviewed, setReviewed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const [list, setList] = useState<{ kind: 'loading' | 'failed' } | { kind: 'ready'; rows: ClaimRow[] }>({ kind: 'loading' })
  const [listRetry, setListRetry] = useState(0)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<ClaimSortKey>('recent')
  const [filter, setFilter] = useState<ClaimStatusFilter>('all')
  const [revoke, setRevoke] = useState<ClaimRow | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [listError, setListError] = useState<string | null>(null)

  const formValues: ClaimFormValues = { name, homeCity, avatarUrl, instagramUrl, youtubeUrl, creatorBio, outreachNote }
  const formErrors = validateClaimForm(formValues)
  const trips = files.map(file => file.parsed.trip)
  const payload = buildClaimPayload(formValues, trips)
  const budget = evaluateClaimBudget(payload, trips, files.length)
  const warnings = files.some(file => importWarnings(file.parsed).length > 0)
  const dropped = files.some(file => file.parsed.report.droppedStops.length > 0)
  const blockReason = claimSubmitBlockReason({
    busy,
    parsing,
    hasGeneratedUrl: Boolean(generatedUrl),
    errors: formErrors,
    fileCount: files.length,
    budget,
    hasDroppedStops: dropped,
    hasWarnings: warnings,
    reviewed,
  })

  function markTouched(field: ClaimFormField) {
    setTouched(prev => prev[field] ? prev : { ...prev, [field]: true })
  }

  function shownError(field: ClaimFormField): string | undefined {
    const message = formErrors[field]
    if (!message) return undefined
    if (touched[field] || submitAttempted || formValues[field].length > 0) return message
    return undefined
  }

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const headers = await authorizedHeaders()
        const response = await fetch(API, { headers, signal: controller.signal, cache: 'no-store' })
        const body: unknown = await response.json()
        if (!response.ok || !Array.isArray(body) || !body.every(isClaimRow)) throw new Error('List unavailable')
        if (!controller.signal.aborted) setList({ kind: 'ready', rows: body })
      } catch {
        if (!controller.signal.aborted) setList({ kind: 'failed' })
      }
    }
    void load()
    return () => controller.abort()
  }, [listRetry])

  function refreshList() {
    setList({ kind: 'loading' })
    setListRetry(n => n + 1)
  }

  function clearFilters() {
    setSearch('')
    setFilter('all')
  }

  async function handleFiles(selection: FileList | null) {
    if (!selection?.length) return
    setError(null)
    setParsing(true)
    setReviewed(false)
    const chosen = Array.from(selection)
    try {
      const next = await Promise.all(chosen.map(async file => ({ name: file.name, parsed: parseTripImport(await file.text()) })))
      setFiles(prev => [...prev, ...next])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We could not read the trip files.')
    } finally {
      setParsing(false)
    }
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault()
    setSubmitAttempted(true)
    if (inFlight.current || blockReason) return
    inFlight.current = true
    setError(null)
    setCopied(false)
    setBusy(true)
    try {
      const headers = await authorizedHeaders()
      const response = await fetch(API, {
        method: 'POST',
        headers: { ...headers, 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body: unknown = await response.json()
      if (!response.ok) throw new Error(claimError(body, 'We could not create the invitation.'))
      const url = claimLink(body)
      if (!url) throw new Error('We could not confirm the invitation. Check the list before you try again.')
      setGeneratedUrl(url)
      refreshList()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'We could not confirm the invitation. Check the list before you try again.')
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }

  async function revokeClaim(id: string) {
    setRevoking(true)
    setListError(null)
    try {
      const headers = await authorizedHeaders()
      const response = await fetch(`${API}?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers })
      const body: unknown = await response.json()
      if (!response.ok || !record(body) || body.revoked !== true) throw new Error(claimError(body, 'We could not revoke the invitation.'))
      refreshList()
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'We could not revoke the invitation.')
    } finally {
      setRevoking(false)
    }
  }

  const loadedRows = list.kind === 'ready' ? list.rows : []
  const rows = list.kind === 'ready'
    ? filterClaimRows(loadedRows, search, filter).sort((a, b) => {
      const expiry = Date.parse(a.expires_at) - Date.parse(b.expires_at)
      if (sort === 'name') return compareAdminNames(a.target_name, b.target_name)
      return sort === 'expiry' ? expiry : 0
    })
    : []
  const viewState = claimListViewState(list.kind, loadedRows.length, rows.length)

  return <div className="claim-stack">
    <Surface className="adm-section claim-stack">
      <h2 className="adm-card-title">Create a creator invitation</h2>
      <p className="muted">Add trip files and profile details. Trips stay private until claimed. Invitations expire after 30 days.</p>
      <form className="claim-stack" noValidate onSubmit={handleCreate}>
        <div className="claim-form-grid">
          <Field label="Creator name" error={shownError('name')}>
            <input className="input" required disabled={busy} value={name} onChange={e => setName(e.target.value)} onBlur={() => markTouched('name')} />
            <FieldCounter value={name} max={CLAIM_NAME_MAX} />
          </Field>
          <Field label="Home city (optional)" error={shownError('homeCity')}>
            <input className="input" disabled={busy} value={homeCity} onChange={e => setHomeCity(e.target.value)} onBlur={() => markTouched('homeCity')} />
            <FieldCounter value={homeCity} max={CLAIM_HOME_CITY_MAX} />
          </Field>
          <Field label="Avatar URL (optional)" error={shownError('avatarUrl')}>
            <input className="input" type="url" disabled={busy} value={avatarUrl} onChange={e => setAvatarUrl(e.target.value)} onBlur={() => markTouched('avatarUrl')} />
            <FieldCounter value={avatarUrl} max={CLAIM_URL_MAX} />
          </Field>
          <Field label="Instagram URL (optional)" error={shownError('instagramUrl')}>
            <input className="input" type="url" disabled={busy} value={instagramUrl} onChange={e => setInstagramUrl(e.target.value)} onBlur={() => markTouched('instagramUrl')} />
            <FieldCounter value={instagramUrl} max={CLAIM_URL_MAX} />
          </Field>
          <Field label="YouTube URL (optional)" error={shownError('youtubeUrl')}>
            <input className="input" type="url" disabled={busy} value={youtubeUrl} onChange={e => setYoutubeUrl(e.target.value)} onBlur={() => markTouched('youtubeUrl')} />
            <FieldCounter value={youtubeUrl} max={CLAIM_URL_MAX} />
          </Field>
        </div>
        <Field label="Creator bio (optional)" error={shownError('creatorBio')}>
          <textarea className="textarea" rows={3} disabled={busy} value={creatorBio} onChange={e => setCreatorBio(e.target.value)} onBlur={() => markTouched('creatorBio')} />
          <FieldCounter value={creatorBio} max={CLAIM_BIO_MAX} />
        </Field>
        <Field label="Private admin note (optional)" error={shownError('outreachNote')}>
          <input className="input" disabled={busy} value={outreachNote} onChange={e => setOutreachNote(e.target.value)} onBlur={() => markTouched('outreachNote')} />
          <FieldCounter value={outreachNote} max={CLAIM_OUTREACH_NOTE_MAX} />
        </Field>
        <Field label="Trip files (JSON)" error={budget.overBudget ? budget.reason ?? undefined : undefined}>
          <input className="input" type="file" accept=".json,application/json" multiple disabled={parsing || busy}
            onChange={e => { void handleFiles(e.target.files); e.target.value = '' }} />
          <p className={`claim-budget${budget.overBudget ? ' claim-budget--over' : ''}`} role="status">
            {formatBudgetSummary(budget)}
          </p>
        </Field>
        {parsing && <p role="status">Reading trip files…</p>}
        {files.map((file, index) => <Surface className="claim-card claim-stack" key={index}>
          <div className="row-between"><strong>{file.name}</strong><button type="button" className="btn btn-outline btn-sm" disabled={busy || parsing}
            onClick={() => { setFiles(prev => prev.filter((_, i) => i !== index)); setReviewed(false) }}>Remove</button></div>
          <p>{file.parsed.trip.name} · {file.parsed.summary}</p>
          {importWarnings(file.parsed).length > 0 && <ul>{importWarnings(file.parsed).map((warning, i) => <li key={i}>{warning}</li>)}</ul>}
        </Surface>)}
        {dropped && <p className="err-text" role="alert">Some stops have no usable location. Fix the files and add them again.</p>}
        {warnings && !dropped && <label className="claim-review yf-check"><input type="checkbox" checked={reviewed} onChange={e => setReviewed(e.target.checked)} /> I reviewed the import changes.</label>}
        {error && <p className="err-text" role="alert">{error}</p>}
        <div className="claim-submit-row">
          <button
            className="btn btn-primary"
            type="submit"
            disabled={Boolean(blockReason)}
            aria-describedby={blockReason ? 'claim-submit-reason' : undefined}
          >
            {busy ? 'Creating invitation…' : 'Generate claim link'}
          </button>
          {blockReason && <span id="claim-submit-reason" className="hint-text claim-submit-reason" role="status" aria-live="polite">{blockReason}</span>}
        </div>
      </form>
      {generatedUrl && <Surface className="claim-card claim-stack">
        <strong>Copy this private link now. It will not appear again.</strong>
        <Field label="Claim link"><input className="input" value={generatedUrl} readOnly /></Field>
        <div className="claim-actions">
          <button type="button" className="btn btn-primary" onClick={async () => {
            const ok = await nativeCopyText(generatedUrl)
            setCopied(ok)
            if (!ok) setError('Copy the link from the field above.')
          }}>Copy link</button>
          <button type="button" className="btn btn-outline" onClick={() => {
            setGeneratedUrl(null); setCopied(false); setError(null)
            setName(''); setHomeCity(''); setAvatarUrl(''); setCreatorBio(''); setInstagramUrl(''); setYoutubeUrl(''); setOutreachNote('')
            setTouched({}); setSubmitAttempted(false); setFiles([]); setReviewed(false)
          }}>Done</button>
        </div>
        {copied && <span role="status">Link copied.</span>}
      </Surface>}
    </Surface>
    <Surface className="adm-section claim-stack">
      <div className="row-between"><h2 className="adm-card-title">Recent creator invitations</h2><button type="button" className="btn btn-outline btn-sm" disabled={list.kind === 'loading'} onClick={refreshList}>Refresh</button></div>
      {listError && <p className="err-text" role="alert">{listError}</p>}
      {viewState === 'loading' && <StateBlock kind="loading" size="compact" title="Loading invitations" />}
      {viewState === 'failed' && <StateBlock kind="failed" size="compact" title="Could not load invitations" body="Check your connection and try again." actions={<button type="button" className="btn btn-outline btn-sm" onClick={refreshList}>Retry</button>} />}
      {list.kind === 'ready' && loadedRows.length > 0 && (
        <div className="claim-stack">
          <div className="adm-list-toolbar">
            <input
              className="input adm-list-search"
              type="search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by creator name"
              aria-label="Search invitations by creator name"
            />
            <AdminListSelect label="Sort by" name="Sort creator invitations" value={sort} options={claimSorts} onChange={setSort} />
          </div>
          <div className="claim-filter-group">
            <span className="claim-filter-label" id="claim-status-filter-label">Status</span>
            <div className="claim-filter-chips" role="group" aria-labelledby="claim-status-filter-label">
              {CLAIM_STATUS_FILTERS.map(([key, label]) => (
                <Chip key={key} active={filter === key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{label}</Chip>
              ))}
            </div>
          </div>
          <p className="claim-list-summary" role="status">
            Showing {rows.length} of {loadedRows.length} loaded. The list holds the newest {CLAIM_LIST_LIMIT} claims.
          </p>
        </div>
      )}
      {viewState === 'empty' && <StateBlock kind="empty" size="compact" title="No invitations yet" body="Create an invitation above to see it here." />}
      {viewState === 'no-match' && <StateBlock kind="empty" size="compact" title="No invitations match" body="Change the search or status filter." actions={<button type="button" className="btn btn-outline btn-sm" onClick={clearFilters}>Clear filters</button>} />}
      {viewState === 'ready' && rows.map(row => <div key={row.id} className="claim-card claim-list-row">
        <div><strong>{row.target_name}</strong><p className="muted">Expires {new Date(row.expires_at).toLocaleDateString()}</p></div>
        <Chip tone={rowStatus(row) === 'claimed' ? 'ok' : undefined}>{claimStatusLabel(rowStatus(row))}</Chip>
        {(rowStatus(row) === 'unclaimed' || rowStatus(row) === 'expired') && <button className="btn btn-outline btn-sm" disabled={revoking} onClick={() => setRevoke(row)}>Revoke</button>}
      </div>)}
    </Surface>
    <ConfirmDialog open={revoke !== null} title="Revoke this invitation?" body="This deletes the unclaimed trips and disables the link. You cannot undo this." danger
      confirmLabel="Revoke invitation" onClose={() => setRevoke(null)} onConfirm={() => { if (revoke) void revokeClaim(revoke.id) }} />
  </div>
}
