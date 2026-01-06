"use client"

import { useState, useEffect } from 'react';
import { AlertCircle, X } from 'lucide-react';
import type { SearchConfig } from '@/types/database';

interface DomainVerificationBannerProps {
  searchConfig: SearchConfig | null;
  workspaceId: string;
}

export function DomainVerificationBanner({ searchConfig, workspaceId }: DomainVerificationBannerProps) {
  const [dismissed, setDismissed] = useState(false);

  const handleDismiss = () => {
    setDismissed(true);
    // Store dismissal in sessionStorage (only for current session)
    sessionStorage.setItem(`domain-verification-banner-dismissed-${workspaceId}`, 'true');
  };

  // Check if banner was previously dismissed in this session
  useEffect(() => {
    const wasDismissed = sessionStorage.getItem(`domain-verification-banner-dismissed-${workspaceId}`);
    if (wasDismissed === 'true') {
      setDismissed(true);
    }
  }, [workspaceId]);

  // Don't show banner if dismissed or not in verification_pending status
  if (dismissed || !searchConfig || searchConfig.status !== 'verification_pending') {
    return null;
  }

  return (
    <div className="bg-amber-50 dark:bg-blue-900/20 border-b border-amber-200 dark:border-blue-800">
      <div className="max-w-7xl mx-auto px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 mt-0.5">
            <AlertCircle className="h-5 w-5 text-amber-600 dark:text-blue-400" />
          </div>
          
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-amber-900 dark:text-blue-200">
              Domain Verification Required
            </p>
            <p className="text-sm text-amber-800 dark:text-blue-300 mt-1">
              <strong>Important:</strong> Your website indexing cannot start until you verify ownership of{' '}
              <strong>{searchConfig.domain}</strong>. Please check your email for verification instructions from Google.{' '}
              Once verified, it takes 24-48 hours for pages to be indexed.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              onClick={handleDismiss}
              className="text-amber-700 dark:text-blue-400 hover:text-amber-900 dark:hover:text-blue-200 transition-colors"
              title="Dismiss for this session"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

