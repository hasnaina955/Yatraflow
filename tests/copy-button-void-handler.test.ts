import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'

const ui = readFileSync('src/components/ui.tsx', 'utf8').replace(/\r\n/g, '\n')

function copyButtonSource() {
  const start = ui.indexOf('export function CopyButton')
  expect(start).toBeGreaterThanOrEqual(0)
  const end = ui.indexOf('\nexport ', start + 1)
  return ui.slice(start, end === -1 ? undefined : end)
}

describe('CopyButton click handler', () => {
  it('wraps the async handler with void and keeps the failure toast', () => {
    const button = copyButtonSource()
    expect(button).not.toContain('onClick={async')
    expect(button).toContain('const copy = async () => {')
    expect(button).toContain('onClick={() => { void copy() }}')
    expect(button).toContain('Could not copy. Select the text and copy it manually.')
  })
})
