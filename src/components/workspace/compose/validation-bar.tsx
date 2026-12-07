'use client'

import React from 'react'
import { AlertTriangle, CheckCircle2, Info, Pencil } from 'lucide-react'
import { SocialAccount } from '@/types/database'
import {
  accountTextLimit,
  validateTextForPlatform,
  getDerivedTitleWarning,
  type Platform
} from '@/lib/platforms/common/text-validations'
import {
  getPlatformSpecs,
  isMediaRequired,
  getRequiredMediaTypes,
  detectMediaTypeFromPath,
  findMediaMixProblemForUrls,
  findMediaCountProblem
} from '@/lib/platforms/client'
import type { TikTokPostConfig } from '@/lib/platforms/tiktok/creator-info'
import { tiktokConfigProblems } from '@/lib/platforms/tiktok/post-settings'
import type { YouTubePostConfig } from '@/lib/platforms/youtube/config'
import { normalizeTagList, youtubeTagsProblem } from '@/lib/platforms/youtube/tags'
import { spokenLanguageProblem } from '@/lib/platforms/youtube/captions'
import { cn } from '@/lib/utils'
import { useLocale, useTranslations } from 'next-intl'
import { formatFileSize } from '@/lib/platforms/common/media-specs'
import { mentionLimitProblem } from '@/lib/platforms/common/mention-rules'
import { cashtagLimitProblem } from '@/lib/platforms/common/cashtag-rules'
import Image from 'next/image'
import { getPlatformLogo } from '@/lib/platform-utils'
import { useVideoDurations } from '@/hooks/use-video-durations'
import type { LiveReadiness } from './server-readiness'
import { publishVerdictView } from './publish-verdict-view'
import type { OptionsField } from './options-field'

interface ComposeValidationInput {
  text?: string // Legacy prop name
  content?: string // New prop name (alias for text)
  mediaUrls: string[]
  selectedPlatforms: string[] // Account IDs
  socialAccounts: SocialAccount[]
  onValidationChange?: (hasErrors: boolean) => void // Callback to report validation status
  onPlatformValidationsChange?: (validations: Record<string, boolean>) => void // Callback to report per-platform validation (accountId -> isValid)
  // TikTok requires an explicit privacy choice per post; see the check below.
  tiktokConfigs?: Record<string, TikTokPostConfig> // accountId -> config
  /**
   * Longest video each TikTok creator may post, in seconds (accountId -> cap),
   * from TikTok's creator info. TikTok's sharing guidelines require a video over
   * the cap to be stopped here, before Post, not refused after it. The server
   * measures it whenever the library holds the video's length; this browser
   * measure stays only for a video whose length the library does not hold
   * (media from before lengths were recorded, a file the upload could not
   * read), because the server would have to download the file to measure it.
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
   * accountId -> the server's newest answer that applies to the post on
   * screen (`server-readiness.ts`): from the live check (`/api/posts/check`,
   * sent shortly after each change) or a draft save. Two answers from the
   * engine MCP and the API refuse with:
   *
   * - the draft phase (`assessPost`): its verdict on the character limit, the
   *   media, the @mentions, the TikTok audience and the YouTube title. The
   *   bar's own text checks cover only the moment between a keystroke and the
   *   next answer (`textCurrent: false`);
   * - `publish`, what would stop a send now (`publish-verdict.ts`): empty
   *   text, a Pinterest account with no board, TikTok's paid-partnership rule
   *   and creator cap, the daily cap. These, and the TikTok audience, come only
   *   from the server (but see `tiktokMaxDurationSec`).
   *
   * The server's messages are written for the model, so the bar keeps its own
   * wording and takes the verdict and the numbers.
   */
  serverReadiness?: Record<string, LiveReadiness>
  /**
   * The bar's message when a selected account breaks a TikTok rule the
   * publisher, not the send, refuses (paid partnership as "Only me", a video
   * over the creator's cap), or null. TikTok's Direct Post guidelines require
   * those stopped before Post, and the send would create the post and fail it
   * at TikTok, so Post and Schedule are blocked for every account while one
   * stands. The other blockers exclude only their own account, which the send
   * refuses per target.
   */
  onSendBlockChange?: (reason: string | null) => void
}

export interface PlatformValidation {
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
  /** The account setting that fixes `configError`, which the row opens. */
  settingsField?: OptionsField
  /** `configError` is an image's aspect ratio, which a fitted copy fixes. */
  aspectRatio?: boolean
  /** A TikTok rule only the publisher refuses: blocks the whole send (see `onSendBlockChange`). */
  sendBlock?: boolean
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
const STABLE_EMPTY_FORKED_TEXTS: Record<string, string> = {}
const STABLE_EMPTY_TIKTOK_CONFIGS: Record<string, TikTokPostConfig> = {}
const STABLE_EMPTY_DURATION_CAPS: Record<string, number> = {}
const STABLE_EMPTY_YOUTUBE_CONFIGS: Record<string, YouTubePostConfig> = {}
const STABLE_EMPTY_READINESS: Record<string, LiveReadiness> = {}

/**
 * Every check the compose page runs on the post, per selected account, and
 * the reports the page needs from them (per-account validity, a send block).
 * Rendered by `ComposeCounters` (the card footer) and `ReadinessList`
 * ("Before it goes out", under the card).
 */
export function useComposeValidation({
  text,
  content,
  mediaUrls,
  selectedPlatforms,
  socialAccounts,
  onValidationChange,
  onPlatformValidationsChange,
  tiktokConfigs = STABLE_EMPTY_TIKTOK_CONFIGS,
  tiktokMaxDurationSec = STABLE_EMPTY_DURATION_CAPS,
  youtubeConfigs = STABLE_EMPTY_YOUTUBE_CONFIGS,
  forkedTexts = STABLE_EMPTY_FORKED_TEXTS,
  serverReadiness = STABLE_EMPTY_READINESS,
  onSendBlockChange,
}: ComposeValidationInput) {
  const t = useTranslations('compose.validation')
  const locale = useLocale()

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

      // The server's answer for the post on screen. Its verdicts win over the
      // client checks below, and its send verdict is the only source for
      // empty text, the Pinterest board, TikTok's rules and the daily cap.
      // `textServer`: the same answer, only when it judged this exact text;
      // while the user types, the text checks are the bar's own until the
      // next answer, and the rest of the verdict holds.
      const server = serverReadiness[platformId]
      const textServer = server?.textCurrent ? server : undefined
      const send = publishVerdictView(server?.publish)

      // Validate text
      // With media attached Telegram's limit is its 1024-character caption; an X
      // account with an X subscription takes 25,000 (`accountTextLimit`).
      const textValidation = validateTextForPlatform(platformName, platformText, accountTextLimit(platformName, account), { hasMedia: mediaUrls.length > 0 })
      if (textServer) {
        textValidation.characterCount = textServer.chars.characterCount
        if (textServer.chars.characterLimit) textValidation.maxLength = textServer.chars.characterLimit
        textValidation.valid = !textServer.chars.overLimit
      }

      // Empty text is the send verdict's (`text_required`, the dispatch
      // guard): the draft phase saves it. Caption-optional platforms (TikTok)
      // never get it.
      if (send.textRequired) {
        textValidation.valid = false
        textValidation.error = t('postTextRequired')
      } else if (!textValidation.valid) {
        textValidation.error = t('characterLimitExceeded', {
          platform: displayName,
          maxLength: textValidation.maxLength,
          characterCount: textValidation.characterCount,
          overBy: Math.max(0, textValidation.characterCount - textValidation.maxLength)
        })
      }

      // Instagram refuses a caption with more than 20 @mentions. With the
      // server's answer, it decides; the shared rule only supplies the numbers.
      const mentionsBlocked = textServer
        ? Boolean(textServer.mentions?.blocksPublish)
        : Boolean(mentionLimitProblem(platformName, platformText))
      if (textValidation.valid && mentionsBlocked) {
        const mentionProblem = mentionLimitProblem(platformName, platformText)
        textValidation.valid = false
        textValidation.error = mentionProblem
          ? t('tooManyMentions', {
              limit: mentionProblem.limit,
              count: mentionProblem.count,
              overBy: mentionProblem.count - mentionProblem.limit,
            })
          : t('mentionsOverLimit', { platform: displayName })
      }

      // X refuses a post with more than one $SYMBOL (a 403 at publish).
      const cashtagProblem = textValidation.valid ? cashtagLimitProblem(platformName, platformText) : null
      if (cashtagProblem) {
        textValidation.valid = false
        textValidation.error = t('tooManyCashtags', {
          count: cashtagProblem.count,
          overBy: cashtagProblem.count - cashtagProblem.limit,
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

      // Photos and a video in one Facebook post, or two videos. The platform
      // takes one or the other, and the publisher used to send the video and
      // quietly drop the photos.
      const mix = hasAnyMedia ? findMediaMixProblemForUrls(platformName, mediaUrls) : null
      const mixError = mix
        ? mix.kind === 'document_and_media'
          ? t('documentAndMedia', { platform: displayName })
          : mix.kind === 'photos_and_video'
            ? t('photosAndVideo', { platform: displayName })
            : t('multipleVideos', { platform: displayName, count: mix.videoCount })
        : undefined
      if (mediaValid && mixError) {
        mediaValid = false
        mediaError = mixError
      }

      // More files than the platform's publisher sends (a Telegram album
      // takes 10), which it used to refuse only after the send (#3539).
      const tooMany = findMediaCountProblem(platformName, mediaUrls.length)
      const countError = tooMany
        ? tooMany.max === 1
          ? t('tooManyFilesOne', { platform: displayName, count: tooMany.count })
          : t('tooManyFiles', { platform: displayName, max: tooMany.max, count: tooMany.count, remove: tooMany.count - tooMany.max })
        : undefined
      if (mediaValid && countError) {
        mediaValid = false
        mediaError = countError
      }

      // The server's media verdict replaces all of the above: it classifies an
      // extension-less URL from the library, as dispatch does.
      if (server) {
        const requirement = server.mediaRequired?.mediaRequirement
        mediaValid = !server.mediaRequired
        mediaError = !server.mediaRequired
          ? undefined
          : requirement === 'video'
            ? t(hasAnyMedia ? 'requiresVideoWrongMedia' : 'requiresVideo', { platform: displayName })
            : requirement === 'media'
              ? t(hasAnyMedia ? 'requiresMediaWrongMedia' : 'requiresImageOrVideo', { platform: displayName })
              : mixError ?? countError ?? t('unsupportedMedia', { platform: displayName })
      }

      // Validate platform-specific configuration
      let configValid = true
      let configError: string | undefined
      // The account setting that fixes `configError`, where one does.
      let settingsField: OptionsField | undefined

      // A pin needs a board. The composer picks the first one for the
      // author, so the send refuses only an account with none
      // (`pinterestBoardBlocker`), and so does this.
      if (send.pinterestNoBoard) {
        configValid = false
        configError = t('pinterestNoBoards')
        settingsField = 'pinterest-board'
      }

      // TikTok's Direct Post rules. One problem is shown: the video's length,
      // then paid partnership posted privately, then the audience.
      let sendBlock = false
      if (platformName === 'tiktok') {
        // The audience: the server's `settingsRequired` (the draft phase).
        const privacyMissing = Boolean(server?.settingsRequired)
        // The creator's cap: the server's measure when it made one. TikTok
        // requires the video stopped before Post, so where the server could
        // not measure (a length the library lacks) the browser measures the
        // file against the cap the Options panel fetched.
        const maxSec = tiktokMaxDurationSec[platformId]
        const clientTooLong = !send.tiktokVideoChecked && maxSec > 0 && longestVideoSec > 0 &&
          tiktokConfigProblems(
            tiktokConfigs[platformId],
            { maxVideoPostDurationSec: maxSec },
            { videoDurationSec: longestVideoSec },
          ).some((p) => p.code === 'video_too_long')
        const tooLong = send.tiktok?.code === 'video_too_long'
          ? { max: send.tiktok.maxSeconds, actual: send.tiktok.actualSeconds }
          : clientTooLong
            ? { max: maxSec, actual: longestVideoSec }
            : null
        // A frame rate or resolution TikTok refuses, read off the file by the server.
        const picture = send.videoUnsupported
        // Only the publisher refuses these two, after the post is created.
        sendBlock = Boolean(tooLong || send.tiktok || picture)
        if (tooLong || picture || send.tiktok || privacyMissing) {
          configValid = false
          configError = tooLong
            ? t('tiktokVideoTooLong', { max: formatDuration(tooLong.max), actual: formatDuration(tooLong.actual) })
            : picture?.problem === 'frame_rate'
              ? t('tiktokVideoFrameRate', { fps: Math.round(picture.fps) })
              : picture?.problem === 'resolution'
                ? t('tiktokVideoResolution', { width: Math.round(picture.width), height: Math.round(picture.height) })
                : send.tiktok?.code === 'branded_not_private'
              ? t('tiktokBrandedNotPrivate')
              : t('tiktokPrivacyRequired')
          // The last two are the audience; the length and the picture are the file.
          settingsField = tooLong || picture ? undefined : 'tiktok-audience'
        }
      }

      // YouTube tags the server would refuse (`youtubeTagsProblem`, the same
      // check `platform_options.tags` gets over MCP and the API).
      if (platformName === 'youtube' && configValid) {
        const tagsProblem = youtubeTagsProblem(normalizeTagList(youtubeConfigs[platformId]?.tags ?? []) ?? [])
        if (tagsProblem) {
          configValid = false
          configError = tagsProblem.code === 'too_long'
            ? t('youtubeTagsTooLong', { length: tagsProblem.length, max: tagsProblem.max })
            : t('youtubeTagsAngleBrackets')
          settingsField = 'youtube-tags'
        }
      }

      // A spoken language that is not a language code: the dispatch guard
      // refuses the schedule and Post now (`checkPlatformSettingsForPublish`),
      // and YouTube would refuse the upload (#3614).
      if (platformName === 'youtube' && configValid) {
        const language = youtubeConfigs[platformId]?.defaultAudioLanguage
        if (spokenLanguageProblem(language)) {
          configValid = false
          configError = t('youtubeLanguageInvalid', { value: String(language ?? '').trim().slice(0, 40) })
          settingsField = 'youtube-language'
        }
      }

      // A file the platform refuses for its size or shape, read off the file
      // by the server. Only the publisher would refuse it otherwise, after the
      // post is created, so it holds Post and Schedule too.
      const mediaFile = send.mediaFile
      const aspectRatio = Boolean(mediaFile && configValid && mediaFile.problem === 'aspect_ratio')
      if (mediaFile && configValid) {
        configValid = false
        sendBlock = true
        configError = mediaFile.problem === 'too_large'
          ? t('mediaTooLarge', {
              platform: displayName,
              max: formatFileSize(mediaFile.maxSizeBytes),
              size: formatFileSize(mediaFile.sizeBytes),
            })
          : t('instagramAspectRatio', { width: mediaFile.width, height: mediaFile.height })
      }

      // A video over what this post takes, from its recorded length: the
      // platform's cap, or a story's 60 seconds (#3341). The send refuses it.
      const videoTooLong = send.videoTooLong
      if (videoTooLong && configValid) {
        configValid = false
        sendBlock = true
        configError = t('videoTooLong', {
          max: formatDuration(videoTooLong.maxSeconds),
          actual: formatDuration(videoTooLong.actualSeconds),
        })
      }

      // X bills Antwork per post (`x-allowance.ts`): a link on Free, past the
      // fair-use ceiling, or a link with no included post or credit left. The
      // commit refuses these, so Post and Schedule wait for a fix.
      const xRule = send.x
      if (xRule && configValid) {
        configValid = false
        sendBlock = true
        configError = xRule.problem === 'thread'
          ? t('xThreadInvalid')
          : xRule.problem === 'links_need_paid'
          ? t('xLinksNeedPaid')
          : xRule.problem === 'fair_use'
            ? t('xFairUseReached', { limit: xRule.limit })
            : xRule.problem === 'credits_only'
              ? t('xCreditsOnly')
              : t('xLinkCreditsNeeded', { limit: xRule.limit })
      }

      // Advisory only — deliberately not folded into overallValid.
      //
      // Suppressed once the account has a title of its own, because the notice
      // describes a derivation that is no longer happening. It used to fire
      // regardless, so a post with the title "TITLE FIELD WINS" was told it
      // would be published as "BODY TEXT - if this sentence is the video
      // title…" — a specific, quoted, wrong prediction.
      const hasExplicitTitle = Boolean(youtubeConfigs[platformId]?.title?.trim())
      const serverTitle = textServer?.derivedTitle
      const derivedTitle = textServer
        ? serverTitle && typeof serverTitle.derivedTitle === 'string' && typeof serverTitle.titleLimit === 'number'
          ? { title: serverTitle.derivedTitle, limit: serverTitle.titleLimit }
          : null
        : hasExplicitTitle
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
        settingsField,
        aspectRatio,
        sendBlock,
        titleNotice,
        overallValid,
      }
    })
  }, [selectedPlatforms, socialAccounts, textToValidate, forkedTexts, mediaUrls, hasImageMedia, hasVideoMedia, t, tiktokConfigs, tiktokMaxDurationSec, longestVideoSec, youtubeConfigs, serverReadiness])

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

  // The whole send is blocked while one account breaks a publisher-only
  // TikTok rule; the reason is this bar's own message for it.
  const onSendBlockChangeRef = React.useRef(onSendBlockChange)
  onSendBlockChangeRef.current = onSendBlockChange
  const blockingValidation = validations.find(v => v.sendBlock && v.configError)
  const sendBlockReason = blockingValidation
    ? t('sendBlocked', { platform: blockingValidation.displayName, problem: blockingValidation.configError ?? '' })
    : null
  React.useEffect(() => {
    onSendBlockChangeRef.current?.(sendBlockReason)
  }, [sendBlockReason])
  React.useEffect(() => () => onSendBlockChangeRef.current?.(null), [])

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
        const issues: Array<{ tone: 'error' | 'notice'; message: string; fit?: boolean; settings?: OptionsField }> = []
        if (!validation.textValid && validation.textError) {
          issues.push({ tone: 'error', message: validation.textError })
        }
        if (!validation.mediaValid && validation.mediaError) {
          issues.push({ tone: 'error', message: validation.mediaError })
        }
        if (!validation.configValid && validation.configError) {
          issues.push({
            tone: 'error',
            message: validation.configError,
            fit: validation.aspectRatio,
            settings: validation.settingsField,
          })
        }
        // Advisory. Kept visually distinct from the errors above rather than
        // sharing their colour, because it does not block anything and reading
        // it as a fault sends the author looking for something to fix.
        if (validation.titleNotice) {
          issues.push({ tone: 'notice', message: validation.titleNotice })
        }
        // From 80% of the X fair-use ceiling (#2725): a notice, the post still
        // goes. Past the ceiling each X post uses a link credit, once on sale.
        const xWarning = publishVerdictView(serverReadiness[validation.platformId]?.publish).xWarning
        if (xWarning) {
          const resets = new Date(xWarning.resetsAt).toLocaleDateString(locale, { month: 'short', day: 'numeric' })
          const head = xWarning.level === 'near'
            ? t('xCeilingNear', { used: xWarning.used, ceiling: xWarning.ceiling, date: resets })
            : t('xCeilingReached', { ceiling: xWarning.ceiling, date: resets })
          const then = !xWarning.creditsOnSale
            ? t('xCeilingThenWait')
            : xWarning.postCredits > 0
              ? t('xCeilingThenCredits', { count: xWarning.postCredits })
              : t('xCeilingThenBuy')
          issues.push({ tone: 'notice', message: `${head} ${then}` })
        }
        // A notice, not an error: the figure is a floor, a post scheduled
        // later can still fit, and the commit check decides. The server's
        // reading, from the send verdict on this account's saved post.
        // A playlist or captions the YouTube upload will go out without (#3460):
        // a notice, the video still goes. Set from the API or an AI chat.
        const extras = publishVerdictView(serverReadiness[validation.platformId]?.publish).youtubeExtrasSkipped
        if (extras.length) {
          const key = extras.length > 1 ? 'youtubeExtrasBoth' : extras[0] === 'playlist' ? 'youtubeExtrasPlaylist' : 'youtubeExtrasCaptions'
          issues.push({ tone: 'notice', message: t(key) })
        }
        const cap = publishVerdictView(serverReadiness[validation.platformId]?.publish).dailyCap
        if (cap?.level === 'full') {
          issues.push({ tone: 'notice', message: t('dailyCapFull', { limit: cap.limit }) })
        } else if (cap?.level === 'low') {
          issues.push({ tone: 'notice', message: t('dailyCapLow', { left: cap.left, limit: cap.limit }) })
        }
        return { validation, issues }
      })
      .filter((entry) => entry.issues.length > 0)
  }, [uniqueValidations, serverReadiness, t])

  return { validations, platformIssues }
}

export type ComposeValidation = ReturnType<typeof useComposeValidation>

/**
 * The per-network counters in the editor card's footer ("192/2200" in
 * bWrAL). Over the limit the count turns red and says by how much.
 */
export function ComposeCounters({
  validations,
  forkedTexts = STABLE_EMPTY_FORKED_TEXTS,
}: {
  validations: PlatformValidation[]
  forkedTexts?: Record<string, string>
}) {
  const t = useTranslations('compose.validation')
  if (validations.length === 0) return null
  return (
    // Per-platform character counts.
    // Status, not a control. This row was briefly clickable (click a counter
    // to write a separate version) and nobody could have guessed that: a
    // readout reads as a readout. The copy tabs carry that affordance.
    <div className="flex flex-wrap items-center justify-end gap-x-3.5 gap-y-1 min-w-0">
      {validations.map((validation) => {
        const isOverLimit = validation.textCount > validation.textMax
        const isForked = forkedTexts[validation.platformId] !== undefined
        return (
          <span
            key={validation.platformId}
            title={[
              validation.displayName,
              validation.overallValid ? t('validated') : t('blocksPublishing'),
              isForked ? t('ownCopyCounter') : null,
            ].filter(Boolean).join(' · ')}
            className="inline-flex items-center gap-1.5"
          >
            <PlatformMark platform={validation.platformName} label={validation.displayName} />
            <span className={cn(
              'font-mono text-[11px] tabular-nums',
              isOverLimit ? 'text-danger' : 'text-ink-soft'
            )}>
              {validation.textCount}/{validation.textMax}
            </span>
            {isOverLimit && (
              <span className="font-mono text-[11px] tabular-nums text-danger">
                {t('overBy', { count: validation.textCount - validation.textMax })}
              </span>
            )}
            {isForked && <Pencil className="w-[9px] h-[9px] text-flame" aria-hidden />}
          </span>
        )
      })}
    </div>
  )
}

/** The label of the control that opens each setting, in `compose.validation`. */
const SETTINGS_ACTION: Record<OptionsField, 'chooseAudience' | 'openBoards' | 'editTags' | 'editLanguage'> = {
  'tiktok-audience': 'chooseAudience',
  'pinterest-board': 'openBoards',
  'youtube-tags': 'editTags',
  'youtube-language': 'editLanguage',
}

/**
 * "Before it goes out": every selected account's state under the editor,
 * one row per account that needs something (blocks publishing, or worth
 * knowing), then one row naming the accounts that are ready. The fixes that
 * already exist sit on their row: tailor the copy for the account, fit an
 * image to Instagram's ratio.
 */
export function ReadinessList({
  validation,
  selectedCount,
  forkedTexts = STABLE_EMPTY_FORKED_TEXTS,
  onTailor,
  onFitMedia,
  onOpenSettings,
  fittingMedia = false,
}: {
  validation: ComposeValidation
  selectedCount: number
  forkedTexts?: Record<string, string>
  onTailor?: (accountId: string) => void
  onFitMedia?: (accountId: string, mode: 'crop' | 'pad') => void
  /** Opens the account's options (the rail, or the phone's drawer) on the field. */
  onOpenSettings?: (accountId: string, field: OptionsField) => void
  fittingMedia?: boolean
}) {
  const t = useTranslations('compose.validation')
  const { validations, platformIssues } = validation
  if (validations.length === 0) return null

  const withIssues = new Set(platformIssues.map((entry) => entry.validation.platformId))
  const ready = validations.filter((v) => !withIssues.has(v.platformId))
  const blockedCount = platformIssues.filter((entry) => entry.issues.some((i) => i.tone === 'error')).length
  const readyCount = validations.length - blockedCount
  const names = (list: PlatformValidation[]) => {
    const unique = Array.from(new Set(list.map((v) => v.displayName)))
    if (unique.length <= 1) return unique[0] ?? ''
    return t('namesList', { first: unique.slice(0, -1).join(', '), last: unique[unique.length - 1] })
  }

  const row = 'grid grid-cols-1 sm:grid-cols-[minmax(0,160px)_150px_minmax(0,1fr)] gap-x-4 gap-y-1 py-3 border-b border-rule'
  const accountCell = (platform: string, label: string) => (
    <span className="flex items-center gap-2 min-w-0">
      <PlatformMark platform={platform} />
      <span className="font-sans text-[13px] text-ink truncate">{label}</span>
    </span>
  )

  return (
    <section role="status" aria-label={t('beforeItGoesOut')} className="flex flex-col">
      <div className="flex items-center justify-between gap-3 pb-2 border-b border-rule">
        <span className="font-sans text-[13px] text-ink">{t('beforeItGoesOut')}</span>
        <span className="font-mono text-[11px] text-ink-muted tabular-nums">
          {t('readySummary', { ready: readyCount, blocked: blockedCount })}
        </span>
      </div>
      {platformIssues.map(({ validation: v, issues }) => {
        const blocks = issues.some((issue) => issue.tone === 'error')
        return (
          <div key={v.platformId} className={row}>
            {accountCell(v.platformName, v.displayName)}
            <span className={cn('flex items-start gap-1.5 font-sans text-[13px]', blocks ? 'text-danger' : 'text-ink-soft')}>
              {blocks
                ? <AlertTriangle className="w-3.5 h-3.5 mt-[3px] shrink-0" aria-hidden />
                : <Info className="w-3.5 h-3.5 mt-[3px] shrink-0 text-ink-warm" aria-hidden />}
              {blocks ? t('blocksPublishing') : t('worthKnowing')}
            </span>
            <div className="flex flex-col gap-1.5 min-w-0">
              {issues.map((issue, index) => (
                <p key={index} className={cn('font-sans text-[13px] leading-[1.45]', issue.tone === 'error' ? 'text-ink' : 'text-ink-soft')}>
                  {issue.message}
                  {/* The fix, where the ratio is named: a fitted copy
                      replaces the image, the original stays in the library.
                      The MCP twin is add_media(fit=…). */}
                  {issue.fit && onFitMedia && (
                    <span className="flex flex-wrap gap-x-4 gap-y-1 mt-1">
                      <button
                        type="button"
                        disabled={fittingMedia}
                        onClick={() => onFitMedia(v.platformId, 'crop')}
                        className="font-sans text-[13px] font-semibold text-flame hover:underline disabled:opacity-50 disabled:no-underline"
                      >
                        {t('fitCrop')}
                      </button>
                      <button
                        type="button"
                        disabled={fittingMedia}
                        onClick={() => onFitMedia(v.platformId, 'pad')}
                        className="font-sans text-[13px] font-semibold text-flame hover:underline disabled:opacity-50 disabled:no-underline"
                      >
                        {t('fitPad')}
                      </button>
                    </span>
                  )}
                  {/* The fix is an account setting: open that account's
                      options with the field in focus. */}
                  {issue.settings && onOpenSettings && (
                    <span className="flex mt-1">
                      <button
                        type="button"
                        onClick={() => onOpenSettings(v.platformId, issue.settings!)}
                        className="font-sans text-[13px] font-semibold text-flame hover:underline"
                      >
                        {t(SETTINGS_ACTION[issue.settings])}
                      </button>
                    </span>
                  )}
                </p>
              ))}
              {/* The way out of a length failure, where it is stated. The copy
                  tabs are the general route; this is the shortcut from this
                  error. Only for length: a missing video is not something
                  different copy fixes. */}
              {onTailor && !v.textValid && selectedCount > 1 && forkedTexts[v.platformId] === undefined && (
                <button
                  type="button"
                  onClick={() => onTailor(v.platformId)}
                  className="self-start font-sans text-[13px] font-semibold text-flame hover:underline"
                >
                  {t('tailorFor', { platform: v.displayName })}
                </button>
              )}
            </div>
          </div>
        )
      })}
      {ready.length > 0 && (
        <div className={row}>
          {accountCell(ready[0].platformName, names(ready))}
          <span className="flex items-center gap-1.5 font-sans text-[13px] text-ok">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden />
            {t('ready')}
          </span>
          <span className="font-sans text-[13px] text-ink-soft">{t('validated')}</span>
        </div>
      )}
    </section>
  )
}

/** 600 -> "10:00", 59.6 -> "1:00". */
function formatDuration(totalSec: number): string {
  const whole = Math.ceil(totalSec)
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
