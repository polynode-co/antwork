'use client'

import { useState, useRef, useEffect } from 'react'
import { Link, usePathname } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'

// Nav structure — labelKey maps to docs.sidebar.* translations
// label is the English fallback used by the layout breadcrumb
export const navSections = [
  {
    label: 'getting started',
    labelKey: 'gettingStarted',
    items: [
      { href: '/docs', label: 'quickstart', tKey: 'quickstart.title' },
      { href: '/docs/authentication', label: 'authentication', tKey: 'authentication.title' },
    ],
  },
  {
    label: 'mcp integrations',
    labelKey: 'mcpIntegrations',
    items: [
      { href: '/docs/mcp/chatgpt', label: 'chatgpt', tKey: 'mcp.chatGpt.title' },
      { href: '/docs/mcp/claude-code', label: 'claude code', tKey: 'mcp.claudeCode.title' },
      { href: '/docs/mcp/claude-desktop', label: 'claude desktop', tKey: 'mcp.claudeDesktop.title' },
      { href: '/docs/mcp/cursor', label: 'cursor', tKey: 'mcp.cursor.title' },
      { href: '/docs/mcp/gemini-cli', label: 'gemini cli', tKey: 'mcp.geminiCli.title' },
      { href: '/docs/mcp/jetbrains', label: 'jetbrains', tKey: 'mcp.jetbrains.title' },
      { href: '/docs/mcp/openclaw', label: 'openclaw', tKey: 'mcp.openclaw.title' },
      { href: '/docs/mcp/vscode', label: 'vs code', tKey: 'mcp.vscode.title' },
      { href: '/docs/mcp/windsurf', label: 'windsurf', tKey: 'mcp.windsurf.title' },
    ],
  },
  {
    label: 'api reference',
    labelKey: 'apiReference',
    items: [
      { href: '/docs/api/analytics', label: 'analytics', tKey: 'api.analytics.title' },
      { href: '/docs/api/brand-dna', label: 'brand dna', tKey: 'api.brandDna.title' },
      { href: '/docs/api/media', label: 'media', tKey: 'api.media.title' },
      { href: '/docs/api/posts', label: 'posts', tKey: 'api.posts.title' },
      { href: '/docs/api/scheduling', label: 'scheduling', tKey: 'api.scheduling.title' },
      { href: '/docs/api/social-accounts', label: 'social accounts', tKey: 'api.socialAccounts.title' },
      { href: '/docs/api/workspace', label: 'workspace', tKey: 'api.workspace.title' },
    ],
  },
]

interface DocsSidebarProps {
  onNavigate?: () => void
}

export function DocsSidebar({ onNavigate }: DocsSidebarProps) {
  const pathname = usePathname()
  const tSidebar = useTranslations('docs.sidebar')
  const tDocs = useTranslations('docs')
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  const isActive = (href: string) => {
    if (href === '/docs') return pathname === '/docs' || pathname === '/docs/'
    return pathname?.startsWith(href)
  }

  // Keyboard shortcut: "/" to focus search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const target = e.target as HTMLElement
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return
        e.preventDefault()
        inputRef.current?.focus()
      }
      if (e.key === 'Escape' && focused) {
        setQuery('')
        inputRef.current?.blur()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [focused])

  const lowerQuery = query.toLowerCase().trim()

  // Build filtered sections
  const filteredSections = lowerQuery
    ? navSections.map((section) => {
        const sectionLabel = tSidebar(section.labelKey).toLowerCase()
        const matchingItems = section.items.filter((item) => {
          const translatedLabel = tDocs(item.tKey).toLowerCase()
          return (
            translatedLabel.includes(lowerQuery) ||
            item.label.toLowerCase().includes(lowerQuery) ||
            sectionLabel.includes(lowerQuery)
          )
        })
        return { ...section, items: matchingItems }
      }).filter((section) => section.items.length > 0)
    : navSections

  const hasResults = filteredSections.some((s) => s.items.length > 0)

  return (
    <aside className="w-[240px] flex-shrink-0 border-r border-[#1a1a1a] bg-[#0A0A0A] sticky top-[65px] h-[calc(100vh-65px)] overflow-y-auto">
      <div className="flex flex-col gap-5 px-5 py-6">
        {/* Logo */}
        <Link href="/" className="flex items-center gap-2 hover:opacity-80 transition-opacity" onClick={onNavigate}>
          <span className="font-jetbrains text-base font-bold text-palette-orange">&gt;</span>
          <span className="font-jetbrains text-sm font-medium text-[#FAFAFA]">antwork</span>
        </Link>

        {/* Search */}
        <div className={cn(
          'flex items-center gap-2 px-3 py-2 border transition-colors',
          focused ? 'border-palette-orange/40' : 'border-[#2a2a2a]'
        )}>
          <span className="font-jetbrains text-xs text-[#4B5563]">/</span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            placeholder={tSidebar('searchPlaceholder')}
            className="bg-transparent font-ibm-plex text-xs text-[#FAFAFA] placeholder:text-[#4B5563] outline-none w-full"
          />
          {query && (
            <button
              onClick={() => { setQuery(''); inputRef.current?.focus() }}
              className="font-jetbrains text-[10px] text-[#4B5563] hover:text-[#9CA3AF] transition-colors flex-shrink-0"
            >
              esc
            </button>
          )}
        </div>

        <div className="h-px bg-[#1a1a1a]" />

        {/* Nav sections */}
        {hasResults ? (
          filteredSections.map((section) => (
            <div key={section.labelKey} className="flex flex-col gap-0.5">
              <span className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase mb-1">
                {tSidebar(section.labelKey)}
              </span>
              {section.items.map((item) => {
                const active = isActive(item.href)
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => { setQuery(''); onNavigate?.() }}
                    className={cn(
                      'font-jetbrains text-[13px] py-1.5 px-2.5 lowercase transition-colors',
                      active
                        ? 'text-palette-orange font-medium bg-palette-orange/5 border-l-2 border-palette-orange -ml-px'
                        : 'text-[#9CA3AF] hover:text-[#FAFAFA]'
                    )}
                  >
                    {tDocs(item.tKey)}
                  </Link>
                )
              })}
            </div>
          ))
        ) : (
          <p className="font-jetbrains text-xs text-[#4B5563] px-2.5">
            no results for &quot;{query}&quot;
          </p>
        )}
      </div>
    </aside>
  )
}
