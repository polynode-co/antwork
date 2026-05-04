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
  const publicRoutes = ['/', '/login', '/pricing', '/blog', '/privacy', '/terms', '/contact', '/features', '/socials', '/tools', '/solutions', '/data-deletion-request', '/data-deletion-status', '/reset-password']
  return publicRoutes.some(route => pathWithoutLocale === route || pathWithoutLocale.startsWith(route + '/'))
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // The AI-first redesign is committed cream — workspace pages no longer offer a
  // dark/light toggle. We hard-pin to light mode here so every workspace page
  // renders with the cream `--background` token instead of the legacy `#0A0A0A`
  // dark token. Any leftover `localStorage.theme = 'dark'` from earlier sessions
  // is ignored.
  const [theme, setThemeState] = useState<Theme>('light')
  const [mounted, setMounted] = useState(false)
  const pathname = usePathname()

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!mounted) return

    // Public pages (landing, pricing, blog) own their own theming via PublicLayoutClient;
    // we don't apply or remove `.dark` for them.
    if (isPublicRoute(pathname)) return

    // Workspace pages: always strip the dark class so cream tokens win.
    document.documentElement.classList.remove('dark')
  }, [mounted, pathname])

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


