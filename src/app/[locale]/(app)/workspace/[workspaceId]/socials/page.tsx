'use client';

import { useParams } from 'next/navigation';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { BrandedLoading } from '@/components/ui/branded-loading';

export default function SocialsPage() {
  const router = useRouter();
  const params = useParams();
  const workspaceId = params.workspaceId as string;

  useEffect(() => {
    // Preserve any query params (success/error from OAuth callbacks)
    const searchParams = new URLSearchParams(window.location.search);
    searchParams.set('tab', 'socials');
    router.replace(`/workspace/${workspaceId}/brand-hub?${searchParams.toString()}`);
  }, [router, workspaceId]);

  return (
    <div className="flex items-center justify-center h-full w-full">
      <BrandedLoading />
    </div>
  );
}
