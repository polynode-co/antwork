"use client"

import { useState, useEffect } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { AlertCircle, X } from 'lucide-react';
import { useParams } from 'next/navigation';
import type { SearchConfig } from '@/types/database';

export function DomainVerificationBanner() {
  const { user } = useAuth();
  const params = useParams();
  const workspaceId = params.workspaceId as string;
  
  const [searchConfig, setSearchConfig] = useState<SearchConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const fetchSearchConfig = async () => {
      if (!user || !workspaceId) {
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const token = await user.getIdToken();
        
        const response = await fetch(`/api/workspace/${workspaceId}/search/status`, {
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        });

        if (response.ok) {
          const data = await response.json();
          if (data.searchConfig) {
            setSearchConfig(data.searchConfig);
          }
        }
      } catch (error) {
        console.error('Error fetching search config for banner:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchSearchConfig();
  }, [user, workspaceId]);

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

  // Don't show banner if loading, dismissed, or not in verification_pending status
  if (loading || dismissed || !searchConfig || searchConfig.status !== 'verification_pending') {
    return null;
  }

  return (
    <div className="bg-amber-50 border-b border-amber-200">
      <div className="max-w-7xl mx-auto px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="flex-shrink-0 mt-0.5">
            <AlertCircle className="h-5 w-5 text-amber-600" />
          </div>
          
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-amber-900">
              Domain Verification Required
            </p>
            <p className="text-sm text-amber-800 mt-1">
              <strong>Important:</strong> Your website indexing cannot start until you verify ownership of{' '}
              <strong>{searchConfig.domain}</strong>. Please check your email for verification instructions from Google.{' '}
              Once verified, it takes 24-48 hours for pages to be indexed.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              onClick={handleDismiss}
              className="text-amber-700 hover:text-amber-900 transition-colors"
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

