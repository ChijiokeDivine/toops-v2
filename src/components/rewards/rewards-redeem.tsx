'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CloseIcon, CoinsIcon, XpIcon } from '@/app/_components/icons'

export type RewardOption = {
  id: string
  xp: number
  label: string
}

export type RedemptionView = {
  id: string
  rewardId: string
  xpSpent: number
  label: string
  createdAt: string
}

type RewardsRedeemProps = {
  xp: number
  balanceLabel: string
  rewards: RewardOption[]
  redemptions: RedemptionView[]
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-US')
}

export function RewardsRedeem({ xp, balanceLabel, rewards, redemptions }: RewardsRedeemProps) {
  const router = useRouter()
  const [selected, setSelected] = useState<RewardOption | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<RewardOption | null>(null)
  const [historyOpen, setHistoryOpen] = useState(false)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setSelected(null)
      setSuccess(null)
      setHistoryOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    if (!selected && !success && !historyOpen) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [selected, success, historyOpen])

  async function handleRedeem() {
    if (!selected) return
    setPending(true)
    setError(null)

    try {
      const response = await fetch('/api/rewards/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rewardId: selected.id }),
      })
      const data = (await response.json().catch(() => null)) as { error?: string } | null
      if (!response.ok) throw new Error(data?.error ?? 'Unable to redeem that reward right now.')

      setSuccess(selected)
      setSelected(null)
      router.refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to redeem that reward right now.')
    } finally {
      setPending(false)
    }
  }

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Redeem XP</h2>
          <p className="mt-0.5 text-sm text-[var(--t-muted)]">
            Balance {balanceLabel} PUSD · {formatNumber(xp)} XP available
          </p>
        </div>
        <button
          type="button"
          onClick={() => setHistoryOpen(true)}
          className="cursor-pointer rounded-lg px-2.5 py-1.5 text-sm font-medium text-[var(--t-muted)] transition hover:bg-[var(--t-surface-2)] hover:text-white"
        >
          History
        </button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {rewards.map((reward) => {
          const affordable = xp >= reward.xp
          return (
            <article
              key={reward.id}
              className="flex flex-col rounded-2xl border border-[var(--t-border)] bg-[var(--t-surface)] p-5"
            >
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-[var(--t-surface-2)] text-[var(--t-green)]">
                <CoinsIcon className="h-5 w-5" />
              </span>
              <p className="mt-4 flex items-baseline gap-1 text-2xl font-bold text-white">
                {reward.label}
                <span className="text-sm font-semibold text-[var(--t-muted)]">PUSD</span>
              </p>
              <p className="mt-1 text-sm text-[var(--t-muted)]">{formatNumber(reward.xp)} XP</p>
              <button
                type="button"
                disabled={!affordable}
                onClick={() => {
                  setError(null)
                  setSelected(reward)
                }}
                className={`mt-5 h-10 cursor-pointer rounded-xl text-sm font-semibold transition disabled:cursor-not-allowed ${
                  affordable
                    ? 'bg-[var(--t-surface-2)] text-white hover:bg-[var(--t-surface-3)]'
                    : 'bg-[var(--t-surface-2)]/50 text-[var(--t-muted)]'
                }`}
              >
                {affordable ? 'Redeem' : `Need ${formatNumber(reward.xp - xp)} XP`}
              </button>
            </article>
          )
        })}
      </div>

      {selected &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
            onClick={() => !pending && setSelected(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="redeem-title"
              onClick={(event) => event.stopPropagation()}
              className="w-full rounded-t-[20px] border border-[var(--t-border)] bg-[var(--t-surface)] p-6 shadow-[0_24px_80px_rgba(0,0,0,0.65)] sm:max-w-sm sm:rounded-[20px]"
            >
              <div className="flex items-start justify-between gap-4">
                <h2 id="redeem-title" className="text-xl font-semibold text-white">
                  Redeem reward
                </h2>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  aria-label="Close"
                  className="-mr-1 -mt-1 grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-[var(--t-muted)] transition hover:bg-[var(--t-surface-2)] hover:text-white"
                >
                  <CloseIcon className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-5 rounded-2xl border border-[var(--t-border)] bg-[var(--t-bg)]/60 p-4">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-[var(--t-muted)]">You pay</span>
                  <span className="flex items-center gap-1.5 font-semibold text-white">
                    <XpIcon className="h-4 w-4 text-[#ffd21a]" />
                    {formatNumber(selected.xp)} XP
                  </span>
                </div>
                <div className="mt-2 flex items-center justify-between text-sm">
                  <span className="text-[var(--t-muted)]">You receive</span>
                  <span className="font-semibold text-[var(--t-green)]">
                    {selected.label} PUSD
                  </span>
                </div>
              </div>

              {error && <p className="mt-3 text-sm text-red-400">{error}</p>}

              <div className="mt-6 flex gap-2">
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  disabled={pending}
                  className="h-11 flex-1 cursor-pointer rounded-xl border border-[var(--t-border)] text-sm font-semibold text-white transition hover:bg-[var(--t-surface-2)]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleRedeem()}
                  disabled={pending}
                  className="mn-cta flex-1 cursor-pointer disabled:cursor-not-allowed"
                >
                  {pending ? 'Redeeming…' : 'Confirm'}
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {success &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
            onClick={() => setSuccess(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="redeem-done-title"
              onClick={(event) => event.stopPropagation()}
              className="w-full rounded-t-[20px] border border-[var(--t-border)] bg-[var(--t-surface)] p-6 text-center shadow-[0_24px_80px_rgba(0,0,0,0.65)] sm:max-w-sm sm:rounded-[20px]"
            >
              <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[var(--t-green)]/10 text-[var(--t-green)]">
                <CoinsIcon className="h-7 w-7" />
              </span>
              <h2 id="redeem-done-title" className="mt-4 text-xl font-semibold text-white">
                +{success.label} PUSD
              </h2>
              <p className="mt-1 text-sm text-[var(--t-muted)]">
                Added to your balance. Keep earning to redeem more.
              </p>
              <button
                type="button"
                onClick={() => setSuccess(null)}
                className="mn-cta mt-6 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>,
          document.body,
        )}

      {historyOpen &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex justify-end bg-black/70 backdrop-blur-sm"
            onClick={() => setHistoryOpen(false)}
          >
            <aside
              role="dialog"
              aria-modal="true"
              aria-labelledby="redeem-history-title"
              onClick={(event) => event.stopPropagation()}
              className="flex h-full w-full max-w-sm flex-col border-l border-[var(--t-border)] bg-[var(--t-surface)] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.65)]"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 id="redeem-history-title" className="text-lg font-semibold text-white">
                  Redemption history
                </h2>
                <button
                  type="button"
                  onClick={() => setHistoryOpen(false)}
                  aria-label="Close"
                  className="-mr-1 grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-[var(--t-muted)] transition hover:bg-[var(--t-surface-2)] hover:text-white"
                >
                  <CloseIcon className="h-5 w-5" />
                </button>
              </div>

              {redemptions.length === 0 ? (
                <p className="mt-8 text-sm text-[var(--t-muted)]">Nothing redeemed yet.</p>
              ) : (
                <ul className="mt-4 divide-y divide-[var(--t-border)] overflow-y-auto">
                  {redemptions.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex items-center justify-between gap-3 py-3 text-sm"
                    >
                      <div>
                        <p className="font-semibold text-white">{entry.label} PUSD</p>
                        <p className="mt-0.5 text-xs text-[var(--t-muted)]">
                          {entry.xpSpent.toLocaleString()} XP · {entry.createdAt}
                        </p>
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-[var(--t-green)]">
                        +{entry.label}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </aside>
          </div>,
          document.body,
        )}
    </section>
  )
}
