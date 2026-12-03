import { NextResponse } from 'next/server'
import { getSessionUserId } from '@/lib/auth/session'
import { KenoError } from './engine'

export async function requireUserId(): Promise<string> {
  const userId = await getSessionUserId()
  if (!userId) {
    throw new KenoError('Sign in to play Keno.', 401, 'UNAUTHENTICATED')
  }
  return userId
}

export function kenoErrorResponse(error: unknown): NextResponse {
  if (error instanceof KenoError) {
    return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
  }
  console.error('[keno] request failed', error)
  return NextResponse.json({ error: 'Something went wrong. Please try again.' }, { status: 500 })
}
