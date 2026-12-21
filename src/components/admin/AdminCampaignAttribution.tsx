// Campaign attribution report.
// The admin gate lives in AdminPage and in the RPC.
// This panel adds no second role check.
//
// The three windows are visible pressed buttons, not a native select.
// A change clears old figures and cancels the in-flight request.
// A late reply from a cancelled window is ignored.
import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react'
import { SegmentedTabs } from '../page/SegmentedTabs'
import { StateBlock } from '../page/StateBlock'
import {
  ADMIN_CAMPAIGN_DEFAULT_DAYS, ADMIN_CAMPAIGN_DAYS, fetchAdminCampaignAttribution,
  toCampaignLabel, type AdminCampaignGroup, type AdminCampaignWindow,
} from '../../lib/adminCampaignAttribution'
import { AdminTabCard, AdminTableFrame } from './AdminTabPrimitives'
import '../../styles/pages/admin-analytics-audit.css'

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
      <span className="admaa-cell-label" aria-hidden="true">{label}</span>
      <div className="admaa-cell-value">{children}</div>
    </td>
  )
}

export function AdminCampaignAttribution(): JSX.Element {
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
    <AdminTabCard
      className="admaa-card admaa-campaign-card"
      eyebrow="Attribution"
      title="Campaign attribution"
      actions={(
        <SegmentedTabs
          semantics="toggle"
          className="shr-seg adm-campaign-window admaa-window"
          label="Campaign attribution window"
          items={WINDOWS}
          value={String(days)}
          onChange={selectWindow}
        />
      )}
    >
      <p className="admt-note admaa-campaign-intro">
        A signup goes to the first campaign visit recorded in that browser.
      </p>
      {state.phase === 'loading' && (
        <StateBlock kind="loading" size="compact" title={`Loading campaign groups for the last ${days} days…`} />
      )}
      {state.phase === 'error' && (
        <StateBlock
          kind="failed"
          size="compact"
          title="Couldn’t load campaign attribution."
          body={state.message}
          actions={(
            <button type="button" className="btn btn-outline btn-sm admaa-inline-action" onClick={retry}>
              Retry
            </button>
          )}
        />
      )}
      {state.phase === 'ready' && state.groups.length === 0 && (
        <StateBlock
          kind="empty"
          size="compact"
          title={`No campaign visits recorded in the last ${days} days.`}
        />
      )}
      {state.phase === 'ready' && state.groups.length > 0 && (
        <>
          <AdminTableFrame label={`Campaign attribution · Last ${days} days`}>
            <table
              className="compare-table adm-campaign-table admaa-table"
              role="table"
              aria-label="Campaign attribution by campaign group"
            >
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader" scope="col">Campaign</th>
                  <th role="columnheader" scope="col">Source</th>
                  <th role="columnheader" scope="col">Placement</th>
                  <th role="columnheader" scope="col" className="num admaa-num">Visits</th>
                  <th role="columnheader" scope="col" className="num admaa-num">Unique browsers</th>
                  <th role="columnheader" scope="col" className="num admaa-num">Attributed signups</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {state.groups.map(group => {
                  const label = toCampaignLabel(group)
                  const key = JSON.stringify([group.source, group.campaign, group.placement])
                  return (
                    <tr role="row" key={key}>
                      <CampaignCell label="Campaign">
                        <span className="adm-campaign-name admaa-campaign-name">{label.primary}</span>
                        {label.secondary && (
                          <span className="muted small adm-campaign-sub admaa-campaign-sub">{label.secondary}</span>
                        )}
                      </CampaignCell>
                      <CampaignCell label="Source" className="small">{group.source ?? 'Not tagged'}</CampaignCell>
                      <CampaignCell label="Placement" className="small">{group.placement ?? 'Not tagged'}</CampaignCell>
                      <CampaignCell label="Visits" className="num admaa-num">{group.visits.toLocaleString()}</CampaignCell>
                      <CampaignCell label="Unique browsers" className="num admaa-num">
                        {group.uniqueVisitors.toLocaleString()}
                      </CampaignCell>
                      <CampaignCell label="Attributed signups" className="num admaa-num">
                        {group.signups.toLocaleString()}
                      </CampaignCell>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </AdminTableFrame>
          {state.totalGroups > state.groups.length && (
            <p className="admt-note admaa-campaign-count" role="status">
              Showing {state.groups.length} of {state.totalGroups} campaign groups
            </p>
          )}
        </>
      )}
      <p className="admt-note admaa-campaign-footer">
        Visitor and signup identities stay private.
      </p>
    </AdminTabCard>
  )
}
