'use client'

import { useState, useEffect } from 'react'

type Theme = 'light' | 'dark'

const STORAGE_KEY_PREFIX = 'preview-theme-'

export function usePreviewTheme(platform: string) {
  const storageKey = `${STORAGE_KEY_PREFIX}${platform}`
  
  const [theme, setTheme] = useState<Theme>(() => {
    if (typeof window === 'undefined') return 'light'
    
    const saved = localStorage.getItem(storageKey)
    return (saved === 'dark' ? 'dark' : 'light') as Theme
  })

  useEffect(() => {
    localStorage.setItem(storageKey, theme)
  }, [theme, storageKey])

  const toggleTheme = () => {
    setTheme(prev => prev === 'light' ? 'dark' : 'light')
  }

  return { theme, toggleTheme }
}

