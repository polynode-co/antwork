'use client'

import { useEffect, useRef } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useLocale } from 'next-intl'
import { useRouter, usePathname } from '@/i18n/routing'
import { isValidLocale } from '@/i18n/config'

/**
 * Component that redirects logged-in users to their preferred locale
 * if it differs from the current locale in the URL.
 * Only redirects once per session to avoid redirect loops.
 */
export function LocaleRedirect() {
  const { user, userProfile, loading } = useAuth()
  const currentLocale = useLocale()
  const router = useRouter()
  const pathname = usePathname()
  const hasRedirected = useRef(false)

  useEffect(() => {
    // Don't redirect if:
    // - Already redirected this session (prevents loops)
    // - Auth is still loading
    // - User is not logged in
    // - User profile is not loaded
    // - User doesn't have a preferred locale set
    if (hasRedirected.current || loading || !user || !userProfile || !userProfile.preferredLocale) {
      return
    }

    const preferredLocale = userProfile.preferredLocale

    // Validate preferred locale
    if (!isValidLocale(preferredLocale)) {
      return
    }

    // Only redirect if current locale doesn't match preferred locale
    if (currentLocale !== preferredLocale) {
      // Blog posts aren't 1:1 across locales — if the visitor landed on a
      // specific post (organic search, share link, internal click), respect
      // their URL and don't bounce them to /blog in another language.
      const isBlogPost = /^\/blog\/[^/]+$/.test(pathname)
      if (isBlogPost) {
        return
      }

      hasRedirected.current = true
      router.replace(pathname, { locale: preferredLocale })
    }
  }, [loading, user, userProfile, currentLocale, router, pathname])

  // This component doesn't render anything
  return null
}






