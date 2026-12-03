// src/components/keno/use-keno.ts
'use client'

import { useCallback, useEffect, useState } from 'react'
import { KENO_POLL_ACTIVE_MS, KENO_POLL_IDLE_MS } from '@/lib/keno/config'
import type { KenoStateResponse } from '@/lib/keno/types'

export type KenoNotice = { tone: 'info' | 'error' | 'success'; text: string } | null

export type CreateRoomInput = {
  stake: string
  spotCount: number
  maxPlayers: number
  lockSeconds: number
}

/** The one seam between the Keno UI and `/api/keno/*`. */
export function useKeno() {
  const [state, setState] = useState<KenoStateResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice, setNotice] = useState<KenoNotice>(null)
  const [clockOffsetMs, setClockOffsetMs] = useState(0)
  const [savingPicks, setSavingPicks] = useState(false)

  const refresh = useCallback(async (): Promise<KenoStateResponse | null> => {
    try {
      const response = await fetch('/api/keno/state', {
        cache: 'no-store',
        signal: AbortSignal.timeout(25_000),
      })
      const data = (await response.json().catch(() => null)) as
        | KenoStateResponse
        | { error?: string }
        | null

      if (!response.ok || !data || 'error' in data) {
        setNotice({
          tone: 'error',
          text: (data as { error?: string } | null)?.error ?? 'Unable to load Keno.',
        })
        setLoading(false)
        return null
      }

      const next = data as KenoStateResponse
      const serverNowMs = new Date(next.serverNow).getTime()
      if (Number.isFinite(serverNowMs)) setClockOffsetMs(serverNowMs - Date.now())
      setState(next)
      setLoading(false)
      return next
    } catch {
      setNotice({ tone: 'error', text: 'Unable to reach the game server.' })
      setLoading(false)
      return null
    }
  }, [])

  useEffect(() => {
    const control = { cancelled: false }
    const schedule: { timer?: number } = {}

    const run = async () => {
      const data = await refresh()
      if (control.cancelled) return
      const active = data?.room?.status === 'WAITING'
      schedule.timer = window.setTimeout(
        run,
        active ? KENO_POLL_ACTIVE_MS : KENO_POLL_IDLE_MS,
      )
    }

    void run()
    return () => {
      control.cancelled = true
      if (schedule.timer) window.clearTimeout(schedule.timer)
    }
  }, [refresh])

  useEffect(() => {
    const resume = () => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('focus', resume)
    window.addEventListener('online', resume)
    return () => {
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('focus', resume)
      window.removeEventListener('online', resume)
    }
  }, [refresh])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), notice.tone === 'error' ? 6_500 : 4_000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const mutate = useCallback(
    async (path: string, body: unknown, label: string): Promise<boolean> => {
      setBusy(label)
      setNotice(null)
      try {
        const response = await fetch(path, {
          method: 'POST',
          headers: body == null ? undefined : { 'Content-Type': 'application/json' },
          body: body == null ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(25_000),
        })
        const data = (await response.json().catch(() => null)) as { error?: string } | null
        if (!response.ok) {
          setNotice({ tone: 'error', text: data?.error ?? 'Something went wrong.' })
          return false
        }
        return true
      } catch {
        setNotice({ tone: 'error', text: 'Network error.' })
        return false
      } finally {
        setBusy(null)
        void refresh()
      }
    },
    [refresh],
  )

  const createRoom = useCallback(
    async (input: CreateRoomInput): Promise<boolean> =>
      mutate(
        '/api/keno/create',
        {
          stake: input.stake,
          spotCount: input.spotCount,
          maxPlayers: input.maxPlayers,
          lockSeconds: input.lockSeconds,
        },
        'create',
      ),
    [mutate],
  )

  const joinRoom = useCallback(
    async (roomId: string): Promise<boolean> => mutate('/api/keno/join', { roomId }, 'join'),
    [mutate],
  )

  const savePicks = useCallback(
    async (roomId: string, picks: number[]): Promise<boolean> => {
      setSavingPicks(true)
      try {
        return await mutate('/api/keno/pick', { roomId, picks }, 'picks')
      } finally {
        setSavingPicks(false)
      }
    },
    [mutate],
  )

  const leaveRoom = useCallback(
    async (roomId?: string): Promise<boolean> =>
      mutate('/api/keno/leave', roomId ? { roomId } : null, 'leave'),
    [mutate],
  )

  const startRoom = useCallback(
    async (roomId: string): Promise<boolean> => mutate('/api/keno/start', { roomId }, 'start'),
    [mutate],
  )

  return {
    state,
    loading,
    busy,
    notice,
    clockOffsetMs,
    savingPicks,
    refresh,
    createRoom,
    joinRoom,
    savePicks,
    leaveRoom,
    startRoom,
  }
}
