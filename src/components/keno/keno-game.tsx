// src/components/keno/keno-game.tsx
'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { openAuth } from '@/components/auth/auth-events'
import { playGameSound } from '@/components/sound/game-sfx'
import {
  KENO_LOCK_OPTIONS,
  KENO_MAX_PLAYERS,
  KENO_MAX_SPOTS,
  KENO_MIN_PLAYERS,
  KENO_MIN_SPOTS,
  KENO_STAKE_PRESETS,
} from '@/lib/keno/config'
import { rankPayoutBps } from '@/lib/keno/rules'
import type { KenoPlayerView, KenoRoomView } from '@/lib/keno/types'
import { formatPusdUnits, parsePusdInput } from '@/lib/pusd'
import { useKeno } from './use-keno'

const ALL_NUMBERS = Array.from({ length: 80 }, (_, index) => index + 1)
const SPOT_OPTIONS = Array.from(
  { length: KENO_MAX_SPOTS - KENO_MIN_SPOTS + 1 },
  (_, index) => KENO_MIN_SPOTS + index,
)
const PLAYER_OPTIONS = Array.from({ length: KENO_MAX_PLAYERS - KENO_MIN_PLAYERS + 1 }, (_, i) =>
  i + KENO_MIN_PLAYERS,
)

function money(value: string): string {
  return `$${value}`
}

function withSeparators(value: string): string {
  const [whole = '0', fraction] = value.split('.')
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
  return fraction ? `${grouped}.${fraction}` : grouped
}

function secondsLeft(room: KenoRoomView, clockOffsetMs: number, nowTick: number): number {
  if (room.countdownMsRemaining == null) return 0
  const elapsed = nowTick + clockOffsetMs - new Date(room.serverNow).getTime()
  return Math.max(0, Math.ceil((room.countdownMsRemaining - elapsed) / 1_000))
}

function countdownText(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1_000))
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60)
    const rest = seconds % 60
    return `${minutes}:${rest.toString().padStart(2, '0')}`
  }
  return `${seconds}s`
}

function randomPicks(count: number): number[] {
  const pool = [...ALL_NUMBERS]
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1))
    const value = pool[index]!
    pool[index] = pool[swap]!
    pool[swap] = value
  }
  return pool.slice(0, count).sort((a, b) => a - b)
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

function PayoutPreview({ playerCount }: { playerCount: number }) {
  if (playerCount < KENO_MIN_PLAYERS) {
    return (
      <p className="text-[11px] leading-relaxed text-white/40">
        Payouts appear once at least one more player joins.
      </p>
    )
  }

  const weights = rankPayoutBps(playerCount)
  const labels = ['1st', '2nd', '3rd']

  return (
    <div className="space-y-1.5">
      {weights.map((bps, index) => (
        <div key={labels[index]} className="flex items-center justify-between text-[12px]">
          <span className="font-medium text-white/55">
            {playerCount <= 2 ? 'Winner' : labels[index]}
          </span>
          <span className="font-bold tabular-nums text-white/85">
            {(bps / 100).toFixed(0)}%
          </span>
        </div>
      ))}
      {playerCount > 2 ? (
        <p className="pt-1 text-[10.5px] leading-relaxed text-white/35">
          Tied scores share the positions they occupy. Everyone tied splits the pool.
        </p>
      ) : (
        <p className="pt-1 text-[10.5px] leading-relaxed text-white/35">
          A tie refunds both buy-ins in full.
        </p>
      )}
    </div>
  )
}

function Board({
  picks,
  draw,
  revealed,
  canPick,
  onToggle,
}: {
  picks: number[]
  draw: number[]
  revealed: boolean
  canPick: boolean
  onToggle?: (number: number) => void
}) {
  const selected = useMemo(() => new Set(picks), [picks])
  const drawn = useMemo(() => new Set(draw), [draw])

  return (
    <div className="keno-grid">
      {ALL_NUMBERS.map((number) => {
        const isSelected = selected.has(number)
        const isDrawn = revealed && drawn.has(number)
        const state = isDrawn
          ? isSelected
            ? 'is-hit'
            : 'is-drawn'
          : revealed && isSelected
            ? 'is-miss'
            : isSelected
              ? 'is-selected'
              : ''

        return (
          <button
            key={number}
            type="button"
            className={`keno-tile ${state}`}
            aria-label={`Number ${number}${isSelected ? ', selected' : ''}${isDrawn ? ', drawn' : ''}`}
            aria-pressed={isSelected}
            disabled={!canPick || !onToggle}
            onClick={() => onToggle?.(number)}
          >
            {number}
          </button>
        )
      })}
    </div>
  )
}

function PlayerRow({ player, revealed }: { player: KenoPlayerView; revealed: boolean }) {
  const name = player.isSelf ? 'You' : player.displayName
  const status = revealed
    ? player.payoutPusd !== '0.00'
      ? `+${money(player.payoutPusd)}`
      : 'No payout'
    : player.hasPicked
      ? 'Picked'
      : 'Choosing'

  return (
    <div
      className={`flex items-center gap-2 rounded-lg px-2.5 py-2 ${
        revealed && player.rank === 1 ? 'bg-[#00fa7f]/10' : 'bg-white/[0.03]'
      }`}
    >
      <span className="grid h-6 w-6 shrink-0 place-items-center overflow-hidden rounded-full bg-white/[0.08] text-[9px] font-bold text-white/65">
        {player.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={player.avatarUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          initials(player.displayName)
        )}
      </span>
      <span
        className={`min-w-0 flex-1 truncate text-[12px] font-semibold ${
          revealed && player.rank === 1 ? 'text-[#00fa7f]' : 'text-white/75'
        }`}
      >
        {name}
      </span>
      {revealed ? (
        <>
          <span className="shrink-0 text-[11px] font-bold tabular-nums text-white/55">
            {player.score ?? 0} hits
          </span>
          <span
            className={`w-[62px] shrink-0 text-right text-[10.5px] font-bold tabular-nums ${
              player.payoutPusd !== '0.00' ? 'text-[#00fa7f]' : 'text-white/35'
            }`}
          >
            {status}
          </span>
        </>
      ) : (
        <span
          className={`shrink-0 text-[10.5px] font-semibold ${
            player.hasPicked ? 'text-[#00fa7f]/80' : 'text-white/35'
          }`}
        >
          {status}
        </span>
      )}
    </div>
  )
}

function Notice({ notice }: { notice: ReturnType<typeof useKeno>['notice'] }) {
  if (!notice) return null
  return (
    <div
      role="status"
      className={`rounded-xl border px-3 py-2 text-[12px] font-medium ${
        notice.tone === 'error'
          ? 'border-[#ff5b6e]/25 bg-[#ff5b6e]/10 text-[#ffb4c0]'
          : notice.tone === 'success'
            ? 'border-[#00fa7f]/25 bg-[#00fa7f]/10 text-[#8dffc4]'
            : 'border-white/[0.08] bg-white/[0.04] text-white/70'
      }`}
    >
      {notice.text}
    </div>
  )
}

export function KenoGame() {
  const keno = useKeno()
  const [stake, setStake] = useState('1.00')
  const [spotCount, setSpotCount] = useState(10)
  const [maxPlayers, setMaxPlayers] = useState(6)
  const [lockSeconds, setLockSeconds] = useState(60)
  const [picks, setPicks] = useState<number[]>([])
  const [picksRoomId, setPicksRoomId] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const [dismissed, setDismissed] = useState<string | null>(null)
  const [nowTick, setNowTick] = useState(() => Date.now())
  const [revealCount, setRevealCount] = useState(0)
  const [verifyState, setVerifyState] = useState<'idle' | 'ok' | 'bad' | 'loading'>('idle')
  const noticedResultRef = useRef<string | null>(null)

  const state = keno.state
  const signedIn = state?.signedIn ?? false
  const balance = state?.user?.balancePusd ?? '0.00'
  const room = state?.room ?? null
  const visibleRoom = room && room.id !== dismissed ? room : null
  const waiting = visibleRoom?.status === 'WAITING'
  const drawComplete = visibleRoom?.status === 'SETTLED'
  const draw = visibleRoom?.draw ?? []

  const stakePusd = parsePusdInput(stake) ?? 0n
  const balancePusd = parsePusdInput(balance) ?? 0n
  const createValidation = useMemo(() => {
    if (!stakePusd) return 'Enter a valid buy-in.'
    if (stakePusd > balancePusd) return 'Your balance is too low for this buy-in.'
    return null
  }, [stakePusd, balancePusd])

  const maxPot = stakePusd * BigInt(maxPlayers)
  const maxFee = (maxPot * 100n) / 10_000n
  const maxPrize = maxPot - maxFee

  useEffect(() => {
    if (visibleRoom?.status !== 'WAITING') return
    setNowTick(Date.now())
    const timer = window.setInterval(() => setNowTick(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [visibleRoom?.id, visibleRoom?.status])

  useEffect(() => {
    if (!visibleRoom || visibleRoom.status !== 'WAITING') {
      if (picksRoomId != null) {
        setPicks([])
        setPicksRoomId(null)
        setDirty(false)
      }
      return
    }
    if (picksRoomId === visibleRoom.id) return
    setPicks(visibleRoom.viewer.picks)
    setPicksRoomId(visibleRoom.id)
    setDirty(false)
  }, [visibleRoom, picksRoomId])

  useEffect(() => {
    if (!visibleRoom || visibleRoom.status !== 'WAITING' || !visibleRoom.viewer.isPlayer) return
    if (!dirty) return
    const timer = window.setTimeout(() => {
      void keno.savePicks(visibleRoom.id, picks).then((ok) => {
        if (ok) setDirty(false)
      })
    }, 550)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picks, dirty, visibleRoom?.id, visibleRoom?.status, visibleRoom?.viewer.isPlayer])

  useEffect(() => {
    if (visibleRoom?.status !== 'SETTLED') {
      setRevealCount(0)
      return
    }
    const total = visibleRoom.draw.length
    setRevealCount(0)
    let shown = 0
    const timer = window.setInterval(() => {
      shown += 1
      setRevealCount(Math.min(shown, total))
      if (shown >= total) window.clearInterval(timer)
    }, 55)
    return () => window.clearInterval(timer)
  }, [visibleRoom?.id, visibleRoom?.status, visibleRoom?.draw.length])

  useEffect(() => {
    if (!visibleRoom) return
    const key = `${visibleRoom.id}:${visibleRoom.status}`
    if (noticedResultRef.current === key) return
    noticedResultRef.current = key
    if (visibleRoom.status === 'CANCELLED') {
      playGameSound('void')
    } else if (visibleRoom.status === 'SETTLED' && visibleRoom.viewer.isPlayer) {
      playGameSound(visibleRoom.viewer.payoutPusd !== '0.00' ? 'win' : 'lose')
    }
  }, [visibleRoom])

  const toggleNumber = useCallback(
    (number: number) => {
      if (!visibleRoom?.viewer.canPick) return
      playGameSound('click')
      setDirty(true)
      setPicks((current) => {
        if (current.includes(number)) return current.filter((pick) => pick !== number)
        if (current.length >= visibleRoom.spotCount) return current
        return [...current, number].sort((a, b) => a - b)
      })
    },
    [visibleRoom],
  )

  const pickRandom = useCallback(() => {
    if (!visibleRoom?.viewer.canPick) return
    playGameSound('chip')
    setDirty(true)
    setPicks(randomPicks(visibleRoom.spotCount))
  }, [visibleRoom])

  const clearPicks = useCallback(() => {
    if (!visibleRoom?.viewer.canPick) return
    playGameSound('click')
    setDirty(true)
    setPicks([])
  }, [visibleRoom])

  const createRoom = useCallback(() => {
    if (!signedIn) {
      openAuth({ view: 'telegram' })
      return
    }
    if (createValidation) return
    void keno
      .createRoom({ stake, spotCount, maxPlayers, lockSeconds })
      .then((ok) => {
        if (!ok) return
        playGameSound('join')
        setDismissed(null)
      })
  }, [keno, signedIn, createValidation, stake, spotCount, maxPlayers, lockSeconds])

  const joinRoom = useCallback(
    (roomId: string) => {
      if (!signedIn) {
        openAuth({ view: 'telegram' })
        return
      }
      void keno.joinRoom(roomId).then((ok) => {
        if (ok) {
          playGameSound('join')
          setDismissed(null)
        }
      })
    },
    [keno, signedIn],
  )

  const leaveRoom = useCallback(() => {
    if (!visibleRoom) return
    void keno.leaveRoom(visibleRoom.id).then((ok) => {
      if (ok) {
        playGameSound('leave')
        setDismissed(visibleRoom.id)
      }
    })
  }, [keno, visibleRoom])

  const startRoom = useCallback(() => {
    if (!visibleRoom) return
    void keno.startRoom(visibleRoom.id).then((ok) => {
      if (ok) playGameSound('start')
    })
  }, [keno, visibleRoom])

  const saveNow = useCallback(() => {
    if (!visibleRoom) return
    void keno.savePicks(visibleRoom.id, picks).then((ok) => {
      if (ok) setDirty(false)
    })
  }, [keno, visibleRoom, picks])

  const verifyDraw = useCallback(async () => {
    if (!visibleRoom) return
    setVerifyState('loading')
    try {
      const response = await fetch(`/api/keno/verify?roomId=${encodeURIComponent(visibleRoom.id)}`, {
        cache: 'no-store',
      })
      const data = (await response.json().catch(() => null)) as { valid?: boolean } | null
      setVerifyState(response.ok && data?.valid ? 'ok' : 'bad')
    } catch {
      setVerifyState('bad')
    }
  }, [visibleRoom])

  const closeResult = useCallback(() => {
    if (!visibleRoom) return
    setDismissed(visibleRoom.id)
    setVerifyState('idle')
    playGameSound('click')
  }, [visibleRoom])

  const sortedPlayers = useMemo(() => {
    if (!visibleRoom) return []
    if (visibleRoom.status === 'WAITING') return visibleRoom.players
    return [...visibleRoom.players].sort(
      (a, b) => (a.rank ?? 999) - (b.rank ?? 999) || (b.score ?? 0) - (a.score ?? 0),
    )
  }, [visibleRoom])

  if (keno.loading && !state) {
    return (
      <section className="dual-card grid min-h-[420px] place-items-center bg-[#070c14]">
        <p className="text-[13px] font-semibold text-[var(--t-muted)]">Loading Keno…</p>
      </section>
    )
  }

  if (!state) {
    return (
      <section className="dual-card flex min-h-[360px] flex-col items-center justify-center gap-3 bg-[#070c14] p-6 text-center">
        <p className="text-sm font-bold text-white">Could not load Keno</p>
        <button type="button" onClick={() => void keno.refresh()} className="mn-cta mn-cta-fit">
          Retry
        </button>
      </section>
    )
  }

  if (!visibleRoom) {
    return (
      <div className="space-y-3">
        <section className="dual-card overflow-hidden bg-[#070c14]">
          <div className="relative border-b border-white/[0.05] px-4 py-5 sm:px-6">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_140%_at_85%_120%,rgba(255,99,200,0.22),transparent_65%)]" />
            <div className="relative flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[#ff8ed6]">
                  Multiplayer
                </p>
                <h1 className="mt-1 text-3xl font-black tracking-tight text-white sm:text-4xl">
                  Keno
                </h1>
                <p className="mt-1.5 max-w-xl text-[12px] leading-relaxed text-[var(--t-muted)]">
                  Lock the same buy-in, pick the same number of spots, and score against one
                  shared 20-of-80 draw. Highest scores split the prize pool.
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.04] px-3 py-2 text-right">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-white/40">
                  Balance
                </p>
                <p className="text-lg font-bold tabular-nums text-white">
                  ${withSeparators(balance)}
                </p>
              </div>
            </div>
          </div>

          <div className="grid gap-3 p-3 sm:p-4 lg:grid-cols-[minmax(0,1fr)_360px]">
            <section className="rounded-xl border border-white/[0.05] bg-[#0b1119] p-3 sm:p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[13px] font-bold text-white">Create a room</h2>
                <span className="text-[10.5px] font-semibold text-white/35">
                  {KENO_MIN_PLAYERS}–{KENO_MAX_PLAYERS} players
                </span>
              </div>

              <div className="mt-3">
                <p className="text-[12px] font-medium text-[var(--t-muted)]">Buy-in</p>
                <input
                  inputMode="decimal"
                  value={stake}
                  placeholder="0.00"
                  aria-label="Buy-in in PUSD"
                  onChange={(event) => setStake(event.target.value.replace(/[^0-9.]/g, ''))}
                  className="mt-1.5 h-11 w-full rounded-xl bg-[#161f2b] px-3 text-[16px] font-semibold tabular-nums text-white outline-none placeholder:text-white/25"
                />
                <div className="mt-1.5 flex gap-1.5">
                  {KENO_STAKE_PRESETS.map((preset) => {
                    const active = stakePusd === preset.amountPusd
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => {
                          playGameSound('click')
                          setStake(formatPusdUnits(preset.amountPusd))
                        }}
                        className={`h-8 flex-1 rounded-lg text-[12px] font-semibold transition ${
                          active
                            ? 'bg-[#ff63c8]/15 text-[#ff8ed6]'
                            : 'bg-[#161f2b] text-white/55 hover:text-white'
                        }`}
                      >
                        ${preset.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div>
                  <p className="text-[12px] font-medium text-[var(--t-muted)]">Spots per player</p>
                  <div className="mt-1.5 grid grid-cols-5 gap-1.5">
                    {SPOT_OPTIONS.map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => {
                          playGameSound('click')
                          setSpotCount(option)
                        }}
                        className={`h-8 rounded-lg text-[12px] font-bold tabular-nums transition ${
                          spotCount === option
                            ? 'bg-[#ff63c8] text-[#220516]'
                            : 'bg-[#161f2b] text-white/55 hover:text-white'
                        }`}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-[12px] font-medium text-[var(--t-muted)]">Max players</p>
                  <select
                    value={maxPlayers}
                    onChange={(event) => setMaxPlayers(Number(event.target.value))}
                    className="mt-1.5 h-8 w-full rounded-lg border border-[#1d2836] bg-[#161f2b] px-2 text-[12px] font-semibold text-white outline-none"
                  >
                    {PLAYER_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option} players
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mt-3">
                <p className="text-[12px] font-medium text-[var(--t-muted)]">Locks in</p>
                <div className="mt-1.5 flex gap-1.5">
                  {KENO_LOCK_OPTIONS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => {
                        playGameSound('click')
                        setLockSeconds(option)
                      }}
                      className={`h-8 flex-1 rounded-lg text-[12px] font-semibold transition ${
                        lockSeconds === option
                          ? 'bg-white/[0.12] text-white'
                          : 'bg-[#161f2b] text-white/55 hover:text-white'
                      }`}
                    >
                      {option >= 60 ? `${option / 60}m` : `${option}s`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-white/[0.05] bg-[#080d14] p-3 text-[12px] sm:grid-cols-4">
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-white/35">Max pot</p>
                  <p className="mt-0.5 font-bold tabular-nums text-white">
                    {money(formatPusdUnits(maxPot))}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-white/35">Fee (1%)</p>
                  <p className="mt-0.5 font-bold tabular-nums text-white/70">
                    {money(formatPusdUnits(maxFee))}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-white/35">Max prize</p>
                  <p className="mt-0.5 font-bold tabular-nums text-[#00fa7f]">
                    {money(formatPusdUnits(maxPrize))}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wide text-white/35">Draw</p>
                  <p className="mt-0.5 font-bold text-white/70">20 of 80</p>
                </div>
              </div>

              <p className="mt-3 text-[10.5px] leading-relaxed text-white/35">
                The pot is split by score. Two players: winner takes the prize. Three or more:
                60% / 25% / 15%, with ties sharing the affected positions.
              </p>

              {signedIn ? (
                <button
                  type="button"
                  onClick={createRoom}
                  disabled={keno.busy != null || createValidation != null}
                  className="mn-cta mt-3"
                >
                  {keno.busy === 'create' ? 'Opening…' : 'Create room'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => openAuth({ view: 'telegram' })}
                  className="mn-cta mt-3"
                >
                  Sign in to play
                </button>
              )}

              {createValidation ? (
                <p className="mt-2 text-center text-[11px] font-medium text-[#ffb4a6]">
                  {createValidation}
                </p>
              ) : null}
            </section>

            <div className="grid content-start gap-3">
              <section className="rounded-xl border border-white/[0.05] bg-[#0b1119] p-3 sm:p-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-[13px] font-bold text-white">Open rooms</h2>
                  <span className="text-[10.5px] font-semibold text-white/35">
                    {state.openRooms.length}
                  </span>
                </div>
                <div className="mt-2 grid gap-1.5">
                  {state.openRooms.length === 0 ? (
                    <p className="rounded-lg bg-white/[0.03] px-3 py-6 text-center text-[11.5px] text-white/40">
                      No open rooms right now. Open one and invite the table.
                    </p>
                  ) : (
                    state.openRooms.map((open) => (
                      <div
                        key={open.id}
                        className="rounded-lg border border-white/[0.04] bg-white/[0.03] px-2.5 py-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[12px] font-bold text-white">
                            {money(open.stakePusd)} · {open.spotCount} spots
                          </p>
                          <span className="text-[10.5px] font-semibold tabular-nums text-[#ff8ed6]">
                            {countdownText(open.countdownMsRemaining)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <p className="truncate text-[10.5px] text-white/45">
                            {open.playerCount}/{open.maxPlayers} · pot {money(open.potPusd)}
                          </p>
                          <button
                            type="button"
                            onClick={() => joinRoom(open.id)}
                            disabled={keno.busy != null}
                            className="h-7 shrink-0 rounded-md bg-[#00fa7f] px-2.5 text-[10.5px] font-bold text-[#03170d] transition hover:brightness-105 disabled:opacity-50"
                          >
                            Join
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="rounded-xl border border-white/[0.05] bg-[#0b1119] p-3 sm:p-4">
                <h2 className="text-[13px] font-bold text-white">Recent draws</h2>
                <div className="mt-2 grid gap-1">
                  {state.recent.length === 0 ? (
                    <p className="rounded-lg bg-white/[0.03] px-3 py-4 text-center text-[11px] text-white/40">
                      No draws yet.
                    </p>
                  ) : (
                    state.recent.slice(0, 5).map((result) => (
                      <div
                        key={result.id}
                        className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[11px]"
                      >
                        <span className="min-w-0 truncate text-white/55">{result.winnerName}</span>
                        <span className="shrink-0 text-white/35">
                          {result.spotCount} spots · {result.playerCount}p
                        </span>
                        <span className="shrink-0 font-bold tabular-nums text-[#00fa7f]">
                          {result.winnerScore} hits
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </div>
        </section>
        <Notice notice={keno.notice} />
      </div>
    )
  }

  const remaining = secondsLeft(visibleRoom, keno.clockOffsetMs, nowTick)
  const self = visibleRoom.players.find((player) => player.isSelf)
  const payout = visibleRoom.viewer.payoutPusd
  const won = Number(payout) > 0
  const isTwoPlayerTie =
    visibleRoom.status === 'SETTLED' &&
    visibleRoom.players.length === 2 &&
    visibleRoom.players.every((player) => player.score === visibleRoom.players[0]?.score)
  const revealedDraw = drawComplete ? draw.slice(0, revealCount) : []

  return (
    <div className="space-y-3">
      <section className="dual-card overflow-hidden bg-[#070c14]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.05] px-3 py-2.5 sm:px-4">
          <div className="flex items-center gap-2">
            <span
              className={`h-2 w-2 rounded-full ${
                waiting ? 'bg-[#00fa7f] shadow-[0_0_8px_#00fa7f]' : 'bg-white/25'
              }`}
            />
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/55">
              {visibleRoom.status === 'WAITING'
                ? 'Room open'
                : visibleRoom.status === 'SETTLED'
                  ? 'Draw complete'
                  : 'Room refunded'}
            </p>
            <span className="text-[11px] text-white/30">·</span>
            <span className="text-[11px] font-semibold text-white/50">
              {money(visibleRoom.stakePusd)} buy-in · {visibleRoom.spotCount} spots
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px]">
            <span className="text-white/40">
              {visibleRoom.players.length}/{visibleRoom.maxPlayers} players
            </span>
            <span className="font-semibold text-white/55">Pot {money(visibleRoom.potPusd)}</span>
            {waiting ? (
              <span className="rounded-md bg-[#ff63c8]/10 px-2 py-1 font-bold tabular-nums text-[#ff8ed6]">
                Locks in {remaining}s
              </span>
            ) : null}
          </div>
        </div>

        <div className="grid gap-3 p-3 sm:p-4 lg:grid-cols-[minmax(0,1fr)_330px]">
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 px-0.5">
              <p className="text-[12px] font-semibold text-white/65">
                {waiting
                  ? `Pick ${picks.length}/${visibleRoom.spotCount} numbers`
                  : visibleRoom.status === 'SETTLED'
                    ? `Draw · ${draw.length} numbers`
                    : 'Buy-ins refunded'}
              </p>
              {waiting ? (
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={pickRandom}
                    disabled={!visibleRoom.viewer.canPick}
                    className="h-7 rounded-md bg-white/[0.06] px-2.5 text-[10.5px] font-semibold text-white/70 transition hover:bg-white/[0.1] disabled:opacity-40"
                  >
                    Random
                  </button>
                  <button
                    type="button"
                    onClick={clearPicks}
                    disabled={!visibleRoom.viewer.canPick || picks.length === 0}
                    className="h-7 rounded-md bg-white/[0.06] px-2.5 text-[10.5px] font-semibold text-white/70 transition hover:bg-white/[0.1] disabled:opacity-40"
                  >
                    Clear
                  </button>
                </div>
              ) : drawComplete ? (
                <div className="flex items-center gap-3 text-[10.5px] font-semibold">
                  <span className="flex items-center gap-1 text-[#00fa7f]">
                    <span className="h-2 w-2 rounded-sm bg-[#1bc46b]" /> Hit
                  </span>
                  <span className="flex items-center gap-1 text-[#9b86ff]">
                    <span className="h-2 w-2 rounded-sm bg-[#6240ec]" /> Missed pick
                  </span>
                  <span className="flex items-center gap-1 text-white/45">
                    <span className="h-2 w-2 rounded-sm bg-[#31475e]" /> Drawn
                  </span>
                </div>
              ) : null}
            </div>

            <Board
              picks={waiting ? picks : (self?.picks ?? [])}
              draw={revealedDraw}
              revealed={drawComplete}
              canPick={waiting && visibleRoom.viewer.canPick}
              onToggle={waiting ? toggleNumber : undefined}
            />

            {waiting && picks.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {picks.map((pick) => (
                  <span
                    key={pick}
                    className="rounded-md bg-[#6240ec]/20 px-2 py-1 text-[10.5px] font-bold tabular-nums text-[#b9a8ff]"
                  >
                    {pick}
                  </span>
                ))}
              </div>
            ) : null}
          </div>

          <aside className="grid content-start gap-2.5">
            <div className="rounded-xl border border-white/[0.05] bg-[#0b1119] p-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-white/45">Prize pool</span>
                <span className="rounded-md bg-[#00fa7f]/10 px-1.5 py-0.5 text-[9.5px] font-bold text-[#00fa7f]">
                  {(visibleRoom.feeBps / 100).toFixed(0)}% fee
                </span>
              </div>
              <p className="mt-1 text-2xl font-black tabular-nums text-[#00fa7f]">
                {money(visibleRoom.prizePoolPusd)}
              </p>
              <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="rounded-md bg-white/[0.03] px-2 py-1.5">
                  <p className="text-[9.5px] uppercase tracking-wide text-white/35">Pot</p>
                  <p className="font-bold tabular-nums text-white/75">
                    {money(visibleRoom.potPusd)}
                  </p>
                </div>
                <div className="rounded-md bg-white/[0.03] px-2 py-1.5">
                  <p className="text-[9.5px] uppercase tracking-wide text-white/35">Fee</p>
                  <p className="font-bold tabular-nums text-white/75">
                    {money(visibleRoom.feePusd)}
                  </p>
                </div>
              </div>
            </div>

            {waiting ? (
              <details className="rounded-xl border border-white/[0.05] bg-[#0b1119] px-3 py-2">
                <summary className="cursor-pointer list-none text-[10.5px] font-semibold text-white/45">
                  Provably fair commitment
                </summary>
                <p className="mt-1.5 break-all text-[9.5px] leading-relaxed text-white/35">
                  <span className="font-semibold text-white/55">SHA-256:</span>{' '}
                  {visibleRoom.serverSeedHash}
                </p>
                <p className="mt-1 text-[9.5px] leading-relaxed text-white/30">
                  The seed behind this hash is revealed after the draw, so the result can be
                  replayed.
                </p>
              </details>
            ) : null}

            <div className="rounded-xl border border-white/[0.05] bg-[#0b1119] p-3">
              <p className="text-[11px] font-semibold text-white/45">
                {waiting ? 'Payout split' : 'Your result'}
              </p>
              {waiting ? (
                <div className="mt-1.5">
                  <PayoutPreview playerCount={visibleRoom.players.length} />
                </div>
              ) : (
                <div className="mt-1">
                  {visibleRoom.status === 'CANCELLED' ? (
                    <>
                      <p className="text-[18px] font-bold text-white">Buy-in refunded</p>
                      <p className="mt-0.5 text-[11px] text-white/45">
                        The room did not reach two players before the lock.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="flex items-end justify-between gap-2">
                        <div>
                          <p className="text-[26px] font-black leading-none tabular-nums text-white">
                            {self?.score ?? 0}
                          </p>
                          <p className="text-[10px] uppercase tracking-wide text-white/35">
                            hits
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="text-[11px] font-semibold text-white/45">
                            {isTwoPlayerTie ? 'Tie · refunded' : `Rank #${self?.rank ?? '—'}`}
                          </p>
                          <p
                            className={`text-[18px] font-black tabular-nums ${
                              won ? 'text-[#00fa7f]' : 'text-white/55'
                            }`}
                          >
                            {won ? `+${money(payout)}` : money('0.00')}
                          </p>
                        </div>
                      </div>
                      {self?.autoPicked ? (
                        <p className="mt-1.5 text-[10px] leading-relaxed text-white/35">
                          Missing spots were filled from the committed seed at lock time.
                        </p>
                      ) : null}
                    </>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-white/[0.05] bg-[#0b1119] p-3">
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-semibold text-white/45">Players</p>
                <span className="text-[10px] text-white/30">{visibleRoom.players.length}</span>
              </div>
              <div className="mt-1.5 grid gap-1">
                {sortedPlayers.map((player) => (
                  <PlayerRow key={player.userId} player={player} revealed={drawComplete} />
                ))}
              </div>
            </div>

            {waiting ? (
              <div className="grid gap-1.5">
                {visibleRoom.viewer.isPlayer ? (
                  <>
                    <button
                      type="button"
                      onClick={saveNow}
                      disabled={!dirty || keno.savingPicks || keno.busy != null}
                      className="h-9 rounded-lg border border-white/[0.08] bg-white/[0.04] text-[11.5px] font-semibold text-white/70 transition hover:border-white/20 disabled:opacity-40"
                    >
                      {keno.savingPicks
                        ? 'Saving picks…'
                        : dirty
                          ? 'Save picks'
                          : 'Picks saved'}
                    </button>
                    {visibleRoom.viewer.canStart ? (
                      <button
                        type="button"
                        onClick={startRoom}
                        disabled={keno.busy != null}
                        className="mn-cta"
                      >
                        {keno.busy === 'start' ? 'Drawing…' : 'Start draw now'}
                      </button>
                    ) : (
                      <p className="rounded-lg bg-white/[0.03] px-3 py-2 text-center text-[10.5px] leading-relaxed text-white/40">
                        {visibleRoom.players.length < KENO_MIN_PLAYERS
                          ? 'Waiting for at least one more player.'
                          : 'Everyone needs to save their picks to start early.'}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={leaveRoom}
                      disabled={keno.busy != null}
                      className="h-8 rounded-lg text-[11px] font-semibold text-white/40 transition hover:text-white/70 disabled:opacity-40"
                    >
                      Leave room · refund buy-in
                    </button>
                  </>
                ) : null}
              </div>
            ) : (
              <div className="grid gap-1.5">
                <button type="button" onClick={closeResult} className="mn-cta">
                  Back to lobby
                </button>
                <details className="rounded-lg border border-white/[0.05] bg-white/[0.02] px-3 py-2">
                  <summary className="cursor-pointer list-none text-[10.5px] font-semibold text-white/45">
                    Provably fair draw
                  </summary>
                  <div className="mt-2 grid gap-1.5">
                    <p className="break-all text-[9.5px] leading-relaxed text-white/35">
                      <span className="font-semibold text-white/55">Commitment:</span>{' '}
                      {visibleRoom.serverSeedHash}
                    </p>
                    {visibleRoom.serverSeed ? (
                      <p className="break-all text-[9.5px] leading-relaxed text-white/35">
                        <span className="font-semibold text-white/55">Revealed seed:</span>{' '}
                        {visibleRoom.serverSeed}
                      </p>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => void verifyDraw()}
                      disabled={verifyState === 'loading'}
                      className="mt-1 h-7 rounded-md bg-white/[0.06] text-[10.5px] font-semibold text-white/65 transition hover:bg-white/[0.1] disabled:opacity-50"
                    >
                      {verifyState === 'loading'
                        ? 'Checking…'
                        : verifyState === 'ok'
                          ? 'Draw verified ✓'
                          : verifyState === 'bad'
                            ? 'Verification failed'
                            : 'Verify draw'}
                    </button>
                  </div>
                </details>
              </div>
            )}
          </aside>
        </div>
      </section>

      <Notice notice={keno.notice} />
    </div>
  )
}
