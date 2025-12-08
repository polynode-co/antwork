'use client'

import { useEffect } from 'react'

/**
 * Suppresses Next.js internal useContext errors in error boundaries
 * This is a known issue where Next.js tries to use usePathname in error boundaries
 * which fails because React context isn't available in that context
 */
export function ErrorSuppression() {
  useEffect(() => {
    // Suppress console warnings for Next.js internal useContext errors
    const originalWarn = console.warn
    console.warn = (...args: unknown[]) => {
      const errorMessage = args.join(' ')
      const isNextJsContextError = 
        errorMessage.includes('Invalid hook call') &&
        errorMessage.includes('useContext') &&
        (errorMessage.includes('usePathname') || 
         errorMessage.includes('Cannot read properties of null'))
      
      if (isNextJsContextError) {
        // Suppress this specific warning - it's a false positive from Next.js
        return
      }
      
      originalWarn.apply(console, args)
    }

    // Suppress console errors for the same issue (TypeError from usePathname)
    const originalError = console.error
    console.error = (...args: unknown[]) => {
      const errorMessage = args.join(' ')
      const isNextJsContextError = 
        (errorMessage.includes('TypeError') || errorMessage.includes('Invalid hook call')) &&
        errorMessage.includes('useContext') &&
        (errorMessage.includes('usePathname') || 
         errorMessage.includes('Cannot read properties of null'))
      
      if (isNextJsContextError) {
        // Suppress this specific error - it's a false positive from Next.js
        return
      }
      
      originalError.apply(console, args)
    }

    // Suppress unhandled promise rejections for the same issue
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const errorMessage = event.reason?.message || String(event.reason || '')
      const isNextJsContextError = 
        errorMessage.includes('useContext') &&
        (errorMessage.includes('Cannot read properties of null') ||
         errorMessage.includes('Invalid hook call') ||
         errorMessage.includes('usePathname'))
      
      if (isNextJsContextError) {
        event.preventDefault()
        return false
      }
    }

    window.addEventListener('unhandledrejection', handleUnhandledRejection)

    return () => {
      console.warn = originalWarn
      console.error = originalError
      window.removeEventListener('unhandledrejection', handleUnhandledRejection)
    }
  }, [])

  return null
}
