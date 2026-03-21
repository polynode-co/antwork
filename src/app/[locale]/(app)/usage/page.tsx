'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';

/**
 * Legacy usage page — redirects to workspace-scoped usage page.
 */
export default function UsageRedirectPage() {
  const router = useRouter();
  const { currentWorkspace } = useWorkspace();

  useEffect(() => {
    if (currentWorkspace?.id) {
      router.replace(`/workspace/${currentWorkspace.id}/usage`);
    }
  }, [currentWorkspace, router]);

  return null;
}
