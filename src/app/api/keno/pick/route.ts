import { NextResponse } from 'next/server'
import { savePicks } from '@/lib/keno/engine'
import { kenoErrorResponse, requireUserId } from '@/lib/keno/http'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const userId = await requireUserId()
    const body = (await request.json().catch(() => null)) as {
      roomId?: unknown
      picks?: unknown
    } | null

    const roomId = typeof body?.roomId === 'string' ? body.roomId : ''
    if (!roomId) {
      return NextResponse.json({ error: 'Room not found.', code: 'ROOM_NOT_FOUND' }, { status: 400 })
    }
    if (!Array.isArray(body?.picks)) {
      return NextResponse.json(
        { error: 'Choose your numbers first.', code: 'INVALID_PICKS' },
        { status: 400 },
      )
    }

    await savePicks(userId, roomId, body.picks as number[])
    return NextResponse.json({ ok: true })
  } catch (error) {
    return kenoErrorResponse(error)
  }
}
