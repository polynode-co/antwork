'use client';

import { useTranslations } from 'next-intl';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { connectGuideHref } from '@/lib/socials/connect-guides';
import {
  ConnectRecoveryPanel,
  RecoveryStep,
  recoveryActionsClass,
  recoveryListClass,
  recoverySecondaryClass,
} from '@/components/socials/connect-recovery-panel';

/**
 * Instagram declined in Facebook's dialog (Unified Login), #3067: see
 * `src/lib/socials/instagram-decline-guide.ts` for the reasoning.
 *
 * Two ways on, both in the open. The main one is Instagram's own login,
 * which needs a Professional account but no Facebook Page or Business
 * portfolio, the steps a connect can stall at. The other is Facebook's dialog again,
 * with the steps it asks for.
 *
 * `creatorReads`: the declined connect was "Reconnect with Facebook login",
 * whose point (reading other creators) Instagram's own login cannot give, so
 * Facebook's dialog again is the only way on it offers (#496).
 */
export function InstagramDeclineRecovery({
  creatorReads = false,
  onInstagramLogin,
  onFacebookAgain,
  onDismiss,
}: {
  creatorReads?: boolean;
  onInstagramLogin: () => void;
  onFacebookAgain: () => void;
  onDismiss: () => void;
}) {
  const t = useTranslations('socials.instagramDeclineRecovery');
  const steps = (
    <ol className={`${recoveryListClass} list-decimal pl-[45px]`}>
      <RecoveryStep>{t('step1')}</RecoveryStep>
      <RecoveryStep>{creatorReads ? t('creatorReadsStep2') : t('step2')}</RecoveryStep>
      <RecoveryStep>{t('step3')}</RecoveryStep>
    </ol>
  );
  if (creatorReads) {
    return (
      <ConnectRecoveryPanel
        id="instagram-decline-recovery"
        logo={PLATFORM_BRAND.instagram.logo}
        title={t('creatorReadsTitle')}
        body={t('creatorReadsBody')}
        dismissLabel={t('dismiss')}
        onDismiss={onDismiss}
        guideHref={connectGuideHref('instagram', 'facebook-not-finished')}
      >
        {steps}
        <div className={recoveryActionsClass}>
          <button type="button" className={raisedButtonClass('primary', 'sm')} onClick={onFacebookAgain}>
            {t('facebookAgain')}
          </button>
        </div>
      </ConnectRecoveryPanel>
    );
  }
  return (
    <ConnectRecoveryPanel
      id="instagram-decline-recovery"
      logo={PLATFORM_BRAND.instagram.logo}
      title={t('title')}
      body={t('body')}
      dismissLabel={t('dismiss')}
      onDismiss={onDismiss}
      guideHref={connectGuideHref('instagram', 'facebook-not-finished')}
    >
      <div className={recoveryActionsClass}>
        <button type="button" className={raisedButtonClass('primary', 'sm')} onClick={onInstagramLogin}>
          {t('instagramLogin')}
        </button>
      </div>
      <p className="pl-[29px] font-sans text-[12px] leading-[1.5] text-ink-muted">{t('facebookIntro')}</p>
      {steps}
      <div className={recoveryActionsClass}>
        <button type="button" className={recoverySecondaryClass} onClick={onFacebookAgain}>
          {t('facebookAgain')}
        </button>
      </div>
    </ConnectRecoveryPanel>
  );
}
