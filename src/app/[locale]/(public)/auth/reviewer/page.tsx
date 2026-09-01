'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { signInWithCustomToken } from 'firebase/auth';

import { useRouter } from '@/i18n/routing';
import { auth } from '@/lib/firebase';
import { BrandedLoading } from '@/components/ui/branded-loading';

/**
 * Redeems a reviewer secret for a signed-in session. See the long note in
 * `src/app/api/auth/reviewer/route.ts` for why this exists.
 *
 * The whole point is that a reviewer completes this in one click with no email,
 * no Google account and no verification step, so there is deliberately nothing
 * to interact with here — it either lands them in the app or explains why not.
 */
function ReviewerContent() {
  const t = useTranslations('reviewerAccess');
  const router = useRouter();
  const searchParams = useSearchParams();
  const [failed, setFailed] = useState(false);
  const attempted = useRef(false);

  const redeem = useCallback(async (token: string) => {
    try {
      const response = await fetch('/api/auth/reviewer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });

      if (!response.ok) {
        setFailed(true);
        return;
      }

      const { customToken } = await response.json();
      await signInWithCustomToken(auth, customToken);
      router.push('/home');
    } catch {
      // error-reporting: log-only — the only failure modes are a wrong secret
      // and a disabled route, both of which are answered by the message below.
      setFailed(true);
    }
  }, [router]);

  // A missing token is derived at render rather than pushed through state — an
  // effect that setStates synchronously just to reach the same markup costs a
  // second render pass and trips react-hooks/set-state-in-effect.
  const token = searchParams.get('token');

  useEffect(() => {
    // Guard against React double-invoking effects in dev, which would spend the
    // request twice and race two sign-ins.
    if (!token || attempted.current) return;
    attempted.current = true;

    void redeem(token);
  }, [redeem, token]);

  if (!token || failed) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6">
        <div className="max-w-sm text-center">
          <h2 className="font-sans text-[18px] font-semibold text-ink">{t('failedTitle')}</h2>
          <p className="mt-2 font-sans text-[14px] text-ink-muted">{t('failedBody')}</p>
        </div>
      </div>
    );
  }

  return <BrandedLoading message={t('signingIn')} />;
}

export default function ReviewerAccessPage() {
  return (
    <Suspense fallback={<BrandedLoading />}>
      <ReviewerContent />
    </Suspense>
  );
}
