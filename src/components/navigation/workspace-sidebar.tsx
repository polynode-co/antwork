'use client'

import * as React from 'react'
import { Link, useRouter } from '@/i18n/routing'
import { useSafePathname } from '@/hooks/use-safe-pathname'
import { useTranslations } from 'next-intl'
import { Crown } from 'lucide-react'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSubscription } from '@/hooks/use-subscription'
import { cn } from '@/lib/utils'

interface NavItem {
  key: string
  labelKey: string
  href: string
  match: string
}

/**
 * Docs-TOC styled workspace nav: cream sidebar with a vertical separator on
 * the left, small orange-uppercase eyebrow, then a column of muted links with
 * the active one in orange. Mirrors `LegalToc` visually; uses route matching
 * for active state instead of scroll-spy.
 */
export function WorkspaceSidebar() {
  const tNav = useTranslations('navigation')
  const pathname = useSafePathname()
  const { currentWorkspace } = useWorkspace()

  if (!currentWorkspace) return null
  const wsId = currentWorkspace.id

  const items: NavItem[] = [
    { key: 'dashboard', labelKey: 'dashboard', href: `/workspace/${wsId}/dashboard`, match: '/dashboard' },
    { key: 'compose', labelKey: 'compose', href: `/workspace/${wsId}/compose`, match: '/compose' },
    { key: 'calendar', labelKey: 'calendar', href: `/workspace/${wsId}/calendar`, match: '/calendar' },
    { key: 'posts', labelKey: 'posts', href: `/workspace/${wsId}/posts`, match: '/posts' },
    { key: 'media', labelKey: 'media', href: `/workspace/${wsId}/media`, match: '/media' },
    { key: 'analytics', labelKey: 'analytics', href: `/workspace/${wsId}/analytics`, match: '/analytics' },
    { key: 'socials', labelKey: 'socials', href: `/workspace/${wsId}/socials`, match: '/socials' },
  ]

  return (
    <aside className="hidden md:block w-[240px] flex-shrink-0 self-start sticky top-14 py-10 pl-8 pr-6">
      <div className="border-l border-[#E5E2DC] pl-5 flex flex-col gap-4">
        <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase truncate">
          {currentWorkspace.name}
        </span>
        <nav className="flex flex-col gap-2.5">
          {items.map((item) => {
            const active = pathname?.includes(item.match) ?? false
            return (
              <Link
                key={item.key}
                href={item.href as never}
                className={cn(
                  'block font-sans text-[14px] leading-[1.4] transition-colors',
                  active
                    ? 'text-[#FF6D1F] font-semibold'
                    : 'text-[#777777] hover:text-[#1A1A1A]'
                )}
              >
                {tNav(item.labelKey)}
              </Link>
            )
          })}
        </nav>

        <UpgradeBadge />
      </div>
    </aside>
  )
}

function UpgradeBadge() {
  const { getCurrentPlan } = useSubscription()
  const router = useRouter()
  const tSidebar = useTranslations('sidebar')

  if (getCurrentPlan() !== 'free') return null

  return (
    <button
      type="button"
      onClick={() => router.push('/pricing' as never)}
      className="mt-4 inline-flex items-center gap-2.5 px-3 py-2.5 bg-[#FFF6E8] border border-[#FFD9B8] hover:border-[#FF6D1F] transition-colors text-left self-start"
    >
      <Crown className="w-3.5 h-3.5 text-[#FF6D1F] shrink-0" />
      <span className="flex flex-col leading-tight gap-0.5">
        <span className="font-sans text-[9px] font-bold tracking-[0.2em] text-[#777777] uppercase">
          {tSidebar('freePlan')}
        </span>
        <span className="font-sans text-[12px] font-semibold text-[#FF6D1F]">
          {tSidebar('upgrade')}
        </span>
      </span>
    </button>
  )
}
