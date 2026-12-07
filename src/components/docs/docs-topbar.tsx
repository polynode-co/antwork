'use client'

import { useTranslations } from 'next-intl'
import { KeyRound } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { LanguageSwitcher } from '@/components/ui/language-switcher'
import { DocsSearchTrigger, type DocsSearchEntry } from '@/components/docs/docs-search'
import { REPOSITORY_URL } from '@/lib/repository'

/**
 * The docs' own top bar, in place of the marketing header.
 *
 * A reader in the docs is looking something up, so the bar carries the lookup
 * (⌘K search) and the one thing they need from the product to use what they
 * are reading (an API key). The marketing nav — how it works, pricing — is one
 * click away on antwork.io.
 *
 * No changelog link: /changelog is product news, not reference, so it lives
 * in the site footer with the blog.
 */
const GITHUB_URL = REPOSITORY_URL

export function DocsTopBar({ searchEntries }: { searchEntries: DocsSearchEntry[] }) {
  const t = useTranslations('docsChrome')
  return (
    <header className="sticky top-0 z-40 h-[60px] flex items-center gap-4 md:gap-6 px-4 md:px-6 bg-paper border-b border-[#D8D3C9]">
      <Link href="/docs" className="lg:w-[248px] shrink-0 flex items-center gap-2.5">
        <span className="font-ibm-plex text-[17px] font-bold text-ink">antwork</span>
        <span className="px-[7px] py-0.5 border border-ink rounded-[3px] font-mono text-[10px] font-semibold tracking-[0.13em] text-ink">
          {t('brandTag')}
        </span>
      </Link>
      <div className="flex-1 min-w-0 flex">
        <DocsSearchTrigger entries={searchEntries} />
      </div>
      <nav className="hidden lg:flex items-center gap-6">
        <a
          href={GITHUB_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="font-sans text-[13.5px] text-ink-soft hover:text-ink transition-colors"
        >
          GitHub
        </a>
        <Link href="/" className="font-sans text-[13.5px] text-ink-soft hover:text-ink transition-colors">
          antwork.io
        </Link>
      </nav>
      <LanguageSwitcher />
      <Link
        href="/home?to=api-keys"
        className="hidden sm:inline-flex shrink-0 items-center gap-1.5 px-3.5 py-2 bg-ink rounded-[4px] font-sans text-[13px] font-semibold text-white hover:bg-[#333333] transition-colors"
      >
        <KeyRound aria-hidden="true" className="w-[13px] h-[13px]" strokeWidth={2} />
        {t('apiKeyCta')}
      </Link>
    </header>
  )
}
