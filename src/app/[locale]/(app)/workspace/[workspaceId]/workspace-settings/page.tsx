'use client';

import { useEffect } from 'react';
import { useParams, useRouter } from 'next/navigation';

/**
 * Workspace Settings page is hidden under the AI-first reframe — there's no
 * concept of "workspace name" / "workspace icon" / "delete workspace" in the
 * UI anymore. Anyone who lands here (deep link, bookmark) gets bounced to
 * the brand-setup page, which is where the meaningful per-workspace knobs
 * (brand identity, content guidelines) actually live.
 */
export default function WorkspaceSettingsPage() {
  const params = useParams();
  const router = useRouter();
  const workspaceId = params.workspaceId as string;
  const locale = (params.locale as string) || 'en';

  useEffect(() => {
    router.replace(`/${locale}/workspace/${workspaceId}/brand-setup`);
  }, [router, locale, workspaceId]);

  return null;
}
