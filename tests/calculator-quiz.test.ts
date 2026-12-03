import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { QUIZ_CALCULATORS, QUIZ_QUESTIONS, scoreQuiz } from '../calculators/quiz-core.mjs'

// Source-contract test. Read files as LF text, because the Windows checkout may hold CRLF.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

// The spec's routing table, row for row (E:/YatraFlow_Marketing/12_channel_plan/drafts/a085-calculator-quiz-2026-12-03.md, lines 68-99).
// Columns: place, travel, matters, result, runner-up.
const ROWS: Array<[string, string, string, string, string]> = [
  ['Beaches', 'Bike', 'Slow and easy', 'Goa', 'Ladakh'],
  ['Beaches', 'Bike', 'Culture', 'Goa', 'Rajasthan'],
  ['Beaches', 'Bike', 'Nature', 'Goa', 'Meghalaya'],
  ['Beaches', 'Bike', 'Adventure', 'Goa', 'Ladakh'],
  ['Beaches', 'Other transport', 'Slow and easy', 'Goa', 'Rajasthan'],
  ['Beaches', 'Other transport', 'Culture', 'Goa', 'Rajasthan'],
  ['Beaches', 'Other transport', 'Nature', 'Goa', 'Meghalaya'],
  ['Beaches', 'Other transport', 'Adventure', 'Goa', 'Rajasthan'],
  ['Forts and desert towns', 'Bike', 'Slow and easy', 'Rajasthan', 'Goa'],
  ['Forts and desert towns', 'Bike', 'Culture', 'Rajasthan', 'Ladakh'],
  ['Forts and desert towns', 'Bike', 'Nature', 'Rajasthan', 'Meghalaya'],
  ['Forts and desert towns', 'Bike', 'Adventure', 'Rajasthan', 'Ladakh'],
  ['Forts and desert towns', 'Other transport', 'Slow and easy', 'Rajasthan', 'Goa'],
  ['Forts and desert towns', 'Other transport', 'Culture', 'Rajasthan', 'Goa'],
  ['Forts and desert towns', 'Other transport', 'Nature', 'Rajasthan', 'Meghalaya'],
  ['Forts and desert towns', 'Other transport', 'Adventure', 'Rajasthan', 'Goa'],
  ['Green hills and waterfalls', 'Bike', 'Slow and easy', 'Meghalaya', 'Goa'],
  ['Green hills and waterfalls', 'Bike', 'Culture', 'Meghalaya', 'Rajasthan'],
  ['Green hills and waterfalls', 'Bike', 'Nature', 'Meghalaya', 'Ladakh'],
  ['Green hills and waterfalls', 'Bike', 'Adventure', 'Meghalaya', 'Ladakh'],
  ['Green hills and waterfalls', 'Other transport', 'Slow and easy', 'Meghalaya', 'Goa'],
  ['Green hills and waterfalls', 'Other transport', 'Culture', 'Meghalaya', 'Rajasthan'],
  ['Green hills and waterfalls', 'Other transport', 'Nature', 'Meghalaya', 'Goa'],
  ['Green hills and waterfalls', 'Other transport', 'Adventure', 'Meghalaya', 'Goa'],
  ['High mountain roads', 'Bike', 'Slow and easy', 'Ladakh', 'Goa'],
  ['High mountain roads', 'Bike', 'Culture', 'Ladakh', 'Rajasthan'],
  ['High mountain roads', 'Bike', 'Nature', 'Ladakh', 'Meghalaya'],
  ['High mountain roads', 'Bike', 'Adventure', 'Ladakh', 'Goa'],
  ['High mountain roads', 'Other transport', 'Slow and easy', 'Ladakh', 'Goa'],
  ['High mountain roads', 'Other transport', 'Culture', 'Ladakh', 'Rajasthan'],
  ['High mountain roads', 'Other transport', 'Nature', 'Ladakh', 'Meghalaya'],
  ['High mountain roads', 'Other transport', 'Adventure', 'Ladakh', 'Goa'],
]

const KEY_BY_DEST: Record<string, string> = { Goa: 'goa', Rajasthan: 'rajasthan', Meghalaya: 'meghalaya', Ladakh: 'ladakh' }

/** Maps the visitor labels from the spec to option ids, in question order. */
function idsFor(labels: string[]): string[] {
  return labels.map((label, i) => {
    const option = QUIZ_QUESTIONS[i].options.find((o) => o.label === label)
    if (!option) throw new Error(`no option "${label}" in question ${i}`)
    return option.id
  })
}

describe('calculator hub quiz routing', () => {
  it('lists the spec table as 32 distinct combinations', () => {
    expect(ROWS).toHaveLength(32)
    expect(new Set(ROWS.map((row) => row.slice(0, 3).join('|'))).size).toBe(32)
  })

  it.each(ROWS)('%s / %s / %s routes to %s, runner-up %s', (place, travel, matters, result, runnerUp) => {
    const score = scoreQuiz(idsFor([place, travel, matters]))
    expect(score?.result).toBe(KEY_BY_DEST[result])
    expect(score?.runnerUp).toBe(KEY_BY_DEST[runnerUp])
  })

  it('gives each calculator exactly 8 of the 32 combinations', () => {
    const combos: string[][] = QUIZ_QUESTIONS[0].options.flatMap((place) =>
      QUIZ_QUESTIONS[1].options.flatMap((travel) =>
        QUIZ_QUESTIONS[2].options.map((matters) => [place.id, travel.id, matters.id])))
    expect(combos).toHaveLength(32)
    const wins: Record<string, number> = {}
    for (const combo of combos) {
      const key = scoreQuiz(combo)?.result ?? 'none'
      wins[key] = (wins[key] ?? 0) + 1
    }
    expect(wins).toEqual({ goa: 8, rajasthan: 8, meghalaya: 8, ladakh: 8 })
  })

  it('shows no result until every question has an answer', () => {
    expect(scoreQuiz([null, null, null])).toBeNull()
    expect(scoreQuiz(['beaches', 'bike', null])).toBeNull()
  })
})

describe('calculator hub quiz privacy', () => {
  // Judge the code, not the comments: drop block comments and // comments first.
  const code = (src: string) => src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\/\/.*$/, '').replace(/\s\/\/\s.*$/, ''))
    .join('\n')
  const sources = ['../calculators/quiz.mjs', '../calculators/quiz-core.mjs'].map((path) => code(read(path)))

  it.each([
    ['web storage', /localStorage|sessionStorage/],
    ['cookies', /document\.cookie/],
    ['the network', /fetch\(|sendBeacon|XMLHttpRequest/],
    ['the address bar or history', /pushState|replaceState|location\.(hash|search)|history\./],
    ['query strings', /URLSearchParams|['"`]\?/],
  ])('the quiz code never touches %s', (_label, pattern) => {
    for (const src of sources) expect(src).not.toMatch(pattern)
  })
})

describe('calculator hub quiz markup', () => {
  const hub = read('../public/trip-cost-calculators/index.html')

  it('links the four calculators by their plain routes', () => {
    for (const route of ['/goa-trip-cost-calculator/', '/rajasthan-trip-cost-calculator/', '/meghalaya-trip-cost-calculator/', '/ladakh-trip-cost-calculator/']) {
      expect(hub).toContain(`href="${route}"`)
    }
  })

  it('carries the spec copy word for word', () => {
    const copy = [
      'Find a trip cost calculator for the trip you want. Free, no signup.',
      "I know where I'm going",
      'What kind of place do you want?',
      'Beaches', 'Forts and desert towns', 'Green hills and waterfalls', 'High mountain roads',
      'How do you want to travel?', 'Bike', 'Other transport',
      'What matters most?', 'Slow and easy', 'Culture', 'Nature', 'Adventure',
      'Next', 'Back', 'See calculator', 'Open calculator', 'Start over',
      'Estimate your trip cost with the', 'Also look at:',
      'Goa trip cost calculator', 'Rajasthan trip cost calculator', 'Meghalaya trip cost calculator', 'Ladakh bike trip cost calculator',
    ]
    for (const line of copy) expect(hub).toContain(line)
  })

  it('ships the quiz hidden, above the calculator list, with its script', () => {
    expect(hub).toContain('<section class="quiz" data-quiz hidden>')
    expect(hub.indexOf('data-quiz')).toBeLessThan(hub.indexOf('class="hub-list"'))
    expect(hub).toContain('<script type="module" src="/calculators/quiz.js"></script>')
    expect(hub.match(/class="hub-card"/g)).toHaveLength(4)
  })

  it('keeps the Open calculator label, so the script changes only its route', () => {
    expect(hub).toContain('data-open-link>Open calculator</a>')
    expect(read('../calculators/quiz.mjs')).toContain("querySelector('[data-open-link]').setAttribute('href', top.route)")
  })

  it('has no form and no submit button, so no answer can reach the address bar', () => {
    expect(hub).not.toMatch(/<form[\s>]/)
    expect(hub).not.toContain('type="submit"')
  })

  it('publishes the same quiz files the source defines', () => {
    expect(read('../public/calculators/quiz.js')).toBe(read('../calculators/quiz.mjs'))
    expect(read('../public/calculators/quiz-core.js')).toBe(read('../calculators/quiz-core.mjs'))
    expect(QUIZ_CALCULATORS.map((c) => c.route)).toEqual(['/goa-trip-cost-calculator/', '/rajasthan-trip-cost-calculator/', '/meghalaya-trip-cost-calculator/', '/ladakh-trip-cost-calculator/'])
  })
})
