'use client'

import { useState, useCallback, useEffect, useRef, Dispatch, SetStateAction } from 'react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { supportsThreadChain } from '@/lib/platforms/common/thread-chain'

// Platform-specific config types (matching compose-canvas props)
//
// TikTok's is defined next to its API client instead, because the publisher
// needs the same shape and the two used to be spelled out separately — which
// is how `privacyLevel` ended up optional here and silently defaulted there.
export type { TikTokPostConfig as TiktokConfig } from '@/lib/platforms/tiktok/creator-info'
import type { TikTokPostConfig as TiktokConfig } from '@/lib/platforms/tiktok/creator-info'
export type InstagramReelConfig = { postToGrid?: boolean }
export type InstagramFacebookPostConfig = { publishType?: 'timeline' | 'story' }
// Same reason as TikTok's above: the publisher reads this exact shape.
export type { YouTubePostConfig as YoutubeConfig } from '@/lib/platforms/youtube/config'
import type { YouTubePostConfig as YoutubeConfig } from '@/lib/platforms/youtube/config'
export type XCommunityConfig = { communityId?: string; communityName?: string; shareWithFollowers?: boolean }

/** Every per-account option the composer holds, as persisted in localStorage. */
export interface PlatformConfigsSnapshot {
  pinterestBoardIds?: Record<string, string>
  pinterestPinTitles?: Record<string, string>
  pinterestPinLinks?: Record<string, string>
  /** accountId -> first comment (Facebook, LinkedIn). */
  firstComments?: Record<string, string>
  tiktokConfigs?: Record<string, TiktokConfig>
  instagramReelConfigs?: Record<string, InstagramReelConfig>
  instagramFacebookPostConfigs?: Record<string, InstagramFacebookPostConfig>
  youtubeConfigs?: Record<string, YoutubeConfig>
  xCommunityConfigs?: Record<string, XCommunityConfig>
  /** X / Threads: the parts after the first, per account (`threadParts`). */
  threadParts?: Record<string, string[]>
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
  pinterestPinLinks: Record<string, string>
  handlePinterestPinLinkChange: (accountId: string, pinLink: string) => void
  firstComments: Record<string, string>
  handleFirstCommentChange: (accountId: string, text: string) => void
  tiktokConfigs: Record<string, TiktokConfig>
  handleTiktokConfigChange: (accountId: string, config: TiktokConfig) => void
  instagramReelConfigs: Record<string, InstagramReelConfig>
  handleInstagramReelConfigChange: (accountId: string, config: InstagramReelConfig) => void
  instagramFacebookPostConfigs: Record<string, InstagramFacebookPostConfig>
  handleInstagramFacebookPostConfigChange: (accountId: string, config: InstagramFacebookPostConfig) => void
  youtubeConfigs: Record<string, YoutubeConfig>
  handleYoutubeConfigChange: (accountId: string, config: YoutubeConfig) => void
  xCommunityConfigs: Record<string, XCommunityConfig>
  handleXCommunityConfigChange: (accountId: string, config: XCommunityConfig) => void
  threadParts: Record<string, string[]>
  handleThreadPartsChange: (accountId: string, parts: string[]) => void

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
  const [pinterestPinLinks, setPinterestPinLinks] = useState<Record<string, string>>(
    initialPlatformConfigs?.pinterestPinLinks || {}
  )
  const [firstComments, setFirstComments] = useState<Record<string, string>>(
    initialPlatformConfigs?.firstComments || {}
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
  const [xCommunityConfigs, setXCommunityConfigs] = useState<Record<string, XCommunityConfig>>(
    initialPlatformConfigs?.xCommunityConfigs || {}
  )
  const [threadParts, setThreadParts] = useState<Record<string, string[]>>(
    initialPlatformConfigs?.threadParts || {}
  )

  // Which accounts' remembered settings have been applied to this draft (see
  // "Per-account defaults" below).
  const seededAccounts = useRef<Set<string>>(new Set())
  const [seedEpoch, setSeedEpoch] = useState(0)
  // Called wherever the configs are replaced wholesale, so the replacement's
  // gaps are filled again.
  const reseed = useCallback(() => {
    seededAccounts.current = new Set()
    setSeedEpoch(e => e + 1)
  }, [])

  const handlePinterestBoardChange = useCallback((accountId: string, boardId: string) => {
    setPinterestBoardIds(prev => ({ ...prev, [accountId]: boardId }))
  }, [])

  const handlePinterestPinTitleChange = useCallback((accountId: string, pinTitle: string) => {
    setPinterestPinTitles(prev => ({ ...prev, [accountId]: pinTitle }))
  }, [])

  const handlePinterestPinLinkChange = useCallback((accountId: string, pinLink: string) => {
    setPinterestPinLinks(prev => ({ ...prev, [accountId]: pinLink }))
  }, [])

  const handleFirstCommentChange = useCallback((accountId: string, text: string) => {
    setFirstComments(prev => ({ ...prev, [accountId]: text }))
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

  const handleXCommunityConfigChange = useCallback((accountId: string, config: XCommunityConfig) => {
    setXCommunityConfigs(prev => ({ ...prev, [accountId]: { ...prev[accountId], ...config } }))
  }, [])

  const handleThreadPartsChange = useCallback((accountId: string, parts: string[]) => {
    setThreadParts(prev => ({ ...prev, [accountId]: parts }))
  }, [])

  // ── buildPlatformMetadata ────────────────────────────────────────────
  const buildPlatformMetadata = useCallback((selectedPlatforms: string[]): Record<string, Record<string, unknown>> => {
    const platformMetadata: Record<string, Record<string, unknown>> = {}
    selectedPlatforms.forEach(accountId => {
      const account = socialAccounts.find(a => a.id === accountId)
      if (!account) return
      const platform = account.platform.toLowerCase()
      const metadata: Record<string, unknown> = {}

      if (platform === 'pinterest') {
        if (pinterestBoardIds[accountId]) metadata.boardId = pinterestBoardIds[accountId]
        if (pinterestPinTitles[accountId]) metadata.pinTitle = pinterestPinTitles[accountId]
        if (pinterestPinLinks[accountId]?.trim()) metadata.pinLink = pinterestPinLinks[accountId].trim()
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
      } else if (platform === 'youtube') {
        const config = youtubeConfigs[accountId]
        if (config?.privacyStatus) metadata.privacyStatus = config.privacyStatus
        // Only what the user actually set. An absent key means "the default the
        // publisher has always used", so an empty title must not be written as
        // one — it would override the body-derived title with nothing.
        if (config?.title?.trim()) metadata.title = config.title.trim()
        if (config?.description?.trim()) metadata.description = config.description.trim()
        if (config?.categoryId) metadata.categoryId = config.categoryId
        // A tri-state: unset means "let YouTube use the channel default", which
        // is what happened for every video before this field existed.
        if (config?.madeForKids !== undefined) metadata.madeForKids = config.madeForKids
        if (config?.shorts !== undefined) metadata.shorts = config.shorts
      } else if (platform === 'instagram') {
        const reelConfig = instagramReelConfigs[accountId]
        if (reelConfig?.postToGrid !== undefined) metadata.postToGrid = reelConfig.postToGrid
        const postConfig = instagramFacebookPostConfigs[accountId]
        if (postConfig?.publishType) metadata.publishType = postConfig.publishType
      } else if (platform === 'facebook') {
        const postConfig = instagramFacebookPostConfigs[accountId]
        if (postConfig?.publishType) metadata.publishType = postConfig.publishType
      } else if (platform === 'x') {
        const config = xCommunityConfigs[accountId]
        if (config?.communityId) {
          metadata.communityId = config.communityId
          metadata.communityName = config.communityName
          if (config.shareWithFollowers) metadata.shareWithFollowers = config.shareWithFollowers
        }
      }

      // Posted by the publisher right after the post goes live. Not on a
      // Facebook Story, which has no comments.
      const firstComment = firstComments[accountId]?.trim()
      if (
        firstComment &&
        (platform === 'linkedin' || platform === 'facebook') &&
        metadata.publishType !== 'story'
      ) {
        metadata.firstComment = firstComment
      }

      // A thread chain's further parts. Blank boxes are dropped rather than
      // blocking: an "Add to thread" clicked and left empty means nothing.
      if (supportsThreadChain(platform)) {
        const parts = (threadParts[accountId] || []).map(p => p.trim()).filter(Boolean)
        if (parts.length > 0) metadata.threadParts = parts
      }

      if (Object.keys(metadata).length > 0) {
        platformMetadata[accountId] = metadata
      }
    })
    return platformMetadata
  }, [socialAccounts, pinterestBoardIds, pinterestPinTitles, pinterestPinLinks, tiktokConfigs, youtubeConfigs, instagramReelConfigs, instagramFacebookPostConfigs, xCommunityConfigs, firstComments, threadParts])

  // ── loadPlatformConfigsFromPost ──────────────────────────────────────
  const loadPlatformConfigsFromPost = useCallback((post: ScheduledPost) => {
    if (post.platformMetadata) {
      const newPinterestBoardIds: Record<string, string> = {}
      const newPinterestPinTitles: Record<string, string> = {}
      const newPinterestPinLinks: Record<string, string> = {}
      const newFirstComments: Record<string, string> = {}
      const newTiktokConfigs: Record<string, TiktokConfig> = {}
      const newInstagramReelConfigs: Record<string, InstagramReelConfig> = {}
      const newInstagramFacebookPostConfigs: Record<string, InstagramFacebookPostConfig> = {}
      const newYoutubeConfigs: Record<string, YoutubeConfig> = {}
      const newXCommunityConfigs: Record<string, XCommunityConfig> = {}
      const newThreadParts: Record<string, string[]> = {}

      Object.entries(post.platformMetadata).forEach(([accountId, meta]) => {
        const m = meta as Record<string, unknown>
        if (m.boardId) newPinterestBoardIds[accountId] = m.boardId as string
        if (m.pinTitle) newPinterestPinTitles[accountId] = m.pinTitle as string
        if (m.pinLink) newPinterestPinLinks[accountId] = m.pinLink as string
        if (typeof m.firstComment === 'string' && m.firstComment) newFirstComments[accountId] = m.firstComment
        if (Array.isArray(m.threadParts)) {
          newThreadParts[accountId] = m.threadParts.filter((p): p is string => typeof p === 'string')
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
          m.aiGenerated !== undefined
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
            }
          }
        }
        if (m.postToGrid !== undefined) newInstagramReelConfigs[accountId] = { postToGrid: m.postToGrid as boolean }
        if (m.publishType !== undefined) newInstagramFacebookPostConfigs[accountId] = { publishType: m.publishType as 'timeline' | 'story' }
        {
          const youtube: Record<string, unknown> = {}
          if (m.privacyStatus !== undefined) youtube.privacyStatus = m.privacyStatus
          if (m.title !== undefined) youtube.title = m.title
          if (m.description !== undefined) youtube.description = m.description
          if (m.categoryId !== undefined) youtube.categoryId = m.categoryId
          if (m.madeForKids !== undefined) youtube.madeForKids = m.madeForKids
          if (m.shorts !== undefined) youtube.shorts = m.shorts
          if (Object.keys(youtube).length > 0) {
            newYoutubeConfigs[accountId] = youtube as YoutubeConfig
          }
        }
        if (m.communityId !== undefined) {
          const account = socialAccounts.find(a => a.id === accountId)
          if (account?.platform === 'x') {
            newXCommunityConfigs[accountId] = {
              communityId: m.communityId as string,
              communityName: m.communityName as string | undefined,
              shareWithFollowers: m.shareWithFollowers as boolean | undefined,
            }
          }
        }
      })

      setPinterestBoardIds(newPinterestBoardIds)
      setPinterestPinTitles(newPinterestPinTitles)
      setPinterestPinLinks(newPinterestPinLinks)
      setFirstComments(newFirstComments)
      setTiktokConfigs(newTiktokConfigs)
      setInstagramReelConfigs(newInstagramReelConfigs)
      setInstagramFacebookPostConfigs(newInstagramFacebookPostConfigs)
      setYoutubeConfigs(newYoutubeConfigs)
      setXCommunityConfigs(newXCommunityConfigs)
      setThreadParts(newThreadParts)
    } else {
      setPinterestBoardIds({})
      setPinterestPinTitles({})
      setPinterestPinLinks({})
      setFirstComments({})
      setTiktokConfigs({})
      setInstagramReelConfigs({})
      setInstagramFacebookPostConfigs({})
      setYoutubeConfigs({})
      setXCommunityConfigs({})
      setThreadParts({})
    }
    reseed()
  }, [reseed, socialAccounts])

  // ── restorePlatformConfigs ───────────────────────────────────────────
  const restorePlatformConfigs = useCallback((configs: PlatformConfigsSnapshot) => {
    setPinterestBoardIds(configs.pinterestBoardIds || {})
    setPinterestPinTitles(configs.pinterestPinTitles || {})
    setPinterestPinLinks(configs.pinterestPinLinks || {})
    setFirstComments(configs.firstComments || {})
    setTiktokConfigs(configs.tiktokConfigs || {})
    setInstagramReelConfigs(configs.instagramReelConfigs || {})
    setInstagramFacebookPostConfigs(configs.instagramFacebookPostConfigs || {})
    setYoutubeConfigs(configs.youtubeConfigs || {})
    setXCommunityConfigs(configs.xCommunityConfigs || {})
    setThreadParts(configs.threadParts || {})
    reseed()
  }, [reseed])

  // ── resetAllState ────────────────────────────────────────────────────
  const resetAllState = useCallback(() => {
    setContent('')
    setPinterestBoardIds({})
    setPinterestPinTitles({})
    setPinterestPinLinks({})
    setFirstComments({})
    setTiktokConfigs({})
    setInstagramReelConfigs({})
    setInstagramFacebookPostConfigs({})
    setYoutubeConfigs({})
    setXCommunityConfigs({})
    setThreadParts({})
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
    pinterestPinLinks,
    handlePinterestPinLinkChange,
    firstComments,
    handleFirstCommentChange,
    tiktokConfigs,
    handleTiktokConfigChange,
    instagramReelConfigs,
    handleInstagramReelConfigChange,
    instagramFacebookPostConfigs,
    handleInstagramFacebookPostConfigChange,
    youtubeConfigs,
    handleYoutubeConfigChange,
    xCommunityConfigs,
    handleXCommunityConfigChange,
    threadParts,
    handleThreadPartsChange,

    // Utilities
    buildPlatformMetadata,
    loadPlatformConfigsFromPost,
    restorePlatformConfigs,
    resetAllState,
  }
}
