import type { RoundTrack } from '../data/types'

/** A player's position at time t, linear between snapshots, plus the seconds to the nearest real snapshot. */
export function sample({ t: ts, p }: RoundTrack, player: string, t: number): [x: number, y: number, gap: number] | null {
  const xy = p[player]
  const last = ts.length - 1
  if (!xy || last < 0) return null
  if (t <= ts[0]) return [xy[0], xy[1], ts[0] - t]
  if (t >= ts[last]) return [xy[2 * last], xy[2 * last + 1], t - ts[last]]
  let lo = 0
  let hi = last
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (ts[m] <= t) lo = m
    else hi = m
  }
  const f = (t - ts[lo]) / (ts[hi] - ts[lo]) // ts[lo] <= t < ts[hi]
  return [xy[2 * lo] + f * (xy[2 * hi] - xy[2 * lo]), xy[2 * lo + 1] + f * (xy[2 * hi + 1] - xy[2 * lo + 1]), Math.min(t - ts[lo], ts[hi] - t)]
}
