import type { Metadata } from 'next'
import { AuthTrigger } from '@/components/auth/auth-trigger'
import { RewardsClaim } from '@/components/rewards/rewards-claim'
import { RewardsRedeem } from '@/components/rewards/rewards-redeem'
import { GiftIcon } from '@/app/_components/icons'
import { getSession } from '@/lib/auth/session'
import { formatPusdUnits } from '@/lib/pusd'
import { getRewardsSummary, REWARDS } from '@/lib/rewards'
import { getXpSummary, XP_PER_LEVEL } from '@/lib/xp'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Rewards · toops',
  description: 'Claim daily XP and redeem it for PUSD.',
}

function formatNumber(value: number): string {
  return value.toLocaleString('en-US')
}

function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function SignedOut() {
  return (
    <div className="mt-6 rounded-2xl border border-[var(--t-border)] bg-[var(--t-surface)] p-8 text-center">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-[var(--t-surface-2)] text-[#ffd21a]">
        <GiftIcon className="h-6 w-6" />
      </span>
      <h2 className="mt-4 text-xl font-semibold text-white">Sign in to earn rewards</h2>
      <p className="mx-auto mt-2 max-w-sm text-sm text-[var(--t-muted)]">
        Claim daily XP and turn it into PUSD.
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

export default async function RewardsPage() {
  const session = await getSession()

  if (!session) {
    return (
      <main className="mx-auto w-full max-w-[900px] px-3 pb-24 pt-6 lg:px-4 lg:pb-12">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">Rewards</h1>
          <p className="mt-1 text-sm text-[var(--t-muted)]">
            Claim daily XP and redeem it for PUSD.
          </p>
        </div>
        <SignedOut />
      </main>
    )
  }

  const [xpSummary, rewardsSummary] = await Promise.all([
    getXpSummary(session.userId),
    getRewardsSummary(session.userId),
  ])

  if (!xpSummary || !rewardsSummary) {
    return (
      <main className="mx-auto w-full max-w-[900px] px-3 pb-24 pt-6 lg:px-4 lg:pb-12">
        <SignedOut />
      </main>
    )
  }

  const { level, intoLevel, needed, percent } = xpSummary.levelProgress

  const rewards = REWARDS.map((tier) => ({
    id: tier.id,
    xp: tier.xp,
    label: formatPusdUnits(tier.pusdUnits),
  }))

  const redemptions = rewardsSummary.redemptions.map((entry) => ({
    id: entry.id,
    rewardId: entry.rewardId,
    xpSpent: entry.xpSpent,
    label:
      rewards.find((tier) => tier.id === entry.rewardId)?.label ??
      formatPusdUnits(entry.pusdAmount),
    createdAt: formatDate(entry.createdAt),
  }))

  return (
    <main className="mx-auto w-full max-w-[900px] px-3 pb-24 pt-6 lg:px-4 lg:pb-12">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">Rewards</h1>
        <p className="mt-1 text-sm text-[var(--t-muted)]">
          Claim daily XP and redeem it for PUSD.
        </p>
      </div>

      <div className="mt-6 space-y-4">
        <section className="rounded-3xl border border-[var(--t-border)] bg-[var(--t-surface)] p-5 lg:p-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--t-muted)]">
                Level {level}
              </p>
              <p className="mt-1 flex items-baseline gap-1.5 text-4xl font-bold text-white">
                {formatNumber(xpSummary.xp)}
                <span className="text-sm font-semibold text-[#ffd21a]">XP</span>
              </p>
            </div>
            <p className="text-sm text-[var(--t-muted)]">
              {formatNumber(needed)} XP to level {level + 1}
            </p>
          </div>

          <div className="mt-4">
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={XP_PER_LEVEL}
              aria-valuenow={intoLevel}
              className="h-2 overflow-hidden rounded-full bg-[var(--t-bg)]"
            >
              <div
                className="h-full rounded-full bg-[var(--t-green)]"
                style={{ width: `${Math.max(percent, 2)}%` }}
              />
            </div>
          </div>
        </section>

        <RewardsClaim
          canClaim={xpSummary.canClaim}
          claimAmount={xpSummary.claimAmount}
          streak={xpSummary.streak}
          nextClaimAt={xpSummary.nextClaimAt?.toISOString() ?? null}
        />

        <RewardsRedeem
          xp={rewardsSummary.xp}
          balanceLabel={formatPusdUnits(rewardsSummary.balancePusd)}
          rewards={rewards}
          redemptions={redemptions}
        />
      </div>
    </main>
  )
}
