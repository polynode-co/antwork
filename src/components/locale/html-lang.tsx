'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'

export function HtmlLang() {
  const pathname = usePathname()
  
  useEffect(() => {
    // Extract locale from pathname (e.g., /en/... or /es/...)
    const locale = pathname?.split('/')[1] || 'en'
    const validLocales = ['en', 'es']
    const lang = validLocales.includes(locale) ? locale : 'en'
    
    // Set lang attribute on html element
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang
    }
  }, [pathname])
  
  return null
}






