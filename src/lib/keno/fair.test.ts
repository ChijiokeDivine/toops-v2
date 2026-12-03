import { describe, expect, it } from 'vitest'
import { KENO_DRAW_COUNT, KENO_TOTAL_NUMBERS } from './config'
import {
  autoPicks,
  completePicks,
  drawNumbers,
  generateServerSeed,
  hashServerSeed,
} from './fair'

const SEED = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff'

describe('keno provably fair draw', () => {
  it('draws 20 unique numbers from 1 to 80, ascending', () => {
    const draw = drawNumbers(SEED, 'room-1')
    expect(draw).toHaveLength(KENO_DRAW_COUNT)
    expect(new Set(draw).size).toBe(KENO_DRAW_COUNT)
    expect(draw.every((number) => number >= 1 && number <= KENO_TOTAL_NUMBERS)).toBe(true)
    expect(draw).toEqual([...draw].sort((a, b) => a - b))
  })

  it('is deterministic for the same seed and room', () => {
    expect(drawNumbers(SEED, 'room-1')).toEqual(drawNumbers(SEED, 'room-1'))
  })

  it('changes with the room id and the seed', () => {
    expect(drawNumbers(SEED, 'room-1')).not.toEqual(drawNumbers(SEED, 'room-2'))
    expect(drawNumbers(SEED, 'room-1')).not.toEqual(drawNumbers(`${SEED}ff`, 'room-1'))
  })

  it('hashes the server seed deterministically', () => {
    expect(hashServerSeed(SEED)).toBe(hashServerSeed(SEED))
    expect(hashServerSeed(SEED)).toHaveLength(64)
    expect(generateServerSeed()).toHaveLength(64)
    expect(generateServerSeed()).not.toBe(generateServerSeed())
  })
})

describe('keno auto picks', () => {
  it('has the requested spot count and no duplicates', () => {
    const picks = autoPicks(SEED, 'room-1', 'user-1', 10)
    expect(picks).toHaveLength(10)
    expect(new Set(picks).size).toBe(10)
    expect(picks).toEqual([...picks].sort((a, b) => a - b))
  })

  it('keeps the player saved choices and fills only the gaps', () => {
    const existing = [3, 7, 80]
    const picks = completePicks(SEED, 'room-1', 'user-1', 10, existing)
    expect(picks).toHaveLength(10)
    expect(new Set(picks).size).toBe(10)
    expect(existing.every((number) => picks.includes(number))).toBe(true)
    expect(picks).toEqual(completePicks(SEED, 'room-1', 'user-1', 10, existing))
  })
})
