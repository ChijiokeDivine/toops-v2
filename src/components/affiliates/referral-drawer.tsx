'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { CloseIcon } from '@/app/_components/icons'

export type ReferralView = {
  name: string
  joined: string
}

type ReferralDrawerProps = {
  referrals: ReferralView[]
  total: number
}

export function ReferralDrawer({ referrals, total }: ReferralDrawerProps) {
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previous
    }
  }, [open])

  return (
    <section className="rounded-2xl border border-[var(--t-border)] bg-[var(--t-surface)] p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-white">Recent invites</h2>
        {total > 0 && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="cursor-pointer rounded-lg px-2.5 py-1.5 text-sm font-medium text-[var(--t-muted)] transition hover:bg-[var(--t-surface-2)] hover:text-white"
          >
            View all
          </button>
        )}
      </div>

      {referrals.length === 0 ? (
        <p className="mt-4 text-sm text-[var(--t-muted)]">
          No invites yet. Share your link to get started.
        </p>
      ) : (
        <ul className="mt-3 divide-y divide-[var(--t-border)]">
          {referrals.slice(0, 4).map((referral, index) => (
            <li
              key={`${referral.name}-${referral.joined}-${index}`}
              className="flex items-center justify-between gap-3 py-2.5 text-sm"
            >
              <span className="truncate text-white">{referral.name}</span>
              <span className="shrink-0 text-xs text-[var(--t-muted)]">{referral.joined}</span>
            </li>
          ))}
        </ul>
      )}

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex justify-end bg-black/70 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          >
            <aside
              role="dialog"
              aria-modal="true"
              aria-labelledby="referral-drawer-title"
              onClick={(event) => event.stopPropagation()}
              className="flex h-full w-full max-w-sm flex-col border-l border-[var(--t-border)] bg-[var(--t-surface)] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.65)]"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 id="referral-drawer-title" className="text-lg font-semibold text-white">
                  All invites ({total})
                </h2>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                  className="-mr-1 grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-[var(--t-muted)] transition hover:bg-[var(--t-surface-2)] hover:text-white"
                >
                  <CloseIcon className="h-5 w-5" />
                </button>
              </div>

              <ul className="mt-4 divide-y divide-[var(--t-border)] overflow-y-auto">
                {referrals.map((referral, index) => (
                  <li
                    key={`all-${referral.name}-${referral.joined}-${index}`}
                    className="flex items-center justify-between gap-3 py-3 text-sm"
                  >
                    <span className="truncate text-white">{referral.name}</span>
                    <span className="shrink-0 text-xs text-[var(--t-muted)]">
                      {referral.joined}
                    </span>
                  </li>
                ))}
              </ul>
            </aside>
          </div>,
          document.body,
        )}
    </section>
  )
}
