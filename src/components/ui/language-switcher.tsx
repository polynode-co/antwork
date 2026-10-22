'use client'

import { useLocale } from 'next-intl'
import { useRouter, usePathname } from '@/i18n/routing'
import { localeConfig } from '@/i18n/config'
import { useAuth } from '@/components/auth/auth-context'
import { cn } from '@/lib/utils'

/**
 * EN | ES, as one connected control.
 *
 * It used to be two bare text buttons with the active one coloured, which read
 * as two links that happened to be adjacent rather than a switch with a current
 * position. `tone="dark"` is the same control in the footer's colours: the
 * cream pill read as a pasted-in sticker on that ground.
 */
export function LanguageSwitcher({ className, tone = 'light' }: { className?: string; tone?: 'light' | 'dark' }) {
  const locale = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const { user, updateUserProfile } = useAuth()

  const switchLocale = async (newLocale: string) => {
    if (user && newLocale !== locale) {
      try {
        await updateUserProfile({ preferredLocale: newLocale })
      } catch (error) {
        // error-reporting: log-only — the locale switch below still happens for
        // this session; only the saved preference is lost.
        console.error('Error updating language preference:', error)
      }
    }

    // A translated post does not exist under the same slug, so the pair is the
    // index, not the article.
    const blogPostMatch = pathname.match(/^\/blog\/([^/]+)$/)
    if (blogPostMatch) {
      router.replace('/blog', { locale: newLocale })
      return
    }

    router.replace(pathname, { locale: newLocale })
  }

  const locales = Object.entries(localeConfig)

  return (
    <div
      className={cn(
        'flex items-stretch border rounded-[4px] overflow-hidden',
        tone === 'dark' ? 'border-white/20' : 'border-[1.5px] border-[#D8D3C9]',
        className
      )}
    >
      {locales.map(([loc, config], i) => {
        const isActive = locale === loc
        return (
          <button
            key={loc}
            type="button"
            onClick={() => switchLocale(loc)}
            // Starts with the visible code, so speech users can say "click EN"
            // (label-content-name-mismatch); the full name follows for screen readers.
            aria-label={`${loc.toUpperCase()}, ${config.label}`}
            aria-pressed={isActive}
            className={cn(
              'px-2.5 font-mono text-[11px] font-semibold transition-colors',
              tone === 'dark' ? 'py-1' : 'py-1.5',
              i < locales.length - 1 &&
                (tone === 'dark' ? 'border-r border-white/20' : 'border-r-[1.5px] border-[#D8D3C9]'),
              tone === 'dark'
                ? isActive
                  ? 'bg-white/[0.1] text-white'
                  : 'text-[#8C857D] hover:text-white'
                : isActive
                  ? 'bg-flame-tint text-ink'
                  : 'bg-paper text-ink-soft hover:text-ink'
            )}
          >
            {loc.toUpperCase()}
          </button>
        )
      })}
    </div>
  )
}
