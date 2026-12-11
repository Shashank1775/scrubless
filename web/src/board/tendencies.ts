import { EVENT_TYPES, type Dataset, type GameEvent, type Kind, type Side } from '../data/types'
import { abilityName, agentName, clock, sideRounds } from '../lib/format'
import { evidence, inScope, leagueOf, type Evidence, type Scope } from '../lib/stats'
import { antiStrat } from './antistrat'

/** Round-time windows in seconds since freeze end: the time filter and the Op setup breakdown. t has 1 decimal. */
export const WINDOWS = [
  { id: 'all', label: 'All', tMin: null, tMax: null },
  { id: 'early', label: '0–20 s', tMin: 0, tMax: 19.9 },
  { id: 'mid', label: '20–40 s', tMin: 20, tMax: 39.9 },
  { id: 'late', label: '40 s+', tMin: 40, tMax: null },
] as const
export type WindowId = (typeof WINDOWS)[number]['id']

/** A utility habit is shown from k rounds and a share p of the side's rounds. */
export const SHOWN_FROM = { k: 3, p: 0.2 }

type Match = (e: GameEvent) => boolean
type TeamScope = Scope & { team: string; side: Side }

export interface Tendency {
  id: string
  kind: Kind
  title: string
  sentence: string
  notes: [string, string][] // label, value (Op profile)
  ev: Evidence
  base: Evidence
  freshness: string
  antiStrat: string
  match: Match
}

const UTILITY: Kind[] = ['placeable', 'recon', 'smoke', 'flash']
const label = (kind: string) => EVENT_TYPES.find((t) => t.id === kind)?.label ?? kind
const score = (t: Tendency) => t.ev.lo - t.base.p
const rank = (a: Tendency, b: Tendency) => Number(b.kind === 'placeable') - Number(a.kind === 'placeable') || score(b) - score(a)

/** Ranked tendency cards for one team on one side. Every number comes from evidence(). */
export function tendencies(d: Dataset, scope: TeamScope, teams: Record<string, string>, self = false) {
  // evidence() only counts events that pass the scope and the match, so a pre-filtered pool gives the same numbers far faster.
  const mine = d.events.filter((e) => inScope(d, scope, e))
  const ours = (s: Scope, m: Match) => evidence({ ...d, events: mine }, s, m) // s must be inside scope
  const league = (s: Scope, m: Match) => evidence({ ...d, events: d.events.filter(m) }, s, m)
  // shortcut: spawn callouts are skipped (buy-phase setup, nothing to counter); revisit if spawn plays ever matter.
  const where = (e: GameEvent) => (e.area && !/spawn/i.test(e.area) ? e.area : null)
  const pop = ours(scope, () => true)
  const hz = pop.clips.map((c) => d.games[d.rounds[c.round].g].hz)
  const freshness = `${2 * hz.filter((h) => h === 5).length >= hz.length ? 5 : 1} Hz`
  const team = teams[scope.team] ?? scope.team
  const of = (ev: Evidence) => `in ${ev.k} of ${ev.n} ${sideRounds(scope.side)}`
  const anti = (kind: Kind, what: string, area: string, ev: Evidence) => antiStrat({ kind, what, where: area, p: ev.p, side: scope.side }, self)
  const nameOf = (id: string) => d.games.find((g) => g.players[id])?.players[id].name ?? id
  const topArea = (s: Scope, m: Match): { area: string; ev: Evidence } | undefined =>
    [...new Set(mine.flatMap((e) => (where(e) && m(e) && inScope(d, s, e) ? [e.area as string] : [])))]
      .map((area) => ({ area, ev: ours(s, (e) => m(e) && e.area === area) }))
      .sort((a, b) => b.ev.k - a.ev.k)[0]

  const groups = new Map<string, { kind: Kind; ability: string; area: string; agent: string }>()
  for (const e of mine) {
    const area = where(e)
    if (e.ability && area && UTILITY.includes(e.kind)) groups.set(`${e.ability}@${area}`, { kind: e.kind, ability: e.ability, area, agent: e.agent })
  }
  const utility = [...groups].flatMap(([id, { kind, ability, area, agent }]): Tendency[] => {
    const match: Match = (e) => e.kind === kind && e.ability === ability && e.area === area
    const ev = ours(scope, match)
    if (ev.k < SHOWN_FROM.k || ev.p < SHOWN_FROM.p) return []
    const what = abilityName(ability)
    const placed = kind === 'placeable'
    return [{
      id, kind, title: label(kind), notes: [], ev, freshness, match,
      sentence: `${team} ${placed ? 'place' : 'cast'} ${what} (${agentName(agent)}) ${placed ? 'at' : 'from'} ${area} ${of(ev)}`,
      base: league(leagueOf(scope), match), // same population as ev: every team's rounds on this side, not only rounds with this agent
      antiStrat: anti(kind, what, area, ev),
    }]
  })

  const extra: Tendency[] = []
  const isOp: Match = (e) => e.kind === 'op_hold'
  const op = ours(scope, isOp)
  if (op.k) {
    const [holder] = [...new Set(mine.filter(isOp).map((e) => e.player))]
      .map((p) => ({ name: nameOf(p), k: ours({ ...scope, player: p }, isOp).k }))
      .sort((a, b) => b.k - a.k)
    const setups = WINDOWS.slice(1).flatMap((w): [string, string][] => {
      const s = { ...scope, tMin: Math.max(w.tMin ?? -Infinity, scope.tMin ?? -Infinity), tMax: Math.min(w.tMax ?? Infinity, scope.tMax ?? Infinity) }
      const top = topArea(s, isOp)
      return top ? [[w.label, `${top.area}, ${top.ev.k} of ${ours(s, isOp).k}`]] : []
    })
    const firstKills = ours(scope, (e) => e.kind === 'kill' && e.op).clips.map((c) => c.t).sort((a, b) => a - b)
    extra.push({
      id: 'op', kind: 'op_hold', title: 'Operator', ev: op, freshness, match: isOp,
      sentence: `${team} hold an Operator ${of(op)}`,
      notes: [
        ['Holder', `${holder.name}, ${holder.k} of ${op.k}`],
        ...setups,
        ...(firstKills.length ? [['First Op kill', `${clock(firstKills[firstKills.length >> 1])} median, ${firstKills.length} rounds`] as [string, string]] : []),
      ],
      base: league(leagueOf(scope), isOp),
      antiStrat: anti('op_hold', holder.name, topArea(scope, isOp)?.area ?? 'their usual angle', op),
    })
  }

  const isFirst: Match = (e) => e.kind === 'first_contact'
  const first = topArea(scope, isFirst)
  if (first) {
    const match: Match = (e) => isFirst(e) && e.area === first.area
    extra.push({
      id: 'first_contact', kind: 'first_contact', title: label('first_contact'), notes: [], ev: first.ev, freshness, match,
      sentence: `${team} take first contact at ${first.area} ${of(first.ev)}`,
      base: league(leagueOf(scope), match),
      antiStrat: anti('first_contact', '', first.area, first.ev),
    })
  }

  return { pop, items: [...utility.sort(rank).slice(0, 8), ...extra].sort(rank) }
}
