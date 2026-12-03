import 'server-only'

import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { formatPusdUnits } from '@/lib/pusd'
import {
  KENO_DEFAULT_LOCK_SECONDS,
  KENO_FEE_BPS,
  KENO_MAX_LOCK_SECONDS,
  KENO_MAX_PLAYERS,
  KENO_MAX_STAKE_PUSD,
  KENO_MIN_LOCK_SECONDS,
  KENO_MIN_PLAYERS,
  KENO_MIN_STAKE_PUSD,
  KENO_RESULT_HOLD_MS,
} from './config'
import { completePicks, drawNumbers, generateServerSeed, hashServerSeed } from './fair'
import { isValidPartialPicks, isValidSpotCount, settleKeno } from './rules'
import type {
  KenoOpenRoom,
  KenoPlayerView,
  KenoRecentResult,
  KenoRoomView,
  KenoStateResponse,
  KenoVerifyResponse,
} from './types'

type Tx = Prisma.TransactionClient

export class KenoError extends Error {
  readonly status: number
  readonly code: string

  constructor(message: string, status = 400, code = 'KENO_ERROR') {
    super(message)
    this.name = 'KenoError'
    this.status = status
    this.code = code
  }
}

const PLAYER_INCLUDE = {
  user: { select: { id: true, displayName: true, avatarUrl: true } },
} satisfies Prisma.KenoPlayerInclude

const ROOM_INCLUDE = {
  players: {
    include: PLAYER_INCLUDE,
    orderBy: { createdAt: 'asc' as const },
  },
} satisfies Prisma.KenoRoomInclude

type RoomWithPlayers = Prisma.KenoRoomGetPayload<{ include: typeof ROOM_INCLUDE }>
type PlayerWithUser = RoomWithPlayers['players'][number]

const TX_OPTIONS = { maxWait: 15_000, timeout: 60_000 } as const

function runTx<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  return prisma.$transaction(fn, TX_OPTIONS)
}

async function acquireLock(tx: Tx, key: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${key}))`
}

function userLockKey(userId: string): string {
  return `keno:user:${userId}`
}

function roomLockKey(roomId: string): string {
  return `keno:room:${roomId}`
}

async function recordLedger(
  tx: Tx,
  params: {
    userId: string
    kind: 'BET' | 'WIN' | 'ADJUSTMENT'
    amountPusd: bigint
    reference: string
    metadata?: Prisma.InputJsonValue
  },
): Promise<void> {
  const account = await tx.user.findUniqueOrThrow({
    where: { id: params.userId },
    select: { balancePusd: true },
  })

  await tx.ledgerEntry.create({
    data: {
      userId: params.userId,
      kind: params.kind,
      amountPusd: params.amountPusd,
      balanceAfterPusd: account.balancePusd,
      reference: params.reference,
      metadata: params.metadata,
    },
  })
}

function playerName(player: PlayerWithUser): string {
  return player.user.displayName?.trim() || 'Player'
}

function isRoomOpen(room: { status: string; locksAt: Date }, now: Date): boolean {
  return room.status === 'WAITING' && room.locksAt.getTime() > now.getTime()
}

async function activeRoomIdInTx(
  tx: Tx,
  userId: string,
  now: Date,
): Promise<string | null> {
  const player = await tx.kenoPlayer.findFirst({
    where: {
      userId,
      room: { status: 'WAITING', locksAt: { gt: now } },
    },
    select: { roomId: true },
    orderBy: { createdAt: 'desc' },
  })
  return player?.roomId ?? null
}

function buildPlayerView(
  player: PlayerWithUser,
  room: RoomWithPlayers,
  userId: string | null,
): KenoPlayerView {
  const revealed = room.status !== 'WAITING'
  const isSelf = player.userId === userId
  const hasPicked = player.picks.length === room.spotCount

  return {
    userId: player.userId,
    displayName: playerName(player),
    avatarUrl: player.user.avatarUrl,
    isSelf,
    hasPicked,
    picks: revealed || isSelf ? player.picks : null,
    score: revealed ? player.score : null,
    rank: revealed ? player.rank : null,
    payoutPusd: revealed ? formatPusdUnits(player.payoutPusd) : '0.00',
    autoPicked: revealed ? player.autoPicked : false,
  }
}

function buildRoomView(
  room: RoomWithPlayers,
  userId: string | null,
  now: Date,
): KenoRoomView {
  const revealed = room.status !== 'WAITING'
  const isPlayer = userId != null && room.players.some((player) => player.userId === userId)
  const self = room.players.find((player) => player.userId === userId)
  const everyonePicked =
    room.players.length >= KENO_MIN_PLAYERS &&
    room.players.every((player) => player.picks.length === room.spotCount)
  const open = room.status === 'WAITING'

  const projectedFee = open
    ? (room.potPusd * BigInt(room.feeBps)) / 10_000n
    : room.feePusd
  const projectedPrize = open ? room.potPusd - projectedFee : room.prizePoolPusd

  return {
    id: room.id,
    status: room.status,
    stakePusd: formatPusdUnits(room.stakePusd),
    spotCount: room.spotCount,
    maxPlayers: room.maxPlayers,
    feeBps: room.feeBps,
    potPusd: formatPusdUnits(room.potPusd),
    feePusd: formatPusdUnits(projectedFee),
    prizePoolPusd: formatPusdUnits(projectedPrize),
    draw: revealed ? room.draw : [],
    serverSeedHash: room.serverSeedHash,
    serverSeed: revealed ? room.serverSeed : null,
    locksAt: room.locksAt.toISOString(),
    endedAt: room.endedAt?.toISOString() ?? null,
    serverNow: now.toISOString(),
    countdownMsRemaining: open ? Math.max(0, room.locksAt.getTime() - now.getTime()) : null,
    players: room.players.map((player) => buildPlayerView(player, room, userId)),
    viewer: {
      isPlayer,
      hasPicked: self != null && self.picks.length === room.spotCount,
      canPick: isPlayer && isRoomOpen(room, now),
      canLeave: isPlayer && isRoomOpen(room, now),
      canStart: isPlayer && isRoomOpen(room, now) && everyonePicked,
      picks: self?.picks ?? [],
      score: revealed ? (self?.score ?? null) : null,
      rank: revealed ? (self?.rank ?? null) : null,
      payoutPusd: revealed ? formatPusdUnits(self?.payoutPusd ?? 0n) : '0.00',
    },
  }
}

function buildOpenRoom(room: RoomWithPlayers, now: Date): KenoOpenRoom {
  const names = room.players.map((player) => playerName(player))
  return {
    id: room.id,
    stakePusd: formatPusdUnits(room.stakePusd),
    spotCount: room.spotCount,
    maxPlayers: room.maxPlayers,
    playerCount: room.players.length,
    potPusd: formatPusdUnits(room.potPusd),
    locksAt: room.locksAt.toISOString(),
    countdownMsRemaining: Math.max(0, room.locksAt.getTime() - now.getTime()),
    hostName: names[0] ?? 'Player',
    playerNames: names,
  }
}

function buildRecentResult(room: RoomWithPlayers): KenoRecentResult {
  const winner = room.players.find((player) => player.rank === 1) ?? room.players[0]
  return {
    id: room.id,
    stakePusd: formatPusdUnits(room.stakePusd),
    spotCount: room.spotCount,
    playerCount: room.players.length,
    potPusd: formatPusdUnits(room.potPusd),
    winnerName: winner ? playerName(winner) : 'Player',
    winnerScore: winner?.score ?? 0,
    endedAt: (room.endedAt ?? room.updatedAt).toISOString(),
  }
}

/** Opens a room with the caller's buy-in locked as the first player. */
export async function createRoom(params: {
  userId: string
  stakePusd: bigint
  spotCount: number
  maxPlayers: number
  lockSeconds?: number
}): Promise<string> {
  const { userId, stakePusd, spotCount, maxPlayers } = params
  const lockSeconds = params.lockSeconds ?? KENO_DEFAULT_LOCK_SECONDS

  if (stakePusd < KENO_MIN_STAKE_PUSD) {
    throw new KenoError(
      `Minimum buy-in is $${formatPusdUnits(KENO_MIN_STAKE_PUSD)}.`,
      400,
      'STAKE_TOO_LOW',
    )
  }
  if (stakePusd > KENO_MAX_STAKE_PUSD) {
    throw new KenoError(
      `Maximum buy-in is $${formatPusdUnits(KENO_MAX_STAKE_PUSD)}.`,
      400,
      'STAKE_TOO_HIGH',
    )
  }
  if (!isValidSpotCount(spotCount)) {
    throw new KenoError('Choose between 2 and 10 spots.', 400, 'INVALID_SPOTS')
  }
  if (
    !Number.isInteger(maxPlayers) ||
    maxPlayers < KENO_MIN_PLAYERS ||
    maxPlayers > KENO_MAX_PLAYERS
  ) {
    throw new KenoError(
      `Rooms hold between ${KENO_MIN_PLAYERS} and ${KENO_MAX_PLAYERS} players.`,
      400,
      'INVALID_MAX_PLAYERS',
    )
  }
  if (
    !Number.isInteger(lockSeconds) ||
    lockSeconds < KENO_MIN_LOCK_SECONDS ||
    lockSeconds > KENO_MAX_LOCK_SECONDS
  ) {
    throw new KenoError('Choose a valid lock countdown.', 400, 'INVALID_LOCK')
  }

  await advanceDueKenoRooms()

  return runTx(async (tx) => {
    await acquireLock(tx, userLockKey(userId))
    const now = new Date()
    const active = await activeRoomIdInTx(tx, userId, now)
    if (active) {
      throw new KenoError('You are already in a room. Leave it first.', 409, 'ALREADY_IN_ROOM')
    }

    const debited = await tx.user.updateMany({
      where: { id: userId, balancePusd: { gte: stakePusd } },
      data: { balancePusd: { decrement: stakePusd } },
    })
    if (debited.count !== 1) {
      throw new KenoError('Insufficient PUSD balance.', 409, 'INSUFFICIENT_BALANCE')
    }

    const serverSeed = generateServerSeed()
    const room = await tx.kenoRoom.create({
      data: {
        stakePusd,
        spotCount,
        maxPlayers,
        feeBps: KENO_FEE_BPS,
        potPusd: stakePusd,
        serverSeed,
        serverSeedHash: hashServerSeed(serverSeed),
        locksAt: new Date(now.getTime() + lockSeconds * 1_000),
      },
    })

    const player = await tx.kenoPlayer.create({
      data: { roomId: room.id, userId },
    })

    await recordLedger(tx, {
      userId,
      kind: 'BET',
      amountPusd: -stakePusd,
      reference: `keno:bet:${player.id}`,
      metadata: {
        roomId: room.id,
        stakePusd: stakePusd.toString(),
        spotCount,
      },
    })

    return room.id
  })
}

/** Joins an open room. The room locks immediately when it fills up. */
export async function joinRoom(userId: string, roomId: string): Promise<string> {
  await advanceDueKenoRooms()

  const result = await runTx(async (tx) => {
    await acquireLock(tx, userLockKey(userId))
    await acquireLock(tx, roomLockKey(roomId))

    const now = new Date()
    const room = await tx.kenoRoom.findUnique({
      where: { id: roomId },
      include: { _count: { select: { players: true } } },
    })
    if (!room) throw new KenoError('That room no longer exists.', 404, 'ROOM_NOT_FOUND')

    const existing = await tx.kenoPlayer.findUnique({
      where: { roomId_userId: { roomId, userId } },
      select: { id: true },
    })
    if (existing) return { roomId, shouldLock: false }

    if (!isRoomOpen(room, now)) {
      throw new KenoError('That room has already locked.', 409, 'ROOM_LOCKED')
    }
    if (room._count.players >= room.maxPlayers) {
      throw new KenoError('That room is full.', 409, 'ROOM_FULL')
    }

    const active = await activeRoomIdInTx(tx, userId, now)
    if (active) {
      throw new KenoError('You are already in a room. Leave it first.', 409, 'ALREADY_IN_ROOM')
    }

    const debited = await tx.user.updateMany({
      where: { id: userId, balancePusd: { gte: room.stakePusd } },
      data: { balancePusd: { decrement: room.stakePusd } },
    })
    if (debited.count !== 1) {
      throw new KenoError('Insufficient PUSD balance.', 409, 'INSUFFICIENT_BALANCE')
    }

    const player = await tx.kenoPlayer.create({ data: { roomId, userId } })
    const playerCount = room._count.players + 1
    const shouldLock = playerCount >= room.maxPlayers

    await tx.kenoRoom.update({
      where: { id: roomId },
      data: {
        potPusd: { increment: room.stakePusd },
        ...(shouldLock ? { locksAt: now } : {}),
      },
    })

    await recordLedger(tx, {
      userId,
      kind: 'BET',
      amountPusd: -room.stakePusd,
      reference: `keno:bet:${player.id}`,
      metadata: {
        roomId,
        stakePusd: room.stakePusd.toString(),
        spotCount: room.spotCount,
      },
    })

    return { roomId, shouldLock }
  })

  if (result.shouldLock) await advanceRoom(result.roomId)
  return result.roomId
}

/** Saves the caller's picks while the room is still open. */
export async function savePicks(
  userId: string,
  roomId: string,
  picks: number[],
): Promise<void> {
  await runTx(async (tx) => {
    await acquireLock(tx, roomLockKey(roomId))

    const now = new Date()
    const room = await tx.kenoRoom.findUnique({
      where: { id: roomId },
      select: { status: true, locksAt: true, spotCount: true },
    })
    if (!room) throw new KenoError('That room no longer exists.', 404, 'ROOM_NOT_FOUND')
    if (!isRoomOpen(room, now)) {
      throw new KenoError('Picks are locked for this room.', 409, 'ROOM_LOCKED')
    }
    if (!isValidPartialPicks(picks, room.spotCount)) {
      throw new KenoError(
        `Pick up to ${room.spotCount} different numbers from 1 to 80.`,
        400,
        'INVALID_PICKS',
      )
    }

    const updated = await tx.kenoPlayer.updateMany({
      where: { roomId, userId },
      data: { picks, autoPicked: false },
    })
    if (updated.count !== 1) {
      throw new KenoError('You are not in this room.', 403, 'NOT_IN_ROOM')
    }
  })
}

/** Leaves before the lock and gets the full buy-in back. */
export async function leaveRoom(userId: string, roomId?: string): Promise<void> {
  const targetRoomId =
    roomId ??
    (
      await prisma.kenoPlayer.findFirst({
        where: { userId, room: { status: 'WAITING' } },
        select: { roomId: true },
        orderBy: { createdAt: 'desc' },
      })
    )?.roomId

  if (!targetRoomId) return

  await runTx(async (tx) => {
    await acquireLock(tx, roomLockKey(targetRoomId))

    const now = new Date()
    const room = await tx.kenoRoom.findUnique({
      where: { id: targetRoomId },
      select: { id: true, status: true, locksAt: true, stakePusd: true },
    })
    if (!room || room.status !== 'WAITING') return
    if (room.locksAt.getTime() <= now.getTime()) {
      throw new KenoError('The room has locked. Picks can no longer change.', 409, 'ROOM_LOCKED')
    }

    const player = await tx.kenoPlayer.findUnique({
      where: { roomId_userId: { roomId: targetRoomId, userId } },
    })
    if (!player) return

    await tx.kenoPlayer.delete({ where: { id: player.id } })

    await tx.user.update({
      where: { id: userId },
      data: { balancePusd: { increment: room.stakePusd } },
    })
    await recordLedger(tx, {
      userId,
      kind: 'ADJUSTMENT',
      amountPusd: room.stakePusd,
      reference: `keno:leave:${player.id}`,
      metadata: { reason: 'left-open-room', roomId: targetRoomId },
    })

    const remaining = await tx.kenoPlayer.count({ where: { roomId: targetRoomId } })
    if (remaining === 0) {
      await tx.kenoRoom.update({
        where: { id: targetRoomId },
        data: { status: 'CANCELLED', locksAt: now, lockedAt: now, endedAt: now },
      })
    } else {
      await tx.kenoRoom.update({
        where: { id: targetRoomId },
        data: { potPusd: { decrement: room.stakePusd } },
      })
    }
  })
}

/** Starts the draw early once every player has picked. */
export async function startRoom(userId: string, roomId: string): Promise<void> {
  await runTx(async (tx) => {
    await acquireLock(tx, roomLockKey(roomId))

    const now = new Date()
    const room = await tx.kenoRoom.findUnique({
      where: { id: roomId },
      include: {
        players: { select: { userId: true, picks: true } },
      },
    })
    if (!room) throw new KenoError('That room no longer exists.', 404, 'ROOM_NOT_FOUND')
    if (!isRoomOpen(room, now)) {
      throw new KenoError('That room has already locked.', 409, 'ROOM_LOCKED')
    }
    if (!room.players.some((player) => player.userId === userId)) {
      throw new KenoError('You are not in this room.', 403, 'NOT_IN_ROOM')
    }
    if (room.players.length < KENO_MIN_PLAYERS) {
      throw new KenoError(
        `Need at least ${KENO_MIN_PLAYERS} players to draw.`,
        409,
        'NOT_ENOUGH_PLAYERS',
      )
    }
    if (room.players.some((player) => player.picks.length !== room.spotCount)) {
      throw new KenoError('Everyone needs to save their picks first.', 409, 'PICKS_PENDING')
    }

    await tx.kenoRoom.update({
      where: { id: roomId },
      data: { locksAt: now },
    })
  })

  await advanceRoom(roomId)
}

async function refundRoom(tx: Tx, room: RoomWithPlayers, now: Date): Promise<void> {
  await tx.kenoRoom.update({
    where: { id: room.id },
    data: {
      status: 'CANCELLED',
      feePusd: 0n,
      prizePoolPusd: 0n,
      lockedAt: now,
      endedAt: now,
    },
  })

  for (const player of room.players) {
    await tx.user.update({
      where: { id: player.userId },
      data: { balancePusd: { increment: room.stakePusd } },
    })
    await recordLedger(tx, {
      userId: player.userId,
      kind: 'ADJUSTMENT',
      amountPusd: room.stakePusd,
      reference: `keno:refund:${room.id}:${player.id}`,
      metadata: {
        reason: room.players.length < KENO_MIN_PLAYERS ? 'not-enough-players' : 'room-cancelled',
        roomId: room.id,
      },
    })
  }
}

async function settleRoom(tx: Tx, room: RoomWithPlayers, now: Date): Promise<void> {
  for (const player of room.players) {
    if (player.picks.length === room.spotCount) continue
    const picks = completePicks(
      room.serverSeed,
      room.id,
      player.userId,
      room.spotCount,
      player.picks,
    )
    player.picks = picks
    player.autoPicked = true
    await tx.kenoPlayer.update({
      where: { id: player.id },
      data: { picks, autoPicked: true },
    })
  }

  const draw = drawNumbers(room.serverSeed, room.id)
  const potPusd = BigInt(room.players.length) * room.stakePusd
  const settlement = settleKeno({
    potPusd,
    stakePusd: room.stakePusd,
    feeBps: room.feeBps,
    entries: room.players.map((player) => ({
      userId: player.userId,
      picks: player.picks,
      joinedAt: player.createdAt,
    })),
    draw,
  })

  await tx.kenoRoom.update({
    where: { id: room.id },
    data: {
      status: 'SETTLED',
      draw,
      potPusd,
      feePusd: settlement.feePusd,
      prizePoolPusd: settlement.prizePoolPusd,
      lockedAt: now,
      endedAt: now,
    },
  })

  const results = new Map(settlement.players.map((player) => [player.userId, player]))

  for (const player of room.players) {
    const result = results.get(player.userId)
    if (!result) continue

    await tx.kenoPlayer.update({
      where: { id: player.id },
      data: {
        score: result.score,
        rank: result.rank,
        payoutPusd: result.payoutPusd,
      },
    })

    if (result.payoutPusd <= 0n) continue

    await tx.user.update({
      where: { id: player.userId },
      data: { balancePusd: { increment: result.payoutPusd } },
    })
    await recordLedger(tx, {
      userId: player.userId,
      kind: 'WIN',
      amountPusd: result.payoutPusd,
      reference: `keno:win:${room.id}:${player.id}`,
      metadata: {
        roomId: room.id,
        score: result.score,
        rank: result.rank,
        autoPicked: player.autoPicked,
        draw,
      },
    })
  }
}

/** Settles or refunds a room whose lock time has passed. */
export async function advanceRoom(roomId: string): Promise<boolean> {
  return runTx(async (tx) => {
    await acquireLock(tx, roomLockKey(roomId))

    const room = await tx.kenoRoom.findUnique({
      where: { id: roomId },
      include: ROOM_INCLUDE,
    })
    if (!room || room.status !== 'WAITING') return false

    const now = new Date()
    if (room.locksAt.getTime() > now.getTime()) return false

    if (room.players.length < KENO_MIN_PLAYERS) {
      await refundRoom(tx, room, now)
    } else {
      await settleRoom(tx, room, now)
    }
    return true
  })
}

/** Settles or refunds every room whose lock time has passed. Idempotent. */
export async function advanceDueKenoRooms(): Promise<number> {
  const due = await prisma.kenoRoom.findMany({
    where: { status: 'WAITING', locksAt: { lte: new Date() } },
    select: { id: true },
    orderBy: { locksAt: 'asc' },
    take: 20,
  })

  let advanced = 0
  for (const room of due) {
    try {
      if (await advanceRoom(room.id)) advanced += 1
    } catch (error) {
      console.error('[keno] advance failed', room.id, error)
    }
  }
  return advanced
}

export async function getKenoState(
  userId: string | null,
  roomId?: string,
): Promise<KenoStateResponse> {
  await advanceDueKenoRooms()

  const now = new Date()
  const holdFrom = new Date(now.getTime() - KENO_RESULT_HOLD_MS)

  const [user, room, openRooms, recent] = await Promise.all([
    userId
      ? prisma.user.findUnique({
          where: { id: userId },
          select: { id: true, displayName: true, avatarUrl: true, balancePusd: true },
        })
      : Promise.resolve(null),
    roomId
      ? prisma.kenoRoom.findUnique({ where: { id: roomId }, include: ROOM_INCLUDE })
      : userId
        ? prisma.kenoRoom.findFirst({
            where: {
              players: { some: { userId } },
              OR: [{ status: 'WAITING' }, { endedAt: { gt: holdFrom } }],
            },
            include: ROOM_INCLUDE,
            orderBy: { createdAt: 'desc' },
          })
        : Promise.resolve(null),
    prisma.kenoRoom.findMany({
      where: { status: 'WAITING', locksAt: { gt: now } },
      include: ROOM_INCLUDE,
      orderBy: { locksAt: 'asc' },
      take: 12,
    }),
    prisma.kenoRoom.findMany({
      where: { status: 'SETTLED', endedAt: { not: null } },
      include: ROOM_INCLUDE,
      orderBy: { endedAt: 'desc' },
      take: 8,
    }),
  ])

  return {
    serverNow: now.toISOString(),
    signedIn: user != null,
    user: user
      ? {
          id: user.id,
          displayName: user.displayName?.trim() || 'Player',
          avatarUrl: user.avatarUrl,
          balancePusd: formatPusdUnits(user.balancePusd),
        }
      : null,
    room: room ? buildRoomView(room, user?.id ?? null, now) : null,
    openRooms: openRooms
      .map((openRoom) => buildOpenRoom(openRoom, now))
      .filter((openRoom) => openRoom.playerCount < openRoom.maxPlayers),
    recent: recent.map(buildRecentResult),
  }
}

/** Replays a settled room from its revealed seed. */
export async function verifyKeno(roomId: string): Promise<KenoVerifyResponse> {
  const room = await prisma.kenoRoom.findUnique({
    where: { id: roomId },
    include: ROOM_INCLUDE,
  })
  if (!room) throw new KenoError('That room no longer exists.', 404, 'ROOM_NOT_FOUND')
  if (room.status !== 'SETTLED') {
    throw new KenoError('This room has not settled yet.', 409, 'ROOM_NOT_SETTLED')
  }

  const draw = drawNumbers(room.serverSeed, room.id)
  const valid = draw.length === room.draw.length && draw.every((n, i) => n === room.draw[i])

  return {
    roomId: room.id,
    serverSeed: room.serverSeed,
    serverSeedHash: room.serverSeedHash,
    valid,
    draw,
    players: room.players.map((player) => ({
      userId: player.userId,
      displayName: playerName(player),
      picks: player.picks,
      score: player.score,
      rank: player.rank,
      payoutPusd: formatPusdUnits(player.payoutPusd),
      autoPicked: player.autoPicked,
    })),
  }
}
