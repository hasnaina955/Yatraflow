// ============ Crew wording: one count helper, read by every count surface ============
// The people planning a trip are the crew. The people going are travellers.
// "Member" stays an access role. These pins read source text (CRLF folded to LF),
// so each surface is held to the helper and not to a copy of its words.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { crewCountLabel } from '../src/lib/crewCopy'

const read = (relativePath: string) => readFileSync(new URL(relativePath, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

describe('crewCountLabel', () => {
  it('one person reads as a crew member, two or more as in the crew', () => {
    expect(crewCountLabel(1)).toBe('1 crew member')
    expect(crewCountLabel(2)).toBe('2 in the crew')
    expect(crewCountLabel(3)).toBe('3 in the crew')
  })
})

describe('the count surfaces read the helper for both text and aria label', () => {
  it('the trip header says in the crew and labels the stack Crew', () => {
    const ws = read('../src/pages/TripWorkspace.tsx')
    expect(ws).toContain('import { crewCountLabel } from \'../lib/crewCopy\'')
    expect(ws).toContain('<div className="yf-members" aria-label="Crew">')
    expect(ws).toContain('<b>{crewCountLabel(members.length)}</b>')
    expect(ws).not.toMatch(/member\{members\.length === 1/)
    // The tab keeps its name. Only the crew copy changed.
    expect(read('../src/lib/workspaceHeader.ts')).toContain("'Group input'")
  })

  it('the Overview group tile reads the helper for its label and its avatar aria label', () => {
    const ovw = read('../src/pages/trip/OverviewTab.tsx')
    expect(ovw).toContain('aria-label={crewCountLabel(crew.length)}')
    expect(ovw).toContain('<b>{crewCountLabel(crew.length)}</b>')
    expect(ovw).not.toMatch(/crew\.length\} members/)
  })

  it('My trips up next says in the crew, and an unnamed planner is a crew member', () => {
    const card = read('../src/components/trips/UpNextCard.tsx')
    expect(card).toContain('{crewCountLabel(plannerCount)}')
    expect(card).not.toMatch(/\{plannerCount\} planners/)
    const planners = read('../src/components/trips/Planners.tsx')
    expect(planners).toContain("?? 'A crew member')")
    expect(planners).not.toContain("'A planner'")
  })

  it('the group input eyebrow is Crew', () => {
    const tab = read('../src/pages/trip/GroupInputTab.tsx')
    expect(tab).toContain('<p className="gin-eyebrow">Crew</p>')
    expect(tab).not.toContain('Crew · group input')
  })
})
