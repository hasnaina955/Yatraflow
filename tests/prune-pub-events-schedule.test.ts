// ============ the pub_events prune runs on a schedule ========================
//
// #356 locked `prune_pub_events` down to the owner, and 20260922 gave it a
// 730-day horizon. Nothing called it, so old rows stayed until an operator
// ran the delete by hand. The cron job in this migration fixes that.
//
// A cron job cannot be probed read-only: it lives in the `cron` schema, not
// in PostgREST. So this test pins the migration text. It checks the job name,
// the schedule, the call, and the order. The unschedule step runs first, so a
// re-apply stays idempotent.
import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
/** Code only: the header talks about grants and schedules. A claim about what
 *  the file DOES must never be satisfied by a comment describing it. */
const codeOf = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ')

const MIGRATION = '20261209e_schedule_prune_pub_events.sql'
const JOB = 'yatraflow-prune-pub-events'

describe('the pub_events prune has a daily cron job', () => {
  const path = `../supabase/migrations/${MIGRATION}`
  const source = read(path)
  const code = codeOf(source)

  it('ships as a migration', () => {
    expect(existsSync(new URL(path, import.meta.url))).toBe(true)
  })

  it('schedules the job at 04:30 UTC and calls the pruner with its default', () => {
    expect(code).toContain(`'${JOB}'`)
    expect(code).toContain("'30 4 * * *'")
    expect(code).toContain('select public.prune_pub_events(730)')
  })

  it('unschedules an existing job of the same name before it schedules', () => {
    // cron.schedule appends a second job with the same name. The loop that
    // clears the old one has to come first.
    const unschedule = code.indexOf('cron.unschedule')
    const schedule = code.indexOf('cron.schedule')
    expect(unschedule).toBeGreaterThan(-1)
    expect(schedule).toBeGreaterThan(-1)
    expect(unschedule).toBeLessThan(schedule)
    expect(code).toContain(`jobname = ''${JOB}''`)
  })

  it('does nothing where pg_cron is not enabled', () => {
    expect(code).toContain("to_regnamespace('cron') is not null")
  })

  it('grants nothing', () => {
    // The migration is a schedule only. The function's grant is the lockdown's
    // business, and widening it here would undo #356.
    expect(code).not.toMatch(/\bgrant\b/i)
    expect(code).not.toMatch(/\brevoke\b/i)
  })
})
