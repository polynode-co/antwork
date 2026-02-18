'use client';

import { useParams } from 'next/navigation';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { BrandedLoading } from '@/components/ui/branded-loading';

export default function TeamPage() {
  const router = useRouter();
  const params = useParams();
  const workspaceId = params.workspaceId as string;

  useEffect(() => {
    router.replace(`/workspace/${workspaceId}/brand-hub?tab=team`);
  }, [router, workspaceId]);

  return (
    <div className="flex items-center justify-center h-full w-full">
      <BrandedLoading />
    </div>
  );
}
