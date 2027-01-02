'use client';

import { useTranslations } from 'next-intl';
import { ArrowUpRight } from 'lucide-react';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { FACEBOOK_CREATE_PAGE_URL } from '@/lib/socials/facebook-page-recovery';
import { pageNamesLine } from '@/lib/socials/facebook-callback-pages';
import { connectGuideHref, type ConnectGuideSection } from '@/lib/socials/connect-guides';
import {
  ConnectRecoveryPanel,
  RecoveryStep,
  recoveryActionsClass,
  recoveryLinkClass,
  recoveryListClass,
  recoverySecondaryClass,
} from '@/components/socials/connect-recovery-panel';

export type FacebookNoPagesReason = 'no_facebook_pages' | 'no_facebook_pages_retry_business';
/**
 * `declined`: Meta answered the dialog with `access_denied` (#3055). It need
 * not be a real no: someone can "decline" and still connect on a later try.
 * Meta ends the dialog that
 * way when the user presses Edit settings and stops at the Business portfolio
 * or Page step, or unticks a permission. So instead of a "cancelled" toast,
 * the panel says what to pick before the retry.
 */
export type FacebookRecoveryReason = FacebookNoPagesReason | 'declined' | 'no_new_page' | 'pages_lost';

/** Where each outcome's "Read the guide" lands in the Facebook connect guide. */
const GUIDE_SECTION: Record<FacebookRecoveryReason, ConnectGuideSection<'facebook'>> = {
  declined: 'not-finished',
  no_new_page: 'no-new-page',
  pages_lost: 'edit-settings',
  no_facebook_pages: 'no-pages',
  no_facebook_pages_retry_business: 'business-portfolio',
};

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
 * Two shapes, by what has already been tried:
 *
 * - `no_facebook_pages_retry_business`: we asked for the plain page scopes. A
 *   Page owned by a Meta Business portfolio is invisible to `/me/accounts`
 *   without `business_management`, so the retry, with business access, is the
 *   main control.
 *   Since 2026-11-06 the callback continues into business access by itself
 *   instead, so this shape is for old links and in-flight states only.
 * - `no_facebook_pages`: business access was already granted and Facebook still
 *   listed no Page. Another connect comes back the same, so the panel
 *   leads with making a Page, as three steps, and the retry is a quiet "I've
 *   created one" link that only helps after step 1.
 */
export function FacebookPageRecovery({
  reason,
  lostPages = [],
  onRetry,
  onDismiss,
}: {
  reason: FacebookRecoveryReason;
  /** `pages_lost`: the names of the Pages the grant cut off. */
  lostPages?: readonly string[];
  onRetry: (options: { businessAccess: boolean }) => void;
  onDismiss: () => void;
}) {
  const t = useTranslations('socials.facebookRecovery');
  const guideHref = connectGuideHref('facebook', GUIDE_SECTION[reason]);
  const createPageLink = (label: string, className: string) => (
    <a href={FACEBOOK_CREATE_PAGE_URL} target="_blank" rel="noopener noreferrer" className={className}>
      {label}
      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
    </a>
  );

  if (reason === 'declined') {
    return (
      <ConnectRecoveryPanel
        id="facebook-recovery"
        logo={PLATFORM_BRAND.facebook.logo}
        title={t('declined.title')}
        body={t('declined.body')}
        dismissLabel={t('dismiss')}
        onDismiss={onDismiss}
        guideHref={guideHref}
      >
        <ol className={`${recoveryListClass} list-decimal pl-[45px]`}>
          <RecoveryStep>{t('declined.step1')}</RecoveryStep>
          <RecoveryStep>{t('declined.step2')}</RecoveryStep>
          <RecoveryStep>{t('declined.step3')}</RecoveryStep>
        </ol>
        <p className="pl-[29px] font-sans text-[12px] leading-[1.5] text-ink-muted">
          {t('declined.noPage')} {createPageLink(t('noPage.link'), recoveryLinkClass)}
        </p>
        <div className={recoveryActionsClass}>
          {/* Business access, like the no-Pages retry: Business Login always
              shows Meta's portfolio and Page picker, the steps above. */}
          <button type="button" className={raisedButtonClass('primary', 'sm')} onClick={() => onRetry({ businessAccess: true })}>
            {t('declined.retry')}
          </button>
        </div>
      </ConnectRecoveryPanel>
    );
  }

  // The grant cut off Pages connected before (`facebook-lost-pages.ts`).
  if (reason === 'pages_lost') {
    const values = { count: lostPages.length, pages: pageNamesLine(lostPages) };
    return (
      <ConnectRecoveryPanel
        id="facebook-recovery"
        logo={PLATFORM_BRAND.facebook.logo}
        title={t('pagesLost.title', values)}
        body={t('pagesLost.body', values)}
        dismissLabel={t('dismiss')}
        onDismiss={onDismiss}
        guideHref={guideHref}
      >
        <ol className={`${recoveryListClass} list-decimal pl-[45px]`}>
          <RecoveryStep>{t('pagesLost.step1')}</RecoveryStep>
          <RecoveryStep>{t('pagesLost.step2')}</RecoveryStep>
        </ol>
        <div className={recoveryActionsClass}>
          <button type="button" className={raisedButtonClass('primary', 'sm')} onClick={() => onRetry({ businessAccess: true })}>
            {t('pagesLost.retry')}
          </button>
        </div>
      </ConnectRecoveryPanel>
    );
  }

  // A connect to add a Page that came back with only the Pages already here
  // (`facebook_no_new_page`). Either the Page was not ticked in Meta's list,
  // or this Facebook profile cannot grant it.
  if (reason === 'no_new_page') {
    return (
      <ConnectRecoveryPanel
        id="facebook-recovery"
        logo={PLATFORM_BRAND.facebook.logo}
        title={t('noNewPage.title')}
        body={t('noNewPage.body')}
        dismissLabel={t('dismiss')}
        onDismiss={onDismiss}
        guideHref={guideHref}
      >
        <ol className={recoveryListClass}>
          <RecoveryStep title={t('noNewPage.unticked.title')}>{t('noNewPage.unticked.body')}</RecoveryStep>
          <RecoveryStep title={t('noNewPage.noAccess.title')}>{t('noNewPage.noAccess.body')}</RecoveryStep>
        </ol>
        <div className={recoveryActionsClass}>
          {/* Business access, like the other retries: Business Login shows
              Meta's portfolio and Page picker, where the missing Page can be
              ticked. */}
          <button type="button" className={raisedButtonClass('primary', 'sm')} onClick={() => onRetry({ businessAccess: true })}>
            {t('noNewPage.retry')}
          </button>
        </div>
      </ConnectRecoveryPanel>
    );
  }

  if (reason === 'no_facebook_pages') {
    return (
      <ConnectRecoveryPanel
        id="facebook-recovery"
        logo={PLATFORM_BRAND.facebook.logo}
        title={t('stillNone.title')}
        body={t('stillNone.body')}
        dismissLabel={t('dismiss')}
        onDismiss={onDismiss}
        guideHref={guideHref}
      >
        <ol className={`${recoveryListClass} list-decimal pl-[45px]`}>
          <RecoveryStep>{t('stillNone.step1')}</RecoveryStep>
          <RecoveryStep>{t('stillNone.step2')}</RecoveryStep>
          <RecoveryStep>{t('stillNone.step3')}</RecoveryStep>
        </ol>
        <p className="pl-[29px] font-sans text-[12px] leading-[1.5] text-ink-muted">{t('stillNone.someoneElse')}</p>
        <div className={recoveryActionsClass}>
          {createPageLink(t('noPage.link'), raisedButtonClass('primary', 'sm', 'gap-1'))}
          {/* Business access stays on: it is already granted, and dropping it
              would hide a portfolio Page again. */}
          <button type="button" className={recoverySecondaryClass} onClick={() => onRetry({ businessAccess: true })}>
            {t('stillNone.retry')}
          </button>
        </div>
      </ConnectRecoveryPanel>
    );
  }

  return (
    <ConnectRecoveryPanel
      id="facebook-recovery"
      logo={PLATFORM_BRAND.facebook.logo}
      title={t('title')}
      body={t('body')}
      dismissLabel={t('dismiss')}
      onDismiss={onDismiss}
        guideHref={guideHref}
    >
      <ol className={recoveryListClass}>
        <RecoveryStep title={t('noPage.title')}>
          {t('noPage.body')} {createPageLink(t('noPage.link'), recoveryLinkClass)}
        </RecoveryStep>
        <RecoveryStep title={t('hasPage.title')}>{t('hasPage.body')}</RecoveryStep>
        <RecoveryStep title={t('business.title')}>{t('business.body')}</RecoveryStep>
      </ol>

      <div className={recoveryActionsClass}>
        {/* Business access is the only retry. A plain retry re-sends the
            grant Meta already holds, so it comes straight back with the same
            zero Pages unless the user finds "Edit settings" on Meta's screen,
            so a plain retry from this panel loops back to the same code and
            never reaches the business-access outcome. Business Login
            always shows Meta's asset picker, so it also covers the user who
            simply did not tick their Page the first time. */}
        <button
          type="button"
          className={raisedButtonClass('primary', 'sm')}
          onClick={() => onRetry({ businessAccess: true })}
        >
          {t('retry')}
        </button>
      </div>
    </ConnectRecoveryPanel>
  );
}
