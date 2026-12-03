'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ComponentType, SVGProps } from 'react'
import { AuthTrigger } from '@/components/auth/auth-trigger'
import { openChat } from '@/components/chat/chat-events'
import { openSettings } from '@/components/settings/settings-events'
import {
  BellIcon,
  CasinoIcon,
  ChatIcon,
  ChevronDownIcon,
  CloseIcon,
  GiftIcon,
  LogoutIcon,
  SettingsIcon,
  SportsIcon,
  UserIcon,
  UsersIcon,
} from './icons'

type Item = {
  label: string
  Icon: ComponentType<SVGProps<SVGSVGElement>>
  href?: string
  action?: 'chat' | 'menu'
}

const ITEMS: Item[] = [
  { label: 'Profile', Icon: UserIcon, action: 'menu' },
  { label: 'Multiplayer', Icon: CasinoIcon, href: '/multiplayer' },
  { label: 'Dual', Icon: SportsIcon, href: '/dual' },
  { label: 'Chat', Icon: ChatIcon, action: 'chat' },
]

const MENU: { label: string; href: string; Icon: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { label: 'Profile', href: '/profile', Icon: UserIcon },
  { label: 'Rewards', href: '/rewards', Icon: GiftIcon },
  { label: 'Affiliates', href: '/affiliates', Icon: UsersIcon },
]

const cell =
  'flex h-full flex-col items-center justify-center gap-1 text-[var(--t-muted)] transition-colors hover:text-white active:text-white'

export function MobileNav({ signedIn }: { signedIn: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [signingOut, setSigningOut] = useState(false)

  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previous
    }
  }, [open])

  async function handleSignOut() {
    setSigningOut(true)
    try {
      await fetch('/api/auth/signout', { method: 'POST' })
      setOpen(false)
      router.refresh()
    } finally {
      setSigningOut(false)
    }
  }

  return (
    <>
      <nav
        aria-label="Main"
        className="fixed inset-x-0 bottom-0 z-50 border-t border-[var(--t-border)] bg-[rgba(8,13,23,0.96)] pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
      >
        <ul className="grid h-[60px] grid-cols-4">
          {ITEMS.map(({ label, Icon, href, action }) => (
            <li key={label}>
              {href ? (
                <Link href={href} className={cell}>
                  <Icon className="h-6 w-6" />
                  <span className="text-[13px] font-medium leading-none">{label}</span>
                </Link>
              ) : (
                <button
                  type="button"
                  className={`${cell} w-full`}
                  aria-label={action === 'menu' ? 'Open menu' : undefined}
                  onClick={action === 'menu' ? () => setOpen(true) : openChat}
                >
                  <Icon className="h-6 w-6" />
                  <span className="text-[13px] font-medium leading-none">{label}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      </nav>

      {open &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex justify-start bg-black/70 backdrop-blur-sm lg:hidden"
            onClick={() => setOpen(false)}
          >
            <aside
              role="dialog"
              aria-modal="true"
              aria-labelledby="mobile-menu-title"
              onClick={(event) => event.stopPropagation()}
              className="flex h-full w-[280px] flex-col border-r border-[var(--t-border)] bg-[var(--t-surface)] p-4 shadow-[0_24px_80px_rgba(0,0,0,0.65)]"
            >
              <div className="flex items-center justify-between gap-3 px-1">
                <h2 id="mobile-menu-title" className="text-lg font-semibold text-white">
                  Menu
                </h2>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Close"
                  className="grid h-9 w-9 cursor-pointer place-items-center rounded-lg text-[var(--t-muted)] transition hover:bg-[var(--t-surface-2)] hover:text-white"
                >
                  <CloseIcon className="h-5 w-5" />
                </button>
              </div>

              <div className="mt-4 space-y-1">
                {MENU.map(({ label, href, Icon }) => (
                  <Link
                    key={href}
                    href={href}
                    onClick={() => setOpen(false)}
                    className="flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-white transition hover:bg-[var(--t-surface-2)]"
                  >
                    <Icon className="h-5 w-5 text-[var(--t-muted)]" />
                    {label}
                  </Link>
                ))}

                <button
                  type="button"
                  aria-expanded={notificationsOpen}
                  onClick={() => setNotificationsOpen((value) => !value)}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-white transition hover:bg-[var(--t-surface-2)]"
                >
                  <BellIcon className="h-5 w-5 text-[var(--t-muted)]" />
                  Notifications
                  <ChevronDownIcon
                    className={`ml-auto h-4 w-4 text-[var(--t-muted)] transition-transform ${
                      notificationsOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {notificationsOpen && (
                  <div className="flex flex-col items-center gap-2 rounded-xl bg-[var(--t-surface-2)]/60 px-3 py-5 text-center">
                    <span className="grid h-9 w-9 place-items-center rounded-full bg-[var(--t-surface-2)] text-[var(--t-muted)]">
                      <BellIcon className="h-4 w-4" />
                    </span>
                    <p className="text-xs text-[var(--t-muted)]">You&apos;re all caught up.</p>
                  </div>
                )}
              </div>

              <div className="mt-auto space-y-1 border-t border-[var(--t-border)] pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false)
                    openSettings()
                  }}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-white transition hover:bg-[var(--t-surface-2)]"
                >
                  <SettingsIcon className="h-5 w-5 text-[var(--t-muted)]" />
                  Settings
                </button>

                {signedIn ? (
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    disabled={signingOut}
                    className="flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium text-red-400 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <LogoutIcon className="h-5 w-5" />
                    {signingOut ? 'Signing out…' : 'Logout'}
                  </button>
                ) : (
                  <AuthTrigger
                    onClick={() => setOpen(false)}
                    className="mn-cta mt-2 cursor-pointer"
                  >
                    Sign in
                  </AuthTrigger>
                )}
              </div>
            </aside>
          </div>,
          document.body,
        )}
    </>
  )
}
