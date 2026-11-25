'use client';

import { useTranslations } from 'next-intl';
import { ArrowUpRight } from 'lucide-react';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { PLATFORM_BRAND } from '@/components/socials/platform-brand';
import { YOUTUBE_CREATE_CHANNEL_URL } from '@/lib/socials/youtube-channel-recovery';
import {
  ConnectRecoveryPanel,
  RecoveryStep,
  recoveryActionsClass,
  recoveryLinkClass,
  recoveryListClass,
} from '@/components/socials/connect-recovery-panel';

/**
 * YouTube found no channel on the Google account the user picked
 * (`no_channel_found`). The panel that replaces the toast.
 *
 * It was "No YouTube channel found. Please ensure you have a YouTube channel."
 * for eight seconds, which names the problem and neither way out. There are
 * two: the user picked the wrong Google account of several (the connect always
 * shows Google's account chooser, `prompt=select_account`, so connecting again
 * is the fix), or the account genuinely has no channel yet, which is a free
 * minute at YouTube's own create-channel page. A channel on a Brand Account is
 * a third case of the first: it appears as its own entry in Google's list.
 * A channel shared through YouTube Studio's channel permissions never does:
 * Google keeps the YouTube APIs from invited Managers and Editors
 * (support.google.com/youtube/answer/9481328), so the owner has to sign in.
 */
export function YouTubeChannelRecovery({
  onRetry,
  onDismiss,
}: {
  onRetry: () => void;
  onDismiss: () => void;
}) {
  const t = useTranslations('socials.youtubeRecovery');

  return (
    <ConnectRecoveryPanel
      id="youtube-recovery"
      logo={PLATFORM_BRAND.youtube.logo}
      title={t('title')}
      body={t('body')}
      dismissLabel={t('dismiss')}
      onDismiss={onDismiss}
    >
      <ol className={recoveryListClass}>
        <RecoveryStep title={t('otherAccount.title')}>{t('otherAccount.body')}</RecoveryStep>
        <RecoveryStep title={t('sharedChannel.title')}>{t('sharedChannel.body')}</RecoveryStep>
        <RecoveryStep title={t('noChannel.title')}>
          {t('noChannel.body')}{' '}
          <a href={YOUTUBE_CREATE_CHANNEL_URL} target="_blank" rel="noopener noreferrer" className={recoveryLinkClass}>
            {t('noChannel.link')}
            <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        </RecoveryStep>
      </ol>

      <div className={recoveryActionsClass}>
        <button type="button" className={raisedButtonClass('primary', 'sm')} onClick={onRetry}>
          {t('retry')}
        </button>
      </div>
    </ConnectRecoveryPanel>
  );
}
