'use client'

import React, { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { AlertCircle } from 'lucide-react'

import { isNextInternalContextError, reportBoundaryError } from '@/lib/error-reporting'

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  // Previously console-only, so workspace failures never reached Error Tracking.
  // `reportBoundaryError` applies the same narrow Next.js false-positive filter
  // the rest of the app uses, rather than the looser inline `includes` check.
  useEffect(() => {
    reportBoundaryError(error, 'WorkspaceRouteError', null)
  }, [error])

  return (
    <div className="flex items-center justify-center min-h-screen p-4 bg-white dark:bg-palette-dark">
      <Card className="w-full max-w-md border-gray-200 dark:border-gray-700">
        <CardHeader>
          <div className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5 text-red-500 dark:text-red-400" />
            <CardTitle className="text-gray-900 dark:text-gray-100">Something went wrong</CardTitle>
          </div>
          <CardDescription className="text-gray-600 dark:text-gray-400">
            An error occurred while loading this page.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {process.env.NODE_ENV === 'development' && error.message && !isNextInternalContextError(error) && (
            <div className="p-3 bg-gray-100 dark:bg-gray-800 rounded-md border border-gray-200 dark:border-gray-700">
              <p className="text-sm font-mono text-gray-700 dark:text-gray-300 break-all">
                {error.message}
              </p>
            </div>
          )}
          <div className="flex gap-2">
            <Button onClick={reset} className="bg-black text-white hover:bg-gray-800">
              Try again
            </Button>
            <Button 
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.location.href = '/home'
                }
              }} 
              className="bg-black text-white hover:bg-gray-800"
            >
              Go to Home
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}



