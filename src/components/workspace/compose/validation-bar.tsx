'use client'

import React from 'react'
import { AlertTriangle, Info, Image as ImageIcon, Pencil } from 'lucide-react'
import { SocialAccount } from '@/types/database'
import {
  validateTextForPlatform,
  getDerivedTitleWarning,
  type Platform
} from '@/lib/platforms/common/text-validations'
import {
  getPlatformSpecs,
  isMediaRequired,
  getRequiredMediaTypes,
  isTextRequired,
  detectMediaTypeFromPath
} from '@/lib/platforms/client'
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import { TIKTOK_PHOTO_MAX_IMAGES } from '@/lib/platforms/tiktok/photo'
import type { YouTubePostConfig } from '@/lib/platforms/youtube/config'
import { pinLinkProblem } from '@/lib/platforms/pinterest/pin-link'
import { supportsThreadChain, threadPartsProblem } from '@/lib/platforms/common/thread-chain'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'
import Image from 'next/image'
import { getPlatformLogo } from '@/lib/platform-utils'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { useVideoDurations } from '@/hooks/use-video-durations'

interface ValidationBarProps {
  text?: string // Legacy prop name
  content?: string // New prop name (alias for text)
  mediaUrls: string[]
  selectedPlatforms: string[] // Account IDs
  socialAccounts: SocialAccount[]
  onValidationChange?: (hasErrors: boolean) => void // Callback to report validation status
  onPlatformValidationsChange?: (validations: Record<string, boolean>) => void // Callback to report per-platform validation (accountId -> isValid)
  className?: string
  // Pinterest board validation
  pinterestBoardIds?: Record<string, string> // accountId -> boardId
  // Pinterest destination link: optional, but refused at publish when malformed.
  pinterestPinLinks?: Record<string, string> // accountId -> pinLink
  // X / Threads thread chains: every further part is held to the platform limit.
  threadParts?: Record<string, string[]> // accountId -> further parts
  // TikTok requires an explicit privacy choice per post; see the check below.
  tiktokConfigs?: Record<string, TikTokPostConfig> // accountId -> config
  /**
   * Longest video each TikTok creator may post, in seconds (accountId -> cap),
   * from TikTok's creator info. TikTok's sharing guidelines require a video over
   * the cap to be stopped here, before Post, not refused after it.
   */
  tiktokMaxDurationSec?: Record<string, number>
  // YouTube's derived-title notice is only true while the title IS derived.
  youtubeConfigs?: Record<string, YouTubePostConfig> // accountId -> config
  /**
   * The copy for one account, when it has been tailored away from the shared
   * body. Absent = that account uses the shared body, so validation reads the
   * same text it always did.
   */
  forkedTexts?: Record<string, string>
  /**
   * Jump to one account's tab, forking it if it is still on the shared text.
   *
   * The account tabs above the editor are the general way in. This is the
   * shortcut from a specific failure — "too long for X" has one good answer,
   * and it is a shorter version written for X.
   */
  onTailor?: (accountId: string) => void
}

interface PlatformValidation {
  platformId: string
  platformName: string
  displayName: string
  textValid: boolean
  textError?: string
  textCount: number
  textMax: number
  mediaValid: boolean
  mediaError?: string
  configValid?: boolean
  configError?: string
  /**
   * Set when the platform will cut a title out of the post body — YouTube only.
   * A notice, not an error: it never blocks publishing and does not affect
   * `overallValid`. It exists because the alternative is the author finding out
   * from YouTube.
   */
  titleNotice?: string
  overallValid: boolean
}

/**
 * The platform's real logo, the same one the To row and the account list use.
 * This was a hand-made badge per platform (an "in" on blue, an "f" on blue),
 * which made the counter row the only place the logos looked different.
 */
function PlatformMark({ platform, label }: { platform: string; label?: string }) {
  const logo = getPlatformLogo(platform.toLowerCase())
  if (!logo) return null
  return (
    <Image
      src={logo}
      alt={label ?? ''}
      width={12}
      height={12}
      className="w-[12px] h-[12px] object-contain shrink-0"
    />
  )
}

// Stable defaults to avoid infinite re-render loops from useMemo dependency changes
const STABLE_EMPTY_RECORD: Record<string, string> = {}
const STABLE_EMPTY_BOARD_IDS: Record<string, string> = {}
const STABLE_EMPTY_PIN_LINKS: Record<string, string> = {}
const STABLE_EMPTY_THREAD_PARTS: Record<string, string[]> = {}
const STABLE_EMPTY_FORKED_TEXTS: Record<string, string> = {}
const STABLE_EMPTY_TIKTOK_CONFIGS: Record<string, TikTokPostConfig> = {}
const STABLE_EMPTY_DURATION_CAPS: Record<string, number> = {}
const STABLE_EMPTY_YOUTUBE_CONFIGS: Record<string, YouTubePostConfig> = {}

export function ValidationBar({
  text,
  content,
  mediaUrls,
  selectedPlatforms,
  socialAccounts,
  onValidationChange,
  onPlatformValidationsChange,
  className,
  pinterestBoardIds = STABLE_EMPTY_BOARD_IDS,
  pinterestPinLinks = STABLE_EMPTY_PIN_LINKS,
  threadParts = STABLE_EMPTY_THREAD_PARTS,
  tiktokConfigs = STABLE_EMPTY_TIKTOK_CONFIGS,
  tiktokMaxDurationSec = STABLE_EMPTY_DURATION_CAPS,
  youtubeConfigs = STABLE_EMPTY_YOUTUBE_CONFIGS,
  forkedTexts = STABLE_EMPTY_FORKED_TEXTS,
  onTailor,
}: ValidationBarProps) {
  const t = useTranslations('compose.validation')

  // Use content if provided, otherwise fall back to text
  const textToValidate = content ?? text ?? ''

  // Only measured when a TikTok cap is known, so nothing loads otherwise.
  const videoDurations = useVideoDurations(
    Object.keys(tiktokMaxDurationSec).length > 0 ? mediaUrls : [],
  )
  const longestVideoSec = Math.max(0, ...Object.values(videoDurations))

  // Helper to check if image media is present
  const hasImageMedia = React.useCallback((urls: string[]): boolean => {
    return urls.some(url => {
      if (!url) return false
      try {
        const urlWithoutQuery = url.split('?')[0]
        let decodedUrl = urlWithoutQuery
        try {
          decodedUrl = decodeURIComponent(urlWithoutQuery)
        } catch {
          // error-reporting: log-only — an undecodable Storage path is used
          // as-is; the extension test below still runs.
          decodedUrl = urlWithoutQuery
        }
        const type = detectMediaTypeFromPath(decodedUrl)
        const hasImageExtension = /\.(jpg|jpeg|png|gif|webp|avif|bmp)(\?|$|%|&)/i.test(urlWithoutQuery) ||
                                 /\.(jpg|jpeg|png|gif|webp|avif|bmp)(\?|$|%|&)/i.test(decodedUrl) ||
                                 /\.(jpg|jpeg|png|gif|webp|avif|bmp)(\?|$|%|&)/i.test(url)
        return type === 'image' || hasImageExtension
      } catch {
        // error-reporting: log-only — falls through to the raw-string extension
        // test.
        return /\.(jpg|jpeg|png|gif|webp|avif|bmp)(\?|$|%|&)/i.test(url)
      }
    })
  }, [])

  // Helper to check if video media is present
  const hasVideoMedia = React.useCallback((urls: string[]): boolean => {
    return urls.some(url => {
      if (!url) return false
      try {
        const urlWithoutQuery = url.split('?')[0]
        let decodedUrl = urlWithoutQuery
        try {
          decodedUrl = decodeURIComponent(urlWithoutQuery)
        } catch {
          // error-reporting: log-only — an undecodable Storage path is used
          // as-is; the extension test below still runs.
          decodedUrl = urlWithoutQuery
        }
        const type = detectMediaTypeFromPath(decodedUrl)
        const hasVideoExtension = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(urlWithoutQuery) ||
                                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(decodedUrl) ||
                                 /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(url)
        return type === 'video' || hasVideoExtension
      } catch {
        // error-reporting: log-only — URL parsing failed, so fall back to
        // testing the raw string for a video extension.
        return /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$|%|&)/i.test(url)
      }
    })
  }, [])

  // Validate all selected platforms
  const validations = React.useMemo<PlatformValidation[]>(() => {
    if (selectedPlatforms.length === 0) {
      return []
    }

    const hasImage = hasImageMedia(mediaUrls)
    const hasVideo = hasVideoMedia(mediaUrls)

    return selectedPlatforms.map(platformId => {
      const account = socialAccounts.find(acc => acc.id === platformId)
      if (!account) {
        return {
          platformId,
          platformName: 'unknown',
          displayName: t('unknownPlatform'),
          textValid: true,
          textCount: 0,
          textMax: 0,
          mediaValid: true,
          overallValid: true,
        }
      }

      const platformName = account.platform.toLowerCase() as Platform
      const specs = getPlatformSpecs(platformName)
      // Two accounts on one network need telling apart. Everything here reads
      // "LinkedIn: text exceeds…" and with a personal profile and a company
      // page both selected that names neither of them.
      const platformLabel = specs?.displayName || account.accountName || account.platform
      const sharesPlatform = selectedPlatforms.some(otherId => {
        if (otherId === platformId) return false
        const other = socialAccounts.find(acc => acc.id === otherId)
        return other?.platform.toLowerCase() === platformName
      })
      const accountLabel = account.accountHandle || account.accountName || ''
      const displayName = sharesPlatform && accountLabel
        ? `${platformLabel} · ${accountLabel}`
        : platformLabel

      // Per account: a body tailored down to fit X passes there while the
      // shared 1,500-character version still passes on LinkedIn.
      const platformText = forkedTexts[platformId] ?? textToValidate

      // Empty text blocks every platform except the caption-optional ones
      // (TikTok), which publish a video with no caption.
      const textIsEmpty = !platformText || platformText.trim().length === 0

      // Validate text
      const textValidation = validateTextForPlatform(platformName, platformText)

      if (textIsEmpty && isTextRequired(platformName)) {
        textValidation.valid = false
        textValidation.error = t('postTextRequired')
      } else if (!textValidation.valid && textValidation.error) {
        textValidation.error = t('characterLimitExceeded', {
          platform: displayName,
          maxLength: textValidation.maxLength,
          characterCount: textValidation.characterCount,
          overBy: Math.max(0, textValidation.characterCount - textValidation.maxLength)
        })
      }

      // Validate media
      let mediaValid = true
      let mediaError: string | undefined

      // "Nothing attached" and "the wrong thing attached" are different
      // problems and used to read as the same sentence. A YouTube post with one
      // image said "requires a video to be attached" while the bar next to it
      // said "1 media", which is a contradiction the author has to resolve
      // themselves.
      const hasAnyMedia = mediaUrls.length > 0

      // The media rule comes from the platform, full stop. It used to be
      // overridden first by "is this account in the reels section", which was
      // the user answering a question no platform asks — the format is decided
      // from the file, not from a list you dropped the account into.
      if (isMediaRequired(platformName)) {
        const requiredTypes = getRequiredMediaTypes(platformName)

        if (requiredTypes.length === 0) {
          if (mediaUrls.length === 0) {
            mediaValid = false
            mediaError = t('requiresMedia', { platform: displayName })
          }
        } else {
          const requiresOnlyVideo = requiredTypes.includes('video') && !requiredTypes.includes('image')

          if (requiresOnlyVideo) {
            if (!hasVideo) {
              mediaValid = false
              mediaError = hasAnyMedia
                ? t('requiresVideoWrongMedia', { platform: displayName })
                : t('requiresVideo', { platform: displayName })
            }
          } else if (requiredTypes.includes('image')) {
            if (!hasImage && !hasVideo) {
              mediaValid = false
              mediaError = hasAnyMedia
                ? t('requiresMediaWrongMedia', { platform: displayName })
                : t('requiresImageOrVideo', { platform: displayName })
            }
          } else {
            if (mediaUrls.length === 0) {
              mediaValid = false
              mediaError = t('requiresMedia', { platform: displayName })
            }
          }
        }
      }

      // A TikTok post is one video or a photo carousel of up to 35, never
      // both: the publisher refuses the mix rather than drop half of it.
      if (mediaValid && platformName === 'tiktok') {
        const photoCount = mediaUrls.filter(url => hasImageMedia([url])).length
        if (hasImage && hasVideo) {
          mediaValid = false
          mediaError = t('tiktokNoMixedMedia')
        } else if (photoCount > TIKTOK_PHOTO_MAX_IMAGES) {
          mediaValid = false
          mediaError = t('tiktokTooManyPhotos', { max: TIKTOK_PHOTO_MAX_IMAGES, count: photoCount })
        }
      }

      // Validate platform-specific configuration
      let configValid = true
      let configError: string | undefined

      if (platformName === 'pinterest' && !pinterestBoardIds[platformId]) {
        configValid = false
        configError = t('pinterestBoardRequired')
      }

      // Same check the publisher refuses with, so a bad link is fixed here
      // instead of failing the scheduled publish.
      const pinLink = platformName === 'pinterest' ? pinterestPinLinks[platformId]?.trim() : ''
      const pinLinkIssue = pinLink ? pinLinkProblem(pinLink) : null
      if (pinLinkIssue) {
        configValid = false
        configError = t(pinLinkIssue === 'too_long' ? 'pinterestPinLinkTooLong' : 'pinterestPinLinkInvalid')
      }

      // A thread chain goes out part by part, so one part over the limit would
      // leave a broken thread after the first part is already live. Blank
      // parts are dropped on save, so only real ones are checked.
      if (supportsThreadChain(platformName)) {
        const parts = (threadParts[platformId] || []).map(p => p.trim()).filter(Boolean)
        const problem = threadPartsProblem(platformName, parts)
        if (problem?.kind === 'too_long') {
          configValid = false
          configError = t('threadPartTooLong', {
            part: problem.part,
            platform: displayName,
            maxLength: problem.max,
            characterCount: problem.count,
          })
        } else if (problem?.kind === 'too_many') {
          configValid = false
          configError = t('threadTooManyParts', { max: problem.max })
        }
      }

      // TikTok refuses a post whose privacy_level is not one of the options it
      // returned for this creator, and there is no default we are allowed to
      // pick — so an unanswered picker blocks publishing rather than quietly
      // becoming "public", which is what it used to do.
      if (platformName === 'tiktok' && !tiktokConfigs[platformId]?.privacyLevel) {
        configValid = false
        configError = t('tiktokPrivacyRequired')
      }

      // Branded content cannot be private (TikTok's Branded Content Policy).
      if (
        platformName === 'tiktok' &&
        tiktokConfigs[platformId]?.brandedContent &&
        tiktokConfigs[platformId]?.privacyLevel === 'SELF_ONLY'
      ) {
        configValid = false
        configError = t('tiktokBrandedNotPrivate')
      }

      const maxSec = tiktokMaxDurationSec[platformId]
      if (platformName === 'tiktok' && maxSec && longestVideoSec > maxSec) {
        configValid = false
        configError = t('tiktokVideoTooLong', {
          max: formatDuration(maxSec),
          actual: formatDuration(longestVideoSec),
        })
      }

      // Advisory only — deliberately not folded into overallValid.
      //
      // Suppressed once the account has a title of its own, because the notice
      // describes a derivation that is no longer happening. It used to fire
      // regardless, so a post with the title "TITLE FIELD WINS" was told it
      // would be published as "BODY TEXT - if this sentence is the video
      // title…" — a specific, quoted, wrong prediction.
      const hasExplicitTitle = Boolean(youtubeConfigs[platformId]?.title?.trim())
      const derivedTitle = hasExplicitTitle
        ? null
        : getDerivedTitleWarning(platformName, platformText)
      const titleNotice = derivedTitle
        ? t('titleTruncated', {
            platform: displayName,
            limit: derivedTitle.limit,
            // An ellipsis, because the quoted title is a cut-off sentence and
            // a closing quote straight after a severed word reads as a typo
            // rather than as truncation. Presentation only — `derivedTitle.title`
            // stays the exact string YouTube will use.
            title: `${derivedTitle.title.trimEnd()}…`
          })
        : undefined

      const overallValid = textValidation.valid && mediaValid && configValid

      return {
        platformId,
        platformName,
        displayName,
        textValid: textValidation.valid,
        textError: textValidation.error,
        textCount: textValidation.characterCount,
        textMax: textValidation.maxLength,
        mediaValid,
        mediaError,
        configValid,
        configError,
        titleNotice,
        overallValid,
      }
    })
  }, [selectedPlatforms, socialAccounts, textToValidate, forkedTexts, mediaUrls, hasImageMedia, hasVideoMedia, t, pinterestBoardIds, pinterestPinLinks, threadParts, tiktokConfigs, tiktokMaxDurationSec, longestVideoSec, youtubeConfigs])

  const allValid = validations.length > 0 ? validations.every(v => v.overallValid) : true

  // One row per ACCOUNT, not per platform.
  //
  // This used to dedupe on platform name, which was right while a post could
  // only target one account: two LinkedIn rows would have said the same thing
  // twice. Sending to several accounts at once makes them different rows —
  // a personal LinkedIn and a company page can carry different copy, so they
  // can fail differently, and collapsing them hides one of the failures.
  const uniqueValidations = validations


  // Use refs for callbacks to avoid infinite re-render loops
  // (parent passes inline arrow functions that change identity every render)
  const onValidationChangeRef = React.useRef(onValidationChange)
  onValidationChangeRef.current = onValidationChange
  const onPlatformValidationsChangeRef = React.useRef(onPlatformValidationsChange)
  onPlatformValidationsChangeRef.current = onPlatformValidationsChange

  // Report validation status to parent
  React.useEffect(() => {
    onValidationChangeRef.current?.(!allValid && selectedPlatforms.length > 0)
  }, [allValid, selectedPlatforms.length])

  // Report per-platform validation status to parent
  // Compare with previous values to avoid infinite re-render loops:
  // new object reference → parent setState → parent re-render → new validations → effect → loop
  const prevPlatformValidationsRef = React.useRef<Record<string, boolean>>({})
  React.useEffect(() => {
    if (onPlatformValidationsChangeRef.current) {
      const platformValidationMap: Record<string, boolean> = {}
      validations.forEach(v => {
        platformValidationMap[v.platformId] = v.overallValid
      })
      // Only call setState if values actually changed
      const prev = prevPlatformValidationsRef.current
      const keys = Object.keys(platformValidationMap)
      const prevKeys = Object.keys(prev)
      const changed = keys.length !== prevKeys.length ||
        keys.some(k => prev[k] !== platformValidationMap[k])
      if (changed) {
        prevPlatformValidationsRef.current = platformValidationMap
        onPlatformValidationsChangeRef.current(platformValidationMap)
      }
    }
  }, [validations])

  // Every reason this post cannot go out, per platform, in the order they have
  // to be fixed.
  //
  // The old bar surfaced exactly one of them — `textError` or `mediaError` —
  // inside a hover tooltip, and dropped `configError` entirely: a TikTok post
  // with no audience chosen was unpublishable with the publish button greyed
  // and NOTHING on screen saying why, because the tooltip rendered
  // `mediaError`, which was undefined.
  const platformIssues = React.useMemo(() => {
    return uniqueValidations
      .map((validation) => {
        const issues: Array<{ tone: 'error' | 'notice'; message: string }> = []
        if (!validation.textValid && validation.textError) {
          issues.push({ tone: 'error', message: validation.textError })
        }
        if (!validation.mediaValid && validation.mediaError) {
          issues.push({ tone: 'error', message: validation.mediaError })
        }
        if (!validation.configValid && validation.configError) {
          issues.push({ tone: 'error', message: validation.configError })
        }
        // Advisory. Kept visually distinct from the errors above rather than
        // sharing their colour, because it does not block anything and reading
        // it as a fault sends the author looking for something to fix.
        if (validation.titleNotice) {
          issues.push({ tone: 'notice', message: validation.titleNotice })
        }
        return { validation, issues }
      })
      .filter((entry) => entry.issues.length > 0)
  }, [uniqueValidations])

  // Don't show validation bar if no platforms are selected
  if (selectedPlatforms.length === 0) {
    return null
  }

  const mediaCount = mediaUrls.length
  const hasBlockingIssue = platformIssues.some((entry) =>
    entry.issues.some((issue) => issue.tone === 'error')
  )
  // A platform whose media rule is unmet must not see its attachment counted in
  // the accent colour. "1 media" in flame beside a red account card is the
  // screenshot this rewrite came from.
  const mediaRuleUnmet = validations.some((v) => !v.mediaValid)

  return (
    <div className={cn(
      "overflow-hidden transition-all duration-200",
      "bg-band border-t border-rule",
      className
    )}>
      {/* The problems, stated on the page rather than behind a hover.
          Ordered above the counters deliberately: the reason the post cannot
          go out is the headline, and the character counts are the footnote. */}
      {platformIssues.length > 0 && (
        <div
          role="status"
          className={cn(
            'flex flex-col gap-[11px] px-4 py-[11px] border-b',
            // Same fault tint the account card uses when it is chosen and
            // unusable, so the two read as one state rather than two warnings.
            hasBlockingIssue ? 'bg-[#FBEDED] border-rule' : 'bg-band border-rule'
          )}
        >
          {platformIssues.map(({ validation, issues }) => {
            const blocks = issues.some((issue) => issue.tone === 'error')
            return (
              <div key={validation.platformId} className="flex flex-col gap-[5px]">
                <span className="flex items-center gap-[7px]">
                  <PlatformMark platform={validation.platformName} />
                  <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink">
                    {validation.displayName}
                  </span>
                  <span className={cn(
                    "font-mono text-[9px] font-semibold uppercase tracking-[0.12em]",
                    blocks ? "text-danger" : "text-ink-warm"
                  )}>
                    {blocks ? t('blocksPublishing') : t('worthKnowing')}
                  </span>
                  {/* The way out of the failure, offered where the failure is
                      stated. The tabs above the editor are the general route;
                      this is the shortcut from this specific error. Only for
                      length: a missing video is not something different copy
                      fixes. */}
                  {onTailor && !validation.textValid && selectedPlatforms.length > 1 &&
                    forkedTexts[validation.platformId] === undefined && (
                      <button
                        type="button"
                        onClick={() => onTailor(validation.platformId)}
                        className="font-mono text-[9px] font-semibold uppercase tracking-[0.12em] text-flame hover:underline"
                      >
                        {t('tailorFor', { platform: validation.displayName })}
                      </button>
                    )}
                </span>

                <ul className="flex flex-col gap-[5px] pl-[21px]">
                  {issues.map((issue, index) => (
                    <li key={index} className="flex items-start gap-[7px]">
                      {issue.tone === 'error' ? (
                        <AlertTriangle className="w-[12px] h-[12px] mt-[2px] shrink-0 text-danger" />
                      ) : (
                        <Info className="w-[12px] h-[12px] mt-[2px] shrink-0 text-ink-warm" />
                      )}
                      <span className={cn(
                        "font-sans text-[11.5px] leading-[17px] min-w-0",
                        issue.tone === 'error' ? "text-ink-soft" : "text-ink-muted"
                      )}>
                        {issue.message}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      )}

      {/* Compact inline validation */}
      <div className="flex items-center justify-between gap-3 px-4 py-2">
        {/* Per-platform character counts */}
        <div className="flex items-center gap-3">
          {uniqueValidations.map((validation) => {
            const isOverLimit = validation.textCount > validation.textMax
            const isForked = forkedTexts[validation.platformId] !== undefined
            // Status, not a control. This row was briefly clickable — click a
            // counter to write a separate version — and nobody could have
            // guessed that: "24 / 3,000" reads as a readout, because it is
            // one. The account tabs above the editor carry that affordance.
            return (
              <TooltipProvider key={validation.platformId} delayDuration={200}>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className="flex items-center gap-1.5">
                      <PlatformMark platform={validation.platformName} label={validation.displayName} />
                      {/* Tokens, not the Tailwind default palette. This row used
                          red-500 / amber-500 / emerald-500 / #333333, none of
                          which appear anywhere else in the workspace. */}
                      <span className={cn(
                        "font-mono text-[10px] tabular-nums",
                        isOverLimit ? "text-danger" :
                        validation.overallValid ? "text-ok" : "text-ink-muted"
                      )}>
                        {validation.textCount} / {validation.textMax.toLocaleString()}
                      </span>
                      {isOverLimit && (
                        <AlertTriangle className="w-[10px] h-[10px] text-danger" />
                      )}
                      {/* Which accounts carry their own copy, readable in one
                          glance across the row. */}
                      {isForked && (
                        <Pencil className="w-[9px] h-[9px] text-flame" aria-hidden />
                      )}
                    </div>
                  </TooltipTrigger>
                  {/* Light surface, matching the app. The black tooltip this
                      replaces was the only dark panel on the compose page. */}
                  {/* Names the platform behind the icon and says whether it
                      is ready. Deliberately NOT the failure message: that is
                      spelled out in the strip directly above, and a tooltip
                      repeating the sentence you can already read is noise. */}
                  <TooltipContent
                    side="top"
                    className="bg-paper text-ink border-rule-strong font-sans text-[11px]"
                  >
                    <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-warm">
                      {validation.displayName}
                    </p>
                    <p className={cn(
                      "font-sans text-[11.5px] leading-[17px] mt-1",
                      validation.overallValid ? "text-ink-soft" : "text-danger"
                    )}>
                      {validation.overallValid ? t('validated') : t('blocksPublishing')}
                    </p>
                    {isForked && (
                      <p className="font-sans text-[11px] leading-[16px] mt-1 text-ink-muted">
                        {t('editTailored')}
                      </p>
                    )}
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )
          })}
        </div>

        {/* Media count */}
        <div className="flex items-center gap-1.5">
          <ImageIcon className={cn(
            "w-3 h-3",
            mediaRuleUnmet ? "text-danger" : mediaCount > 0 ? "text-flame" : "text-ink-muted"
          )} />
          <span className={cn(
            "font-mono text-[10px]",
            mediaRuleUnmet ? "text-danger" : mediaCount > 0 ? "text-flame" : "text-ink-muted"
          )}>
            {t('mediaCount', { count: mediaCount })}
          </span>
        </div>
      </div>
    </div>
  )
}

/** 600 -> "10:00", 59.6 -> "1:00". */
function formatDuration(totalSec: number): string {
  const whole = Math.ceil(totalSec)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
