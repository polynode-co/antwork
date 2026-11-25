'use client'

// The full stylesheet as a lazy chunk: `next/dynamic` with `ssr: false` in
// `critical-styles.tsx` loads it at the first interaction, so the server
// HTML carries no render-blocking link for it. See that file.
import { useEffect } from 'react'
import '@/styles/globals.css'

/** Rendered once the chunk, and with it the stylesheet, has loaded. */
export default function FullStylesheetLoaded({ onLoaded }: { onLoaded?: () => void }) {
  useEffect(() => onLoaded?.(), [onLoaded])
  return null
}
