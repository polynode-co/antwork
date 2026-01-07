'use client';

import React, { Component, ErrorInfo, ReactNode } from 'react';
import { ErrorDisplay } from './error-display';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    // Check if it's a Next.js internal error that should be ignored
    const isNextJsContextError = error?.message?.includes('useContext') || 
                                 error?.message?.includes('Cannot read properties of null') ||
                                 error?.message?.includes('usePathname');
    
    // If it's a Next.js internal error, don't show error UI
    if (isNextJsContextError) {
      return { hasError: false, error: null };
    }
    
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // Suppress Next.js internal useContext errors in error boundaries
    // This is a known issue where Next.js tries to use usePathname in error boundaries
    const isNextJsContextError = error?.message?.includes('useContext') || 
                                 error?.message?.includes('Cannot read properties of null') ||
                                 error?.message?.includes('usePathname');
    
    if (!isNextJsContextError) {
      console.error('ErrorBoundary caught an error:', error, errorInfo);
    }
  }

  render() {
    if (this.state.hasError) {
      return <ErrorDisplay error={this.state.error} />;
    }

    return this.props.children;
  }
}

