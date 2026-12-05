// ============ #1160 — Campaign attribution in Admin Analytics ============
// One panel, placed once under Share attribution. It reports campaign groups,
// never people. The admin gate lives in AdminPage and in the RPC; this panel
// adds no second role check.
//
// The three windows are visible pressed buttons, not a native select. A change
// clears the old window's figures at once, cancels the in-flight request, and
// ignores any reply that arrives from the cancelled window.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { SegmentedTabs } from '../page/SegmentedTabs'
import { StateBlock } from '../page/StateBlock'
import { Surface } from '../page/Surface'
import {
  ADMIN_CAMPAIGN_DEFAULT_DAYS, ADMIN_CAMPAIGN_DAYS, fetchAdminCampaignAttribution,
  toCampaignLabel, type AdminCampaignGroup, type AdminCampaignWindow,
} from '../../lib/adminCampaignAttribution'

type Phase = 'loading' | 'ready' | 'error'

interface CampaignState {
  phase: Phase
  groups: AdminCampaignGroup[]
  totalGroups: number
  message: string
}

const LOADING: CampaignState = { phase: 'loading', groups: [], totalGroups: 0, message: '' }
const WINDOWS = ADMIN_CAMPAIGN_DAYS.map(days => ({ key: String(days), label: `${days} days` }))

function CampaignCell({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <td role="cell" className={className}>
      <span className="adm-cell-label" aria-hidden>{label}</span>
      <div className="adm-cell-value">{children}</div>
    </td>
  )
}

export function AdminCampaignAttribution() {
  const [days, setDays] = useState<AdminCampaignWindow>(ADMIN_CAMPAIGN_DEFAULT_DAYS)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<CampaignState>(LOADING)
  const generation = useRef(0)

  useEffect(() => {
    const controller = new AbortController()
    const ticket = ++generation.current
    // The window and retry handlers clear the old figures before this effect
    // runs. Starting state is the loading block, so no set state is needed here.
    fetchAdminCampaignAttribution(days, controller.signal)
      .then(report => {
        if (controller.signal.aborted || ticket !== generation.current) return
        setState({ phase: 'ready', groups: report.groups, totalGroups: report.totalGroups, message: '' })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || ticket !== generation.current) return
        const message = err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err)
        setState({ phase: 'error', groups: [], totalGroups: 0, message })
      })
    return () => controller.abort()
  }, [days, attempt])

  function selectWindow(key: string) {
    const next = ADMIN_CAMPAIGN_DAYS.find(value => String(value) === key)
    if (!next || next === days) return
    generation.current += 1
    setState(LOADING)
    setDays(next)
  }

  function retry() {
    generation.current += 1
    setState(LOADING)
    setAttempt(value => value + 1)
  }

  return (
    <Surface as="section" className="adm-section adm-campaign">
      <div className="adm-section-head">
        <h2 className="adm-card-title">Campaign attribution · Last {days} days</h2>
        <SegmentedTabs semantics="toggle" className="shr-seg adm-campaign-window"
          label="Campaign attribution window" items={WINDOWS} value={String(days)} onChange={selectWindow} />
      </div>
      <p className="hint-text adm-campaign-intro">
        A signup goes to the first campaign visit recorded in that browser.
      </p>
      {state.phase === 'loading' && (
        <StateBlock kind="loading" size="compact" title={`Loading campaign groups for the last ${days} days…`} />
      )}
      {state.phase === 'error' && (
        <StateBlock kind="failed" size="compact" title="Couldn’t load campaign attribution."
          body={state.message}
          actions={<button type="button" className="btn btn-outline btn-sm" onClick={retry}>Retry</button>} />
      )}
      {state.phase === 'ready' && state.groups.length === 0 && (
        <p className="hint-text">No campaign visits recorded in the last {days} days.</p>
      )}
      {state.phase === 'ready' && state.groups.length > 0 && (
        <>
          <table className="compare-table adm-records adm-campaign-table" role="table" aria-label="Campaign attribution by campaign group">
            <thead role="rowgroup">
              <tr role="row">
                <th role="columnheader" scope="col">Campaign</th>
                <th role="columnheader" scope="col">Source</th>
                <th role="columnheader" scope="col">Placement</th>
                <th role="columnheader" scope="col" className="num">Visits</th>
                <th role="columnheader" scope="col" className="num">Unique browsers</th>
                <th role="columnheader" scope="col" className="num">Attributed signups</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {state.groups.map(group => {
                const label = toCampaignLabel(group)
                const key = JSON.stringify([group.source, group.campaign, group.placement])
                return (
                  <tr role="row" key={key}>
                    <CampaignCell label="Campaign">
                      <span className="adm-campaign-name">{label.primary}</span>
                      {label.secondary && <span className="muted small adm-campaign-sub">{label.secondary}</span>}
                    </CampaignCell>
                    <CampaignCell label="Source" className="small">{group.source ?? 'Not tagged'}</CampaignCell>
                    <CampaignCell label="Placement" className="small">{group.placement ?? 'Not tagged'}</CampaignCell>
                    <CampaignCell label="Visits" className="num">{group.visits.toLocaleString()}</CampaignCell>
                    <CampaignCell label="Unique browsers" className="num">{group.uniqueVisitors.toLocaleString()}</CampaignCell>
                    <CampaignCell label="Attributed signups" className="num">{group.signups.toLocaleString()}</CampaignCell>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {state.totalGroups > state.groups.length && (
            <p className="hint-text adm-campaign-count" role="status">
              Showing {state.groups.length} of {state.totalGroups} campaign groups
            </p>
          )}
        </>
      )}
      <p className="hint-text adm-campaign-footer">
        Visitor and signup identities stay private.
      </p>
    </Surface>
  )
}
