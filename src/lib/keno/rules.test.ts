import { describe, expect, it } from 'vitest'
import {
  isValidPartialPicks,
  isValidPicks,
  rankPayoutBps,
  settleKeno,
} from './rules'

const DRAW = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]

function entry(userId: string, picks: number[], minute = 0) {
  return {
    userId,
    picks,
    joinedAt: new Date(Date.UTC(2026, 0, 1, 0, minute)),
  }
}

function picksWithHits(hits: number, offset = 0): number[] {
  const selected = Array.from({ length: hits }, (_, index) => index + 1)
  while (selected.length < 10) {
    selected.push(21 + offset + selected.length)
  }
  return selected
}

describe('keno picks', () => {
  it('accepts a partial unique subset while picks are being saved', () => {
    expect(isValidPartialPicks([1, 2, 3], 10)).toBe(true)
    expect(isValidPartialPicks([], 10)).toBe(true)
    expect(isValidPartialPicks([1, 1], 10)).toBe(false)
    expect(isValidPartialPicks([0], 10)).toBe(false)
    expect(isValidPartialPicks([81], 10)).toBe(false)
    expect(isValidPartialPicks([1, 2], 1)).toBe(false)
  })

  it('requires the exact spot count at scoring time', () => {
    expect(isValidPicks([1, 2, 3], 3)).toBe(true)
    expect(isValidPicks([1, 2], 3)).toBe(false)
  })
})

describe('keno settlement', () => {
  it('pays the winner of a two-player room, minus the 1% fee', () => {
    const result = settleKeno({
      potPusd: 200n,
      stakePusd: 100n,
      feeBps: 100,
      entries: [entry('alice', picksWithHits(7)), entry('bob', picksWithHits(2, 100))],
      draw: DRAW,
    })

    expect(result.feePusd).toBe(2n)
    expect(result.prizePoolPusd).toBe(198n)
    expect(result.players.find((player) => player.userId === 'alice')?.payoutPusd).toBe(198n)
    expect(result.players.find((player) => player.userId === 'bob')?.payoutPusd).toBe(0n)
  })

  it('refunds both buy-ins in full on a two-player tie, with no fee', () => {
    const result = settleKeno({
      potPusd: 200n,
      stakePusd: 100n,
      feeBps: 100,
      entries: [entry('alice', picksWithHits(4)), entry('bob', picksWithHits(4, 100))],
      draw: DRAW,
    })

    expect(result.feePusd).toBe(0n)
    expect(result.prizePoolPusd).toBe(200n)
    expect(result.players.every((player) => player.payoutPusd === 100n)).toBe(true)
    expect(result.players.every((player) => player.rank === 1)).toBe(true)
  })

  it('splits three-player prizes 60 / 25 / 15', () => {
    const result = settleKeno({
      potPusd: 300n,
      stakePusd: 100n,
      feeBps: 100,
      entries: [
        entry('a', picksWithHits(9)),
        entry('b', picksWithHits(6, 100)),
        entry('c', picksWithHits(2, 200)),
      ],
      draw: DRAW,
    })

    expect(result.feePusd).toBe(3n)
    expect(result.prizePoolPusd).toBe(297n)
    expect(result.players.map((player) => player.payoutPusd)).toEqual([179n, 74n, 44n])
    expect(result.players.map((player) => player.rank)).toEqual([1, 2, 3])
  })

  it('shares the occupied positions when the leaders tie', () => {
    const result = settleKeno({
      potPusd: 300n,
      stakePusd: 100n,
      feeBps: 100,
      entries: [
        entry('a', picksWithHits(8)),
        entry('b', picksWithHits(8, 100)),
        entry('c', picksWithHits(2, 200)),
      ],
      draw: DRAW,
    })

    // 60% + 25% of 297 floors to 253, split between the tied leaders.
    expect(result.players[0]?.rank).toBe(1)
    expect(result.players[1]?.rank).toBe(1)
    expect(result.players[0]?.payoutPusd).toBe(127n)
    expect(result.players[1]?.payoutPusd).toBe(126n)
    expect(result.players[2]?.payoutPusd).toBe(44n)
    expect(result.players.reduce((sum, player) => sum + player.payoutPusd, 0n)).toBe(
      result.prizePoolPusd,
    )
  })

  it('splits the prize pool evenly when every player ties', () => {
    const result = settleKeno({
      potPusd: 400n,
      stakePusd: 100n,
      feeBps: 100,
      entries: [
        entry('a', picksWithHits(5)),
        entry('b', picksWithHits(5, 100)),
        entry('c', picksWithHits(5, 200)),
        entry('d', picksWithHits(5, 300)),
      ],
      draw: DRAW,
    })

    expect(result.feePusd).toBe(4n)
    expect(result.prizePoolPusd).toBe(396n)
    expect(result.players.every((player) => player.rank === 1)).toBe(true)
    expect(result.players.map((player) => player.payoutPusd)).toEqual([99n, 99n, 99n, 99n])
  })

  it('never pays more than the prize pool', () => {
    const result = settleKeno({
      potPusd: 1_001n,
      stakePusd: 100n,
      feeBps: 100,
      entries: [
        entry('a', picksWithHits(10)),
        entry('b', picksWithHits(9, 100)),
        entry('c', picksWithHits(9, 200)),
        entry('d', picksWithHits(9, 300)),
      ],
      draw: DRAW,
    })

    expect(result.players.reduce((sum, player) => sum + player.payoutPusd, 0n)).toBe(
      result.prizePoolPusd,
    )
  })

  it('uses winner-takes-all weights for two players', () => {
    expect(rankPayoutBps(2)).toEqual([10_000])
    expect(rankPayoutBps(3)).toEqual([6_000, 2_500, 1_500])
    expect(rankPayoutBps(20)).toEqual([6_000, 2_500, 1_500])
  })
})
