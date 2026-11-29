import type { Metadata, Viewport } from 'next'
import { Outfit } from 'next/font/google'
import { cookies } from 'next/headers'
import type { ReactNode } from 'react'
import './globals.css'
import './toops.css'
import './chat.css'
import { AuthDialog } from '@/components/auth/auth-dialog'
import { ChatDock } from '@/components/chat/chat-dock'
import { SettingsDialog } from '@/components/settings/settings-dialog'
import { SESSION_COOKIE } from '@/lib/auth/session'
import { FloatingActions } from './_components/floating-actions'
import { MobileNav } from './_components/mobile-nav'
import { SiteHeader } from './_components/site-header'

const outfit = Outfit({ subsets: ['latin'], display: 'swap' })

const description = 'toops - Online PVP games for everyone'
const ogImage = { url: '/images/og.png', width: 1200, height: 630, alt: 'toops' }

export const metadata: Metadata = {
  title: 'toops',
  description,
  openGraph: {
    title: 'toops',
    description,
    siteName: 'toops',
    type: 'website',
    images: [ogImage],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'toops',
    description,
    images: [ogImage.url],
  },
}

export const viewport: Viewport = {
  themeColor: '#080d17',
}

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  const signedIn = (await cookies()).has(SESSION_COOKIE)

  return (
    <html lang="en">
      <body className={`${outfit.className} min-h-dvh bg-[var(--t-bg)] text-slate-100 antialiased`}>
        <SiteHeader />
        {children}
        <MobileNav signedIn={signedIn} />
        <FloatingActions />
        <ChatDock />
        <AuthDialog />
        <SettingsDialog />
      </body>
    </html>
  )
}
