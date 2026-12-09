'use client';

import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { connectGuideHref, hasConnectGuide } from '@/lib/socials/connect-guides';
import {
  ConnectRecoveryPanel,
  recoveryActionsClass,
  recoverySecondaryClass,
} from '@/components/socials/connect-recovery-panel';

/**
 * A connect or reconnect came back with an account other than the one the
 * person meant to add. It is an outcome to act on, not news, so it sits on
 * Connections above the accounts until dismissed, until a connect starts, or
 * until the page is left: short, with one main action and at most one quiet
 * second one.
 */
export type AccountSwitchNotice =
  /** Instagram handed back the account already connected. `viaFacebook`:
   *  that happened on Facebook's own list, so the next step is ticking. */
  | { kind: 'instagram_already'; handle: string; viaFacebook: boolean }
  /** TikTok handed back the account already connected. */
  | { kind: 'tiktok_already'; handle: string }
  /** A reconnect came back signed in as another account; nothing changed. */
  | {
      kind: 'reconnect_wrong_account';
      platform: string;
      /** The provider's display name, for the title. */
      platformName: string;
      signedInAs: string;
      needs: string;
      /** The account to reconnect; without it there is no reconnect button. */
      targetId: string | null;
      /** Instagram kept the account that came back, so it can be added. */
      addReturned: { session: string; addAs: string } | null;
      /** The provider shows a login screen (Instagram, Facebook); elsewhere
       *  the switch happens on the provider's site first. */
      loginScreen: boolean;
    };

export function AccountSwitchNoticePanel({
  notice,
  onDismiss,
  onChooseOnFacebook,
  onInstagramLoginAgain,
  onTikTokAgain,
  onAddReturned,
  onReconnect,
}: {
  notice: AccountSwitchNotice;
  onDismiss: () => void;
  onChooseOnFacebook: () => void;
  onInstagramLoginAgain: () => void;
  onTikTokAgain: () => void;
  onAddReturned: (session: string) => void;
  onReconnect: (accountId: string, needs: string, platform: string) => void;
}) {
  const t = useTranslations('socials.switchAccount');
  const primary = (label: string, onClick: () => void) => (
    <button type="button" className={raisedButtonClass('primary', 'sm')} onClick={onClick}>
      {label}
    </button>
  );
  const secondary = (label: string, onClick: () => void) => (
    <button type="button" className={`${recoverySecondaryClass} text-left`} onClick={onClick}>
      {label}
    </button>
  );

  let platform: string;
  let title: string;
  let body: string;
  let actions: ReactNode;
  // The connect guide's section, on Instagram and Facebook (`connect-guides.ts`).
  let guideHref: string | undefined;

  switch (notice.kind) {
    case 'instagram_already':
      platform = 'instagram';
      guideHref = connectGuideHref('instagram', 'already-connected');
      title = t('alreadyConnected', { handle: notice.handle });
      body = notice.viaFacebook
        ? t('instagramAlreadyViaFacebookBody', { handle: notice.handle })
        : t('instagramAlreadyBody');
      actions = (
        <>
          {primary(t('chooseOnFacebook'), onChooseOnFacebook)}
          {!notice.viaFacebook && secondary(t('tryInstagramLoginAgain'), onInstagramLoginAgain)}
        </>
      );
      break;
    case 'tiktok_already':
      platform = 'tiktok';
      title = t('alreadyConnected', { handle: notice.handle });
      body = t('tiktokAlreadyBody');
      actions = primary(t('connectAgain'), onTikTokAgain);
      break;
    case 'reconnect_wrong_account': {
      const { needs, targetId, addReturned } = notice;
      platform = notice.platform;
      if (hasConnectGuide(platform)) guideHref = connectGuideHref(platform, 'wrong-account');
      title = t('signedInAsTitle', { platform: notice.platformName, signedInAs: notice.signedInAs });
      body = addReturned
        ? t('signedInAsAddBody', { needs, signedInAs: notice.signedInAs })
        : notice.loginScreen
          ? t('reconnectWrongAccountDescription', { needs })
          : t('reconnectWrongAccountSwitchFirst', { needs, platform: notice.platformName });
      const reconnect = targetId ? () => onReconnect(targetId, needs, notice.platform) : null;
      actions = addReturned ? (
        <>
          {primary(t('addReturned', { addAs: addReturned.addAs }), () => onAddReturned(addReturned.session))}
          {reconnect && secondary(t('reconnectWithLogin', { needs }), reconnect)}
        </>
      ) : reconnect ? (
        primary(notice.loginScreen ? t('reconnectWithLogin', { needs }) : t('reconnectAgain', { needs }), reconnect)
      ) : null;
      break;
    }
  }

  const brand = PLATFORM_BRAND[platform as keyof typeof PLATFORM_BRAND] ?? PLATFORM_BRAND.instagram;
  return (
    <ConnectRecoveryPanel
      id="account-switch-notice"
      logo={brand.logo}
      title={title}
      body={body}
      dismissLabel={t('dismiss')}
      onDismiss={onDismiss}
      guideHref={guideHref}
    >
      {actions && <div className={recoveryActionsClass}>{actions}</div>}
    </ConnectRecoveryPanel>
  );
}
