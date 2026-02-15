'use client'

import React, { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { AlertCircle, RefreshCw } from 'lucide-react'

export default function CampaignError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    // Suppress Next.js internal useContext errors
    if (error && !error.message.includes('useContext')) {
      console.error('Campaign page error:', error)
    }
  }, [error])

  // Auto-retry once for transient SSR errors
  const hasRetried = React.useRef(false)
  useEffect(() => {
    const isTransient = error?.message?.includes('useContext') || error?.message?.includes('usePathname')
    if (isTransient && !hasRetried.current) {
      hasRetried.current = true
      reset()
    }
  }, [error, reset])

  return (
    <div className="flex items-center justify-center h-full p-8">
      <div className="text-center space-y-4">
        <AlertCircle className="h-10 w-10 text-gray-400 mx-auto" />
        <p className="text-gray-600 dark:text-palette-cream/70">
          Something went wrong loading this campaign.
        </p>
        <Button onClick={reset} variant="outline" className="gap-2">
          <RefreshCw className="h-4 w-4" />
          Try again
        </Button>
      </div>
    </div>
  )
}
