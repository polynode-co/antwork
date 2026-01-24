"use client"

import React, { createContext, useContext, useEffect, useState, useCallback } from 'react'
import { usePathname } from 'next/navigation'

type Theme = 'light' | 'dark'

interface ThemeContextType {
  theme: Theme
  setTheme: (theme: Theme) => void
  toggleTheme: () => void
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined)

// Helper to check if current route is a public page
function isPublicRoute(pathname: string | null): boolean {
  if (!pathname) return false
  // Remove locale prefix if present
  const pathWithoutLocale = pathname.replace(/^\/[a-z]{2}(\/|$)/, '/')
  // Public routes that should always be dark
  const publicRoutes = ['/', '/login', '/pricing', '/blog', '/privacy', '/terms', '/about', '/contact', '/features', '/help', '/docs', '/socials', '/tools', '/solutions', '/data-deletion-request', '/data-deletion-status', '/reset-password']
  return publicRoutes.some(route => pathWithoutLocale === route || pathWithoutLocale.startsWith(route + '/'))
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>('light')
  const [mounted, setMounted] = useState(false)
  const pathname = usePathname()

  // Load theme from localStorage on mount
  useEffect(() => {
    setMounted(true)
    // Check localStorage for saved theme preference
    const savedTheme = localStorage.getItem('theme') as Theme | null
    if (savedTheme === 'dark' || savedTheme === 'light') {
      setThemeState(savedTheme)
    } else {
      // Check system preference
      const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches
      setThemeState(prefersDark ? 'dark' : 'light')
    }
  }, [])

  // Restore theme from localStorage when navigating to workspace pages
  // This ensures user preference is restored after visiting public pages (which force dark mode)
  useEffect(() => {
    if (!mounted) return
    
    const isPublic = isPublicRoute(pathname)
    
    // If navigating to a workspace page (not public), restore saved preference
    if (!isPublic) {
      const savedTheme = localStorage.getItem('theme') as Theme | null
      if (savedTheme === 'dark' || savedTheme === 'light') {
        // Always restore from localStorage when entering workspace pages
        // This ensures user preference is respected even if public pages forced dark mode
        setThemeState(savedTheme)
      }
    }
  }, [pathname, mounted])

  useEffect(() => {
    if (!mounted) return
    
    const isPublic = isPublicRoute(pathname)
    
    // Don't apply theme changes on public pages - PublicLayoutClient handles that
    // Only apply theme for workspace/app pages
    if (isPublic) {
      return
    }
    
    // Apply theme to document for workspace pages
    const root = document.documentElement
    if (theme === 'dark') {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }
  }, [theme, mounted, pathname])

  const setTheme = useCallback((newTheme: Theme) => {
    setThemeState(newTheme)
    // Immediately save to localStorage when theme changes
    if (typeof window !== 'undefined') {
      localStorage.setItem('theme', newTheme)
    }
  }, [])

  const toggleTheme = useCallback(() => {
    setThemeState(prev => {
      const newTheme = prev === 'light' ? 'dark' : 'light'
      // Immediately save to localStorage when theme toggles
      if (typeof window !== 'undefined') {
        localStorage.setItem('theme', newTheme)
      }
      return newTheme
    })
  }, [])

  // Always provide context, even before mounted, to prevent useTheme errors
  // The theme will be updated once mounted via useEffect
  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider')
  }
  return context
}


