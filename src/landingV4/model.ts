import type { BenchInputs, computeBenchBill } from '../lib/planBench'
export type Cue = 'flip' | 'stamp' | 'snap' | 'rip'
export type Play = (cue: Cue) => void
export type Inputs = BenchInputs & { mode: 'car'; roundTrip: false }
export type Engine = typeof computeBenchBill
export const money = (value: number) => '₹' + Math.round(value).toLocaleString('en-IN')
export const defaults: Inputs = {
  crew: 4,
  nights: 3,
  km: 500,
  stay: 'comfort',
  kmPerL: 15,
  inrPerL: 105,
  mode: 'car',
  roundTrip: false,
}
export const stops = [
  {
    name: 'Ladakh',
    km: 620,
    nights: 6,
    places: 'Leh · Nubra Valley · Pangong Tso',
    note: 'High passes and a night by the lake',
  },
  {
    name: 'Rajasthan',
    km: 780,
    nights: 5,
    places: 'Jaipur · Jodhpur · Udaipur',
    note: 'From the pink city to the lakes',
  },
  {
    name: 'Goa',
    km: 330,
    nights: 3,
    places: 'Panaji · Agonda · Palolem',
    note: 'Slow mornings on the Konkan coast',
  },
  {
    name: 'Kerala',
    km: 500,
    nights: 3,
    places: 'Kochi · Munnar · Thekkady · Alleppey',
    note: 'Tea trails and the backwaters',
  },
  {
    name: 'Meghalaya',
    km: 440,
    nights: 4,
    places: 'Shillong · Sohra · Dawki',
    note: 'Waterfalls in the clouds',
  },
]

// A diagonal pull helps only when it moves towards the opposite edge.
// Keep a few fibres attached until release so a cancelled gesture can rewind.
export function pullProgress(dx: number, dy: number, fromRight: boolean): number {
  const inward = Math.max(0, fromRight ? -dx : dx)
  return 0.96 * Math.max(0, Math.min(1, (dy + inward * 0.55) / 78))
}

export function shouldTear(type: string, travel: number, progress: number): boolean {
  return type === 'pointerup' && (travel <= 5 || progress > 0.45)
}
