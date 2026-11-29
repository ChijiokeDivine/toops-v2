import { NextResponse } from 'next/server'
import { getSession } from '@/lib/auth/session'
import { getRewardsSummary, redeemReward, RewardError } from '@/lib/rewards'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const session = await getSession()
  if (!session) {
    return NextResponse.json({ error: 'Sign in to redeem rewards.' }, { status: 401 })
  }

  const body = (await request.json().catch(() => null)) as { rewardId?: unknown } | null
  const rewardId = typeof body?.rewardId === 'string' ? body.rewardId : null
  if (!rewardId) {
    return NextResponse.json({ error: 'Choose a reward.' }, { status: 400 })
  }

  try {
    const result = await redeemReward(session.userId, rewardId)
    const summary = await getRewardsSummary(session.userId)
    return NextResponse.json({
      ok: true,
      balancePusd: result.balancePusd.toString(),
      summary: summary
        ? {
            ...summary,
            balancePusd: summary.balancePusd.toString(),
            redemptions: summary.redemptions.map((record) => ({
              ...record,
              pusdAmount: record.pusdAmount.toString(),
            })),
          }
        : null,
    })
  } catch (error) {
    if (error instanceof RewardError) {
      return NextResponse.json({ error: error.message }, { status: error.status })
    }
    console.error('reward redemption failed', error)
    return NextResponse.json({ error: 'Unable to redeem that reward right now.' }, { status: 500 })
  }
}
