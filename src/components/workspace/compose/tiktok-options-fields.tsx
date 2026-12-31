'use client'

import React from 'react'
import { useTranslations } from 'next-intl'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { cn } from '@/lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import { PlatformOptionField, PlatformOptionLabel, PlatformOptionNote, PlatformOptionToggle } from './platform-option'
import type { TikTokComposerCreatorInfo } from './use-tiktok-creator-info'

/**
 * One TikTok account's posting choices: who posts, who can see it (no
 * default), the interactions (off until turned on, and locked when the creator
 * turned them off in TikTok), the commercial disclosure, and the consent copy.
 *
 * This is the panel TikTok's Direct Post guidelines govern. It is one component
 * so that every place a person answers these (the composer's Options, and the
 * Drafts tab's "Schedule into free slots" for a batch, #3053) shows the same
 * fields, wording and rules, and a change to one cannot leave the other
 * behind. Rendered inside the caller's own section head.
 */
export function TiktokOptionsFields({
  config,
  creatorInfo,
  loading = false,
  failed = false,
  onRetry,
  onChange,
  isReadOnly = false,
  photoPost = false,
  reuseVia,
}: {
  config: TikTokPostConfig
  creatorInfo: TikTokComposerCreatorInfo | undefined
  loading?: boolean
  failed?: boolean
  onRetry: () => void
  /** A change to merge into the config. Absent on a surface that only shows them. */
  onChange?: (change: TikTokPostConfig) => void
  isReadOnly?: boolean
  /** The post is photos: TikTok has no Duet or Stitch on them, so neither is asked. */
  photoPost?: boolean
  /** Which surface the "use my last settings" tap is counted under. */
  reuseVia: 'composer_reuse' | 'bulk_reuse'
}) {
  const t = useTranslations('compose.actions')
  const privacyOptions = creatorInfo?.privacyLevelOptions || []
  // No default. TikTok requires the creator to choose from the
  // options it returns, and there is no value that is safe to
  // assume — an unaudited app is only allowed SELF_ONLY.
  const privacyLevel = config.privacyLevel
  // Opt-in: TikTok's guidelines forbid any interaction being
  // checked by default.
  const interactions = ([
    { key: 'allowComments', label: t('allowComments'), disabledByCreator: creatorInfo?.commentDisabled, hint: t('tooltips.tiktokAllowComments'), offHint: t('tooltips.tiktokCommentsOffByCreator') },
    { key: 'allowDuet', label: t('allowDuet'), disabledByCreator: creatorInfo?.duetDisabled, hint: t('tooltips.tiktokAllowDuet'), offHint: t('tooltips.tiktokDuetOffByCreator') },
    { key: 'allowStitch', label: t('allowStitch'), disabledByCreator: creatorInfo?.stitchDisabled, hint: t('tooltips.tiktokAllowStitch'), offHint: t('tooltips.tiktokStitchOffByCreator') },
  ] as const).filter((item) => !photoPost || item.key === 'allowComments')
  const brandedNotPrivate = config.brandedContent === true && privacyLevel === 'SELF_ONLY'
  const sendToApp = config.sendToApp === true

  const privacyHint =
    privacyLevel === 'PUBLIC_TO_EVERYONE' ? t('tooltips.tiktokPrivacyPublic')
      : privacyLevel === 'MUTUAL_FOLLOW_FRIENDS' ? t('tooltips.tiktokPrivacyFriends')
      : privacyLevel === 'FOLLOWER_OF_CREATOR' ? t('tooltips.tiktokPrivacyFollowers')
      : privacyLevel === 'SELF_ONLY' ? t('tooltips.tiktokPrivacyPrivate')
      : null

  return (
    <>
      {/* TikTok's sharing guidelines: show the creator's current
          nickname, from creator info rather than the name saved
          at connect time, so they see which account posts. */}
      {creatorInfo?.nickname && (
        <div className="flex items-center gap-2.5">
          {creatorInfo.avatarUrl && (
            // A signed, short-lived TikTok CDN URL: not a host
            // next/image is configured for, and not worth caching.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={creatorInfo.avatarUrl}
              alt=""
              className="h-7 w-7 shrink-0 rounded-full border border-rule object-cover"
            />
          )}
          <span className="font-sans text-[13px] text-ink">
            {t('tiktokPostingAs', { nickname: creatorInfo.nickname })}
          </span>
        </div>
      )}

      {/* The other way a TikTok post goes (`TIKTOK_SEND_TO_APP`): it lands
          in the creator's TikTok app, where they add a sound, a video's
          caption and every choice below, then post it. Off unless turned on;
          with it on, none of the Direct Post choices is asked. */}
      <PlatformOptionToggle
        label={t('tiktokSendToApp')}
        hint={t('tooltips.tiktokSendToApp')}
        checked={sendToApp}
        disabled={isReadOnly}
        onCheckedChange={(checked) => {
          if (onChange) onChange({ sendToApp: checked })
        }}
      />
      {sendToApp ? (
        <PlatformOptionNote>{t('tiktokSendToAppNote')}</PlatformOptionNote>
      ) : (
        <>
      {/* One tap, never preselected (2026-10-30): the account's last
          answers that still apply fill every choice on a press. */}
      {creatorInfo?.lastSettings && !isReadOnly && onChange && (
        <button
          type="button"
          className="self-start font-sans text-[13px] font-medium text-ink underline underline-offset-2"
          onClick={() => {
            onChange(creatorInfo.lastSettings!)
            trackEvent(EVENTS.TIKTOK_SETTINGS_CONFIRMED, { via: reuseVia, caller: 'web' })
          }}
        >
          {t('tiktokUseLastSettings')}
        </button>
      )}

      <PlatformOptionField label={t('whoCanSeeThis')} hint={privacyHint}>
        <Select
          value={privacyLevel || ''}
          onValueChange={(value) => {
            if (onChange) {
              onChange({ privacyLevel: value })
            }
          }}
          disabled={isReadOnly || privacyOptions.length === 0}
        >
          <SelectTrigger
            data-options-field="tiktok-audience"
            className={cn(
              (isReadOnly || privacyOptions.length === 0) && 'opacity-50 cursor-not-allowed'
            )}
          >
            <SelectValue placeholder={
              loading ? t('loadingTiktokOptions')
                : failed ? t('tiktokOptionsError')
                : t('choosePrivacy')
            } />
          </SelectTrigger>
          <SelectContent>
            {privacyOptions.map((option: string) => (
              <SelectItem key={option} value={option}>
                {option === 'PUBLIC_TO_EVERYONE' ? t('privacyPublic')
                  : option === 'MUTUAL_FOLLOW_FRIENDS' ? t('privacyFriends')
                  : option === 'FOLLOWER_OF_CREATOR' ? t('privacyFollowers')
                  : option === 'SELF_ONLY' ? t('privacyPrivate')
                  : option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PlatformOptionField>

      {failed && (
        <PlatformOptionNote tone="warning">
          {t('tiktokOptionsError')}{' '}
          <button
            type="button"
            className="underline underline-offset-2 font-medium disabled:opacity-50"
            onClick={onRetry}
            disabled={loading}
          >
            {t('tiktokOptionsRetry')}
          </button>
        </PlatformOptionNote>
      )}

      {/* TikTok's guidelines: a setting the creator turned off in
          their account cannot be turned back on from here, so the
          switch is disabled rather than silently ignored. */}
      {interactions.map(item => (
        <PlatformOptionToggle
          key={item.key}
          label={item.label}
          hint={item.disabledByCreator ? item.offHint : item.hint}
          checked={config[item.key] === true && !item.disabledByCreator}
          disabled={isReadOnly || item.disabledByCreator}
          onCheckedChange={(checked) => {
            if (onChange) {
              onChange({ [item.key]: checked })
            }
          }}
        />
      ))}

      <div className="h-px w-full bg-rule" />

      {/* Commercial content disclosure. TikTok requires these to
          be declared, and the consequence of getting one wrong is
          theirs to enforce — so each says what it means on screen
          rather than behind a hover. */}
      <PlatformOptionLabel description={t('tiktokDisclosureSub')}>
        {t('tiktokDisclosure')}
      </PlatformOptionLabel>

      <div className="flex flex-col gap-3.5">
        <PlatformOptionToggle
          label={t('tiktokBrandedContent')}
          hint={t('tooltips.tiktokBrandedContent')}
          checked={config.brandedContent === true}
          disabled={isReadOnly}
          onCheckedChange={(checked) => {
            if (onChange) {
              onChange({ brandedContent: checked })
            }
          }}
        />
        <PlatformOptionToggle
          label={t('tiktokBrandOrganic')}
          hint={t('tooltips.tiktokBrandOrganic')}
          checked={config.brandOrganic === true}
          disabled={isReadOnly}
          onCheckedChange={(checked) => {
            if (onChange) {
              onChange({ brandOrganic: checked })
            }
          }}
        />
        <PlatformOptionToggle
          label={t('tiktokAiGenerated')}
          hint={t('tooltips.tiktokAiGenerated')}
          checked={config.aiGenerated === true}
          disabled={isReadOnly}
          onCheckedChange={(checked) => {
            if (onChange) {
              onChange({ aiGenerated: checked })
            }
          }}
        />
      </div>

      {/* Branded content cannot be private — TikTok's Branded
          Content Policy. Stated where the conflict is, not as a
          publish-time failure. */}
      {brandedNotPrivate && (
        <PlatformOptionNote tone="warning">
          {t('tiktokBrandedNotPrivate')}
        </PlatformOptionNote>
      )}

      {/* Consent copy TikTok's guidelines require to be shown
          before posting. Branded content (a paid partnership)
          adds the Branded Content Policy; promoting your own
          brand keeps the Music Usage wording alone, as TikTok's
          guidelines word it (`TIKTOK_DECLARATION`). */}
      <PlatformOptionNote>
        {config.brandedContent === true ? t('tiktokConsentBranded') : t('tiktokConsent')}
      </PlatformOptionNote>
        </>
      )}
    </>
  )
}
