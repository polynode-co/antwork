'use client'

import React from 'react'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { isNextInternalContextError, reportBoundaryError } from '@/lib/error-reporting'
import { reloadOnceForStaleDeploy } from '@/lib/stale-deploy'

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
    // Ignore the known Next.js usePathname-in-error-boundary false positive only
    if (isNextInternalContextError(error)) {
      return { hasError: false, error: null }
    }

    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    // A chunk from another deploy reloads the page once instead of reporting
    // (log tier); see `stale-deploy.ts`. The fallback below is already a
    // loading state, so nothing else changes while it reloads.
    if (reloadOnceForStaleDeploy(error)) {
      return
    }
    reportBoundaryError(error, 'WorkspaceErrorBoundary', errorInfo.componentStack)
  }

  render() {
    if (this.state.hasError) {
      // Return a simple loading state instead of trying to use hooks
      return <BrandedLoading />
    }

    return this.props.children
  }
}






