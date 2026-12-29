// ============ Ridges: the outline of a far range ============
// Scenery only. A ridge carries no height of its own, so nothing may read it.

const fold = (value: number) => 1 - Math.abs(((value % 2) + 2) % 2 - 1)

/** Four folded waves, about 0 to 1. Sharp for high mountains, round for low hills. */
export function ridge(at: number, seed: number, sharp: boolean): number {
  let sum = 0
  let size = 0.56
  let step = 3.1
  for (let octave = 0; octave < 4; octave++) {
    const wave = fold(at * step + seed * (octave + 1) + 0.35 * Math.sin(at * 5.3 + seed))
    sum += size * (sharp ? wave : wave * wave * (3 - 2 * wave))
    size *= sharp ? 0.46 : 0.3
    step *= 2.07
  }
  return sum
}

/** Rounds a summit off near the top edge, so no peak is cut flat. */
export function settle(value: number): number {
  return value <= 0.75 ? value : 0.75 + 0.22 * Math.tanh((value - 0.75) / 0.22)
}
