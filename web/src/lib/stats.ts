import type { Clip, Dataset, GameEvent, Side } from '../data/types'

/** Wilson score interval for k of n; 90% by default. */
export function wilson(k: number, n: number, z = 1.645): [number, number] {
  if (n === 0) return [0, 1]
  const p = k / n
  const z2 = z * z
  const den = 1 + z2 / n
  const mid = (p + z2 / (2 * n)) / den
  const half = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den
  return [Math.max(0, mid - half), Math.min(1, mid + half)]
}

export type Grade = 'solid' | 'fair' | 'thin'

/** The one rule for how far a number can be trusted: the first grade whose minimum rounds and maximum 90% CI width (points) hold, else thin. */
export const GRADE_RULES = [
  { grade: 'solid', n: 20, width: 30 },
  { grade: 'fair', n: 8, width: 45 },
] as const

export function grade(n: number, lo: number, hi: number): Grade {
  return GRADE_RULES.find((r) => n >= r.n && hi - lo <= r.width / 100)?.grade ?? 'thin'
}

export interface Scope {
  team: string | null // null = league
  side: Side | null
  player?: string | null
  agent?: string | null
  patch?: string | null
  tMin?: number | null // event window, seconds since freeze end
  tMax?: number | null
}

export interface Evidence {
  k: number
  n: number
  p: number
  lo: number
  hi: number
  grade: Grade
  games: number // maps in the population
  from: string // population date range, YYYY-MM-DD
  to: string
  clips: Clip[] // one per hit round: its earliest matching event
}

/**
 * k of n team-rounds. Population: every (round, team on a side) the scope allows.
 * Hit: that team has at least one event passing `match` (and the scope's player/agent/time) in that round.
 */
export function evidence(d: Dataset, scope: Scope, match: (e: GameEvent) => boolean): Evidence {
  const pop = new Set<number>() // key = round * 2 + side
  const games = new Set<number>()
  let from = '9999'
  let to = ''
  d.rounds.forEach((r, i) => {
    const g = d.games[r.g]
    if (scope.patch && g.patch !== scope.patch) return
    for (const side of ['att', 'def'] as const) {
      const team = side === 'att' ? r.att : r.def
      if ((scope.team && team !== scope.team) || (scope.side && side !== scope.side)) continue
      if (scope.player && g.players[scope.player]?.team !== team) continue
      if (scope.agent && !Object.values(g.players).some((p) => p.team === team && p.agent === scope.agent)) continue
      pop.add(i * 2 + (side === 'att' ? 0 : 1))
      games.add(r.g)
      if (g.date < from) from = g.date
      if (g.date > to) to = g.date
    }
  })
  const first = new Map<number, Clip>()
  for (const e of d.events) {
    const key = e.round * 2 + (e.side === 'att' ? 0 : 1)
    if (!pop.has(key) || !inScope(d, scope, e) || !match(e)) continue
    const c = first.get(key)
    if (!c || e.t < c.t) first.set(key, { round: e.round, t: e.t })
  }
  const k = first.size
  const n = pop.size
  const [lo, hi] = wilson(k, n)
  return {
    k, n, p: n ? k / n : 0, lo, hi, grade: grade(n, lo, hi), games: games.size, from, to,
    clips: [...first.values()].sort((a, b) => a.round - b.round),
  }
}

/** Event-level scope test (who, side, patch, time window). evidence() and every scoped map layer use this. */
export function inScope(d: Dataset, s: Scope, e: GameEvent): boolean {
  return (!s.team || e.team === s.team) && (!s.side || e.side === s.side)
    && (!s.player || e.player === s.player) && (!s.agent || e.agent === s.agent)
    && (s.tMin == null || e.t >= s.tMin) && (s.tMax == null || e.t <= s.tMax)
    && (!s.patch || d.games[d.rounds[e.round].g].patch === s.patch)
}

/** The same question asked of every team (in judge mode: of every shipped match). */
export const leagueOf = (s: Scope): Scope => ({ ...s, team: null, player: null })
