'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';

/**
 * Legacy settings page — redirects to workspace-scoped settings page.
 */
export default function SettingsRedirectPage() {
  const router = useRouter();
  const { currentWorkspace } = useWorkspace();

  useEffect(() => {
    if (currentWorkspace?.id) {
      router.replace(`/workspace/${currentWorkspace.id}/settings`);
    }
  }, [currentWorkspace, router]);

  return null;
}
