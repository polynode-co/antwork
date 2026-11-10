'use client';

import { useTranslations } from 'next-intl';

/**
 * Under Connect Instagram: which sign-in that button uses, and the other one.
 *
 * Connect Instagram signs in through Facebook (Meta's Unified Login, the
 * setup Meta keeps developing), whose screen asks for a Meta Business
 * portfolio. Anyone without one, or with one they won't use (ad
 * restrictions), connects with Instagram's own login instead, which needs only
 * a Professional account. Shown up front so they never have to fail first
 * (Iker, 2026-11-10); a return without an account also switches the next try
 * automatically (`preferInstagramLoginNext`).
 */
export function InstagramLoginChoice({ onChoose, disabled }: { onChoose: () => void; disabled?: boolean }) {
  const t = useTranslations('socials.addNetwork');
  return (
    <div className="flex flex-col gap-1.5 font-sans text-[12.5px] leading-[1.55] text-ink-soft">
      <p>{t('instagramViaFacebook')}</p>
      <p>
        {t('instagramOwnLoginLead')}{' '}
        <button
          type="button"
          onClick={onChoose}
          disabled={disabled}
          className="font-semibold text-ink underline underline-offset-2 hover:text-flame disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('instagramOwnLoginCta')}
        </button>
        . {t('instagramOwnLoginBody')}
      </p>
    </div>
  );
}
