'use client';

import React, { Component, ErrorInfo, ReactNode } from 'react';
import { ErrorDisplay } from './error-display';
import { isNextHttpFallback, isNextInternalContextError, reportBoundaryError } from '@/lib/error-reporting';
import { reloadOnceForStaleDeploy } from '@/lib/stale-deploy';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  reloading?: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    // `notFound()` is control flow, and the boundary that turns it into the 404
    // page is the root `not-found.tsx`, ABOVE this one. Catching it here showed
    // "Application Error" in place of the 404 for every page that throws it,
    // e.g. an unknown blog slug. Rethrowing passes it up, as Next's own error
    // boundaries do. (`reportBoundaryError` already declined to report it.)
    if (isNextHttpFallback(error)) {
      throw error;
    }

    // Ignore the known Next.js usePathname-in-error-boundary false positive only
    if (isNextInternalContextError(error)) {
      return { hasError: false, error: null };
    }

    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // A chunk from another deploy reloads the page once instead of reporting
    // (log tier); see `stale-deploy.ts`.
    if (reloadOnceForStaleDeploy(error)) {
      this.setState({ reloading: true });
      return;
    }
    reportBoundaryError(error, 'ErrorBoundary', errorInfo.componentStack);
  }

  render() {
    if (this.state.reloading) {
      return null;
    }
    if (this.state.hasError) {
      return <ErrorDisplay error={this.state.error} />;
    }

    return this.props.children;
  }
}

