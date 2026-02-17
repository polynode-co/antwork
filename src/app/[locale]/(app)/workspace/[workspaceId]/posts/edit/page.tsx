'use client'

import React, { useCallback } from 'react'
import { useParams, useRouter, useSearchParams } from 'next/navigation'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import {
  ArrowLeft,
  FileText,
  Users,
  Calendar as CalendarIcon
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { ScheduledPost } from '@/types/database'
import { canEditOrDeletePost as canEditOrDeletePostUtil } from '@/lib/utils'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { MediaFile } from '@/components/ui/media-upload'
import { StorageService } from '@/services/storage-service'
import {
  getPlatformSpecs,
  getRequiredMediaTypes,
  detectMediaTypeFromPath
} from '@/lib/platforms/client'
import NextImage from 'next/image'
import { getPlatformLogo, getPlatformDisplayName } from '@/lib/platform-utils'
import { useCampaignSidebar } from '@/components/workspace/campaign-sidebar-provider'
import { ComposeCanvas } from '@/components/workspace/compose-canvas'
import { AIContentModal } from '@/components/workspace/compose/ai-content-modal'
import { usePostEditor } from '@/hooks/use-post-editor'
import { useTranslations, useLocale } from 'next-intl'
import { FullCalendar, FullCalendarTranslations } from '@/components/calendar/full-calendar'
import { PostDetailsModal } from '@/components/posts/dialogs/post-details-modal'

export default function BulkEditPage() {
  const params = useParams()
  const router = useRouter()
  const searchParams = useSearchParams()
  const workspaceId = params.workspaceId as string
  const locale = useLocale()
  const t = useTranslations('posts.bulkEdit')
  const tCalendarPage = useTranslations('calendarPage')

  const { campaigns, scheduledPosts, refreshPosts, currentWorkspace } = useWorkspace()
  const { user } = useAuth()
  const { socialAccounts } = useSocialAccounts()
  const { setSidebarProps } = useCampaignSidebar()

  // Parse post IDs from URL
  const postIds = React.useMemo(() => {
    const idsParam = searchParams.get('ids')
    if (!idsParam) return []
    return idsParam.split(',').filter(Boolean)
  }, [searchParams])

  // Publish action state
  const [publishMode, setPublishMode] = React.useState<'now' | 'schedule'>('schedule')
  const [isPublishing, setIsPublishing] = React.useState(false)

  // Editing state
  const [editingPost, setEditingPost] = React.useState<ScheduledPost | null>(null)
  const [editContent, setEditContent] = React.useState('')
  const [editDate, setEditDate] = React.useState('')
  const [editTime, setEditTime] = React.useState('')
  const [, setIsAutoSaving] = React.useState(false)
  const [, setIsSaved] = React.useState(false)
  const autosaveTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)
  const autoSaveRef = React.useRef<() => Promise<void>>(async () => {})
  const lastSavedStateRef = React.useRef<string>('')
  const lastAttemptedStateRef = React.useRef<string>('')
  const isUploadingMediaRef = React.useRef(false)
  const isSavingMediaRef = React.useRef(false)
  const [, setIsCurrentPostValid] = React.useState(true)
  const pendingEditsRef = React.useRef<Map<string, {
    content: string
    platformTexts: Record<string, string>
    platforms: string[]
  }>>(new Map())
  const [keptMediaUrls, setKeptMediaUrls] = React.useState<string[]>([])
  const [newMediaFiles, setNewMediaFiles] = React.useState<MediaFile[]>([])
  const [editPlatforms, setEditPlatformsState] = React.useState<string[]>([])
  const editPlatformsRef = React.useRef<string[]>([])
  const setEditPlatforms = React.useCallback((value: string[] | ((prev: string[]) => string[])) => {
    setEditPlatformsState(prev => {
      const newValue = typeof value === 'function' ? value(prev) : value
      editPlatformsRef.current = newValue
      return newValue
    })
  }, [])

  // Shared post editor hook (platform configs, brand DNA, AI content, platform tabs)
  const editor = usePostEditor({
    workspaceId,
    userId: user?.uid,
    socialAccounts,
    onAIImageUploaded: (url) => setKeptMediaUrls(prev => [...prev, url]),
  })

  // Keep editor's internal content in sync with editContent
  // (needed for handleAddPlatformTab which uses editor.content as fallback)
  React.useEffect(() => {
    editor.setContent(editContent)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editContent])

  // Destructure commonly used values from editor
  const {
    platformTexts, setPlatformTexts, activeTab, setActiveTab,
    isOptimizingPlatforms, handleAddPlatformTab, handleRemovePlatformTab,
    pinterestBoardIds, handlePinterestBoardChange,
    pinterestPinTitles, handlePinterestPinTitleChange,
    tiktokConfigs, handleTiktokConfigChange,
    instagramReelConfigs, handleInstagramReelConfigChange,
    instagramFacebookPostConfigs, handleInstagramFacebookPostConfigChange,
    youtubeConfigs, handleYoutubeConfigChange,
    brandDna, showAIContentModal, setShowAIContentModal,
  } = editor

  // View state
  const [selectedPostId, setSelectedPostId] = React.useState<string | null>(null)
  const [currentView, setCurrentView] = React.useState<'summary' | 'calendar' | 'post'>('summary')
  const [selectedPostForPreview, setSelectedPostForPreview] = React.useState<ScheduledPost | null>(null)

  // Filter posts from workspace context by the IDs in URL
  const editPosts = React.useMemo(() => {
    const idSet = new Set(postIds)
    return scheduledPosts
      .filter(post => idSet.has(post.id))
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime())
  }, [scheduledPosts, postIds])

  // Refresh posts on mount
  React.useEffect(() => {
    refreshPosts()
  }, [refreshPosts])

  // Initialize selection to first post when entering post view
  React.useEffect(() => {
    if (currentView === 'post' && selectedPostId === null && editPosts.length > 0) {
      setSelectedPostId(editPosts[0].id)
    }
  }, [currentView, selectedPostId, editPosts])

  const selectedPost = selectedPostId ? editPosts.find(p => p.id === selectedPostId) : null

  const selectedPostMediaUrlsSerialized = React.useMemo(() => {
    return (selectedPost?.content?.mediaUrls || []).join(',')
  }, [selectedPost?.content?.mediaUrls])

  const canEditOrDeletePost = React.useCallback((post: ScheduledPost): boolean => {
    return canEditOrDeletePostUtil(post)
  }, [])

  // Media helper functions
  const hasImageMedia = React.useCallback((keptUrls: string[], newFiles: MediaFile[]): boolean => {
    return keptUrls.some(url => {
      const urlWithoutQuery = url.split('?')[0]
      const type = detectMediaTypeFromPath(urlWithoutQuery)
      const hasImageExtension = /\.(jpg|jpeg|png|gif|webp|bmp|svg)(\?|$)/i.test(url)
      return type === 'image' || type === 'gif' || hasImageExtension
    }) || newFiles.some(file => file.file.type.startsWith('image/'))
  }, [])

  const hasVideoMedia = React.useCallback((keptUrls: string[], newFiles: MediaFile[]): boolean => {
    return keptUrls.some(url => {
      const urlWithoutQuery = url.split('?')[0]
      const type = detectMediaTypeFromPath(urlWithoutQuery)
      const hasVideoExtension = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)(\?|$)/i.test(url)
      return type === 'video' || hasVideoExtension
    }) || newFiles.some(file => file.file.type.startsWith('video/'))
  }, [])

  const canSelectPlatform = React.useCallback((platform: string, keptUrls: string[], newFiles: MediaFile[]): { canSelect: boolean; reason?: string } => {
    const specs = getPlatformSpecs(platform)
    if (!specs) return { canSelect: true }
    const requiredTypes = getRequiredMediaTypes(platform)
    if (requiredTypes.length === 0) return { canSelect: true }
    const hasImage = hasImageMedia(keptUrls, newFiles)
    const hasVideo = hasVideoMedia(keptUrls, newFiles)

    if ((platform === 'pinterest' || platform === 'instagram') && !hasImage && !hasVideo) {
      return { canSelect: false, reason: `${specs.displayName} requires an image or video` }
    }
    if ((platform === 'tiktok' || platform === 'youtube') && !hasVideo) {
      return { canSelect: false, reason: `${specs.displayName} requires a video` }
    }
    return { canSelect: true }
  }, [hasImageMedia, hasVideoMedia])

  // Autosave function
  const autoSave = React.useCallback(async () => {
    if (!editingPost || !user?.uid || !workspaceId) return

    const token = await user.getIdToken()
    if (!token) return

    const currentState = JSON.stringify({
      content: editContent,
      date: editDate,
      time: editTime,
      platforms: [...editPlatformsRef.current].sort(),
      keptMediaUrls: keptMediaUrls,
      newMediaFilesCount: newMediaFiles.length,
      platformTexts: platformTexts,
      pinterestBoardIds, pinterestPinTitles, tiktokConfigs, instagramReelConfigs, instagramFacebookPostConfigs, youtubeConfigs
    })

    if (currentState === lastSavedStateRef.current) return
    if (currentState === lastAttemptedStateRef.current) return

    lastAttemptedStateRef.current = currentState

    const hasMediaChanges = newMediaFiles.length > 0 ||
      JSON.stringify(keptMediaUrls) !== JSON.stringify((editingPost.content.mediaUrls || []))
    if (hasMediaChanges) {
      isSavingMediaRef.current = true
    }

    setIsAutoSaving(true)
    try {
      if (editContent.length > 3000) { setIsAutoSaving(false); return }
      if (editPlatformsRef.current.length === 0) { setIsAutoSaving(false); return }

      for (const platformOrId of editPlatformsRef.current) {
        const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
        if (!account) continue
        const validation = canSelectPlatform(account.platform, [...keptMediaUrls], [...newMediaFiles])
        if (!validation.canSelect) { setIsAutoSaving(false); return }
      }

      const scheduledDateTime = new Date(`${editDate}T${editTime}`)
      if (scheduledDateTime <= new Date()) { setIsAutoSaving(false); return }

      // Upload new media files
      let newMediaUrls: string[] = []
      if (newMediaFiles.length > 0) {
        isUploadingMediaRef.current = true
        try {
          const uploadPromises = newMediaFiles.map(async (mediaFile) => {
            const url = await StorageService.uploadWorkspaceMedia(workspaceId, mediaFile.file)
            let fileType: 'image' | 'video' | 'other' = 'other'
            if (mediaFile.file.type.startsWith('image/')) fileType = 'image'
            else if (mediaFile.file.type.startsWith('video/')) fileType = 'video'

            const mediaToken = await user.getIdToken()
            await fetch(`/api/workspace/${workspaceId}/media`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${mediaToken}` },
              body: JSON.stringify({ url, name: mediaFile.file.name, type: fileType, size: mediaFile.file.size, userId: user.uid, tags: ['bulk-edit'] })
            })
            return url
          })
          newMediaUrls = await Promise.all(uploadPromises)
          newMediaFiles.forEach(file => { if (file.preview) URL.revokeObjectURL(file.preview) })
          setNewMediaFiles([])
        } catch (error) {
          console.error('Error uploading media files:', error)
          isUploadingMediaRef.current = false
          setIsAutoSaving(false)
          return
        } finally {
          isUploadingMediaRef.current = false
        }
      }

      const finalKeptMediaUrls = [...keptMediaUrls, ...newMediaUrls]
      setKeptMediaUrls(finalKeptMediaUrls)
      const mediaUrls = finalKeptMediaUrls

      const content: ScheduledPost['content'] = {
        text: editContent.trim(),
        mediaUrls: mediaUrls
      }

      const hasPlatformTextsState = Object.keys(platformTexts).length > 0
      const hasPlatformTextsOnPost = editingPost.platformTexts && Object.keys(editingPost.platformTexts).length > 0
      const platformTextsToSave: Record<string, string> | undefined = hasPlatformTextsState
        ? { ...platformTexts }
        : hasPlatformTextsOnPost ? {} : undefined

      // Build platformMetadata from platform-specific configs
      const platformMetadata = editor.buildPlatformMetadata(editPlatformsRef.current)

      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({
          postId: editingPost.id,
          content,
          scheduledFor: scheduledDateTime.toISOString(),
          platforms: editPlatformsRef.current,
          platformTexts: platformTextsToSave,
          ...(Object.keys(platformMetadata).length > 0 && { platformMetadata }),
          userId: user.uid
        })
      })

      if (response.ok) {
        const savedState = JSON.stringify({
          content: editContent, date: editDate, time: editTime,
          platforms: [...editPlatformsRef.current].sort(),
          keptMediaUrls: finalKeptMediaUrls, newMediaFilesCount: 0, platformTexts: platformTexts
        })
        lastSavedStateRef.current = savedState
        lastAttemptedStateRef.current = savedState
        setKeptMediaUrls(finalKeptMediaUrls)
        await refreshPosts()
        isUploadingMediaRef.current = false
        isSavingMediaRef.current = false
        setIsSaved(true)
      } else {
        const data = await response.json()
        console.error('Autosave failed:', data.error)
        setIsSaved(false)
        isUploadingMediaRef.current = false
        isSavingMediaRef.current = false
      }
    } catch (error) {
      console.error('Error autosaving post:', error)
      setIsSaved(false)
      isUploadingMediaRef.current = false
      isSavingMediaRef.current = false
    } finally {
      setIsAutoSaving(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingPost, editContent, editDate, editTime, keptMediaUrls, newMediaFiles, user, workspaceId, refreshPosts, socialAccounts, canSelectPlatform, platformTexts, pinterestBoardIds, pinterestPinTitles, tiktokConfigs, instagramReelConfigs, instagramFacebookPostConfigs, youtubeConfigs])

  React.useEffect(() => {
    autoSaveRef.current = autoSave
  }, [autoSave])

  // Autosave effect with debouncing
  React.useEffect(() => {
    if (!editingPost) {
      lastSavedStateRef.current = ''
      lastAttemptedStateRef.current = ''
      setIsSaved(false)
      return
    }
    setIsSaved(false)
    if (autosaveTimeoutRef.current) clearTimeout(autosaveTimeoutRef.current)
    autosaveTimeoutRef.current = setTimeout(() => { autoSave() }, 1000)
    return () => { if (autosaveTimeoutRef.current) clearTimeout(autosaveTimeoutRef.current) }
  }, [editingPost, editContent, editDate, editTime, editPlatforms, keptMediaUrls, newMediaFiles.length, autoSave])

  // Auto-initialize editing when a post is selected
  React.useEffect(() => {
    if (selectedPost && canEditOrDeletePost(selectedPost)) {
      if (editingPost?.id !== selectedPost.id) {
        // Cache current edits before switching
        if (editingPost) {
          pendingEditsRef.current.set(editingPost.id, {
            content: editContent,
            platformTexts: { ...platformTexts },
            platforms: [...editPlatformsRef.current]
          })
          if (autosaveTimeoutRef.current) {
            clearTimeout(autosaveTimeoutRef.current)
            autosaveTimeoutRef.current = null
          }
          autoSaveRef.current()
        }

        setEditingPost(selectedPost)

        // Check cache
        const cachedEdits = pendingEditsRef.current.get(selectedPost.id)
        if (cachedEdits) {
          setEditContent(cachedEdits.content)
          setPlatformTexts(cachedEdits.platformTexts)
          setEditPlatforms(cachedEdits.platforms)
          if (Object.keys(cachedEdits.platformTexts).length > 0) {
            setActiveTab(Object.keys(cachedEdits.platformTexts)[0] || 'base')
          } else {
            setActiveTab('base')
          }
        } else {
          setEditContent(selectedPost.content.text)
          setPlatformTexts(selectedPost.platformTexts || {})
          const hasOptimization = selectedPost.platformTexts && Object.keys(selectedPost.platformTexts).length > 0
          if (hasOptimization && selectedPost.platformTexts) {
            setActiveTab(Object.keys(selectedPost.platformTexts)[0] || 'base')
          } else {
            setActiveTab('base')
          }
        }

        setKeptMediaUrls(selectedPost.content.mediaUrls || [])
        setNewMediaFiles([])
        setIsSaved(false)

        // Initialize platform-specific configs from post metadata
        if (!cachedEdits) {
          editor.loadPlatformConfigsFromPost(selectedPost)
        }

        if (!cachedEdits) {
          // Normalize platforms
          const normalizedPlatforms: string[] = []
          const accountIdSet = new Set<string>()
          selectedPost.platforms.forEach(platformOrId => {
            const accountById = socialAccounts.find(account => account.id === platformOrId && account.isActive)
            if (accountById) {
              if (!accountIdSet.has(accountById.id)) {
                normalizedPlatforms.push(accountById.id)
                accountIdSet.add(accountById.id)
              }
            } else {
              const accountsForPlatform = socialAccounts.filter(account => account.platform === platformOrId && account.isActive)
              accountsForPlatform.forEach(account => {
                if (!accountIdSet.has(account.id)) {
                  normalizedPlatforms.push(account.id)
                  accountIdSet.add(account.id)
                }
              })
            }
          })
          setEditPlatforms(normalizedPlatforms)
        }

        const date = new Date(selectedPost.scheduledFor)
        const year = date.getFullYear()
        const month = String(date.getMonth() + 1).padStart(2, '0')
        const day = String(date.getDate()).padStart(2, '0')
        setEditDate(`${year}-${month}-${day}`)
        setEditTime(date.toTimeString().slice(0, 5))
      } else if (editingPost?.id === selectedPost.id) {
        // Same post - sync media if changed
        const currentMediaUrls = keptMediaUrls.join(',')
        const refreshedMediaUrls = (selectedPost.content.mediaUrls || []).join(',')
        const refreshedUrlsArray = (selectedPost.content.mediaUrls || [])
        const hasMoreLocalUrls = keptMediaUrls.length > refreshedUrlsArray.length

        if (currentMediaUrls !== refreshedMediaUrls && newMediaFiles.length === 0 && !hasMoreLocalUrls && !isUploadingMediaRef.current && !isSavingMediaRef.current) {
          setKeptMediaUrls(selectedPost.content.mediaUrls || [])
          const postText = selectedPost.content.text
          if (editContent !== postText) {
            setEditingPost(selectedPost)
            setEditContent(postText)
          }
        }
      }
    } else if (!selectedPost) {
      setEditingPost(null)
      setIsSaved(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPost?.id, selectedPostMediaUrlsSerialized, socialAccounts.length])

  // Sidebar navigation handlers
  const handlePostSelect = useCallback((postId: string | null) => {
    if (postId === null) {
      setSelectedPostId(null)
      setCurrentView('summary')
    } else {
      setSelectedPostId(postId)
      setCurrentView('post')
    }
  }, [])

  const handleCalendarSelect = useCallback(() => {
    setCurrentView('calendar')
    setSelectedPostId(null)
  }, [])

  const handleViewChange = useCallback((view: 'summary' | 'calendar' | 'post') => {
    setCurrentView(view)
    if (view === 'summary' || view === 'calendar') {
      setSelectedPostId(null)
    } else if (view === 'post' && editPosts.length > 0 && !selectedPostId) {
      setSelectedPostId(editPosts[0].id)
    }
  }, [editPosts, selectedPostId])

  // AI content generation handlers — wrap editor's handlers to also update local editContent
  const handleAIGenerateContent = useCallback(async (content: string, imageOptions?: import('@/components/workspace/compose/ai-content-modal').ImageGenerationOptions) => {
    if (!selectedPostId || !user?.uid) return
    setEditContent(content)
    await editor.handleAIGenerateContent(content, imageOptions)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPostId, user?.uid])

  const handleAIGeneratePlatformContent = useCallback(async (platformContents: Record<string, string>, imageOptions?: import('@/components/workspace/compose/ai-content-modal').ImageGenerationOptions) => {
    if (!selectedPostId || !user?.uid) return
    // Update editContent with base content
    if (platformContents['base']) {
      setEditContent(platformContents['base'])
    }
    await editor.handleAIGeneratePlatformContent(platformContents, imageOptions)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPostId, user?.uid])

  // Delete post handler
  const handleDeletePost = useCallback(async (postId: string) => {
    if (!user) return
    const token = await user.getIdToken()
    if (!token) return
    try {
      const response = await fetch('/api/posts/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ postId, userId: user.uid }),
      })
      if (!response.ok) {
        toast.error('Failed to delete post')
        return
      }
      if (selectedPostId === postId) {
        setSelectedPostId(null)
        setCurrentView('summary')
      }
      await refreshPosts()
      toast.success('Post deleted')
    } catch (error) {
      console.error('Error deleting post:', error)
      toast.error('Failed to delete post')
    }
  }, [user, selectedPostId, refreshPosts])

  // Handle "Post Now" from edit page
  const handlePostNow = React.useCallback(async () => {
    if (!editingPost || !user?.uid || !workspaceId) return

    if (!editContent.trim()) {
      toast.error(t('postTextRequired'))
      return
    }
    if (editPlatformsRef.current.length === 0) {
      toast.error(t('selectAtLeastOnePlatform'))
      return
    }

    setIsPublishing(true)
    try {
      // Flush any pending autosave first
      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current)
        autosaveTimeoutRef.current = null
      }
      await autoSaveRef.current()

      // Set scheduled time to 1 minute from now and update status
      const scheduledDateTime = new Date()
      scheduledDateTime.setMinutes(scheduledDateTime.getMinutes() + 1)

      const token = await user.getIdToken()
      const platformMetadata = editor.buildPlatformMetadata(editPlatformsRef.current)

      const content: ScheduledPost['content'] = {
        text: editContent.trim(),
        mediaUrls: keptMediaUrls
      }

      const hasPlatformTextsState = Object.keys(platformTexts).length > 0
      const platformTextsToSave: Record<string, string> | undefined = hasPlatformTextsState
        ? { ...platformTexts }
        : undefined

      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({
          postId: editingPost.id,
          content,
          scheduledFor: scheduledDateTime.toISOString(),
          platforms: editPlatformsRef.current,
          status: editingPost.status === 'draft' ? 'scheduled' : undefined,
          platformTexts: platformTextsToSave,
          ...(Object.keys(platformMetadata).length > 0 && { platformMetadata }),
          userId: user.uid
        })
      })

      if (response.ok) {
        await refreshPosts()
        toast.success(t('postPublished'))
      } else {
        const data = await response.json()
        toast.error(data.error || t('failedToPublish'))
      }
    } catch (error) {
      console.error('Error posting now:', error)
      toast.error(t('failedToPublish'))
    } finally {
      setIsPublishing(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingPost, editContent, keptMediaUrls, user, workspaceId, refreshPosts, platformTexts, t])

  // Handle "Schedule" from edit page
  const handleSchedule = React.useCallback(async () => {
    if (!editingPost || !user?.uid || !workspaceId) return

    if (!editContent.trim()) {
      toast.error(t('postTextRequired'))
      return
    }
    if (editPlatformsRef.current.length === 0) {
      toast.error(t('selectAtLeastOnePlatform'))
      return
    }
    if (!editDate || !editTime) {
      toast.error(t('selectDateAndTime'))
      return
    }

    setIsPublishing(true)
    try {
      // Flush any pending autosave first
      if (autosaveTimeoutRef.current) {
        clearTimeout(autosaveTimeoutRef.current)
        autosaveTimeoutRef.current = null
      }
      await autoSaveRef.current()

      const scheduledDateTime = new Date(`${editDate}T${editTime}`)
      const token = await user.getIdToken()
      const platformMetadata = editor.buildPlatformMetadata(editPlatformsRef.current)

      const content: ScheduledPost['content'] = {
        text: editContent.trim(),
        mediaUrls: keptMediaUrls
      }

      const hasPlatformTextsState = Object.keys(platformTexts).length > 0
      const platformTextsToSave: Record<string, string> | undefined = hasPlatformTextsState
        ? { ...platformTexts }
        : undefined

      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({
          postId: editingPost.id,
          content,
          scheduledFor: scheduledDateTime.toISOString(),
          platforms: editPlatformsRef.current,
          status: editingPost.status === 'draft' ? 'scheduled' : undefined,
          platformTexts: platformTextsToSave,
          ...(Object.keys(platformMetadata).length > 0 && { platformMetadata }),
          userId: user.uid
        })
      })

      if (response.ok) {
        await refreshPosts()
        toast.success(t('postScheduled'))
      } else {
        const data = await response.json()
        toast.error(data.error || t('failedToSchedule'))
      }
    } catch (error) {
      console.error('Error scheduling post:', error)
      toast.error(t('failedToSchedule'))
    } finally {
      setIsPublishing(false)
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingPost, editContent, editDate, editTime, keptMediaUrls, user, workspaceId, refreshPosts, platformTexts, t])

  // Total publications
  const totalPublications = React.useMemo(() => {
    return editPosts.reduce((total, post) => total + (post.platforms?.length || 0), 0)
  }, [editPosts])

  // Summary metrics
  const summaryMetrics = React.useMemo(() => {
    const totalPosts = editPosts.length

    // Platform distribution
    const platformCounts = new Map<string, number>()
    editPosts.forEach(post => {
      post.platforms?.forEach(platformOrId => {
        const account = socialAccounts.find(acc => acc.id === platformOrId || acc.platform === platformOrId)
        const platformName = account?.platform || platformOrId
        platformCounts.set(platformName, (platformCounts.get(platformName) || 0) + 1)
      })
    })

    // Date range
    const dates = editPosts.map(post => post.scheduledFor.getTime())
    const minDate = dates.length > 0 ? new Date(Math.min(...dates)) : null
    const maxDate = dates.length > 0 ? new Date(Math.max(...dates)) : null
    const daysSpan = minDate && maxDate
      ? Math.ceil((maxDate.getTime() - minDate.getTime()) / (1000 * 60 * 60 * 24)) + 1
      : 0

    const postsWithMedia = editPosts.filter(post => post.content?.mediaUrls && post.content.mediaUrls.length > 0).length
    const avgPostsPerDay = daysSpan > 0 ? (totalPosts / daysSpan).toFixed(1) : '0'
    const totalCharacters = editPosts.reduce((sum, post) => sum + (post.content?.text?.length || 0), 0)
    const avgCharactersPerPost = totalPosts > 0 ? Math.round(totalCharacters / totalPosts) : 0
    const totalPubs = editPosts.reduce((sum, post) => sum + (post.platforms?.length || 0), 0)
    const postsWithVideo = editPosts.filter(post =>
      post.content?.mediaUrls?.some(url => /\.(mp4|mov|avi|webm)/i.test(url))
    ).length
    const textOnlyPosts = totalPosts - postsWithMedia

    return {
      totalPosts,
      platformCounts: Array.from(platformCounts.entries()).map(([platform, count]) => ({ platform, count })),
      dateRange: { minDate, maxDate, daysSpan },
      postsWithMedia,
      avgPostsPerDay,
      avgCharactersPerPost,
      totalPublications: totalPubs,
      postsWithVideo,
      textOnlyPosts,
    }
  }, [editPosts, socialAccounts])

  // Update sidebar
  React.useEffect(() => {
    if (editPosts.length === 0) {
      setSidebarProps(null)
      return
    }

    setSidebarProps({
      posts: editPosts,
      selectedPostId: selectedPostId,
      onPostSelect: handlePostSelect,
      onCalendarSelect: handleCalendarSelect,
      showCalendar: true,
      title: t('title'),
      subtitle: t('subtitle', { count: editPosts.length }),
      onBack: () => {
        try { localStorage.removeItem(`edit-session-${workspaceId}`) } catch { /* ignore */ }
        router.push(`/workspace/${workspaceId}/posts`)
      },
      backLabel: t('backToPosts'),
      showNavigation: true,
      currentView: currentView,
      onViewChange: handleViewChange,
      onDeletePost: handleDeletePost,
      totalPublications: totalPublications,
    })
  }, [
    editPosts,
    selectedPostId,
    currentView,
    totalPublications,
    setSidebarProps,
    handlePostSelect,
    handleCalendarSelect,
    handleViewChange,
    handleDeletePost,
    router,
    workspaceId,
    t,
  ])

  // Clean up sidebar on unmount
  React.useEffect(() => {
    return () => {
      setSidebarProps(null)
    }
  }, [setSidebarProps])

  // Early returns
  if (!currentWorkspace) {
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  if (postIds.length === 0 || editPosts.length === 0) {
    return (
      <div className="flex-1 overflow-auto bg-white dark:bg-background">
        <div className="max-w-7xl mx-auto p-6 md:p-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              try { localStorage.removeItem(`edit-session-${workspaceId}`) } catch { /* ignore */ }
              router.push(`/workspace/${workspaceId}/posts`)
            }}
            className="mb-4 text-palette-navy dark:text-palette-cream hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            {t('backToPosts')}
          </Button>

          <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-12 text-center">
            <FileText className="h-12 w-12 text-gray-300 dark:text-palette-cream/30 mx-auto mb-4" />
            <h3 className="text-lg font-semibold text-gray-900 dark:text-palette-cream mb-2">
              {t('noPostsFound')}
            </h3>
            <p className="text-sm text-gray-500 dark:text-palette-cream/60 max-w-sm mx-auto">
              {t('noPostsFoundDescription')}
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-hidden bg-white dark:bg-background h-full">
      <div className={`flex-1 h-full ${currentView === 'post' ? 'overflow-hidden relative' : 'overflow-auto'}`}>
        {/* Summary View */}
        {currentView === 'summary' && (
          <div className="max-w-6xl mx-auto px-6 md:px-8 pt-8 pb-8">
            <div className="w-full space-y-8">
              {/* Page Header */}
              <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-palette-cream">{t('summary.title')}</h1>
                <p className="text-sm text-gray-500 dark:text-palette-cream/60 mt-1">
                  {t('subtitle', { count: editPosts.length })}
                </p>
              </div>

              {/* Status Cards */}
              <div className="space-y-4">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-palette-cream/40">Overview</h2>
                <div className="grid grid-cols-4 gap-3">
                  <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-4">
                    <p className="text-xs text-gray-500 dark:text-palette-cream/50 mb-2">{t('summary.totalPosts')}</p>
                    <p className="text-2xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.totalPosts}</p>
                  </div>
                  <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-4">
                    <p className="text-xs text-gray-500 dark:text-palette-cream/50 mb-2">{t('summary.publications')}</p>
                    <p className="text-2xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.totalPublications}</p>
                  </div>
                  <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-4">
                    <p className="text-xs text-gray-500 dark:text-palette-cream/50 mb-2">{t('summary.postsWithMedia')}</p>
                    <p className="text-2xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.postsWithMedia}</p>
                  </div>
                  <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter p-4">
                    <p className="text-xs text-gray-500 dark:text-palette-cream/50 mb-2">{t('summary.textOnly')}</p>
                    <p className="text-2xl font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.textOnlyPosts}</p>
                  </div>
                </div>
              </div>

              {/* Details */}
              <div className="space-y-4">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-400 dark:text-palette-cream/40">Details</h2>

                <div className="rounded-xl border border-gray-200 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter divide-y divide-gray-100 dark:divide-palette-cream/5">
                  {/* Schedule Row */}
                  <div className="p-5">
                    <div className="flex items-center gap-2 mb-4">
                      <CalendarIcon className="h-4 w-4 text-gray-400 dark:text-palette-cream/40" />
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-palette-cream">{t('summary.dateRange')}</h3>
                    </div>

                    {summaryMetrics.dateRange.minDate && summaryMetrics.dateRange.maxDate ? (
                      <div className="space-y-4">
                        <div className="flex items-center">
                          <div className="text-center min-w-[72px]">
                            <p className="text-xs text-gray-400 dark:text-palette-cream/40 mb-0.5">Start</p>
                            <p className="text-sm font-semibold text-gray-900 dark:text-palette-cream">
                              {summaryMetrics.dateRange.minDate.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}
                            </p>
                          </div>
                          <div className="flex-1 mx-4 h-[2px] bg-gray-200 dark:bg-palette-cream/10 rounded-full relative">
                            <div className="absolute inset-0 bg-palette-dark/30 dark:bg-palette-orange/30 rounded-full" />
                          </div>
                          <div className="text-center min-w-[72px]">
                            <p className="text-xs text-gray-400 dark:text-palette-cream/40 mb-0.5">End</p>
                            <p className="text-sm font-semibold text-gray-900 dark:text-palette-cream">
                              {summaryMetrics.dateRange.maxDate.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}
                            </p>
                          </div>
                        </div>
                        <div className="flex gap-6 text-center">
                          <div>
                            <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.dateRange.daysSpan}</p>
                            <p className="text-xs text-gray-400 dark:text-palette-cream/40">{summaryMetrics.dateRange.daysSpan === 1 ? 'day' : 'days'}</p>
                          </div>
                          <div className="border-l border-gray-100 dark:border-palette-cream/5 pl-6">
                            <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.avgPostsPerDay}</p>
                            <p className="text-xs text-gray-400 dark:text-palette-cream/40">posts/day</p>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-gray-400 dark:text-palette-cream/40">{t('summary.noDatesScheduled')}</p>
                    )}
                  </div>

                  {/* Platforms Row */}
                  <div className="p-5">
                    <div className="flex items-center gap-2 mb-4">
                      <Users className="h-4 w-4 text-gray-400 dark:text-palette-cream/40" />
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-palette-cream">{t('summary.platforms')}</h3>
                    </div>

                    {summaryMetrics.platformCounts.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {summaryMetrics.platformCounts.map(({ platform, count }) => {
                          const logo = getPlatformLogo(platform.toLowerCase())
                          const displayName = getPlatformDisplayName(platform)
                          return (
                            <div
                              key={platform}
                              className="flex items-center gap-2 pl-2.5 pr-3 py-1.5 rounded-full border border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark"
                            >
                              {logo && (
                                <NextImage src={logo} alt={displayName} width={16} height={16} className="rounded-sm flex-shrink-0" />
                              )}
                              <span className="text-xs font-medium text-gray-700 dark:text-palette-cream">{displayName}</span>
                              <span className="text-xs font-semibold text-gray-500 dark:text-palette-cream/50">{count}</span>
                            </div>
                          )
                        })}
                      </div>
                    ) : (
                      <p className="text-sm text-gray-400 dark:text-palette-cream/40">No platforms assigned</p>
                    )}
                  </div>

                  {/* Content Stats Row */}
                  <div className="p-5">
                    <div className="flex items-center gap-2 mb-4">
                      <FileText className="h-4 w-4 text-gray-400 dark:text-palette-cream/40" />
                      <h3 className="text-sm font-semibold text-gray-900 dark:text-palette-cream">Content</h3>
                    </div>
                    <div className="flex gap-6 text-center">
                      <div>
                        <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.totalPublications}</p>
                        <p className="text-xs text-gray-400 dark:text-palette-cream/40">{t('summary.publications').toLowerCase()}</p>
                      </div>
                      <div className="border-l border-gray-100 dark:border-palette-cream/5 pl-6">
                        <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.avgCharactersPerPost.toLocaleString()}</p>
                        <p className="text-xs text-gray-400 dark:text-palette-cream/40">{t('summary.avgChars').toLowerCase()}</p>
                      </div>
                      <div className="border-l border-gray-100 dark:border-palette-cream/5 pl-6">
                        <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.postsWithMedia}</p>
                        <p className="text-xs text-gray-400 dark:text-palette-cream/40">with media</p>
                      </div>
                      <div className="border-l border-gray-100 dark:border-palette-cream/5 pl-6">
                        <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.postsWithVideo}</p>
                        <p className="text-xs text-gray-400 dark:text-palette-cream/40">video</p>
                      </div>
                      <div className="border-l border-gray-100 dark:border-palette-cream/5 pl-6">
                        <p className="text-lg font-bold text-gray-900 dark:text-palette-cream">{summaryMetrics.textOnlyPosts}</p>
                        <p className="text-xs text-gray-400 dark:text-palette-cream/40">text only</p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Calendar View */}
        {currentView === 'calendar' && (
          <div className="w-full h-full pl-[calc(20rem+1rem)] pr-4 py-4">
            <FullCalendar
              posts={scheduledPosts.filter(p => p.status !== 'draft')}
              draftPosts={editPosts}
              campaigns={campaigns}
              socialAccounts={socialAccounts}
              locale={locale}
              readOnly={true}
              initialDate={editPosts[0]?.scheduledFor}
              t={{
                viewModes: {
                  month: tCalendarPage('viewModes.month'),
                  week: tCalendarPage('viewModes.week'),
                },
                aggregationMode: {
                  aggregated: tCalendarPage('aggregationMode.aggregated'),
                  publications: tCalendarPage('aggregationMode.publications'),
                },
                weekOf: tCalendarPage('weekOf'),
                legend: {
                  status: tCalendarPage('legend.status'),
                  platforms: tCalendarPage('legend.platforms'),
                },
                status: {
                  published: tCalendarPage('status.published'),
                  failed: tCalendarPage('status.failed'),
                  scheduled: tCalendarPage('status.scheduled'),
                },
                platforms: {
                  x: tCalendarPage('platforms.x'),
                  linkedin: tCalendarPage('platforms.linkedin'),
                  facebook: tCalendarPage('platforms.facebook'),
                  threads: tCalendarPage('platforms.threads'),
                  youtube: tCalendarPage('platforms.youtube'),
                  instagram: tCalendarPage('platforms.instagram'),
                  tiktok: tCalendarPage('platforms.tiktok'),
                  pinterest: tCalendarPage('platforms.pinterest'),
                },
                clickToHide: tCalendarPage('clickToHide'),
                clickToShow: tCalendarPage('clickToShow'),
                toasts: {
                  cannotReschedulePast: tCalendarPage('toasts.cannotReschedulePast'),
                  postRescheduled: tCalendarPage('toasts.postRescheduled'),
                  failedToReschedule: tCalendarPage('toasts.failedToReschedule'),
                },
                months: {
                  january: tCalendarPage('months.january'),
                  february: tCalendarPage('months.february'),
                  march: tCalendarPage('months.march'),
                  april: tCalendarPage('months.april'),
                  may: tCalendarPage('months.may'),
                  june: tCalendarPage('months.june'),
                  july: tCalendarPage('months.july'),
                  august: tCalendarPage('months.august'),
                  september: tCalendarPage('months.september'),
                  october: tCalendarPage('months.october'),
                  november: tCalendarPage('months.november'),
                  december: tCalendarPage('months.december'),
                },
                daysOfWeek: {
                  monday: tCalendarPage('daysOfWeek.monday'),
                  tuesday: tCalendarPage('daysOfWeek.tuesday'),
                  wednesday: tCalendarPage('daysOfWeek.wednesday'),
                  thursday: tCalendarPage('daysOfWeek.thursday'),
                  friday: tCalendarPage('daysOfWeek.friday'),
                  saturday: tCalendarPage('daysOfWeek.saturday'),
                  sunday: tCalendarPage('daysOfWeek.sunday'),
                },
                scheduled: 'Scheduled',
                pendingReview: 'Selected',
              } as FullCalendarTranslations}
              onPostClick={(p) => {
                const postIndex = editPosts.findIndex(post => post.id === p.id)
                if (postIndex >= 0) {
                  handlePostSelect(p.id)
                } else {
                  setSelectedPostForPreview(p)
                }
              }}
            />
          </div>
        )}

        {/* Single Post View */}
        {currentView === 'post' && selectedPost ? (
          <div className="w-full h-full py-3 sm:py-4 md:py-6 lg:py-8 pl-[calc(20rem+4rem)] overflow-hidden transition-all duration-200">
            <ComposeCanvas
              workspaceId={workspaceId}
              reviewPosts={editPosts}
              scheduledPosts={scheduledPosts}
              campaigns={campaigns}
              socialAccounts={socialAccounts}
              currentView={currentView}
              selectedPostId={selectedPostId}
              onPostSelect={handlePostSelect}
              onViewChange={handleViewChange}
              refreshPosts={refreshPosts}
              user={user}
              mode="review"
              // Publish action props
              publishMode={publishMode}
              onPublishModeChange={setPublishMode}
              onPostNow={handlePostNow}
              onSchedule={handleSchedule}
              isPosting={isPublishing}
              scheduledDate={editDate}
              scheduledTime={editTime}
              onScheduledDateChange={setEditDate}
              onScheduledTimeChange={setEditTime}
              // Platform optimization props
              platformTexts={platformTexts}
              onPlatformTextsChange={setPlatformTexts}
              activeTab={activeTab}
              onActiveTabChange={setActiveTab}
              onAddPlatformTab={handleAddPlatformTab}
              onRemovePlatformTab={handleRemovePlatformTab}
              isOptimizingPlatforms={isOptimizingPlatforms}
              onContentChange={setEditContent}
              onValidationChange={setIsCurrentPostValid}
              onPlatformsChange={setEditPlatforms}
              platforms={editPlatforms}
              // Platform-specific configuration props
              pinterestBoardIds={pinterestBoardIds}
              onPinterestBoardChange={handlePinterestBoardChange}
              pinterestPinTitles={pinterestPinTitles}
              onPinterestPinTitleChange={handlePinterestPinTitleChange}
              tiktokConfigs={tiktokConfigs}
              onTiktokConfigChange={handleTiktokConfigChange}
              instagramReelConfigs={instagramReelConfigs}
              onInstagramReelConfigChange={handleInstagramReelConfigChange}
              instagramFacebookPostConfigs={instagramFacebookPostConfigs}
              onInstagramFacebookPostConfigChange={handleInstagramFacebookPostConfigChange}
              youtubeConfigs={youtubeConfigs}
              onYoutubeConfigChange={handleYoutubeConfigChange}
            />
          </div>
        ) : null}

        {/* AI Content Generation Modal */}
        <AIContentModal
          open={showAIContentModal}
          onOpenChange={setShowAIContentModal}
          workspaceId={workspaceId}
          brandDna={brandDna}
          selectedPlatforms={(() => {
            const post = editPosts.find(p => p.id === selectedPostId)
            return post?.platforms || []
          })()}
          onGenerateContent={handleAIGenerateContent}
          onGeneratePlatformContent={handleAIGeneratePlatformContent}
        />

        {/* Post Details Modal for non-edit posts */}
        {selectedPostForPreview && (
          <PostDetailsModal
            post={selectedPostForPreview}
            campaign={campaigns.find(c => c.id === selectedPostForPreview.campaignId)}
            socialAccounts={socialAccounts}
            open={!!selectedPostForPreview}
            onOpenChange={(open) => {
              if (!open) setSelectedPostForPreview(null)
            }}
          />
        )}
      </div>
    </div>
  )
}
