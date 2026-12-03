import type { Metadata } from 'next'
import { KenoGame } from '@/components/keno/keno-game'
import { KenoRules } from '@/components/keno/keno-rules'
import './keno.css'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: 'Keno - toops',
  description:
    'Multiplayer Keno. Lock the same buy-in, pick your spots, and score against one shared 20-of-80 draw.',
}

export default function KenoPage() {
  return (
    <main className="mx-auto w-full max-w-[1600px] px-3 pb-24 pt-4 lg:px-4 lg:pb-12">
      <KenoGame />
      <KenoRules />
    </main>
  )
}
