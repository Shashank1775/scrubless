import { describe, expect, it } from 'vitest'
import { sample } from './sample'

describe('sample', () => {
  const track = { t: [0, 1, 1, 5], p: { a: [0, 0, 10, 20, 10, 20, 50, 60] } }
  it('interpolates between snapshots and reports the gap to the nearest one', () => {
    expect(sample(track, 'a', 0.5)).toEqual([5, 10, 0.5])
    expect(sample(track, 'a', 3)).toEqual([30, 40, 2])
    expect(sample(track, 'a', 1)).toEqual([10, 20, 0]) // duplicate timestamps: no division by zero
  })
  it('holds the ends and returns null for an unknown player', () => {
    expect(sample(track, 'a', -2)).toEqual([0, 0, 2])
    expect(sample(track, 'a', 9)).toEqual([50, 60, 4])
    expect(sample(track, 'b', 1)).toBeNull()
  })
})
