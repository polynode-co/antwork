'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale } from 'next-intl';
import { useAuth } from '@/components/auth/auth-context';
import { PlanUpgradeDialog } from './plan-upgrade-dialog';

/**
 * `/pricing?start=pro`, where the trial emails and the AI's upgrade link land.
 * Signed in, it opens the upgrade dialog; signed out, it signs in first and
 * comes back here. Renders nothing without the param.
 */
function Starter() {
  const params = useSearchParams();
  const locale = useLocale();
  const { user, loading } = useAuth();
  const wanted = params.get('start') === 'pro';
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!wanted || loading) return;
    if (!user) {
      const prefix = locale === 'en' ? '' : `/${locale}`;
      const back = `${prefix}/pricing?start=pro`;
      window.location.assign(`${prefix}/login?returnUrl=${encodeURIComponent(back)}`);
      return;
    }
    setOpen(true);
  }, [wanted, loading, user, locale]);

  if (!wanted || !user) return null;
  return <PlanUpgradeDialog open={open} onOpenChange={setOpen} reason="trial" returnPath="/home" />;
}

export function ProCheckoutStarter() {
  return (
    <Suspense fallback={null}>
      <Starter />
    </Suspense>
  );
}
