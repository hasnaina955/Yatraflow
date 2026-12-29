import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

describe('old trashed-read repair script (#1361)', () => {
  it('is gone, so nobody can run it again', () => {
    expect(existsSync('supabase/fix-trashed-read-policy.sql')).toBe(false)
  })
})
