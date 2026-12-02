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
 * position. `tone="mono"` is the footer's: the same two buttons set as
 * `EN / ES` in its mono line, the current one bright and `aria-pressed`.
 */
export function LanguageSwitcher({ className, tone = 'light' }: { className?: string; tone?: 'light' | 'mono' }) {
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

  if (tone === 'mono') {
    return (
      <div className={cn('flex items-center gap-1.5', className)}>
        {locales.map(([loc, config], i) => {
          const isActive = locale === loc
          return (
            <span key={loc} className="flex items-center gap-1.5">
              {i > 0 && (
                <span aria-hidden className="text-[#A8A29A]">
                  /
                </span>
              )}
              <button
                type="button"
                onClick={() => switchLocale(loc)}
                aria-label={`${loc.toUpperCase()}, ${config.label}`}
                aria-pressed={isActive}
                className={cn(
                  'cursor-pointer font-mono uppercase transition-colors',
                  isActive ? 'text-[#F4F2EE]' : 'text-[#A8A29A] hover:text-[#F4F2EE]'
                )}
              >
                {loc.toUpperCase()}
              </button>
            </span>
          )
        })}
      </div>
    )
  }

  return (
    <div
      className={cn(
        'flex items-stretch border-[1.5px] border-[#D8D3C9] rounded-[4px] overflow-hidden',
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
              'px-2.5 py-1.5 font-mono text-[11px] font-semibold transition-colors',
              i < locales.length - 1 && 'border-r-[1.5px] border-[#D8D3C9]',
              isActive ? 'bg-flame-tint text-ink' : 'bg-paper text-ink-soft hover:text-ink'
            )}
          >
            {loc.toUpperCase()}
          </button>
        )
      })}
    </div>
  )
}
