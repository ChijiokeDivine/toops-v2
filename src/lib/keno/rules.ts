// src/lib/keno/rules.ts
/**
 * Pure Keno rules. Client-safe: the UI previews pots and payouts with these,
 * and the server uses the same functions to score and settle a room.
 */
import {
  KENO_MAX_SPOTS,
  KENO_MIN_SPOTS,
  KENO_RANK_PAYOUT_BPS,
  KENO_TOTAL_NUMBERS,
} from './config'

export type KenoEntry = {
  userId: string
  picks: number[]
  joinedAt: Date
}

export type KenoPlayerResult = {
  userId: string
  /** Number of the player's picks that were drawn. */
  score: number
  /** Competition rank, 1-based. Tied players share the same rank. */
  rank: number
  payoutPusd: bigint
}

export type KenoSettlement = {
  /** Platform fee; 0 on a two-player tie refund. */
  feePusd: bigint
  prizePoolPusd: bigint
  players: KenoPlayerResult[]
}

export function isValidSpotCount(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= KENO_MIN_SPOTS &&
    value <= KENO_MAX_SPOTS
  )
}

/** Up to `spotCount` unique whole numbers from 1 to 80. */
export function isValidPartialPicks(picks: unknown, spotCount: number): picks is number[] {
  if (!Array.isArray(picks) || picks.length > spotCount) return false
  const seen = new Set<number>()
  for (const pick of picks) {
    if (
      typeof pick !== 'number' ||
      !Number.isInteger(pick) ||
      pick < 1 ||
      pick > KENO_TOTAL_NUMBERS ||
      seen.has(pick)
    ) {
      return false
    }
    seen.add(pick)
  }
  return true
}

/** Exactly `spotCount` unique whole numbers from 1 to 80. */
export function isValidPicks(picks: unknown, spotCount: number): picks is number[] {
  return isValidPartialPicks(picks, spotCount) && picks.length === spotCount
}

export function countHits(picks: number[], draw: number[]): number {
  const drawn = new Set(draw)
  let hits = 0
  for (const pick of picks) if (drawn.has(pick)) hits += 1
  return hits
}

/** Splits `amount` evenly, giving leftover base units to the first entries. */
function splitEqually(amount: bigint, count: number): bigint[] {
  if (count <= 0) return []
  const base = amount / BigInt(count)
  const remainder = Number(amount % BigInt(count))
  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1n : 0n))
}

function byAge(a: KenoEntry, b: KenoEntry): number {
  return a.joinedAt.getTime() - b.joinedAt.getTime() || a.userId.localeCompare(b.userId)
}

/** The ranked split as percentages/weights for the current player count. */
export function rankPayoutBps(playerCount: number): readonly number[] {
  if (playerCount <= 2) return [10_000]
  return KENO_RANK_PAYOUT_BPS
}

/**
 * Scores every player against the shared draw and distributes the prize pool.
 *
 * - Two players: the higher score takes the whole prize pool. A tie refunds
 *   both buy-ins in full (no fee is taken).
 * - Three or more: top three positions pay 60 / 25 / 15. A tied group splits
 *   the combined prizes for the positions it occupies evenly.
 */
export function settleKeno(params: {
  potPusd: bigint
  stakePusd: bigint
  feeBps: number
  entries: KenoEntry[]
  draw: number[]
}): KenoSettlement {
  const { potPusd, stakePusd, feeBps, entries, draw } = params

  const scored = entries
    .map((entry) => ({ entry, score: countHits(entry.picks, draw) }))
    .sort((a, b) => b.score - a.score || byAge(a.entry, b.entry))

  if (scored.length === 0) {
    return { feePusd: 0n, prizePoolPusd: 0n, players: [] }
  }

  const everyoneTied = scored.every((row) => row.score === scored[0]?.score)

  if (scored.length === 2 && everyoneTied) {
    const players = scored.map((row) => ({
      userId: row.entry.userId,
      score: row.score,
      rank: 1,
      payoutPusd: stakePusd,
    }))
    return { feePusd: 0n, prizePoolPusd: potPusd, players }
  }

  const feePusd = (potPusd * BigInt(feeBps)) / 10_000n
  const prizePoolPusd = potPusd - feePusd

  if (scored.length === 2) {
    const [first, second] = scored
    const players: KenoPlayerResult[] = [
      {
        userId: first!.entry.userId,
        score: first!.score,
        rank: 1,
        payoutPusd: prizePoolPusd,
      },
      {
        userId: second!.entry.userId,
        score: second!.score,
        rank: 2,
        payoutPusd: 0n,
      },
    ]
    return { feePusd, prizePoolPusd, players }
  }

  const payouts = new Map<string, KenoPlayerResult>()
  const weights = rankPayoutBps(scored.length)
  const positionPrizes = weights.map((bps) => (prizePoolPusd * BigInt(bps)) / 10_000n)
  const assigned = positionPrizes.reduce((sum, prize) => sum + prize, 0n)
  if (prizePoolPusd > assigned) {
    positionPrizes[0] = (positionPrizes[0] ?? 0n) + (prizePoolPusd - assigned)
  }

  let index = 0
  while (index < scored.length) {
    const score = scored[index]!.score
    const group: typeof scored = []
    while (index < scored.length && scored[index]!.score === score) {
      group.push(scored[index]!)
      index += 1
    }

    const start = index - group.length
    const end = Math.min(index, positionPrizes.length)
    const groupPrize = positionPrizes
      .slice(start, end)
      .reduce((sum, prize) => sum + prize, 0n)
    const shares = splitEqually(groupPrize, group.length)

    group.forEach((row, position) => {
      payouts.set(row.entry.userId, {
        userId: row.entry.userId,
        score: row.score,
        rank: start + 1,
        payoutPusd: shares[position] ?? 0n,
      })
    })
  }

  return {
    feePusd,
    prizePoolPusd,
    players: scored.map((row) => payouts.get(row.entry.userId)!),
  }
}
