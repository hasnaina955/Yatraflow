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

const EMPTY_DRAFT: ReferralDraft = { label: '', destination: 'home', source: 'instagram', content: '' }

function unit(n: number, noun: string): string {
  return n === 1 ? noun : `${noun}s`
}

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
      {visible.length === 0 ? (
        <StateBlock kind="empty" size="compact" title="No referral links yet"
          body="Create your first link above, then put it in a post bio or caption." />
      ) : (
        <ul className="cr-own-posts-list">
          {visible.map(row => {
            const url = safeUrl(row)
            const noMetrics = row.visits === 0 && row.uniqueVisitors === 0 && row.signups === 0
            return (
              <li className="cr-own-post" key={row.id}>
                <p className="cr-own-post-head">
                  <span>{row.label}</span>
                  <span>{row.source} · {row.content}</span>
                </p>
                {noMetrics ? (
                  <p className="cr-own-post-note">No visits recorded in the last {days} days.</p>
                ) : (
                  <p className="cr-own-post-note">
                    {row.visits} {unit(row.visits, 'visit')} · {row.uniqueVisitors} {unit(row.uniqueVisitors, 'unique browser')} · {row.signups} {unit(row.signups, 'attributed signup')}
                  </p>
                )}
                {editingId === row.id ? (
                  <form onSubmit={onRename} className="cr-own-post">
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
                  <Field label="Select and copy this link">
                    <input className="input" readOnly value={url}
                      ref={fallbackInput}
                      onFocus={event => event.currentTarget.select()} />
                  </Field>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  }

  return (
    <Surface className="cr-card cr-hub-referrals">
      <CrSectionHead title="Referral links" id="cr-ref-head" as="h2"
        note="Tracked links you can put on a post."
        actions={
          <PillNav className="filter-pillbar hub-pills-quiet" role="group" aria-label="Referral report window" activeKey={String(days)}>
            {REFERRAL_WINDOWS.map(value => (
              <button key={value} type="button" data-pill-key={String(value)}
                className={`clickable-chip chip${days === value ? ' on-teal' : ''}`}
                aria-pressed={days === value} onClick={() => changeDays(value)}>{REFERRAL_WINDOW_LABEL[value]}</button>
            ))}
          </PillNav>
        } />
      <p className="hint-text">You can change a label at any time. Use a new link for a different platform, placement or destination.</p>

      <form onSubmit={onCreate} className="cr-own-posts-add">
        <h3>New referral link</h3>
        <Field label="Label" hint="A name you will recognise later.">
          <input className="input" value={draft.label} maxLength={LABEL_MAX}
            onChange={event => { setDraft(current => ({ ...current, label: event.target.value })); setFormError(null) }} />
        </Field>
        <div className="form-row">
          <Field label="Destination">
            <select className="input" value={draft.destination}
              onChange={event => { setDraft(current => ({ ...current, destination: event.target.value })); setFormError(null) }}>
              <option value="home">YatraFlow home</option>
              <option value="explore">Explore</option>
              <option value="profile">My creator page</option>
            </select>
          </Field>
          <Field label="Source">
            <select className="input" value={sourcePreset}
              onChange={event => {
                const value = event.target.value
                setSourcePreset(value)
                setDraft(current => ({ ...current, source: value === 'other' ? '' : value }))
                setFormError(null)
              }}>
              {SOURCE_PRESETS.map(preset => <option key={preset.value} value={preset.value}>{preset.label}</option>)}
            </select>
          </Field>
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

      <div className="cr-own-posts">{body}</div>
      <p className="hint-text">A signup is credited to the first tracked visit in that browser.</p>
    </Surface>
  )
}
