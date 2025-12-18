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
    
    // Update the locale in the URL and navigate
    router.replace(pathname, { locale: newLocale })
  }

  const currentLocaleConfig = localeConfig[locale as keyof typeof localeConfig]

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="hover:bg-black/5 text-palette-navy"
        >
          <Globe className="h-4 w-4 mr-2" />
          <span className="hidden sm:inline">{currentLocaleConfig?.label || locale.toUpperCase()}</span>
          <span className="sm:hidden">{currentLocaleConfig?.flag || locale.toUpperCase()}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="bg-white border-gray-200">
        {Object.entries(localeConfig).map(([loc, config]) => (
          <DropdownMenuItem
            key={loc}
            onClick={() => switchLocale(loc)}
            className={`cursor-pointer ${
              locale === loc ? 'bg-palette-blue/10 font-semibold' : ''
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



