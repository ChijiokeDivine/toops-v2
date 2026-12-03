// src/lib/keno/types.ts
/**
 * Shared Keno DTOs. PUSD amounts are decimal strings so payloads stay
 * JSON-safe. Other players' picks stay hidden until the room settles.
 */

export type KenoRoomStatus = 'WAITING' | 'SETTLED' | 'CANCELLED'

export type KenoPlayerView = {
  userId: string
  displayName: string
  avatarUrl: string | null
  isSelf: boolean
  /** True once the player has a full set of picks saved. */
  hasPicked: boolean
  /** Null for other players until the room settles; own picks always show. */
  picks: number[] | null
  /** Null while the room is open. */
  score: number | null
  rank: number | null
  payoutPusd: string
  /** True when the server filled the picks at lock time. */
  autoPicked: boolean
}

export type KenoViewer = {
  isPlayer: boolean
  hasPicked: boolean
  canPick: boolean
  canLeave: boolean
  canStart: boolean
  picks: number[]
  score: number | null
  rank: number | null
  payoutPusd: string
}

export type KenoRoomView = {
  id: string
  status: KenoRoomStatus
  stakePusd: string
  spotCount: number
  maxPlayers: number
  feeBps: number
  potPusd: string
  feePusd: string
  prizePoolPusd: string
  /** Empty while open; the 20 drawn numbers ascending after settlement. */
  draw: number[]
  serverSeedHash: string
  /** Null until the room settles. */
  serverSeed: string | null
  locksAt: string
  endedAt: string | null
  serverNow: string
  countdownMsRemaining: number | null
  players: KenoPlayerView[]
  viewer: KenoViewer
}

export type KenoOpenRoom = {
  id: string
  stakePusd: string
  spotCount: number
  maxPlayers: number
  playerCount: number
  potPusd: string
  locksAt: string
  countdownMsRemaining: number
  hostName: string
  playerNames: string[]
}

export type KenoRecentResult = {
  id: string
  stakePusd: string
  spotCount: number
  playerCount: number
  potPusd: string
  winnerName: string
  winnerScore: number
  endedAt: string
}

export type KenoStateResponse = {
  serverNow: string
  signedIn: boolean
  user: {
    id: string
    displayName: string
    avatarUrl: string | null
    balancePusd: string
  } | null
  room: KenoRoomView | null
  openRooms: KenoOpenRoom[]
  recent: KenoRecentResult[]
}

export type KenoVerifyResponse = {
  roomId: string
  serverSeed: string
  serverSeedHash: string
  valid: boolean
  draw: number[]
  players: Array<{
    userId: string
    displayName: string
    picks: number[]
    score: number
    rank: number | null
    payoutPusd: string
    autoPicked: boolean
  }>
}
