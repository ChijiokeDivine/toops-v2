import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { AuthTrigger } from '@/components/auth/auth-trigger'
import { AffiliateShare } from '@/components/affiliates/affiliate-share'
import { ReferralDrawer } from '@/components/affiliates/referral-drawer'
import { UsersIcon } from '@/app/_components/icons'
import { getAffiliateSummary } from '@/lib/affiliates'
import { getSession } from '@/lib/auth/session'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Affiliates · toops',
  description: 'Invite friends to toops and earn XP for every signup.',
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

async function getOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim()
  if (configured) return configured.replace(/\/$/, '')

  const store = await headers()
  const host = store.get('x-forwarded-host') ?? store.get('host') ?? 'localhost:3000'
  const proto =
    store.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https')
  return `${proto}://${host}`
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[var(--t-border)] bg-[var(--t-surface)] p-4">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--t-muted)]">
        {label}
      </p>
      <p className="mt-1.5 text-2xl font-bold text-white">{value}</p>
    </div>
  )
}

function SignedOut() {
  return (
    <div className="mt-6 rounded-2xl border border-[var(--t-border)] bg-[var(--t-surface)] p-8 text-center">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-[var(--t-surface-2)] text-[var(--t-green)]">
        <UsersIcon className="h-6 w-6" />
      </span>
      <h2 className="mt-4 text-xl font-semibold text-white">Sign in to invite friends</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm text-[var(--t-muted)]">
        Get your link and earn XP for every signup.
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <AuthTrigger view="telegram" className="mn-cta mn-cta-fit cursor-pointer">
          Continue with Telegram
        </AuthTrigger>
        <AuthTrigger
          view="wallet"
          className="cursor-pointer rounded-lg border border-[var(--t-border)] px-4 py-2.5 text-sm font-semibold text-white transition hover:border-[var(--t-green)]"
        >
          Connect wallet
        </AuthTrigger>
      </div>
    </div>
  )
}

export default async function AffiliatesPage() {
  const session = await getSession()

  if (!session) {
    return (
      <main className="mx-auto w-full max-w-[900px] px-3 pb-24 pt-6 lg:px-4 lg:pb-12">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Affiliates</h1>
          <p className="mt-1 text-sm text-[var(--t-muted)]">Invite friends and earn XP.</p>
        </div>
        <SignedOut />
      </main>
    )
  }

  const [summary, origin] = await Promise.all([
    getAffiliateSummary(session.userId),
    getOrigin(),
  ])

  const link = `${origin}/r/${summary.code}`
  const referrals = summary.referrals.map((referral) => ({
    name: referral.name,
    joined: formatDate(referral.joinedAt),
  }))

  return (
    <main className="mx-auto w-full max-w-[900px] px-3 pb-24 pt-6 lg:px-4 lg:pb-12">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Affiliates</h1>
        <p className="mt-1 text-sm text-[var(--t-muted)]">Invite friends and earn XP.</p>
      </div>

      <div className="mt-6 space-y-4">
        <AffiliateShare link={link} code={summary.code} />

        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Invites" value={summary.totalInvites.toLocaleString()} />
          <Stat label="Active" value={summary.activeInvites.toLocaleString()} />
          <Stat label="XP earned" value={summary.xpEarned.toLocaleString()} />
        </div>

        <ReferralDrawer referrals={referrals} total={summary.totalInvites} />

        <section className="rounded-2xl border border-[var(--t-border)] bg-[var(--t-surface)] p-5 lg:p-6">
          <h2 className="text-lg font-semibold text-white">How it works</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {['Share your link.', 'A friend signs up.', 'You earn 500 XP.'].map((step, index) => (
              <div key={step} className="flex items-center gap-3">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[var(--t-surface-2)] text-xs font-bold text-white">
                  {index + 1}
                </span>
                <p className="text-sm text-[var(--t-muted)]">{step}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </main>
  )
}
