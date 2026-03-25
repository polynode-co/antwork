'use client'

import { useLocale } from 'next-intl'
import { useRouter, usePathname } from '@/i18n/routing'
import { localeConfig } from '@/i18n/config'
import { useAuth } from '@/components/auth/auth-context'
import { cn } from '@/lib/utils'

export function LanguageSwitcher() {
  const locale = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const { user, updateUserProfile } = useAuth()

  const switchLocale = async (newLocale: string) => {
    if (user && newLocale !== locale) {
      try {
        await updateUserProfile({ preferredLocale: newLocale })
      } catch (error) {
        console.error('Error updating language preference:', error)
      }
    }

    const blogPostMatch = pathname.match(/^\/blog\/([^/]+)$/)
    if (blogPostMatch) {
      router.replace('/blog', { locale: newLocale })
      return
    }

    router.replace(pathname, { locale: newLocale })
  }

  return (
    <div className="flex items-center gap-0.5">
      {Object.entries(localeConfig).map(([loc, config]) => {
        const isActive = locale === loc
        return (
          <button
            key={loc}
            onClick={() => switchLocale(loc)}
            className={cn(
              "px-2 py-1 font-jetbrains text-[11px] transition-colors",
              isActive
                ? "text-palette-orange font-semibold"
                : "text-[#4B5563] hover:text-[#9CA3AF]"
            )}
            aria-label={config.label}
            aria-pressed={isActive}
          >
            {loc.toUpperCase()}
          </button>
        )
      })}
    </div>
  )
}
