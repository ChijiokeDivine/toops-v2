// src/lib/keno/config.ts
/**
 * Keno configuration. Safe to import from client components.
 *
 * All amounts are PUSD base units (2 decimals): 100n = 1.00 PUSD.
 *
 * A room locks the same buy-in and spot count for everyone. Once it locks,
 * 20 numbers are drawn from 80 and the highest scores split the prize pool.
 */

export const KENO_DEFAULT_STAKE_PUSD = 100n
export const KENO_MIN_STAKE_PUSD = 20n
export const KENO_MAX_STAKE_PUSD = 100_000n

export const KENO_STAKE_PRESETS = [
  { amountPusd: 100n, label: '1' },
  { amountPusd: 500n, label: '5' },
  { amountPusd: 1_000n, label: '10' },
  { amountPusd: 2_500n, label: '25' },
  { amountPusd: 5_000n, label: '50' },
] as const

export const KENO_TOTAL_NUMBERS = 80
export const KENO_DRAW_COUNT = 20

export const KENO_MIN_SPOTS = 2
export const KENO_MAX_SPOTS = 10
export const KENO_DEFAULT_SPOTS = 10

export const KENO_MIN_PLAYERS = 2
export const KENO_MAX_PLAYERS = 20

/** The platform keeps 1% of the pot; the rest is the prize pool. */
export const KENO_FEE_BPS = 100

/** What a player can pick for the lock countdown, in seconds. */
export const KENO_LOCK_OPTIONS = [30, 60, 120, 300] as const
export const KENO_DEFAULT_LOCK_SECONDS = 60
export const KENO_MIN_LOCK_SECONDS = 15
export const KENO_MAX_LOCK_SECONDS = 600

/**
 * Ranked payout split for rooms with three or more players, in basis points.
 * Two-player rooms are winner-takes-all.
 */
export const KENO_RANK_PAYOUT_BPS = [6_000, 2_500, 1_500] as const

/** A finished room stays on screen this long before the lobby returns. */
export const KENO_RESULT_HOLD_MS = 90_000

/** Client polling cadence. */
export const KENO_POLL_ACTIVE_MS = 1_000
export const KENO_POLL_IDLE_MS = 3_000
