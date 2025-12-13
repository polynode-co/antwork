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
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Workspace error boundary caught an error:', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      // Return a simple loading state instead of trying to use hooks
      return <BrandedLoading />
    }

    return this.props.children
  }
}

























