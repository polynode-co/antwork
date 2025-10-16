'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { analytics } from '@/lib/analytics'
import { getConfig } from '@/lib/config'

export function GA4TestComponent() {
  const [testResults, setTestResults] = useState<string[]>([])
  const config = getConfig()

  const addTestResult = (message: string) => {
    setTestResults(prev => [...prev, `${new Date().toLocaleTimeString()}: ${message}`])
  }

  const testGA4Setup = () => {
    addTestResult(`Environment: ${config.environment}`)
    addTestResult(`GA4 Measurement ID: ${config.analytics.ga4MeasurementId || 'Not configured'}`)
    
    if (typeof window !== 'undefined') {
      addTestResult(`gtag function available: ${typeof window.gtag === 'function' ? 'Yes' : 'No'}`)
      addTestResult(`dataLayer available: ${typeof window.dataLayer !== 'undefined' ? 'Yes' : 'No'}`)
    } else {
      addTestResult('Window object not available (SSR)')
    }
  }

  const testCustomEvent = () => {
    analytics.trackCustomEvent('test_event', { 
      test_parameter: 'test_value',
      timestamp: new Date().toISOString()
    })
    addTestResult('Custom test event sent')
  }

  const testPageView = () => {
    analytics.trackPageView(window.location.href, 'Test Page View')
    addTestResult('Page view event sent')
  }

  return (
    <Card className="w-full max-w-2xl">
      <CardHeader>
        <CardTitle>GA4 Setup Test</CardTitle>
        <CardDescription>
          Test your Google Analytics 4 implementation
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2">
          <Button onClick={testGA4Setup} variant="outline">
            Test Setup
          </Button>
          <Button onClick={testCustomEvent} variant="outline">
            Test Custom Event
          </Button>
          <Button onClick={testPageView} variant="outline">
            Test Page View
          </Button>
        </div>
        
        {testResults.length > 0 && (
          <div className="mt-4">
            <h4 className="font-medium mb-2">Test Results:</h4>
            <div className="bg-gray-50 p-3 rounded-md max-h-40 overflow-y-auto">
              {testResults.map((result, index) => (
                <div key={index} className="text-sm font-mono">
                  {result}
                </div>
              ))}
            </div>
          </div>
        )}
        
        <div className="text-sm text-gray-600">
          <p><strong>Note:</strong> GA4 tracking only works in production environment.</p>
          <p>Set NEXT_PUBLIC_GA4_MEASUREMENT_ID environment variable with your GA4 measurement ID.</p>
        </div>
      </CardContent>
    </Card>
  )
}
