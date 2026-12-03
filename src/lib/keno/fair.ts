// src/lib/keno/fair.ts
import 'server-only'

import { createHash, createHmac, randomBytes } from 'node:crypto'
import { KENO_DRAW_COUNT, KENO_TOTAL_NUMBERS } from './config'

export function generateServerSeed(): string {
  return randomBytes(32).toString('hex')
}

export function hashServerSeed(serverSeed: string): string {
  return createHash('sha256').update(serverSeed).digest('hex')
}

type Cursor = { index: number }

function uint32At(serverSeed: string, label: string, index: number): number {
  const digest = createHmac('sha256', serverSeed).update(`${label}:${index}`).digest()
  return (
    (((digest[0] ?? 0) << 24) |
      ((digest[1] ?? 0) << 16) |
      ((digest[2] ?? 0) << 8) |
      (digest[3] ?? 0)) >>>
    0
  )
}

/**
 * Uniform integer in `[0, max)` from the HMAC stream. Values in the biased
 * tail are rejected, so every number has exactly the same probability.
 */
function randomBelow(serverSeed: string, label: string, cursor: Cursor, max: number): number {
  const limit = Math.floor(0x1_0000_0000 / max) * max
  for (;;) {
    const value = uint32At(serverSeed, label, cursor.index)
    cursor.index += 1
    if (value < limit) return value % max
  }
}

/** Deterministic Fisher-Yates shuffle of 1..80 from the committed seed. */
function shuffledNumbers(serverSeed: string, label: string): number[] {
  const pool = Array.from({ length: KENO_TOTAL_NUMBERS }, (_, index) => index + 1)
  const cursor: Cursor = { index: 0 }

  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swapWith = randomBelow(serverSeed, label, cursor, index + 1)
    const value = pool[index]!
    pool[index] = pool[swapWith]!
    pool[swapWith] = value
  }

  return pool
}

/**
 * The shared 20-of-80 draw. The hash of `serverSeed` is published when the
 * room opens and the seed is revealed after settlement, so anyone can replay
 * this exact function and verify the result.
 */
export function drawNumbers(serverSeed: string, roomId: string): number[] {
  return shuffledNumbers(serverSeed, `${roomId}:draw`)
    .slice(0, KENO_DRAW_COUNT)
    .sort((a, b) => a - b)
}

/**
 * Completes a player's picks from the same committed seed under their id. The
 * player's saved choices always survive; only the missing spots are filled, so
 * an incomplete pick cannot be influenced after the lock.
 */
export function completePicks(
  serverSeed: string,
  roomId: string,
  userId: string,
  spotCount: number,
  existing: number[],
): number[] {
  const chosen = new Set(existing)
  const pool = shuffledNumbers(serverSeed, `${roomId}:auto:${userId}`)
  for (const number of pool) {
    if (chosen.size >= spotCount) break
    chosen.add(number)
  }
  return [...chosen].slice(0, spotCount).sort((a, b) => a - b)
}

/** Picks for a player who let the room lock without choosing. */
export function autoPicks(
  serverSeed: string,
  roomId: string,
  userId: string,
  spotCount: number,
): number[] {
  return completePicks(serverSeed, roomId, userId, spotCount, [])
}
