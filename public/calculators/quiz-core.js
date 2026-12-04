// Calculator hub quiz (A-085): the routing rules as data plus one pure function.
// The page script (quiz.mjs) and tests/calculator-quiz.test.ts import this file, and
// scripts/build-calculators.mjs renders the hub's quiz copy from it, so the words,
// the routes and the scores have one source. No DOM, no storage, no network.

/** The four calculators. The order is the tie-break order from the spec:
 *  Goa, Rajasthan, Meghalaya, Ladakh. The Ladakh name keeps "bike" everywhere. */
export const QUIZ_CALCULATORS = [
  { key: 'goa', name: 'Goa trip cost calculator', route: '/goa-trip-cost-calculator/' },
  { key: 'rajasthan', name: 'Rajasthan trip cost calculator', route: '/rajasthan-trip-cost-calculator/' },
  { key: 'meghalaya', name: 'Meghalaya trip cost calculator', route: '/meghalaya-trip-cost-calculator/' },
  { key: 'ladakh', name: 'Ladakh bike trip cost calculator', route: '/ladakh-trip-cost-calculator/' },
]

/** The three questions, asked one after the other. `points` is the spec's score table: what each
 *  option adds to each calculator. One answer per question: 4 x 2 x 4 = 32 combinations. */
export const QUIZ_QUESTIONS = [
  {
    id: 'place',
    legend: 'What kind of place do you want?',
    options: [
      { id: 'beaches', label: 'Beaches', points: { goa: 2 } },
      { id: 'forts', label: 'Forts and desert towns', points: { rajasthan: 2 } },
      { id: 'hills', label: 'Green hills and waterfalls', points: { meghalaya: 2 } },
      { id: 'roads', label: 'High mountain roads', points: { ladakh: 3 } },
    ],
  },
  {
    id: 'travel',
    legend: 'How do you want to travel?',
    options: [
      { id: 'bike', label: 'Bike', points: { ladakh: 1 } },
      { id: 'other', label: 'Other transport', points: { goa: 1, rajasthan: 1, meghalaya: 1 } },
    ],
  },
  {
    id: 'matters',
    legend: 'What matters most?',
    options: [
      { id: 'easy', label: 'Slow and easy', points: { goa: 1 } },
      { id: 'culture', label: 'Culture', points: { rajasthan: 1 } },
      { id: 'nature', label: 'Nature', points: { meghalaya: 1 } },
      { id: 'adventure', label: 'Adventure', points: { ladakh: 1 } },
    ],
  },
]

/** Scores one option id per question, in question order. Returns null until every
 *  question has an answer. The highest total wins. Ties go to the earlier calculator
 *  in QUIZ_CALCULATORS, and the runner-up is the next one in that same order. */
export function scoreQuiz(answers) {
  const picks = QUIZ_QUESTIONS.map((question, i) => question.options.find((option) => option.id === answers[i]))
  if (picks.some((pick) => pick === undefined)) return null
  const totals = Object.fromEntries(QUIZ_CALCULATORS.map((calc) => [calc.key, 0]))
  for (const pick of picks) {
    for (const [key, points] of Object.entries(pick.points)) totals[key] += points
  }
  const order = QUIZ_CALCULATORS.map((calc) => calc.key)
  const ranked = [...order].sort((a, b) => totals[b] - totals[a] || order.indexOf(a) - order.indexOf(b))
  return { totals, result: ranked[0], runnerUp: ranked[1] }
}
