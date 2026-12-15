// ============ the owner gets an email for each new sign-up ===================
//
// A pg_cron job calls send_signup_alerts every 5 minutes. The function reads
// a Brevo key and the owner's address from Vault and sends one plain-text
// email per new account through pg_net. A cron job and Vault cannot be
// probed read-only, so this test pins the migration text.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const codeOf = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, ' ')

const code = codeOf(read('../supabase/migrations/20261212_signup_email_alerts.sql'))
const JOB = 'yatraflow-signup-alerts'

describe('sign-up email alerts', () => {
  it('schedules the job every 5 minutes, after it clears an old job of the same name', () => {
    expect(code).toContain(`'${JOB}','*/5 * * * *','select public.send_signup_alerts()'`)
    expect(code.indexOf('cron.unschedule')).toBeGreaterThan(-1)
    expect(code.indexOf('cron.unschedule')).toBeLessThan(code.indexOf('cron.schedule'))
    expect(code).toContain("to_regnamespace('cron') is not null")
  })

  it('keeps the key and the address in Vault, not in the repository', () => {
    expect(code).toContain("s.name = 'signup_alert_brevo_key'")
    expect(code).toContain("s.name = 'signup_alert_email'")
    expect(code).not.toMatch(/[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}/i)
    expect(code).not.toMatch(/xkeysib-/i)
  })

  it('sends nothing until both secrets exist', () => {
    expect(code).toMatch(/coalesce\(btrim\(v_key\), ''\) = '' or coalesce\(btrim\(v_to\), ''\) = '' then return 0/)
  })

  it('marks every existing account as known, so the first run sends no backlog', () => {
    expect(code).toMatch(/insert into public\.signup_alerts \(user_id, delivered\)\s+select u\.id, true from auth\.users u/)
  })

  it('sends plain text only, so a name cannot inject HTML', () => {
    expect(code).toContain("'textContent', v_body")
    expect(code).not.toContain('htmlContent')
  })

  it('bounds each run and the retries', () => {
    expect(code).toContain('limit 10')
    expect(code).toContain('a.attempts < 3')
    expect(code).toContain('pg_try_advisory_xact_lock')
  })

  it('locks the table and the function away from clients', () => {
    expect(code).toContain('alter table public.signup_alerts enable row level security')
    expect(code).toContain('revoke all on public.signup_alerts from public, anon, authenticated')
    expect(code).toContain('revoke all on function public.send_signup_alerts() from public, anon, authenticated')
    expect(code).toContain("security definer set search_path = ''")
    expect(code).not.toMatch(/grant execute/i)
  })
})
