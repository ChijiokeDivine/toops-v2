'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { GiftIcon, XpIcon } from '@/app/_components/icons'

type RewardsClaimProps = {
  canClaim: boolean
  claimAmount: number
  streak: number
  nextClaimAt: string | null
}

function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  return [hours, minutes, seconds].map((part) => part.toString().padStart(2, '0')).join(':')
}

const subscribeToMount = () => () => {}

export function RewardsClaim({ canClaim, claimAmount, streak, nextClaimAt }: RewardsClaimProps) {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [claimed, setClaimed] = useState<{ amount: number; streak: number } | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const mounted = useSyncExternalStore(
    subscribeToMount,
    () => true,
    () => false,
  )

  useEffect(() => {
    if (!nextClaimAt) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [nextClaimAt])

  useEffect(() => {
    if (!claimed) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setClaimed(null)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [claimed])

  async function handleClaim() {
    setPending(true)
    setError(null)

    try {
      const response = await fetch('/api/xp/claim', { method: 'POST' })
      const data = (await response.json().catch(() => null)) as { error?: string } | null
      if (!response.ok) throw new Error(data?.error ?? 'Unable to claim XP right now.')

      setClaimed({ amount: claimAmount, streak: streak + 1 })
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to claim XP right now.')
    } finally {
      setPending(false)
    }
  }

  const remaining = nextClaimAt ? new Date(nextClaimAt).getTime() - now : 0

  return (
    <>
      <section className="rounded-3xl border border-[var(--t-border)] bg-[var(--t-surface)] p-5 lg:p-6">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div className="flex items-center gap-4">
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[var(--t-surface-2)] text-[#ffd21a]">
              <GiftIcon className="h-6 w-6" />
            </span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--t-muted)]">
                Daily check-in
              </p>
              <p className="mt-1 flex items-baseline gap-1.5 text-2xl font-bold text-white">
                +{claimAmount.toLocaleString()}
                <span className="text-sm font-semibold text-[#ffd21a]">XP</span>
              </p>
              <p className="mt-0.5 text-xs text-[var(--t-muted)]">
                {streak} day streak · resets if you miss a day
              </p>
            </div>
          </div>

          {canClaim ? (
            <button
              type="button"
              onClick={() => void handleClaim()}
              disabled={pending}
              className="mn-cta mn-cta-fit cursor-pointer px-6 disabled:cursor-not-allowed"
            >
              {pending ? 'Claiming…' : 'Claim now'}
            </button>
          ) : (
            <div className="rounded-xl border border-[var(--t-border)] bg-[var(--t-bg)]/60 px-4 py-2.5 text-right">
              <p className="flex items-center justify-end gap-1.5 text-xs font-semibold text-[var(--t-green)]">
                <XpIcon className="h-3.5 w-3.5" />
                Claimed today
              </p>
              <p className="mt-0.5 font-mono text-sm text-white">
                {mounted && nextClaimAt ? formatCountdown(remaining) : '--:--:--'}
              </p>
            </div>
          )}
        </div>
        {error && <p className="mt-4 text-sm text-red-400">{error}</p>}
      </section>

      {claimed &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
            onClick={() => setClaimed(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="xp-claimed-title"
              onClick={(event) => event.stopPropagation()}
              className="w-full rounded-t-[20px] border border-[var(--t-border)] bg-[var(--t-surface)] p-6 text-center shadow-[0_24px_80px_rgba(0,0,0,0.65)] sm:max-w-sm sm:rounded-[20px]"
            >
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[var(--t-green)]/10 text-[var(--t-green)]">
                <XpIcon className="h-7 w-7" />
              </span>
              <h2 id="xp-claimed-title" className="mt-4 text-xl font-semibold text-white">
                +{claimed.amount.toLocaleString()} XP
              </h2>
              <p className="mt-1 text-sm text-[var(--t-muted)]">
                Day {claimed.streak} streak. Come back tomorrow for more.
              </p>
              <button
                type="button"
                onClick={() => setClaimed(null)}
                className="mn-cta mt-6 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
