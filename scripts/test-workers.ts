// Leave headroom for the editor, agent processes and PGlite. Free memory is
// a startup sample, so this is a default for local runs, not a reservation.
export function localWorkerLimit(cpus: number, freeBytes: number): number {
  const freeGiB = freeBytes / 2 ** 30
  const memoryLimit = freeGiB < 2 ? 1 : freeGiB < 4 ? 2 : 3
  return Math.max(1, Math.min(Math.floor(cpus / 2), memoryLimit))
}
