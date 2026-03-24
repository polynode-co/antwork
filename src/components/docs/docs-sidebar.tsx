'use client'

import { Link, usePathname } from '@/i18n/routing'
import { cn } from '@/lib/utils'

export const navSections = [
  {
    label: 'getting started',
    items: [
      { href: '/docs', label: 'quickstart' },
      { href: '/docs/authentication', label: 'authentication' },
    ],
  },
  {
    label: 'mcp integrations',
    items: [
      { href: '/docs/mcp/claude-code', label: 'claude code' },
      { href: '/docs/mcp/claude-desktop', label: 'claude desktop' },
      { href: '/docs/mcp/cursor', label: 'cursor' },
      { href: '/docs/mcp/windsurf', label: 'windsurf' },
    ],
  },
  {
    label: 'api reference',
    items: [
      { href: '/docs/api/workspace', label: 'workspace' },
      { href: '/docs/api/posts', label: 'posts' },
      { href: '/docs/api/social-accounts', label: 'social accounts' },
      { href: '/docs/api/media', label: 'media' },
      { href: '/docs/api/brand-dna', label: 'brand dna' },
      { href: '/docs/api/analytics', label: 'analytics' },
      { href: '/docs/api/scheduling', label: 'scheduling' },
    ],
  },
]

interface DocsSidebarProps {
  onNavigate?: () => void
}

export function DocsSidebar({ onNavigate }: DocsSidebarProps) {
  const pathname = usePathname()

  const isActive = (href: string) => {
    if (href === '/docs') return pathname === '/docs' || pathname === '/docs/'
    return pathname?.startsWith(href)
  }

  return (
    <aside className="w-[240px] flex-shrink-0 border-r border-[#1a1a1a] bg-[#0A0A0A] sticky top-[65px] h-[calc(100vh-65px)] overflow-y-auto">
      <div className="flex flex-col gap-5 px-5 py-6">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-2 hover:opacity-80 transition-opacity" onClick={onNavigate}>
          <span className="font-jetbrains text-base font-bold text-palette-orange">&gt;</span>
          <span className="font-jetbrains text-sm font-medium text-[#FAFAFA]">antwork</span>
        </Link>

        {/* Search */}
        <div className="flex items-center gap-2 px-3 py-2 border border-[#2a2a2a]">
          <span className="font-jetbrains text-xs text-[#4B5563]">/</span>
          <span className="font-ibm-plex text-xs text-[#4B5563]">search...</span>
        </div>

        <div className="h-px bg-[#1a1a1a]" />

        {/* Nav sections */}
        {navSections.map((section) => (
          <div key={section.label} className="flex flex-col gap-0.5">
            <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase mb-1">
              {section.label}
            </span>
            {section.items.map((item) => {
              const active = isActive(item.href)
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  className={cn(
                    'font-jetbrains text-[13px] py-1.5 px-2.5 lowercase transition-colors',
                    active
                      ? 'text-palette-orange font-medium bg-palette-orange/5 border-l-2 border-palette-orange -ml-px'
                      : 'text-[#9CA3AF] hover:text-[#FAFAFA]'
                  )}
                >
                  {item.label}
                </Link>
              )
            })}
          </div>
        ))}
      </div>
    </aside>
  )
}
