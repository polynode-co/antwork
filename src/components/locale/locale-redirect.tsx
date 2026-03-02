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
      hasRedirected.current = true

      // For blog post pages, redirect to the blog listing instead of the
      // same slug, since posts don't have 1:1 translations across locales
      const blogPostMatch = pathname.match(/^\/blog\/([^\/]+)$/)
      const targetPath = blogPostMatch ? '/blog' : pathname

      // Use replace to avoid adding to history
      router.replace(targetPath, { locale: preferredLocale })
    }
  }, [loading, user, userProfile, currentLocale, router, pathname])

  // This component doesn't render anything
  return null
}






