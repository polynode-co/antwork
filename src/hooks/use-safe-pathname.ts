'use client'

import { useEffect, useState } from 'react'

/**
 * Safe pathname hook that handles ErrorBoundary context issues
 * Uses window.location instead of Next.js usePathname to avoid context issues in ErrorBoundary
 * This is necessary because Next.js's usePathname relies on React context that may not be
 * available when components are rendered within an ErrorBoundary.
 */
export function useSafePathname(): string | null {
  const [pathname, setPathname] = useState<string | null>(null)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    // Initialize with window.location as it's always available on client
    if (typeof window !== 'undefined') {
      setPathname(window.location.pathname)
    }
  }, [])

  // Update pathname on navigation
  useEffect(() => {
    if (!mounted || typeof window === 'undefined') return
    
    let currentPathname = window.location.pathname
    
    const updatePathname = () => {
      const newPathname = window.location.pathname
      if (newPathname !== currentPathname) {
        currentPathname = newPathname
        setPathname(newPathname)
      }
    }
    
    // Listen for popstate events (back/forward navigation)
    window.addEventListener('popstate', updatePathname)
    
    // Use a small interval to check for pathname changes as a fallback
    // This ensures we catch all navigation changes including Next.js router navigation
    const interval = setInterval(() => {
      const newPathname = window.location.pathname
      if (newPathname !== currentPathname) {
        currentPathname = newPathname
        setPathname(newPathname)
      }
    }, 100)
    
    return () => {
      window.removeEventListener('popstate', updatePathname)
      clearInterval(interval)
    }
  }, [mounted])

  return pathname
}

