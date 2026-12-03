import { NextResponse } from 'next/server'
import { getSessionUserId } from '@/lib/auth/session'
import { getKenoState } from '@/lib/keno/engine'
import { kenoErrorResponse } from '@/lib/keno/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Public: signed-out visitors can browse open rooms and recent results. */
export async function GET(request: Request) {
  try {
    const userId = await getSessionUserId()
    const roomId = new URL(request.url).searchParams.get('roomId')?.trim() || undefined
    return NextResponse.json(await getKenoState(userId, roomId))
  } catch (error) {
    return kenoErrorResponse(error)
  }
}
