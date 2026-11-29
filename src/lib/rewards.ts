import 'server-only'

import { prisma } from '@/lib/db'

export type RewardTier = {
  id: string
  xp: number
  /** Payout in PUSD base units (2 decimals). */
  pusdUnits: bigint
}

/** XP → PUSD tiers. Larger bundles pay a slightly better rate. */
export const REWARDS: RewardTier[] = [
  { id: 'starter', xp: 1000, pusdUnits: 100n },
  { id: 'boost', xp: 2500, pusdUnits: 275n },
  { id: 'vault', xp: 5000, pusdUnits: 600n },
]

export class RewardError extends Error {
  readonly status: number

  constructor(message: string, status = 400) {
    super(message)
    this.name = 'RewardError'
    this.status = status
  }
}

export type RewardRedemptionRecord = {
  id: string
  rewardId: string
  xpSpent: number
  pusdAmount: bigint
  createdAt: Date
}

export type RewardsSummary = {
  xp: number
  balancePusd: bigint
  redemptions: RewardRedemptionRecord[]
}

export async function getRewardsSummary(userId: string): Promise<RewardsSummary | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { xp: true, balancePusd: true },
  })
  if (!user) return null

  const redemptions = await prisma.rewardRedemption.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { id: true, rewardId: true, xpSpent: true, pusdAmount: true, createdAt: true },
  })

  return { xp: user.xp, balancePusd: user.balancePusd, redemptions }
}

/** Atomically spends XP and credits the matching PUSD to the balance. */
export async function redeemReward(userId: string, rewardId: string) {
  const reward = REWARDS.find((tier) => tier.id === rewardId)
  if (!reward) throw new RewardError('That reward is not available.')

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { xp: true } })
    if (!user) throw new RewardError('Your account could not be found.', 404)
    if (user.xp < reward.xp) throw new RewardError('Not enough XP for this reward.')

    const debited = await tx.user.updateMany({
      where: { id: userId, xp: { gte: reward.xp } },
      data: { xp: { decrement: reward.xp } },
    })
    if (debited.count !== 1) throw new RewardError('Not enough XP for this reward.')

    const redemption = await tx.rewardRedemption.create({
      data: {
        userId,
        rewardId: reward.id,
        xpSpent: reward.xp,
        pusdAmount: reward.pusdUnits,
      },
    })

    const updated = await tx.user.update({
      where: { id: userId },
      data: { balancePusd: { increment: reward.pusdUnits } },
      select: { balancePusd: true },
    })

    await tx.ledgerEntry.create({
      data: {
        userId,
        kind: 'ADJUSTMENT',
        amountPusd: reward.pusdUnits,
        balanceAfterPusd: updated.balancePusd,
        reference: `reward:${redemption.id}`,
        metadata: { rewardId: reward.id, xpSpent: reward.xp },
      },
    })

    return { redemptionId: redemption.id, balancePusd: updated.balancePusd }
  })
}
