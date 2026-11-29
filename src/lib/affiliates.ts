import 'server-only'

import { randomBytes } from 'node:crypto'
import { cookies } from 'next/headers'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'

export const REFERRAL_COOKIE = 'toops_ref'
/** XP paid to the referrer for each successful signup. */
export const REFERRAL_XP_BONUS = 500
/** Attribution only applies to accounts this fresh, so returning users are not captured. */
const ATTRIBUTION_WINDOW_MS = 60 * 60 * 1000

export function referralCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 30 * 24 * 60 * 60,
  }
}

/** Returns the user's public code, creating one on first use. */
export async function ensureReferralCode(userId: string): Promise<string> {
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: { referralCode: true },
  })
  if (!existing) throw new Error('Account not found')
  if (existing.referralCode) return existing.referralCode

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = randomBytes(4).toString('hex')
    try {
      const claimed = await prisma.user.updateMany({
        where: { id: userId, referralCode: null },
        data: { referralCode: code },
      })
      if (claimed.count === 1) return code
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) {
        throw error
      }
    }

    const current = await prisma.user.findUnique({
      where: { id: userId },
      select: { referralCode: true },
    })
    if (current?.referralCode) return current.referralCode
  }

  throw new Error('Could not allocate a referral code')
}

/** Credits the referrer once for a newly created account. Never blocks sign-in. */
export async function attributeReferralFromCookie(userId: string): Promise<void> {
  try {
    const code = (await cookies()).get(REFERRAL_COOKIE)?.value
    if (!code) return

    const referrer = await prisma.user.findUnique({
      where: { referralCode: code },
      select: { id: true },
    })
    if (!referrer || referrer.id === userId) return

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { referredById: true, createdAt: true },
    })
    if (!user || user.referredById) return
    if (Date.now() - user.createdAt.getTime() > ATTRIBUTION_WINDOW_MS) return

    await prisma.$transaction(async (tx) => {
      const claimed = await tx.user.updateMany({
        where: { id: userId, referredById: null },
        data: { referredById: referrer.id },
      })
      if (claimed.count !== 1) return

      await tx.referralBonus.create({
        data: {
          referrerId: referrer.id,
          referredUserId: userId,
          xp: REFERRAL_XP_BONUS,
        },
      })
      await tx.user.update({
        where: { id: referrer.id },
        data: { xp: { increment: REFERRAL_XP_BONUS } },
      })
    })
  } catch (error) {
    console.error('referral attribution failed', error)
  }
}

export type ReferralRecord = {
  name: string
  joinedAt: Date
}

export type AffiliateSummary = {
  code: string
  totalInvites: number
  activeInvites: number
  xpEarned: number
  referrals: ReferralRecord[]
}

export async function getAffiliateSummary(userId: string): Promise<AffiliateSummary> {
  const code = await ensureReferralCode(userId)

  const [bonuses, totals, activeInvites] = await Promise.all([
    prisma.referralBonus.findMany({
      where: { referrerId: userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        referredUser: {
          select: { displayName: true, telegramUsername: true, createdAt: true },
        },
      },
    }),
    prisma.referralBonus.aggregate({
      where: { referrerId: userId },
      _count: { _all: true },
      _sum: { xp: true },
    }),
    prisma.user.count({
      where: { referredById: userId, xpLastClaimedAt: { not: null } },
    }),
  ])

  return {
    code,
    totalInvites: totals._count._all,
    activeInvites,
    xpEarned: totals._sum.xp ?? 0,
    referrals: bonuses.map((bonus) => ({
      name:
        bonus.referredUser.displayName?.trim() ||
        (bonus.referredUser.telegramUsername
          ? `@${bonus.referredUser.telegramUsername}`
          : 'Player'),
      joinedAt: bonus.referredUser.createdAt,
    })),
  }
}
