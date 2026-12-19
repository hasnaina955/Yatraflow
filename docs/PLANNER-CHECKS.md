# Planner checks

Use `npm run test:changed` during work and `npm run verify` before a push.
The tests use local trips and simulated responses. They do not measure live provider charges.

| Case | Expected result | Regression file in `tests/` |
| --- | --- | --- |
| An account changes during a preference update | The new account gets only its own events. Guest and unowned records stay separate. | `trip-dna-sync.test.ts` |
| The first two route pins match | The provider sees one point. The original stop list keeps a zero leg. | `routing-duplicate-pins.test.ts` |
| A 23:30 train and a 00:30 arrival | The edit preview and Timeline show a missed train. | `engine-journey-regressions.test.ts`, `fixed-times.test.ts` |
| An empty travel day or an early return home | Carry the end position forward. Include the final return once. | `engine-journey-regressions.test.ts` |
| A typed final destination | Keep earlier pins in their original outbound and return groups. | `tripStarter.test.ts` |
| A hidden or repeated nearby search | Skip hidden searches. Reuse matches in the same workspace. | `nearby-ideas.test.ts`, `timeline-review.test.ts` |
| A selected day needs a meal, break, fuel or hotel | Keep these options in the needs list. Keep museums in the sights list. | `map-v2-discovery-cache.test.ts` |
| A venue restricts access or has split hours | Skip private places. Check the full visit again after a date change. | `venue-hours-audit.test.ts` |

## Limits

A commitment has a day and a clock. It has no separate date for an overnight departure.
The planner treats a clock more than 12 hours before the day start as the next morning.
The deadline stays fixed when an edit delays arrival.

The planner keeps the hours that come with a suggestion. A missing or unsupported schedule leaves access uncertain.
A traveller can change or clear the saved clocks. The planner then uses the traveller's values.

The account change protects future updates. It cannot identify past events that already share one account record.
