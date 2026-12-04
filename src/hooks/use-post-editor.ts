'use client'

import { supportsThreadChain } from '@/lib/platforms/common/thread-chain'
import { useState, useCallback, useEffect, useRef, Dispatch, SetStateAction } from 'react'
import { ScheduledPost, SocialAccount } from '@/types/database'

// Platform-specific config types (matching compose-canvas props)
//
// TikTok's is defined next to its API client instead, because the publisher
// needs the same shape and the two used to be spelled out separately — which
// is how `privacyLevel` ended up optional here and silently defaulted there.
export type { TikTokPostConfig as TiktokConfig } from '@/lib/platforms/tiktok/creator-info'
import type { TikTokPostConfig as TiktokConfig } from '@/lib/platforms/tiktok/creator-info'
/**
 * `coverUrl`: the Reel's cover image (Instagram's `cover_url`).
 * `collaborators`: Instagram usernames invited as co-authors (a Collab post, `instagram/collaborators.ts`).
 * `aiGenerated`: Instagram's AI info label (`instagram/ai-label.ts`), off by default.
 */
export type InstagramReelConfig = { postToGrid?: boolean; coverUrl?: string; collaborators?: string[]; aiGenerated?: boolean }
/** `reel` is Facebook only (#3217); an Instagram reel is `timeline` with a video. */
export type MetaPublishType = 'timeline' | 'story' | 'reel'
export type InstagramFacebookPostConfig = { publishType?: MetaPublishType }
/** A Business Profile post's button (`google-business/call-to-action.ts`). */
export type GoogleBusinessCtaConfig = { callToAction?: string; callToActionUrl?: string }
// Same reason as TikTok's above: the publisher reads this exact shape.
export type { YouTubePostConfig as YoutubeConfig } from '@/lib/platforms/youtube/config'
import type { YouTubePostConfig as YoutubeConfig } from '@/lib/platforms/youtube/config'
import { isPinterestLink } from '@/lib/platforms/pinterest/link'
import { isCtaUrl } from '@/lib/platforms/google-business/call-to-action'
import { supportsFirstComment } from '@/lib/platforms/common/first-comment'
import { isThreadsReplyControl } from '@/lib/platforms/threads/reply-control'
import { validTopicTag } from '@/lib/platforms/threads/topic-tag'
import { carriedMetadata } from '@/lib/posts/editor-carried-metadata'
import type { SlackChannelChoice } from '@/components/workspace/compose/slack-channel-field'

/** Every per-account option the composer holds, as persisted in localStorage. */
export interface PlatformConfigsSnapshot {
  pinterestBoardIds?: Record<string, string>
  pinterestPinTitles?: Record<string, string>
  pinterestLinks?: Record<string, string>
  tiktokConfigs?: Record<string, TiktokConfig>
  instagramReelConfigs?: Record<string, InstagramReelConfig>
  instagramFacebookPostConfigs?: Record<string, InstagramFacebookPostConfig>
  youtubeConfigs?: Record<string, YoutubeConfig>
  /** Slack: the channel each Slack post goes to (unset = the account's default). */
  slackChannels?: Record<string, SlackChannelChoice>
  /** The first comment per account, posted right after the post goes live. */
  firstComments?: Record<string, string>
  /** X: the replies after the post, per account, published as a thread. */
  threadParts?: Record<string, string[]>
  /** Google Business Profile: the post's button and the page it opens. */
  googleBusinessCtas?: Record<string, GoogleBusinessCtaConfig>
  /** Threads: who can reply (`threads/reply-control.ts`); unset is everyone. */
  replyControls?: Record<string, string>
  /** Threads: the post's topic (`threads/topic-tag.ts`); unset is none. */
  topicTags?: Record<string, string>
}

export interface UsePostEditorOptions {
  userId: string | undefined
  socialAccounts: SocialAccount[]
  initialContent?: string
  initialPlatformConfigs?: PlatformConfigsSnapshot
}

export interface UsePostEditorReturn {
  // Content
  content: string
  setContent: (content: string) => void

  // Platform-specific configs
  pinterestBoardIds: Record<string, string>
  handlePinterestBoardChange: (accountId: string, boardId: string) => void
  pinterestPinTitles: Record<string, string>
  handlePinterestPinTitleChange: (accountId: string, pinTitle: string) => void
  pinterestLinks: Record<string, string>
  handlePinterestLinkChange: (accountId: string, link: string) => void
  tiktokConfigs: Record<string, TiktokConfig>
  handleTiktokConfigChange: (accountId: string, config: TiktokConfig) => void
  instagramReelConfigs: Record<string, InstagramReelConfig>
  handleInstagramReelConfigChange: (accountId: string, config: InstagramReelConfig) => void
  instagramFacebookPostConfigs: Record<string, InstagramFacebookPostConfig>
  handleInstagramFacebookPostConfigChange: (accountId: string, config: InstagramFacebookPostConfig) => void
  youtubeConfigs: Record<string, YoutubeConfig>
  handleYoutubeConfigChange: (accountId: string, config: YoutubeConfig) => void
  slackChannels: Record<string, SlackChannelChoice>
  handleSlackChannelChange: (accountId: string, channel: SlackChannelChoice) => void
  firstComments: Record<string, string>
  handleFirstCommentChange: (accountId: string, text: string) => void
  threadParts: Record<string, string[]>
  handleThreadPartsChange: (accountId: string, parts: string[]) => void
  googleBusinessCtas: Record<string, GoogleBusinessCtaConfig>
  handleGoogleBusinessCtaChange: (accountId: string, config: GoogleBusinessCtaConfig) => void
  replyControls: Record<string, string>
  handleReplyControlChange: (accountId: string, value: string) => void
  topicTags: Record<string, string>
  handleTopicTagChange: (accountId: string, value: string) => void

  // Utilities
  buildPlatformMetadata: (selectedPlatforms: string[]) => Record<string, Record<string, unknown>>
  loadPlatformConfigsFromPost: (post: ScheduledPost) => void
  /** Replace every per-account option with a persisted snapshot (unsaved local edits). */
  restorePlatformConfigs: (configs: PlatformConfigsSnapshot) => void
  resetAllState: () => void
}

export function usePostEditor(options: UsePostEditorOptions): UsePostEditorReturn {
  const {
    socialAccounts,
    initialContent = '',
    initialPlatformConfigs,
  } = options

  // ── Content ──────────────────────────────────────────────────────────
  const [content, setContent] = useState(initialContent)


  // ── Platform-specific configs ────────────────────────────────────────
  const [pinterestBoardIds, setPinterestBoardIds] = useState<Record<string, string>>(
    initialPlatformConfigs?.pinterestBoardIds || {}
  )
  const [pinterestPinTitles, setPinterestPinTitles] = useState<Record<string, string>>(
    initialPlatformConfigs?.pinterestPinTitles || {}
  )
  const [pinterestLinks, setPinterestLinks] = useState<Record<string, string>>(
    initialPlatformConfigs?.pinterestLinks || {}
  )
  const [tiktokConfigs, setTiktokConfigs] = useState<Record<string, TiktokConfig>>(
    initialPlatformConfigs?.tiktokConfigs || {}
  )
  const [instagramReelConfigs, setInstagramReelConfigs] = useState<Record<string, InstagramReelConfig>>(
    initialPlatformConfigs?.instagramReelConfigs || {}
  )
  const [instagramFacebookPostConfigs, setInstagramFacebookPostConfigs] = useState<Record<string, InstagramFacebookPostConfig>>(
    initialPlatformConfigs?.instagramFacebookPostConfigs || {}
  )
  const [youtubeConfigs, setYoutubeConfigs] = useState<Record<string, YoutubeConfig>>(
    initialPlatformConfigs?.youtubeConfigs || {}
  )
  const [slackChannels, setSlackChannels] = useState<Record<string, SlackChannelChoice>>(
    initialPlatformConfigs?.slackChannels || {}
  )
  const [firstComments, setFirstComments] = useState<Record<string, string>>(
    initialPlatformConfigs?.firstComments || {}
  )
  const [googleBusinessCtas, setGoogleBusinessCtas] = useState<Record<string, GoogleBusinessCtaConfig>>(
    initialPlatformConfigs?.googleBusinessCtas || {}
  )
  const [threadParts, setThreadParts] = useState<Record<string, string[]>>(
    initialPlatformConfigs?.threadParts || {}
  )
  const [replyControls, setReplyControls] = useState<Record<string, string>>(
    initialPlatformConfigs?.replyControls || {}
  )
  const [topicTags, setTopicTags] = useState<Record<string, string>>(
    initialPlatformConfigs?.topicTags || {}
  )

  // Which accounts' remembered settings have been applied to this draft (see
  // "Per-account defaults" below).
  const seededAccounts = useRef<Set<string>>(new Set())
  // Stored settings the editor shows no field for, put back on save (`editor-carried-metadata.ts`).
  const carried = useRef<Record<string, Record<string, unknown>>>({})
  const [seedEpoch, setSeedEpoch] = useState(0)
  // Called wherever the configs are replaced wholesale, so the replacement's
  // gaps are filled again.
  const reseed = useCallback(() => {
    seededAccounts.current = new Set()
    setSeedEpoch(e => e + 1)
  }, [])

  const handleSlackChannelChange = useCallback((accountId: string, channel: SlackChannelChoice) => {
    setSlackChannels(prev => ({ ...prev, [accountId]: channel }))
  }, [])

  const handleFirstCommentChange = useCallback((accountId: string, text: string) => {
    setFirstComments(prev => ({ ...prev, [accountId]: text }))
  }, [])

  const handleThreadPartsChange = useCallback((accountId: string, parts: string[]) => {
    setThreadParts(prev => ({ ...prev, [accountId]: parts }))
  }, [])

  const handleReplyControlChange = useCallback((accountId: string, value: string) => {
    setReplyControls(prev => ({ ...prev, [accountId]: value }))
  }, [])

  const handleTopicTagChange = useCallback((accountId: string, value: string) => {
    setTopicTags(prev => ({ ...prev, [accountId]: value }))
  }, [])

  const handleGoogleBusinessCtaChange = useCallback((accountId: string, config: GoogleBusinessCtaConfig) => {
    setGoogleBusinessCtas(prev => ({ ...prev, [accountId]: { ...prev[accountId], ...config } }))
  }, [])

  const handlePinterestBoardChange = useCallback((accountId: string, boardId: string) => {
    setPinterestBoardIds(prev => ({ ...prev, [accountId]: boardId }))
  }, [])

  const handlePinterestPinTitleChange = useCallback((accountId: string, pinTitle: string) => {
    setPinterestPinTitles(prev => ({ ...prev, [accountId]: pinTitle }))
  }, [])

  const handlePinterestLinkChange = useCallback((accountId: string, link: string) => {
    setPinterestLinks(prev => ({ ...prev, [accountId]: link }))
  }, [])

  const handleTiktokConfigChange = useCallback((accountId: string, config: TiktokConfig) => {
    setTiktokConfigs(prev => ({ ...prev, [accountId]: { ...prev[accountId], ...config } }))
  }, [])

  const handleInstagramReelConfigChange = useCallback((accountId: string, config: InstagramReelConfig) => {
    setInstagramReelConfigs(prev => ({ ...prev, [accountId]: { ...prev[accountId], ...config } }))
  }, [])

  const handleInstagramFacebookPostConfigChange = useCallback((accountId: string, config: InstagramFacebookPostConfig) => {
    setInstagramFacebookPostConfigs(prev => ({ ...prev, [accountId]: { ...prev[accountId], ...config } }))
  }, [])

  const handleYoutubeConfigChange = useCallback((accountId: string, config: YoutubeConfig) => {
    setYoutubeConfigs(prev => ({ ...prev, [accountId]: { ...prev[accountId], ...config } }))
  }, [])

  // ── buildPlatformMetadata ────────────────────────────────────────────
  const buildPlatformMetadata = useCallback((selectedPlatforms: string[]): Record<string, Record<string, unknown>> => {
    const platformMetadata: Record<string, Record<string, unknown>> = {}
    selectedPlatforms.forEach(accountId => {
      const account = socialAccounts.find(a => a.id === accountId)
      if (!account) return
      const platform = account.platform.toLowerCase()
      const metadata: Record<string, unknown> = { ...(carried.current[accountId] ?? {}) }

      if (platform === 'pinterest') {
        if (pinterestBoardIds[accountId]) metadata.boardId = pinterestBoardIds[accountId]
        if (pinterestPinTitles[accountId]) metadata.pinTitle = pinterestPinTitles[accountId]
        // The pin's destination. Only a real address is written: a half-typed
        // one would be refused by Pinterest at publish, long after the edit.
        const link = pinterestLinks[accountId]?.trim()
        if (link && isPinterestLink(link)) metadata.link = link
      } else if (platform === 'tiktok') {
        const config = tiktokConfigs[accountId]
        if (config?.privacyLevel) metadata.privacyLevel = config.privacyLevel
        if (config?.allowComments !== undefined) metadata.allowComments = config.allowComments
        if (config?.allowDuet !== undefined) metadata.allowDuet = config.allowDuet
        if (config?.allowStitch !== undefined) metadata.allowStitch = config.allowStitch
        // Disclosure flags are only written when true. A post that predates
        // them, or one where the creator answered "no", carries nothing —
        // which the publisher reads as false, the correct default for a
        // declaration the creator has to actively make.
        if (config?.brandedContent) metadata.brandedContent = true
        if (config?.brandOrganic) metadata.brandOrganic = true
        if (config?.aiGenerated) metadata.aiGenerated = true
        // Finish it in the TikTok app: written only when on, like the disclosures.
        if (config?.sendToApp) metadata.sendToApp = true
      } else if (platform === 'youtube') {
        const config = youtubeConfigs[accountId]
        if (config?.privacyStatus) metadata.privacyStatus = config.privacyStatus
        // Only what the user actually set. An absent key means "the default the
        // publisher has always used", so an empty title must not be written as
        // one — it would override the body-derived title with nothing.
        if (config?.title?.trim()) metadata.title = config.title.trim()
        if (config?.description?.trim()) metadata.description = config.description.trim()
        if (config?.categoryId) metadata.categoryId = config.categoryId
        if (config?.defaultAudioLanguage?.trim()) metadata.defaultAudioLanguage = config.defaultAudioLanguage.trim()
        // A tri-state: unset means "let YouTube use the channel default", which
        // is what happened for every video before this field existed.
        if (config?.madeForKids !== undefined) metadata.madeForKids = config.madeForKids
        if (config?.containsSyntheticMedia !== undefined) metadata.containsSyntheticMedia = config.containsSyntheticMedia
        if (config?.thumbnailUrl?.trim()) metadata.thumbnailUrl = config.thumbnailUrl.trim()
        if (config?.shorts !== undefined) metadata.shorts = config.shorts
        // The Tags field's list; empty, the hashtags are the tags again.
        if (config?.tags?.length) metadata.tags = config.tags
      } else if (platform === 'instagram') {
        const reelConfig = instagramReelConfigs[accountId]
        if (reelConfig?.postToGrid !== undefined) metadata.postToGrid = reelConfig.postToGrid
        if (reelConfig?.coverUrl?.trim()) metadata.coverUrl = reelConfig.coverUrl.trim()
        const postConfig = instagramFacebookPostConfigs[accountId]
        if (postConfig?.publishType) metadata.publishType = postConfig.publishType
        // Co-authors, only on a feed post or Reel: a story takes none, so the
        // names stay in the field but are not saved while it is a story.
        if (reelConfig?.collaborators?.length && postConfig?.publishType !== 'story') {
          metadata.collaborators = reelConfig.collaborators
        }
        // Instagram's AI info label (`instagram/ai-label.ts`); off is not stored.
        if (reelConfig?.aiGenerated) metadata.aiGenerated = true
      } else if (platform === 'facebook') {
        const postConfig = instagramFacebookPostConfigs[accountId]
        if (postConfig?.publishType) metadata.publishType = postConfig.publishType
        // A Reel's cover, kept only on a reel: the feed and story publishers have no cover.
        const cover = instagramReelConfigs[accountId]?.coverUrl?.trim()
        if (postConfig?.publishType === 'reel' && cover) metadata.coverUrl = cover
      } else if (platform === 'google_business') {
        // The button, and its link only once it is a real address: a
        // half-typed one is the composer's warning, not a stored setting.
        const cta = googleBusinessCtas[accountId]
        if (cta?.callToAction) metadata.callToAction = cta.callToAction
        const url = cta?.callToActionUrl?.trim()
        if (url && isCtaUrl(url)) metadata.callToActionUrl = url
      } else if (platform === 'slack') {
        // Unset is a choice too: the account's default channel at send time.
        const channel = slackChannels[accountId]
        if (channel?.id) {
          metadata.channelId = channel.id
          if (channel.name) metadata.channelName = channel.name
        }
      }

      // Every platform that takes one. Only what was typed: an empty field
      // writes nothing, so the post goes out without a comment.
      if (supportsFirstComment(platform) && firstComments[accountId]?.trim()) {
        metadata.firstComment = firstComments[accountId].trim()
      }

      // An X thread: the replies typed, blanks dropped. None writes nothing.
      if (supportsThreadChain(platform)) {
        const parts = (threadParts[accountId] ?? []).map(p => p.trim()).filter(Boolean)
        if (parts.length) metadata.threadParts = parts
      }

      // Threads: who can reply. `everyone` is the default and writes nothing.
      if (platform === 'threads') {
        const control = replyControls[accountId]
        if (isThreadsReplyControl(control) && control !== 'everyone') metadata.replyControl = control
        else delete metadata.replyControl
        // The topic, as Threads takes it; one it would refuse is not saved.
        const topic = validTopicTag(topicTags[accountId])
        if (topic) metadata.topicTag = topic
        else delete metadata.topicTag
      }

      if (Object.keys(metadata).length > 0) {
        platformMetadata[accountId] = metadata
      }
    })
    return platformMetadata
  }, [socialAccounts, pinterestBoardIds, pinterestPinTitles, pinterestLinks, tiktokConfigs, youtubeConfigs, instagramReelConfigs, instagramFacebookPostConfigs, slackChannels, firstComments, threadParts, googleBusinessCtas, replyControls, topicTags])

  // ── loadPlatformConfigsFromPost ──────────────────────────────────────
  const loadPlatformConfigsFromPost = useCallback((post: ScheduledPost) => {
    carried.current = carriedMetadata(post.platformMetadata)
    if (post.platformMetadata) {
      const newPinterestBoardIds: Record<string, string> = {}
      const newPinterestPinTitles: Record<string, string> = {}
      const newPinterestLinks: Record<string, string> = {}
      const newTiktokConfigs: Record<string, TiktokConfig> = {}
      const newInstagramReelConfigs: Record<string, InstagramReelConfig> = {}
      const newInstagramFacebookPostConfigs: Record<string, InstagramFacebookPostConfig> = {}
      const newYoutubeConfigs: Record<string, YoutubeConfig> = {}
      const newSlackChannels: Record<string, SlackChannelChoice> = {}
      const newFirstComments: Record<string, string> = {}
      const newThreadParts: Record<string, string[]> = {}
      const newGoogleBusinessCtas: Record<string, GoogleBusinessCtaConfig> = {}
      const newReplyControls: Record<string, string> = {}
      const newTopicTags: Record<string, string> = {}

      Object.entries(post.platformMetadata).forEach(([accountId, meta]) => {
        const m = meta as Record<string, unknown>
        if (m.boardId) newPinterestBoardIds[accountId] = m.boardId as string
        if (typeof m.channelId === 'string' && m.channelId) {
          newSlackChannels[accountId] = { id: m.channelId, name: typeof m.channelName === 'string' ? m.channelName : '' }
        }
        if (m.pinTitle) newPinterestPinTitles[accountId] = m.pinTitle as string
        if (typeof m.firstComment === 'string' && m.firstComment) newFirstComments[accountId] = m.firstComment
        if (isThreadsReplyControl(m.replyControl)) newReplyControls[accountId] = m.replyControl
        if (typeof m.topicTag === 'string' && m.topicTag) newTopicTags[accountId] = m.topicTag
        if (Array.isArray(m.threadParts)) {
          const parts = m.threadParts.filter((p): p is string => typeof p === 'string' && p.trim() !== '')
          if (parts.length) newThreadParts[accountId] = parts
        }
        if (typeof m.link === 'string' && m.link) newPinterestLinks[accountId] = m.link
        if (typeof m.callToAction === 'string' || typeof m.callToActionUrl === 'string') {
          newGoogleBusinessCtas[accountId] = {
            ...(typeof m.callToAction === 'string' ? { callToAction: m.callToAction } : {}),
            ...(typeof m.callToActionUrl === 'string' ? { callToActionUrl: m.callToActionUrl } : {}),
          }
        }
        // Every TikTok key has to appear in this predicate AND in the object
        // below, because it replaces the whole config rather than merging. A
        // key missing from either is silently dropped when the post is
        // reopened for editing.
        if (
          m.privacyLevel !== undefined ||
          m.allowComments !== undefined ||
          m.allowDuet !== undefined ||
          m.allowStitch !== undefined ||
          m.brandedContent !== undefined ||
          m.brandOrganic !== undefined ||
          m.aiGenerated !== undefined ||
          m.sendToApp !== undefined
        ) {
          const account = socialAccounts.find(a => a.id === accountId)
          if (account?.platform === 'tiktok') {
            newTiktokConfigs[accountId] = {
              privacyLevel: m.privacyLevel as string,
              allowComments: m.allowComments as boolean,
              allowDuet: m.allowDuet as boolean,
              allowStitch: m.allowStitch as boolean,
              brandedContent: m.brandedContent === true,
              brandOrganic: m.brandOrganic === true,
              aiGenerated: m.aiGenerated === true,
              ...(m.sendToApp === true ? { sendToApp: true } : {}),
            }
          }
        }
        const collaborators = Array.isArray(m.collaborators)
          ? m.collaborators.filter((c): c is string => typeof c === 'string' && c !== '')
          : []
        if (m.postToGrid !== undefined || typeof m.coverUrl === 'string' || collaborators.length || m.aiGenerated === true) {
          newInstagramReelConfigs[accountId] = {
            ...(m.postToGrid !== undefined ? { postToGrid: m.postToGrid as boolean } : {}),
            ...(typeof m.coverUrl === 'string' ? { coverUrl: m.coverUrl } : {}),
            ...(collaborators.length ? { collaborators } : {}),
            ...(m.aiGenerated === true ? { aiGenerated: true } : {}),
          }
        }
        if (m.publishType !== undefined) newInstagramFacebookPostConfigs[accountId] = { publishType: m.publishType as MetaPublishType }
        {
          const youtube: Record<string, unknown> = {}
          if (m.privacyStatus !== undefined) youtube.privacyStatus = m.privacyStatus
          if (m.title !== undefined) youtube.title = m.title
          if (m.description !== undefined) youtube.description = m.description
          if (m.categoryId !== undefined) youtube.categoryId = m.categoryId
          if (typeof m.defaultAudioLanguage === 'string') youtube.defaultAudioLanguage = m.defaultAudioLanguage
          if (m.madeForKids !== undefined) youtube.madeForKids = m.madeForKids
          if (m.containsSyntheticMedia !== undefined) youtube.containsSyntheticMedia = m.containsSyntheticMedia
          if (typeof m.thumbnailUrl === 'string') youtube.thumbnailUrl = m.thumbnailUrl
          if (m.shorts !== undefined) youtube.shorts = m.shorts
          if (Array.isArray(m.tags)) youtube.tags = m.tags
          if (Object.keys(youtube).length > 0) {
            newYoutubeConfigs[accountId] = youtube as YoutubeConfig
          }
        }
      })

      setPinterestBoardIds(newPinterestBoardIds)
      setPinterestPinTitles(newPinterestPinTitles)
      setPinterestLinks(newPinterestLinks)
      setTiktokConfigs(newTiktokConfigs)
      setInstagramReelConfigs(newInstagramReelConfigs)
      setInstagramFacebookPostConfigs(newInstagramFacebookPostConfigs)
      setYoutubeConfigs(newYoutubeConfigs)
      setSlackChannels(newSlackChannels)
      setFirstComments(newFirstComments)
      setThreadParts(newThreadParts)
      setGoogleBusinessCtas(newGoogleBusinessCtas)
      setReplyControls(newReplyControls)
      setTopicTags(newTopicTags)
    } else {
      setPinterestBoardIds({})
      setPinterestPinTitles({})
      setPinterestLinks({})
      setTiktokConfigs({})
      setInstagramReelConfigs({})
      setInstagramFacebookPostConfigs({})
      setYoutubeConfigs({})
      setSlackChannels({})
      setFirstComments({})
      setThreadParts({})
      setGoogleBusinessCtas({})
      setReplyControls({})
      setTopicTags({})
    }
    reseed()
  }, [reseed, socialAccounts])

  // ── restorePlatformConfigs ───────────────────────────────────────────
  const restorePlatformConfigs = useCallback((configs: PlatformConfigsSnapshot) => {
    setPinterestBoardIds(configs.pinterestBoardIds || {})
    setPinterestPinTitles(configs.pinterestPinTitles || {})
    setPinterestLinks(configs.pinterestLinks || {})
    setTiktokConfigs(configs.tiktokConfigs || {})
    setInstagramReelConfigs(configs.instagramReelConfigs || {})
    setInstagramFacebookPostConfigs(configs.instagramFacebookPostConfigs || {})
    setYoutubeConfigs(configs.youtubeConfigs || {})
    setSlackChannels(configs.slackChannels || {})
    setFirstComments(configs.firstComments || {})
    setThreadParts(configs.threadParts || {})
    setGoogleBusinessCtas(configs.googleBusinessCtas || {})
    setReplyControls(configs.replyControls || {})
    setTopicTags(configs.topicTags || {})
    reseed()
  }, [reseed])

  // ── resetAllState ────────────────────────────────────────────────────
  const resetAllState = useCallback(() => {
    carried.current = {}
    setContent('')
    setPinterestBoardIds({})
    setPinterestPinTitles({})
    setPinterestLinks({})
    setTiktokConfigs({})
    setInstagramReelConfigs({})
    setInstagramFacebookPostConfigs({})
    setYoutubeConfigs({})
    setSlackChannels({})
    setFirstComments({})
    setThreadParts({})
    setGoogleBusinessCtas({})
    setReplyControls({})
    setTopicTags({})
    reseed()
  }, [reseed])

  // ── Per-account defaults ─────────────────────────────────────────────
  // Fill what is still unset from the account's last published post
  // (`lib/platforms/post-defaults.ts`). Only gaps: a value the user picked, or
  // one a reopened post carries, always wins. Re-runs after a reset or a load,
  // which is when gaps appear. Once per account per draft, so a value the user
  // clears back to "unset" (YouTube's made-for-kids) stays cleared.
  useEffect(() => {
    const fresh = socialAccounts.filter(a => a.postDefaults && !seededAccounts.current.has(a.id))
    if (!fresh.length) return
    fresh.forEach(a => seededAccounts.current.add(a.id))
    setPinterestBoardIds(prev => {
      let next = prev
      for (const account of fresh) {
        const boardId = account.postDefaults?.boardId
        if (account.platform !== 'pinterest' || typeof boardId !== 'string' || prev[account.id]) continue
        if (next === prev) next = { ...prev }
        next[account.id] = boardId
      }
      return next
    })
    setYoutubeConfigs(prev => {
      let next = prev
      for (const account of fresh) {
        const defaults = account.postDefaults
        if (account.platform !== 'youtube' || !defaults) continue
        const current: YoutubeConfig = prev[account.id] || {}
        const fill: YoutubeConfig = {}
        if (current.privacyStatus === undefined && typeof defaults.privacyStatus === 'string') {
          fill.privacyStatus = defaults.privacyStatus as YoutubeConfig['privacyStatus']
        }
        if (current.categoryId === undefined && typeof defaults.categoryId === 'string') {
          fill.categoryId = defaults.categoryId
        }
        if (current.madeForKids === undefined && typeof defaults.madeForKids === 'boolean') {
          fill.madeForKids = defaults.madeForKids
        }
        if (!Object.keys(fill).length) continue
        if (next === prev) next = { ...prev }
        next[account.id] = { ...current, ...fill }
      }
      return next
    })
  }, [socialAccounts, seedEpoch])

  return {
    // Content
    content,
    setContent,

    // Platform-specific configs
    pinterestBoardIds,
    handlePinterestBoardChange,
    pinterestPinTitles,
    handlePinterestPinTitleChange,
    pinterestLinks,
    handlePinterestLinkChange,
    tiktokConfigs,
    handleTiktokConfigChange,
    instagramReelConfigs,
    handleInstagramReelConfigChange,
    instagramFacebookPostConfigs,
    handleInstagramFacebookPostConfigChange,
    youtubeConfigs,
    handleYoutubeConfigChange,
    slackChannels,
    handleSlackChannelChange,
    firstComments,
    handleFirstCommentChange,
    threadParts,
    handleThreadPartsChange,
    googleBusinessCtas,
    handleGoogleBusinessCtaChange,
    replyControls,
    handleReplyControlChange,
    topicTags,
    handleTopicTagChange,

    // Utilities
    buildPlatformMetadata,
    loadPlatformConfigsFromPost,
    restorePlatformConfigs,
    resetAllState,
  }
}
