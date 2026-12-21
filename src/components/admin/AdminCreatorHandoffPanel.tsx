// Master admin panel for private creator invitations. The API checks admin rights too.
import '../../styles/pages/admin-tabs.css'
import '../../styles/pages/admin-content-claims.css'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type JSX } from 'react'
import { compareAdminNames } from '../../lib/adminDirectory'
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
import { DAY_MS } from '../../lib/dayCount'
import { staggerStep } from '../../lib/motion'
import { nativeCopyText } from '../../lib/native'
import { claimTokenFromHash } from '../../lib/routes'
import { supabase } from '../../lib/supabase'
import { parseTripImport, type ParsedTripImport } from '../../lib/tripImport'
import { StateBlock } from '../page/StateBlock'
import { Chip, ConfirmDialog, Field } from '../ui'
import { AdminListSelect } from './AdminListSelect'
import {
  AdminFilterChips,
  AdminTabCard,
  AdminTabSearch,
  AdminTabToolbar,
  type AdminFilterChip,
} from './AdminTabPrimitives'

const API = '/api/admin-creator-claims'

interface ImportedFile { name: string; parsed: ParsedTripImport }

export interface ClaimRow {
  id: string
  target_name: string
  status: ClaimStatus
  expires_at: string
  target_avatar_url?: string | null
  outreach_note?: string | null
  created_at?: string | null
}

export function isClaimRow(value: unknown): value is ClaimRow {
  if (!record(value)) return false
  if (typeof value.id !== 'string' || typeof value.target_name !== 'string') return false
  if (value.status !== 'unclaimed' && value.status !== 'claimed' && value.status !== 'revoked' && value.status !== 'expired') return false
  if (typeof value.expires_at !== 'string') return false
  if (!(value.target_avatar_url == null || typeof value.target_avatar_url === 'string')) return false
  if (!(value.outreach_note == null || typeof value.outreach_note === 'string')) return false
  if (!(value.created_at == null || typeof value.created_at === 'string')) return false
  return true
}

export function claimInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

export function claimAvatarTone(name: string): number {
  let hash = 0
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % 6
  return hash
}

export function computeClaimCounts(
  rows: readonly ClaimRow[],
  nowMs: number = Date.now(),
): Record<ClaimStatusFilter, number> {
  const counts: Record<ClaimStatusFilter, number> = {
    all: rows.length,
    unclaimed: 0,
    claimed: 0,
    expired: 0,
    revoked: 0,
  }
  for (const row of rows) {
    counts[resolveClaimStatus(row, nowMs)] += 1
  }
  return counts
}

export function sortClaimRows(rows: readonly ClaimRow[], sort: ClaimSortKey): ClaimRow[] {
  const copy = [...rows]
  if (sort === 'recent') return copy
  return copy.sort((a, b) => {
    if (sort === 'name') return compareAdminNames(a.target_name, b.target_name)
    return Date.parse(a.expires_at) - Date.parse(b.expires_at)
  })
}

export function claimListSummary(shown: number, loaded: number): string {
  if (loaded >= CLAIM_LIST_LIMIT) return `Showing ${shown} of the newest ${CLAIM_LIST_LIMIT} invitations.`
  return `Showing ${shown} of ${loaded} ${loaded === 1 ? 'invitation' : 'invitations'}.`
}

export function claimExpirySummary(row: ClaimRow, nowMs: number = Date.now()): string {
  const expMs = Date.parse(row.expires_at)
  if (!Number.isFinite(expMs)) return 'Expiry unavailable'
  const dateText = new Date(expMs).toLocaleDateString()
  const status = resolveClaimStatus(row, nowMs)
  if (status === 'expired') return `Expired ${dateText}`
  if (status !== 'unclaimed') return `Link expiry ${dateText}`
  const daysLeft = Math.ceil((expMs - nowMs) / DAY_MS)
  if (daysLeft <= 0) return `Expires today (${dateText})`
  if (daysLeft === 1) return `Expires in 1 day (${dateText})`
  return `Expires in ${daysLeft} days (${dateText})`
}

function claimChipTone(status: ClaimStatus): 'ok' | 'teal' | 'danger' | undefined {
  if (status === 'claimed') return 'ok'
  if (status === 'unclaimed') return 'teal'
  if (status === 'expired') return 'danger'
  return undefined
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

const CLAIM_SORTS: ReadonlyArray<readonly [ClaimSortKey, string]> = [
  ['recent', 'Newest first'],
  ['expiry', 'Expires first'],
  ['name', 'Name A–Z'],
]

function FieldCounter({ value, max }: { value: string; max: number }) {
  const over = value.length > max
  return (
    <div className="admcc-field-meta">
      <span className={`admcc-counter${over ? ' is-over' : ''}`}>
        {value.length} / {max}
      </span>
    </div>
  )
}

export function AdminCreatorHandoffPanel(props?: { onClaimsChanged?: () => void }): JSX.Element {
  const onClaimsChanged = props?.onClaimsChanged
  const [creating, setCreating] = useState(false)
  const createToggle = useRef<HTMLButtonElement>(null)
  const linkField = useRef<HTMLInputElement>(null)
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
  const [list, setList] = useState<{ kind: 'loading' | 'failed' } | { kind: 'ready'; rows: ClaimRow[]; readAt: number }>({ kind: 'loading' })
  const [listRetry, setListRetry] = useState(0)
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<ClaimSortKey>('recent')
  const [filter, setFilter] = useState<ClaimStatusFilter>('all')
  const [revoke, setRevoke] = useState<ClaimRow | null>(null)
  const [revoking, setRevoking] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [listNotice, setListNotice] = useState<string | null>(null)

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
    if (generatedUrl) linkField.current?.focus()
  }, [generatedUrl])

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const headers = await authorizedHeaders()
        const response = await fetch(API, { headers, signal: controller.signal, cache: 'no-store' })
        const body: unknown = await response.json()
        if (!response.ok || !Array.isArray(body) || !body.every(isClaimRow)) throw new Error('List unavailable')
        if (!controller.signal.aborted) setList({ kind: 'ready', rows: body, readAt: Date.now() })
      } catch {
        if (!controller.signal.aborted) setList({ kind: 'failed' })
      }
    }
    void load()
    return () => controller.abort()
  }, [listRetry])

  function refreshList() {
    setListError(null)
    setListNotice(null)
    setList({ kind: 'loading' })
    setListRetry(n => n + 1)
    onClaimsChanged?.()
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

  async function copyClaimLink(link: string) {
    const copiedLink = await nativeCopyText(link).catch(() => false)
    if (linkField.current?.value !== link) return
    setCopied(copiedLink)
    setError(copiedLink ? null : 'Copy the link from the field above.')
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
    if (revoking) return
    setRevoking(true)
    setListError(null)
    setListNotice(null)
    try {
      const headers = await authorizedHeaders()
      const response = await fetch(`${API}?id=${encodeURIComponent(id)}`, { method: 'DELETE', headers })
      const body: unknown = await response.json()
      if (!response.ok || !record(body) || body.revoked !== true) throw new Error(claimError(body, 'We could not revoke the invitation.'))
      refreshList()
      setListNotice('Invitation revoked.')
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'We could not revoke the invitation.')
    } finally {
      setRevoking(false)
    }
  }

  const loadedRows = useMemo(() => (list.kind === 'ready' ? list.rows : []), [list])
  const readAt = list.kind === 'ready' ? list.readAt : 0
  const rowStatus = (row: ClaimRow) => resolveClaimStatus(row, readAt)
  const counts = useMemo(() => new Map(Object.entries(computeClaimCounts(loadedRows, readAt))), [loadedRows, readAt])
  const rows = useMemo(() => (
    list.kind === 'ready' ? sortClaimRows(filterClaimRows(loadedRows, search, filter, readAt), sort) : []
  ), [filter, list.kind, loadedRows, readAt, search, sort])
  const viewState = claimListViewState(list.kind, loadedRows.length, rows.length)

  const filterItems: ReadonlyArray<AdminFilterChip<ClaimStatusFilter>> = CLAIM_STATUS_FILTERS.map(([key, label]) => ({
    key,
    label,
    count: list.kind === 'ready' ? counts.get(key) : undefined,
  }))

  const capped = loadedRows.length >= CLAIM_LIST_LIMIT
  const hasDraft = files.length > 0 || Object.values(formValues).some(value => value.length > 0)
  const optionalError = Object.keys(formErrors).some(key => key !== 'name')

  return (
    <div className="admt-stack admcc-scope">
      <AdminTabCard
        id="adm-claims-list"
        eyebrow="Creator claims"
        title="Claim invitations"
        actions={(
          <>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={list.kind === 'loading' || revoking}
              onClick={refreshList}
            >
              Refresh
            </button>
            <button
              ref={createToggle}
              type="button"
              className={creating ? 'btn btn-outline btn-sm' : 'btn btn-primary btn-sm'}
              aria-expanded={creating}
              aria-controls="adm-claims-create"
              disabled={busy || parsing}
              onClick={() => {
                if (generatedUrl) linkField.current?.focus()
                else setCreating(open => !open)
              }}
            >
              {generatedUrl ? 'View claim link' : creating ? 'Hide form' : hasDraft ? 'Resume invitation' : 'Create invitation'}
            </button>
          </>
        )}
      >
        <div id="adm-claims-create" hidden={!creating}>
          {creating && !generatedUrl && (
            <form className="admcc-form" noValidate onSubmit={e => { void handleCreate(e) }}>
              <p className="admt-note">Trips stay private until claimed. Invitations expire after 30 days.</p>
              <div className="admcc-form-grid">
                <Field label="Creator name" error={shownError('name')}>
                  <input className="input" required disabled={busy} value={name} onChange={e => { setName(e.target.value) }} onBlur={() => { markTouched('name') }} />
                  <FieldCounter value={name} max={CLAIM_NAME_MAX} />
                </Field>
                <Field label="Trip files (JSON)" error={budget.overBudget ? budget.reason ?? undefined : undefined}>
                  <input
                    className="input"
                    type="file"
                    accept=".json,application/json"
                    multiple
                    disabled={parsing || busy}
                    onChange={e => { void handleFiles(e.target.files); e.target.value = '' }}
                  />
                  <p className={`admcc-budget${budget.overBudget ? ' is-over' : ''}`} role="status">
                    {formatBudgetSummary(budget)}
                  </p>
                </Field>
              </div>

              {parsing && <p className="admt-note" role="status">Reading trip files…</p>}

              {files.length > 0 && (
                <div className="admt-rows">
                  {files.map((file, index) => (
                    <div className="admt-row admcc-file-card" key={`${file.name}-${index}`}>
                      <div className="admcc-file-head">
                        <div className="admcc-file-copy">
                          <strong className="admcc-file-name">{file.name}</strong>
                          <span className="admcc-meta">{file.parsed.trip.name} · {file.parsed.summary}</span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={busy || parsing}
                          onClick={() => { setFiles(prev => prev.filter((_, i) => i !== index)); setReviewed(false) }}
                        >
                          Remove
                        </button>
                      </div>
                      {importWarnings(file.parsed).length > 0 && (
                        <ul className="admcc-warnings">
                          {importWarnings(file.parsed).map((warning, i) => <li key={i}>{warning}</li>)}
                        </ul>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {dropped && (
                <p className="err-text admcc-alert" role="alert">
                  Some stops have no usable location. Fix the files and add them again.
                </p>
              )}

              {warnings && !dropped && (
                <label className="admcc-review yf-check">
                  <input type="checkbox" checked={reviewed} onChange={e => { setReviewed(e.target.checked) }} />
                  <span>I reviewed the import changes.</span>
                </label>
              )}

              <details className="admcc-options">
                <summary>
                  Profile and notes (optional)
                  {optionalError && <span className="err-text">Check these fields</span>}
                </summary>
                <div className="admcc-form-grid">
                  <Field label="Home city (optional)" error={shownError('homeCity')}>
                    <input className="input" disabled={busy} value={homeCity} onChange={e => { setHomeCity(e.target.value) }} onBlur={() => { markTouched('homeCity') }} />
                    <FieldCounter value={homeCity} max={CLAIM_HOME_CITY_MAX} />
                  </Field>
                  <Field label="Avatar URL (optional)" error={shownError('avatarUrl')}>
                    <input className="input" type="url" disabled={busy} value={avatarUrl} onChange={e => { setAvatarUrl(e.target.value) }} onBlur={() => { markTouched('avatarUrl') }} />
                    <FieldCounter value={avatarUrl} max={CLAIM_URL_MAX} />
                  </Field>
                  <Field label="Instagram URL (optional)" error={shownError('instagramUrl')}>
                    <input className="input" type="url" disabled={busy} value={instagramUrl} onChange={e => { setInstagramUrl(e.target.value) }} onBlur={() => { markTouched('instagramUrl') }} />
                    <FieldCounter value={instagramUrl} max={CLAIM_URL_MAX} />
                  </Field>
                  <Field label="YouTube URL (optional)" error={shownError('youtubeUrl')}>
                    <input className="input" type="url" disabled={busy} value={youtubeUrl} onChange={e => { setYoutubeUrl(e.target.value) }} onBlur={() => { markTouched('youtubeUrl') }} />
                    <FieldCounter value={youtubeUrl} max={CLAIM_URL_MAX} />
                  </Field>
                </div>
                <Field label="Creator bio (optional)" error={shownError('creatorBio')}>
                  <textarea className="textarea" rows={3} disabled={busy} value={creatorBio} onChange={e => { setCreatorBio(e.target.value) }} onBlur={() => { markTouched('creatorBio') }} />
                  <FieldCounter value={creatorBio} max={CLAIM_BIO_MAX} />
                </Field>

                <Field label="Private admin note (optional)" error={shownError('outreachNote')}>
                  <input className="input" disabled={busy} value={outreachNote} onChange={e => { setOutreachNote(e.target.value) }} onBlur={() => { markTouched('outreachNote') }} />
                  <FieldCounter value={outreachNote} max={CLAIM_OUTREACH_NOTE_MAX} />
                </Field>
              </details>

              {error && <p className="err-text admcc-alert" role="alert">{error}</p>}

              <div className="admcc-submit-row">
                <button
                  className="btn btn-primary"
                  type="submit"
                  disabled={Boolean(blockReason)}
                  aria-describedby={blockReason ? 'claim-submit-reason' : undefined}
                >
                  {busy ? 'Creating invitation…' : 'Generate claim link'}
                </button>
                {blockReason && (
                  <span id="claim-submit-reason" className="hint-text admcc-submit-reason" role="status" aria-live="polite">
                    {blockReason}
                  </span>
                )}
              </div>
            </form>
          )}

          {generatedUrl && (
            <div className="admcc-reveal-card">
              <strong className="admcc-reveal-title" role="status">Invitation created. Copy this private link now. It will not appear again.</strong>
              <Field label="Claim link">
                <input ref={linkField} className="input" value={generatedUrl} readOnly />
              </Field>
              {error && <p className="err-text admcc-alert" role="alert">{error}</p>}
              <div className="admcc-reveal-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => { void copyClaimLink(generatedUrl) }}
                >
                  Copy link
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    createToggle.current?.focus()
                    setCreating(false)
                    setGeneratedUrl(null); setCopied(false); setError(null)
                    setName(''); setHomeCity(''); setAvatarUrl(''); setCreatorBio(''); setInstagramUrl(''); setYoutubeUrl(''); setOutreachNote('')
                    setTouched({}); setSubmitAttempted(false); setFiles([]); setReviewed(false)
                  }}
                >
                  Done
                </button>
                {copied && <span className="admcc-copied" role="status">Link copied.</span>}
              </div>
            </div>
          )}
        </div>
        {revoking && <p className="admt-note" role="status">Revoking invitation…</p>}
        {listNotice && <p className="admcc-copied" role="status">{listNotice}</p>}
        {listError && <p className="err-text admcc-alert" role="alert">{listError}</p>}

        {viewState === 'loading' && (
          <StateBlock kind="loading" size="compact" title="Loading invitations" />
        )}

        {viewState === 'failed' && (
          <StateBlock
            kind="failed"
            size="compact"
            title="Could not load invitations"
            body="Check your connection and try again."
            actions={<button type="button" className="btn btn-outline btn-sm" onClick={refreshList}>Retry</button>}
          />
        )}

        {list.kind === 'ready' && loadedRows.length > 0 && (
          <div className="admcc-list-controls">
            <AdminTabToolbar className="admcc-toolbar">
              <AdminTabSearch
                value={search}
                onChange={setSearch}
                placeholder="Creator name"
                ariaLabel="Search invitations by creator name"
              />
              <div className="admcc-sort">
                <AdminListSelect
                  label="Sort by"
                  name="Sort creator invitations"
                  value={sort}
                  options={CLAIM_SORTS}
                  onChange={setSort}
                />
              </div>
            </AdminTabToolbar>

            <AdminFilterChips
              label="Invitation status"
              items={filterItems}
              value={filter}
              onChange={setFilter}
            />

            {(capped || search.trim() || filter !== 'all') && (
              <p className="admt-count" role="status">
                {claimListSummary(rows.length, loadedRows.length)}
              </p>
            )}
          </div>
        )}

        {viewState === 'empty' && (
          <StateBlock
            kind="empty"
            size="compact"
            title="No invitations yet"
            body="Generate a private link to share trips with a creator."
          />
        )}

        {viewState === 'no-match' && (
          <StateBlock
            kind="empty"
            size="compact"
            title={capped ? `No matches in the newest ${CLAIM_LIST_LIMIT} invitations` : 'No invitations match'}
            body="Change the search or status filter."
            actions={<button type="button" className="btn btn-outline btn-sm" onClick={clearFilters}>Clear filters</button>}
          />
        )}

        {viewState === 'ready' && (
          <>
            <div className="admt-row-cols admcc-claim-cols" aria-hidden="true">
              <span>Creator</span>
              <span>Status</span>
              <span>Outreach note</span>
              <span className="admcc-num">Actions</span>
            </div>
            <div className="admt-rows" role="list" aria-label="Claim invitations">
              {rows.map((row, idx) => {
                const status = rowStatus(row)
                const step = staggerStep(idx)
                return (
                  <article
                    key={row.id}
                    role="listitem"
                    className={`admt-row admcc-claim-row${status === 'revoked' ? ' is-withdrawn' : ''}`}
                    style={{ '--admcc-step': step } as CSSProperties}
                  >
                    <div className="admcc-cell admcc-cell--main">
                      <span
                        className={`admcc-avatar admcc-avatar--${claimAvatarTone(row.target_name)}`}
                        aria-hidden="true"
                      >
                        {row.target_avatar_url
                          ? <img src={row.target_avatar_url} alt="" loading="lazy" />
                          : claimInitials(row.target_name)}
                      </span>
                      <div className="admcc-pub-copy">
                        <strong className="admcc-claim-name">{row.target_name}</strong>
                        <span className="admcc-meta">{claimExpirySummary(row, readAt)}</span>
                      </div>
                    </div>

                    <div className="admcc-cell admcc-cell--state">
                      <Chip tone={claimChipTone(status)}>{claimStatusLabel(status)}</Chip>
                    </div>

                    <div className="admcc-cell admcc-cell--note">
                      {row.outreach_note && row.outreach_note.length > 120 ? (
                        <details className="admcc-long-note">
                          <summary>Outreach note</summary>
                          <p className="admcc-outreach">{row.outreach_note}</p>
                        </details>
                      ) : row.outreach_note ? (
                        <p className="admcc-outreach">{row.outreach_note}</p>
                      ) : (
                        <span className="admcc-muted admcc-no-note">No note</span>
                      )}
                    </div>

                    <div className="admcc-cell admcc-cell--action">
                      {(rowStatus(row) === 'unclaimed' || rowStatus(row) === 'expired') && <button type="button" className="btn btn-outline btn-sm" disabled={revoking || busy} onClick={() => { setRevoke(row) }}>Revoke</button>}
                    </div>
                  </article>
                )
              })}
            </div>
          </>
        )}
      </AdminTabCard>

      <ConfirmDialog
        open={revoke !== null}
        title={`Revoke the invitation for ${revoke?.target_name ?? ''}?`}
        body="This deletes the unclaimed trips and disables the link. You cannot undo this."
        danger
        confirmLabel="Revoke invitation"
        onClose={() => { setRevoke(null) }}
        onConfirm={() => { if (revoke) void revokeClaim(revoke.id) }}
      />
    </div>
  )
}
