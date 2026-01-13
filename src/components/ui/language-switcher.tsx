'use client'

import { useLocale } from 'next-intl'
import { useRouter, usePathname } from '@/i18n/routing'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { localeConfig } from '@/i18n/config'
import { Globe } from 'lucide-react'
import { useAuth } from '@/components/auth/auth-context'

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

  const currentLocaleConfig = localeConfig[locale as keyof typeof localeConfig]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="hover:bg-palette-cream/10 hover:text-palette-cream text-palette-cream"
        >
          <Globe className="h-4 w-4 mr-2" />
          <span className="hidden sm:inline">{currentLocaleConfig?.label || locale.toUpperCase()}</span>
          <span className="sm:hidden">{currentLocaleConfig?.flag || locale.toUpperCase()}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="bg-[#2a2a2a] border-palette-cream/10">
        {Object.entries(localeConfig).map(([loc, config]) => (
          <DropdownMenuItem
            key={loc}
            onClick={() => switchLocale(loc)}
            className={`cursor-pointer text-palette-cream hover:text-palette-cream focus:text-palette-cream ${
              locale === loc ? 'bg-[#ff6d1f]/10 font-semibold' : ''
            }`}
          >
            <span className="mr-2">{config.flag}</span>
            {config.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}






