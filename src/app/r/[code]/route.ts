import { NextResponse } from 'next/server'
import { prisma } from '@/lib/db'
import { REFERRAL_COOKIE, referralCookieOptions } from '@/lib/affiliates'

export const runtime = 'nodejs'

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const response = NextResponse.redirect(new URL('/', request.url))

  if (code) {
    const referrer = await prisma.user
      .findUnique({
        where: { referralCode: code },
        select: { id: true },
      })
      .catch(() => null)
    if (referrer) {
      response.cookies.set(REFERRAL_COOKIE, code, referralCookieOptions())
    }
  }

  return response
}
