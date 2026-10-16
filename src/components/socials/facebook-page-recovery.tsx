'use client';

import { useEffect, useRef } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { ArrowUpRight, X } from 'lucide-react';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { FACEBOOK_CREATE_PAGE_URL } from '@/lib/socials/facebook-page-recovery';

export type FacebookNoPagesReason = 'no_facebook_pages' | 'no_facebook_pages_retry_business';

/**
 * Facebook came back with zero Pages. The panel that replaces the toast.
 *
 * A toast was the wrong shape for this. The fix is never "try again": it is
 * either go and make a Page (someone who reaches this may have only a personal profile,
 * which Meta has not let any tool publish to since 2018), or connect
 * again and actually tick the Page in Meta's "choose Pages" step. Both need a
 * link and a sentence of instruction, and a toast that disappears in twelve
 * seconds cannot hold either. So it stays until dismissed, with each way out as
 * a control.
 *
 * `no_facebook_pages_retry_business` additionally offers business access: we
 * ask for the plain page scopes first, and a Page owned by a Meta Business
 * portfolio is invisible to `/me/accounts` without `business_management`.
 * `no_facebook_pages` is the same panel once business access has already been
 * granted, so its retry keeps it on.
 */
export function FacebookPageRecovery({
  reason,
  onRetry,
  onDismiss,
}: {
  reason: FacebookNoPagesReason;
  onRetry: (options: { businessAccess: boolean }) => void;
  onDismiss: () => void;
}) {
  const t = useTranslations('socials.facebookRecovery');
  const ref = useRef<HTMLDivElement | null>(null);
  const offerBusiness = reason === 'no_facebook_pages_retry_business';

  // The callback lands on Connections, where this sits below the AI step and
  // can be off screen. The toast it replaces was always visible, so bring the
  // panel into view once. An instant `scrollTop` on the nearest scrolling
  // ancestor, not `scrollIntoView`: the Connections scrollport sits under an
  // `overflow-hidden` shell that stops `scrollIntoView` (see `goToPicker`).
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let scroller: HTMLElement | null = node.parentElement;
    while (scroller) {
      const overflowY = getComputedStyle(scroller).overflowY;
      if ((overflowY === 'auto' || overflowY === 'scroll') && scroller.scrollHeight > scroller.clientHeight) break;
      scroller = scroller.parentElement;
    }
    if (scroller) {
      const offset =
        node.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      scroller.scrollTop = Math.max(0, offset - 24);
    }
    node.focus({ preventScroll: true });
  }, []);

  return (
    <div
      ref={ref}
      role="alert"
      tabIndex={-1}
      aria-labelledby="facebook-recovery-title"
      className="relative mb-4 flex flex-col gap-3 py-3.5 pl-3 pr-10 bg-flame-tint border-l-[3px] border-l-flame border-y border-r border-y-rule border-r-rule rounded-r-[4px] outline-none"
    >
      <button
        type="button"
        onClick={onDismiss}
        aria-label={t('dismiss')}
        className="absolute top-2.5 right-2.5 p-1 text-ink-muted hover:text-ink"
      >
        <X className="w-4 h-4" aria-hidden="true" />
      </button>

      <div className="flex items-start gap-[11px]">
        <Image
          src={PLATFORM_BRAND.facebook.logo}
          alt=""
          width={18}
          height={18}
          className="object-contain w-[18px] h-[18px] shrink-0 mt-[1px]"
          unoptimized
        />
        <div className="flex-1 min-w-0 flex flex-col gap-[3px]">
          <p id="facebook-recovery-title" className="font-sans text-[13.5px] font-semibold text-ink">
            {t('title')}
          </p>
          <p className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">{t('body')}</p>
        </div>
      </div>

      <ol className="flex flex-col gap-2 pl-[29px]">
        <li className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">
          <span className="font-semibold text-ink">{t('noPage.title')}</span> {t('noPage.body')}{' '}
          <a
            href={FACEBOOK_CREATE_PAGE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 font-semibold text-ink underline underline-offset-2 decoration-flame hover:text-flame"
          >
            {t('noPage.link')}
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </li>
        <li className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">
          <span className="font-semibold text-ink">{t('hasPage.title')}</span> {t('hasPage.body')}
        </li>
        {offerBusiness && (
          <li className="font-sans text-[12.5px] leading-[1.5] text-ink-soft">
            <span className="font-semibold text-ink">{t('business.title')}</span> {t('business.body')}
          </li>
        )}
      </ol>

      <div className="flex flex-wrap items-center gap-2.5 pl-[29px]">
        {/* Business access is the primary retry whenever it is on offer. A plain
            retry re-sends the grant Meta already holds, so it comes straight
            back with the same zero Pages unless the user finds "Edit access"
            on Meta's screen. That is what happened in prd: a
            user who reached this panel clicked the plain retry, got zero Pages
            again five seconds later, and never tried business access. Business
            Login always shows Meta's asset picker, so it also covers the user
            who simply did not tick their Page the first time. */}
        <button
          type="button"
          className={raisedButtonClass('primary', 'sm')}
          onClick={() => onRetry({ businessAccess: true })}
        >
          {offerBusiness ? t('business.action') : t('retry')}
        </button>
        {offerBusiness && (
          <button
            type="button"
            className={raisedButtonClass('neutral', 'sm')}
            onClick={() => onRetry({ businessAccess: false })}
          >
            {t('retry')}
          </button>
        )}
      </div>
    </div>
  );
}
