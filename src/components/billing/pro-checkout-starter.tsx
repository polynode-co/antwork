'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale } from 'next-intl';
import { useAuth } from '@/components/auth/auth-context';
import { PlanUpgradeDialog } from './plan-upgrade-dialog';

/**
 * `/pricing?start=pro` (or `start=builder` / `start=business`), where the trial
 * emails, the pricing cards and the AI's upgrade link land. Signed in, it
 * opens the upgrade dialog; signed out, it signs in first and comes back
 * here. Renders nothing without the param.
 */
function Starter() {
  const params = useSearchParams();
  const locale = useLocale();
  const { user, loading } = useAuth();
  const start = params.get('start');
  const wanted = start === 'pro' || start === 'builder' || start === 'business';
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!wanted || loading) return;
    if (!user) {
      const prefix = locale === 'en' ? '' : `/${locale}`;
      const back = `${prefix}/pricing?start=${start}`;
      window.location.assign(`${prefix}/login?returnUrl=${encodeURIComponent(back)}`);
      return;
    }
    setOpen(true);
  }, [wanted, loading, user, locale]);

  if (!wanted || !user) return null;
  return (
    <PlanUpgradeDialog
      open={open}
      onOpenChange={setOpen}
      reason="trial"
      returnPath="/home"
      initialPlan={start === 'business' ? 'business' : 'builder'}
    />
  );
}

export function ProCheckoutStarter() {
  return (
    <Suspense fallback={null}>
      <Starter />
    </Suspense>
  );
}
