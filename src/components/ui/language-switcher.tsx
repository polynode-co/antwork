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
    // If user is logged in, save preference to their profile
    if (user && newLocale !== locale) {
      try {
        await updateUserProfile({ preferredLocale: newLocale })
      } catch (error) {
        console.error('Error updating language preference:', error)
        // Continue with locale change even if save fails
      }
    }
    
    // Check if we're on a blog post page (individual post, not listing)
    // Pattern: /blog/[slug] where slug doesn't contain '/'
    const blogPostMatch = pathname.match(/^\/blog\/([^\/]+)$/)
    if (blogPostMatch) {
      // We're on a blog post page. Since not all posts exist in all languages,
      // redirect to the blog listing page to avoid 404s
      router.replace('/blog', { locale: newLocale })
      return
    }
    
    // For all other pages, update the locale in the URL and navigate
    router.replace(pathname, { locale: newLocale })
  }

  return (
    <div className="flex items-center gap-1">
      {Object.entries(localeConfig).map(([loc, config]) => {
        const isActive = locale === loc
        return (
          <button
            key={loc}
            onClick={() => switchLocale(loc)}
            className={cn(
              "h-9 w-9 text-base font-medium transition-all duration-200 flex items-center justify-center rounded-full",
              isActive
                ? "bg-palette-orange dark:bg-palette-orange text-white font-semibold shadow-md"
                : "bg-transparent text-gray-500 dark:text-palette-cream/70 hover:text-gray-700 dark:hover:text-palette-cream hover:bg-white/50 dark:hover:bg-palette-dark-lighter/50"
            )}
            aria-label={config.label}
            aria-pressed={isActive}
          >
            <span className="text-xl">{config.flag}</span>
          </button>
        )
      })}
    </div>
  )
}






