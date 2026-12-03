import { NextResponse } from 'next/server'
import { joinRoom } from '@/lib/keno/engine'
import { kenoErrorResponse, requireUserId } from '@/lib/keno/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const userId = await requireUserId()
    const body = (await request.json().catch(() => null)) as { roomId?: unknown } | null
    const roomId = typeof body?.roomId === 'string' ? body.roomId : ''
    if (!roomId) {
      return NextResponse.json({ error: 'Room not found.', code: 'ROOM_NOT_FOUND' }, { status: 400 })
    }

    const joinedRoomId = await joinRoom(userId, roomId)
    return NextResponse.json({ ok: true, roomId: joinedRoomId })
  } catch (error) {
    return kenoErrorResponse(error)
  }
}
