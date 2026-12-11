import { expect, it } from 'vitest'
import type { Dataset, GameEvent, Kind } from '../data/types'
import { antiStrat } from './antistrat'
import { tendencies } from './tendencies'

// One game, 20 rounds: A defends rounds 0-9, B defends rounds 10-19.
const players = {
  a1: { name: 'Ann', team: 'A', agent: 'cypher' },
  a2: { name: 'Bo', team: 'A', agent: 'omen' },
  a3: { name: 'Jay', team: 'A', agent: 'jett' },
  b1: { name: 'Cy', team: 'B', agent: 'cypher' },
  b2: { name: 'Di', team: 'B', agent: 'omen' },
}
const ev = (round: number, kind: Kind, player: keyof typeof players, area: string, ability: string | null = null): GameEvent => {
  const p = players[player]
  const def = round < 10 ? 'A' : 'B'
  return { round, t: 5, kind, player, team: p.team, side: p.team === def ? 'def' : 'att', agent: p.agent, x: 0, y: 0, ability, weapon: null, op: kind === 'op_hold', area, aim: null }
}
const range = (a: number, b: number) => Array.from({ length: b - a }, (_, i) => a + i)
const data: Dataset = {
  map: 'lotus',
  bounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
  floor: { cell: 64, minX: 0, minY: 0, nx: 0, ny: 0, v: [] },
  callouts: [],
  games: [{ id: 'g', seriesId: 's', date: '2026-05-01', event: 'e', patch: '12.00', hz: 5, teams: ['A', 'B'], players }],
  rounds: range(0, 20).map((i) => ({ g: 0, n: i + 1, att: i < 10 ? 'B' : 'A', def: i < 10 ? 'A' : 'B', win: 'A', winType: 'x', plant: false, op: [], len: 90 })),
  events: [
    ...range(0, 5).map((r) => ev(r, 'placeable', 'a1', 'B Main', 'trapwire')), // 5/10, league 14/20
    ...range(0, 2).map((r) => ev(r, 'placeable', 'a1', 'A Link', 'trapwire')), // k = 2: dropped
    ...range(0, 9).map((r) => ev(r, 'smoke', 'a2', 'Mid', 'dark-cover')), // 9/10, league 9/20: scores higher
    ...range(0, 4).map((r) => ev(r, 'op_hold', 'a3', 'A Site')),
    ...range(10, 19).map((r) => ev(r, 'placeable', 'b1', 'B Main', 'trapwire')),
  ],
}

it('ranks placed utility first, drops thin groups and profiles the Op', () => {
  const { pop, items } = tendencies(data, { team: 'A', side: 'def' }, { A: 'Alpha', B: 'Bravo' })
  expect(pop.n).toBe(10)
  expect(items.map((t) => t.id)).toEqual(['trapwire@B Main', 'dark-cover@Mid', 'op'])
  expect(items[0].sentence).toBe('Alpha place Trapwire (Cypher) at B Main in 5 of 10 defense rounds')
  expect([items[0].ev.k, items[0].base.k, items[0].base.n]).toEqual([5, 14, 20])
  expect(items[0].antiStrat).toBe('Clear B Main before committing: their Trapwire is there in 50% of defense rounds.')
  // When they attack we defend: the scouting voice switches to the defender's read.
  expect(antiStrat({ kind: 'placeable', what: 'Shear', where: 'A Lobby', p: 0.33, side: 'att' }, false)).toBe('Their Shear goes down at A Lobby in 33% of attack rounds: read it as their hit and rotate early.')
  expect(items[2].notes[0]).toEqual(['Holder', 'Jay, 4 of 4'])
  expect(items[2].freshness).toBe('5 Hz')
})
