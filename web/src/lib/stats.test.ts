import { describe, expect, it } from 'vitest'
import type { Dataset, GameEvent } from '../data/types'
import { pointInPolygon, type Pt } from './geo'
import { evidence, leagueOf, wilson } from './stats'

describe('wilson', () => {
  it('matches the 90% interval for 31 of 44', () => {
    const [lo, hi] = wilson(31, 44)
    expect(lo).toBeCloseTo(0.582, 2)
    expect(hi).toBeCloseTo(0.803, 2)
  })
  it('stays inside [0, 1] and is uninformative for n = 0', () => {
    expect(wilson(0, 5)[0]).toBe(0)
    expect(wilson(5, 5)[1]).toBe(1)
    expect(wilson(0, 0)).toEqual([0, 1])
  })
})

describe('pointInPolygon', () => {
  const ell: Pt[] = [[0, 0], [10, 0], [10, 4], [4, 4], [4, 10], [0, 10]] // concave L
  it('handles a concave polygon', () => {
    expect(pointInPolygon(2, 8, ell)).toBe(true)
    expect(pointInPolygon(8, 8, ell)).toBe(false)
    expect(pointInPolygon(8, 2, ell)).toBe(true)
  })
})

describe('evidence', () => {
  const ev = (round: number, team: string, side: 'att' | 'def', t: number): GameEvent => ({
    round, t, kind: 'placeable', player: team + 'p', team, side, agent: 'cypher',
    x: 0, y: 0, ability: 'trapwire', weapon: null, op: false, area: 'B Main', aim: null,
  })
  const d = {
    games: [{ id: 'g', seriesId: 's', date: '2026-08-17', event: 'e', patch: '12.07', hz: 5, teams: ['A', 'B'],
      players: { Ap: { name: 'a', team: 'A', agent: 'cypher' }, Bp: { name: 'b', team: 'B', agent: 'cypher' } } }],
    rounds: [
      { g: 0, n: 1, att: 'B', def: 'A', win: 'A', winType: '', plant: false, op: [], len: 90 },
      { g: 0, n: 2, att: 'B', def: 'A', win: 'B', winType: '', plant: true, op: [], len: 90 },
      { g: 0, n: 13, att: 'A', def: 'B', win: 'A', winType: '', plant: true, op: [], len: 90 },
    ],
    events: [ev(0, 'A', 'def', 5), ev(0, 'A', 'def', -10), ev(2, 'A', 'att', 3), ev(2, 'B', 'def', 4)],
  } as unknown as Dataset
  const trip = (e: GameEvent) => e.ability === 'trapwire'

  it('counts team-rounds on a side once, clipped at the earliest event', () => {
    const e = evidence(d, { team: 'A', side: 'def' }, trip)
    expect([e.k, e.n]).toEqual([1, 2])
    expect(e.clips).toEqual([{ round: 0, t: -10 }])
  })
  it('league baseline counts every defending team-round', () => {
    const e = evidence(d, leagueOf({ team: 'A', side: 'def' }), trip)
    expect([e.k, e.n]).toEqual([2, 3])
  })
})
