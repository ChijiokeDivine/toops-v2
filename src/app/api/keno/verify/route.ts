import { NextResponse } from 'next/server'
import { verifyKeno } from '@/lib/keno/engine'
import { kenoErrorResponse } from '@/lib/keno/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Replays a settled room's draw from the revealed server seed. */
export async function GET(request: Request) {
  try {
    const roomId = new URL(request.url).searchParams.get('roomId')?.trim()
    if (!roomId) {
      return NextResponse.json({ error: 'Room not found.', code: 'ROOM_NOT_FOUND' }, { status: 400 })
    }
    return NextResponse.json(await verifyKeno(roomId))
  } catch (error) {
    return kenoErrorResponse(error)
  }
}
