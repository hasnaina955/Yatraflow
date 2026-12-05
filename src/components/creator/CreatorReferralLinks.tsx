// ============ Creator hub: referral links ============
// One tab for the creator's tracked links. A link is saved on the server with
// an opaque id; the client builds the shared address from that id and the
// returned tags. The report reads visits, unique browsers and first-touch
// signups for the chosen window. A failed read keeps its last figures and
// offers Retry; a window with no visits says so instead of printing zeroes.
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Pencil } from 'lucide-react'
import { InlineIcon } from '../icons'
import { Field, toast } from '../ui'
import { PillNav } from '../PillNav'
import { StateBlock } from '../page/StateBlock'
import { Surface } from '../page/Surface'
import { nativeCopyText } from '../../lib/native'
import { CrMeterRow } from './CrMeterRow'
import {
  buildReferralUrl, checkReferralDraft, checkReferralLabel, creatorReferralLinksApi,
  LABEL_MAX, REFERRAL_TIMEOUT_MS, REFERRAL_WINDOWS, REFERRAL_WINDOW_LABEL, SLUG_MAX,
  type CreatorReferralLinksApi, type CreatorReferralReportRow, type ReferralDraft,
  type ReferralWindowDays,
} from '../../lib/creatorReferralLinks'
import { CrSectionHead } from './CrSectionHead'

const COPY_FEEDBACK_MS = 1800

const SOURCE_PRESETS = [
  { value: 'instagram', label: 'Instagram' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'threads', label: 'Threads' },
  { value: 'other', label: 'Other' },
] as const

const DESTINATION_PRESETS = [
  { value: 'home', label: 'YatraFlow home' },
  { value: 'explore', label: 'Explore' },
  { value: 'profile', label: 'My creator page' },
] as const

const EMPTY_DRAFT: ReferralDraft = { label: '', destination: 'home', source: 'instagram', content: '' }

function reason(err: unknown): string {
  return err instanceof Error ? err.message : 'The change was not saved.'
}

/** The report a read produced, kept with the window it describes. A window
 *  switch must not show the old window's figures under the new label. */
interface ReadReport {
  days: ReferralWindowDays
  rows: CreatorReferralReportRow[]
}

export function CreatorReferralLinks({ creatorId, api = creatorReferralLinksApi }: {
  creatorId: string
  api?: CreatorReferralLinksApi
}) {
  // The parent keys this tab by user id. Ignore results after it unmounts.
  const mounted = useRef(false)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false } }, [])

  const [days, setDays] = useState<ReferralWindowDays>(30)
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState(-1)
  const [report, setReport] = useState<ReadReport | null>(null)
  const [failed, setFailed] = useState(false)
  const reading = attempt !== settled
  const visible = report && report.days === days ? report.rows : null
  const retry = useCallback(() => { setAttempt(n => n + 1) }, [])
  const changeDays = useCallback((next: ReferralWindowDays) => {
    setDays(next)
    setAttempt(n => n + 1)
  }, [])

  useEffect(() => {
    let alive = true
    const ac = new AbortController()
    const timer = setTimeout(
      () => ac.abort(new DOMException('the referral report timed out', 'TimeoutError')),
      REFERRAL_TIMEOUT_MS,
    )
    const current = attempt
    api.report(days, ac.signal)
      .then(rows => { if (alive) { setReport({ days, rows }); setFailed(false) } })
      // A failed refresh must not blank figures that already loaded.
      .catch(() => { if (alive) setFailed(true) })
      .finally(() => { clearTimeout(timer); if (alive) setSettled(current) })
    return () => { alive = false; clearTimeout(timer); ac.abort() }
  }, [creatorId, days, attempt, api])

  const [draft, setDraft] = useState<ReferralDraft>(EMPTY_DRAFT)
  const [sourcePreset, setSourcePreset] = useState<string>('instagram')
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)

  const onCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (savingRef.current) return
    const checked = checkReferralDraft(draft)
    if (!checked.ok) { setFormError(checked.error); return }
    setFormError(null)
    savingRef.current = true
    setSaving(true)
    try {
      // The toast and the row both wait for the server's answer.
      const row = await api.create(checked.value)
      if (!mounted.current) return
      setDraft(EMPTY_DRAFT)
      setSourcePreset('instagram')
      setReport(previous => previous
        ? { ...previous, rows: [{ ...row, visits: 0, uniqueVisitors: 0, signups: 0 }, ...previous.rows.filter(item => item.id !== row.id)] }
        : previous)
      setAttempt(n => n + 1)
      toast('Referral link saved')
    } catch (err) {
      if (mounted.current) setFormError(reason(err))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const [editingId, setEditingId] = useState<string | null>(null)
  const [renameLabel, setRenameLabel] = useState('')
  const [renameError, setRenameError] = useState<string | null>(null)
  const [renaming, setRenaming] = useState(false)
  const renamingRef = useRef(false)

  const startRename = (row: CreatorReferralReportRow) => {
    setEditingId(row.id)
    setRenameLabel(row.label)
    setRenameError(null)
  }
  const cancelRename = () => {
    setEditingId(null)
    setRenameLabel('')
    setRenameError(null)
  }
  const onRename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editingId || renamingRef.current) return
    const checked = checkReferralLabel(renameLabel)
    if (!checked.ok) { setRenameError(checked.error); return }
    renamingRef.current = true
    setRenaming(true)
    setRenameError(null)
    try {
      const row = await api.rename(editingId, checked.value)
      if (!mounted.current) return
      setReport(previous => previous
        ? { ...previous, rows: previous.rows.map(item => item.id === row.id ? { ...item, label: row.label } : item) }
        : previous)
      cancelRename()
      retry()
      toast('Label updated')
    } catch (err) {
      if (mounted.current) setRenameError(reason(err))
    } finally {
      renamingRef.current = false
      setRenaming(false)
    }
  }

  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [copyFailedId, setCopyFailedId] = useState<string | null>(null)
  const fallbackInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (copyFailedId) { fallbackInput.current?.focus(); fallbackInput.current?.select() }
  }, [copyFailedId])
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => { if (copyTimer.current) clearTimeout(copyTimer.current) }, [])

  const onCopy = async (id: string, url: string) => {
    const ok = await nativeCopyText(url)
    if (!mounted.current) return
    if (ok) {
      setCopiedId(id)
      setCopyFailedId(null)
      toast('Copied to clipboard')
      if (copyTimer.current) clearTimeout(copyTimer.current)
      copyTimer.current = setTimeout(() => setCopiedId(null), COPY_FEEDBACK_MS)
    } else {
      setCopyFailedId(id)
      toast('Clipboard unavailable. Select the link to copy it.', 'err')
    }
  }

  const safeUrl = (row: CreatorReferralReportRow): string | null => {
    try { return buildReferralUrl(row, creatorId) } catch { return null }
  }

  const sortedRows = visible ? [...visible].sort((a, b) =>
    b.signups - a.signups || b.visits - a.visits || b.createdAt - a.createdAt,
  ) : []
  const attributedSignups = sortedRows.reduce((total, row) => total + row.signups, 0)
  const visits = sortedRows.reduce((total, row) => total + row.visits, 0)
  const signupLeaders = sortedRows.filter(row => row.signups > 0).slice(0, 5)
  const topSignups = signupLeaders[0]?.signups ?? 0

  let body: ReactNode
  if (reading && visible === null) {
    body = <StateBlock kind="loading" size="compact" title="Loading referral links" />
  } else if (!reading && failed && visible === null) {
    body = <StateBlock kind="failed" size="compact" title="Could not load referral links"
      body="Nothing has been lost. Try the read again."
      actions={<button type="button" className="btn btn-outline btn-sm" onClick={retry} disabled={reading}>Try again</button>} />
  } else if (visible === null) {
    body = <StateBlock kind="loading" size="compact" title="Loading referral links" />
  } else {
    body = <>
      {failed && (
        <div className="hub-note is-failure" role="status">
          <b>Couldn’t refresh the report.</b> Showing the figures read earlier.{' '}
          <button type="button" className="btn btn-outline btn-sm" onClick={retry} disabled={reading}>
            {reading ? 'Trying…' : 'Try again'}
          </button>
        </div>
      )}
      {visible !== null && (
        <dl className="cr-referral-summary" aria-label={`${days}-day referral summary`}>
          <div className="cr-referral-summary__lead">
            <dt>Attributed signups</dt>
            <dd>{attributedSignups}</dd>
          </div>
          <div>
            <dt>Visits</dt>
            <dd>{visits}</dd>
          </div>
          <div>
            <dt>Referral links</dt>
            <dd>{sortedRows.length}</dd>
          </div>
        </dl>
      )}
      {visible.length === 0 ? (
        <StateBlock kind="empty" size="compact" title="No referral links yet"
          body="Create a link below, then add it to a post, bio or video description." />
      ) : (
        <>
          {signupLeaders.length > 0 && (
            <section className="cr-referral-ranking" aria-labelledby="cr-referral-ranking-title">
              <CrSectionHead title="Signups by link" id="cr-referral-ranking-title" as="h3"
                note={`Top ${signupLeaders.length} link${signupLeaders.length === 1 ? '' : 's'} · ${days} days`} />
              <div className="cr-referral-ranking__rows">
                {signupLeaders.map(row => (
                  <CrMeterRow key={row.id}
                    label={<span className="cr-referral-ranking__label">{row.label}<small>{row.source} · {row.content}</small></span>}
                    value={row.signups}
                    pct={row.signups / topSignups * 100}
                    tone="lagoon-deep" />
                ))}
              </div>
            </section>
          )}

          <section className="cr-referral-performance" aria-labelledby="cr-referral-performance-title">
            <CrSectionHead title="Link performance" id="cr-referral-performance-title" as="h3"
              note={`Counts for the last ${days} days`} />
            <div className="cr-referral-table-wrap">
              <table className="cr-referral-table">
                <thead><tr>
                  <th scope="col">Link</th>
                  <th scope="col">Visits</th>
                  <th scope="col">Unique browsers</th>
                  <th scope="col">Signups</th>
                  <th scope="col">Actions</th>
                </tr></thead>
                <tbody>
                  {sortedRows.map(row => {
                    const url = safeUrl(row)
                    return (
                      <tr key={row.id}>
                        <th scope="row" data-label="Link">
                          <span className="cr-referral-table__name">{row.label}</span>
                          <span className="cr-referral-table__tags">{row.source} · {row.content}</span>
                        </th>
                        <td data-label="Visits">{row.visits}</td>
                        <td data-label="Unique browsers">{row.uniqueVisitors}</td>
                        <td data-label="Signups">{row.signups}</td>
                        <td data-label="Actions">
                          {editingId === row.id ? (
                            <form onSubmit={onRename} className="cr-referral-rename">
                              <Field label="New label" error={renameError ?? undefined}>
                                <input className="input" value={renameLabel} maxLength={LABEL_MAX}
                                  onChange={event => { setRenameLabel(event.target.value); setRenameError(null) }} disabled={renaming} />
                              </Field>
                              <div className="cr-own-post-actions">
                                <button type="submit" className="btn btn-primary btn-sm" disabled={renaming}>{renaming ? 'Saving…' : 'Save label'}</button>
                                <button type="button" className="btn btn-ghost btn-sm" onClick={cancelRename} disabled={renaming}>Cancel</button>
                              </div>
                            </form>
                          ) : (
                            <div className="cr-own-post-actions">
                              {url && (
                                <button type="button" className="btn btn-outline btn-sm" onClick={() => { void onCopy(row.id, url) }}>
                                  {copiedId === row.id ? 'Copied' : 'Copy link'}
                                </button>
                              )}
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => startRename(row)}>
                                <InlineIcon icon={Pencil} size={13} gap={5} />Rename
                              </button>
                            </div>
                          )}
                          {!url && <p className="cr-own-post-note">This link cannot be built. Create a new one.</p>}
                          {copyFailedId === row.id && url && (
                            <Field label="Select and copy link">
                              <input className="input" readOnly value={url}
                                ref={fallbackInput}
                                onFocus={event => event.currentTarget.select()} />
                            </Field>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  }

  return (
    <Surface className="cr-card cr-hub-referrals">
      <CrSectionHead title="Referral analytics" id="cr-ref-head" as="h2"
        note="Visits and signups from your tracked links."
        actions={
          <PillNav className="filter-pillbar hub-pills-quiet" role="group" aria-label="Referral report window" activeKey={String(days)}>
            {REFERRAL_WINDOWS.map(value => (
              <button key={value} type="button" data-pill-key={String(value)}
                className={`clickable-chip chip${days === value ? ' on-teal' : ''}`}
                aria-pressed={days === value} onClick={() => changeDays(value)}>{REFERRAL_WINDOW_LABEL[value]}</button>
            ))}
          </PillNav>
        } />
      <div className="cr-referral-report">{body}</div>
      <p className="hint-text cr-referral-attribution-note">A signup goes to the first tracked link in that browser.</p>

      <details className="cr-referral-create" open={visible !== null && visible.length === 0}>
        <summary>Create a referral link</summary>
        <p className="hint-text">Rename a link at any time. Create a new one for a different platform, placement or destination.</p>
        <form onSubmit={onCreate} className="cr-own-posts-add">
        <h3>Link details</h3>
        <Field label="Label" hint="A name you will recognise later.">
          <input className="input" value={draft.label} maxLength={LABEL_MAX}
            onChange={event => { setDraft(current => ({ ...current, label: event.target.value })); setFormError(null) }} />
        </Field>
        <div className="form-row cr-referral-choice-row">
          <fieldset className="cr-referral-choice-field">
            <legend className="label">Destination</legend>
            <PillNav className="filter-pillbar cr-referral-choice" role="group" aria-label="Destination"
              activeKey={draft.destination}>
              {DESTINATION_PRESETS.map(preset => (
                <button key={preset.value} type="button" data-pill-key={preset.value}
                  className={`clickable-chip chip${draft.destination === preset.value ? ' on-teal' : ''}`}
                  aria-pressed={draft.destination === preset.value}
                  onClick={() => {
                    setDraft(current => ({ ...current, destination: preset.value }))
                    setFormError(null)
                  }}>{preset.label}</button>
              ))}
            </PillNav>
          </fieldset>
          <fieldset className="cr-referral-choice-field">
            <legend className="label">Source</legend>
            <PillNav className="filter-pillbar cr-referral-choice" role="group" aria-label="Source"
              activeKey={sourcePreset}>
              {SOURCE_PRESETS.map(preset => (
                <button key={preset.value} type="button" data-pill-key={preset.value}
                  className={`clickable-chip chip${sourcePreset === preset.value ? ' on-teal' : ''}`}
                  aria-pressed={sourcePreset === preset.value}
                  onClick={() => {
                    setSourcePreset(preset.value)
                    setDraft(current => ({ ...current, source: preset.value === 'other' ? '' : preset.value }))
                    setFormError(null)
                  }}>{preset.label}</button>
              ))}
            </PillNav>
          </fieldset>
        </div>
        {sourcePreset === 'other' && (
          <Field label="Other source slug" hint="Lower-case letters, digits, '-' and '_'.">
            <input className="input" value={draft.source} maxLength={SLUG_MAX}
              onChange={event => { setDraft(current => ({ ...current, source: event.target.value })); setFormError(null) }} />
          </Field>
        )}
        <Field label="Placement" hint="For example bio or reel. Lower-case letters, digits, '-' and '_'.">
          <input className="input" value={draft.content} maxLength={SLUG_MAX}
            onChange={event => { setDraft(current => ({ ...current, content: event.target.value })); setFormError(null) }} />
        </Field>
        {formError && <p role="alert" className="hub-note is-failure">{formError}</p>}
        <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>{saving ? 'Saving…' : 'Create link'}</button>
        </form>
      </details>
    </Surface>
  )
}
