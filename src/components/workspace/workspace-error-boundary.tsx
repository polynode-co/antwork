'use client'

import React from 'react'
import { BrandedLoading } from '@/components/ui/branded-loading'

interface WorkspaceErrorBoundaryState {
  hasError: boolean
  error: Error | null
}

export class WorkspaceErrorBoundary extends React.Component<
  { children: React.ReactNode },
  WorkspaceErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): WorkspaceErrorBoundaryState {
    // Check if it's a Next.js internal error that should be ignored
    const isNextJsContextError = error?.message?.includes('useContext') || 
                                 error?.message?.includes('Cannot read properties of null') ||
                                 error?.message?.includes('usePathname')
    
    // If it's a Next.js internal error, don't show error UI
    if (isNextJsContextError) {
      return { hasError: false, error: null }
    }
    
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // Suppress Next.js internal useContext errors in error boundaries
    // This is a known issue where Next.js tries to use usePathname in error boundaries
    const isNextJsContextError = error?.message?.includes('useContext') || 
                                 error?.message?.includes('Cannot read properties of null') ||
                                 error?.message?.includes('usePathname')
    
    if (!isNextJsContextError) {
      console.error('Workspace error boundary caught an error:', error, errorInfo)
    }
  }

  render() {
    if (this.state.hasError) {
      // Return a simple loading state instead of trying to use hooks
      return <BrandedLoading />
    }

    return this.props.children
  }
}






