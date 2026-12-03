import { NextResponse } from 'next/server'
import { DualError, joinPrivateLobby } from '@/lib/dual/engine'
import { dualErrorResponse, requireUserId } from '@/lib/dual/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const userId = await requireUserId()
    const body = await request.json().catch(() => null)
    const code =
      body && typeof body === 'object' && 'code' in body ? (body as { code?: unknown }).code : null
    if (typeof code !== 'string' || code.trim().length === 0) {
      throw new DualError('Invite code is required.', 400, 'INVALID_INVITE')
    }

    const result = await joinPrivateLobby(userId, code)
    return NextResponse.json({ ok: true, matchId: result.matchId })
  } catch (error) {
    return dualErrorResponse(error)
  }
}
