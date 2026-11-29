'use client'

import { useEffect, useRef, useState } from 'react'
import { UsersIcon } from '@/app/_components/icons'

type AffiliateShareProps = {
  link: string
  code: string
}

export function AffiliateShare({ link, code }: AffiliateShareProps) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  async function share() {
    if (!navigator.share) {
      await copy()
      return
    }
    try {
      await navigator.share({ title: 'toops', url: link })
    } catch {
      // User dismissed the share sheet.
    }
  }

  return (
    <section className="rounded-3xl border border-[var(--t-border)] bg-[var(--t-surface)] p-5 lg:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--t-muted)]">
            Your invite link
          </p>
          <h2 className="mt-1 text-xl font-semibold text-white">Invite friends</h2>
          <p className="mt-1 text-sm text-[var(--t-muted)]">
            Earn 500 XP for every friend who joins.
          </p>
        </div>
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[var(--t-surface-2)] text-[var(--t-green)]">
          <UsersIcon className="h-6 w-6" />
        </span>
      </div>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <div className="flex h-11 min-w-0 flex-1 items-center rounded-xl border border-[var(--t-border)] bg-[var(--t-bg)] px-3.5">
          <span className="truncate font-mono text-sm text-white">{link}</span>
        </div>
        <button
          type="button"
          onClick={() => void copy()}
          className="mn-cta mn-cta-fit h-11 cursor-pointer px-5"
        >
          {copied ? 'Copied' : 'Copy link'}
        </button>
        <button
          type="button"
          onClick={() => void share()}
          className="h-11 cursor-pointer rounded-xl border border-[var(--t-border)] px-5 text-sm font-semibold text-white transition hover:bg-[var(--t-surface-2)]"
        >
          Share
        </button>
      </div>

      <p className="mt-3 text-xs text-[var(--t-muted)]">Code {code}</p>
    </section>
  )
}
