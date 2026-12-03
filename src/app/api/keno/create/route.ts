import { NextResponse } from 'next/server'
import { createRoom } from '@/lib/keno/engine'
import { kenoErrorResponse, requireUserId } from '@/lib/keno/http'
import { parsePusdInput } from '@/lib/pusd'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  try {
    const userId = await requireUserId()
    const body = (await request.json().catch(() => null)) as {
      stake?: unknown
      spotCount?: unknown
      maxPlayers?: unknown
      lockSeconds?: unknown
    } | null

    const stakePusd = parsePusdInput(String(body?.stake ?? ''))
    if (!stakePusd) {
      return NextResponse.json(
        { error: 'Choose a valid buy-in amount.', code: 'INVALID_STAKE' },
        { status: 400 },
      )
    }

    const roomId = await createRoom({
      userId,
      stakePusd,
      spotCount: Number(body?.spotCount),
      maxPlayers: Number(body?.maxPlayers),
      lockSeconds:
        body?.lockSeconds == null ? undefined : Number(body?.lockSeconds),
    })

    return NextResponse.json({ ok: true, roomId })
  } catch (error) {
    return kenoErrorResponse(error)
  }
}
