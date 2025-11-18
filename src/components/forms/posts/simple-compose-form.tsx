"use client"

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { toast } from 'sonner'
import { Campaign, BrandDNA, ScheduledPost, SocialAccount } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { StorageService } from '@/services/storage-service'
import { DatabaseService } from '@/services/database-service'
import { MediaFile } from '@/components/ui/media-upload'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { 
  Sparkles, 
  Image as ImageIcon,
  Smile,
  Loader2,
  Plus,
  Calendar,
  Save,
  File
} from 'lucide-react'
import { Card } from '@/components/ui/card'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { PlatformSelector } from '@/components/forms/shared/platform-selector'
import { Clock } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  getPlatformSpecs,
  validateMediaForPlatform,
  validateImageDimensions,
  getRequiredMediaTypes,
  type MediaType,
} from '@/lib/platform-media-specs'

interface SimpleComposeFormProps {
  campaigns: Campaign[]
  onSuccess?: () => void
  content: string
  setContent: (content: string) => void
  mediaFiles: MediaFile[]
  setMediaFiles: (files: MediaFile[]) => void
  selectedPlatforms: string[]
  setSelectedPlatforms: (platforms: string[]) => void
  publishMode: 'now' | 'schedule'
  scheduledDate: string
  setScheduledDate: (date: string) => void
  scheduledTime: string
  setScheduledTime: (time: string) => void
  onSaveDraft?: () => void
  isSavingDraft?: boolean
  selectedCampaign?: string
  setSelectedCampaign?: (campaignId: string) => void
  onPublishReady?: (publishFn: () => void, isPublishing: boolean, canPublish: boolean) => void
  hidePublishButton?: boolean
  onPublish?: () => void
  isPublishing?: boolean
  canPublish?: boolean
  onPublishModeChange?: (mode: 'now' | 'schedule') => void
  socialAccounts?: SocialAccount[]
}

export function SimpleComposeForm({ 
  campaigns, 
  onSuccess,
  content,
  setContent,
  mediaFiles,
  setMediaFiles,
  selectedPlatforms,
  setSelectedPlatforms,
  publishMode,
  scheduledDate,
  setScheduledDate,
  scheduledTime,
  setScheduledTime,
  onSaveDraft,
  isSavingDraft = false,
  selectedCampaign: externalSelectedCampaign,
  setSelectedCampaign: externalSetSelectedCampaign,
  onPublishReady,
  hidePublishButton = false,
  onPublish,
  isPublishing = false,
  canPublish = true,
  onPublishModeChange,
  socialAccounts = [],
}: SimpleComposeFormProps) {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  
  // Form state
  const [isGenerating, setIsGenerating] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  
  const [internalSelectedCampaign, setInternalSelectedCampaign] = useState('')
  
  // Use external campaign if provided, otherwise use internal state
  const selectedCampaign = externalSelectedCampaign !== undefined ? externalSelectedCampaign : internalSelectedCampaign
  const setSelectedCampaign = externalSetSelectedCampaign || setInternalSelectedCampaign
  
  // Use refs for latest values to avoid re-creating handleSubmit
  const contentRef = useRef(content)
  const selectedPlatformsRef = useRef(selectedPlatforms)
  const publishModeRef = useRef(publishMode)
  const scheduledDateRef = useRef(scheduledDate)
  const scheduledTimeRef = useRef(scheduledTime)
  const selectedCampaignRef = useRef(selectedCampaign)
  
  // Keep refs in sync
  useEffect(() => {
    contentRef.current = content
    selectedPlatformsRef.current = selectedPlatforms
    publishModeRef.current = publishMode
    scheduledDateRef.current = scheduledDate
    scheduledTimeRef.current = scheduledTime
    selectedCampaignRef.current = selectedCampaign
  }, [content, selectedPlatforms, publishMode, scheduledDate, scheduledTime, selectedCampaign])

  // Auto-deselect platforms when content is removed or required media is removed
  useEffect(() => {
    if (selectedPlatforms.length === 0 || socialAccounts.length === 0) return

    const isContentEmpty = !content.trim()

    // If content is empty, deselect all platforms
    if (isContentEmpty) {
      if (selectedPlatforms.length > 0) {
        setSelectedPlatforms([])
        toast.warning('All platforms deselected. Please write some content first.')
      }
      return
    }

    // Check media types using platform specs
    const hasVideoFiles = mediaFiles.some(file => file.type === 'video')
    const hasImageFiles = mediaFiles.some(file => file.type === 'image')

    // Find platforms that should be deselected based on required media
    const platformsToDeselect: string[] = []
    
    selectedPlatforms.forEach(accountId => {
      const account = socialAccounts.find(acc => acc.id === accountId)
      if (!account) return

      const platform = account.platform.toLowerCase()
      const requiredTypes = getRequiredMediaTypes(platform)
      
      if (requiredTypes.length > 0) {
        const hasRequiredMedia = requiredTypes.some(type => {
          if (type === 'video') return hasVideoFiles
          if (type === 'image') return hasImageFiles
          return false
        })
        
        if (!hasRequiredMedia) {
          platformsToDeselect.push(accountId)
        }
      }
    })

    // Deselect platforms that no longer have required media
    if (platformsToDeselect.length > 0) {
      const remainingPlatforms = selectedPlatforms.filter(id => !platformsToDeselect.includes(id))
      if (remainingPlatforms.length !== selectedPlatforms.length) {
        setSelectedPlatforms(remainingPlatforms)
        const platformNames = platformsToDeselect.map(id => {
          const account = socialAccounts.find(acc => acc.id === id)
          return account?.platform || 'platform'
        }).join(', ')
        toast.warning(`Removed ${platformNames} from selection. Required media is missing.`)
      }
    }
  }, [content, mediaFiles, selectedPlatforms, socialAccounts, setSelectedPlatforms])
  
  // AI Generation state
  const [showAIOptions, setShowAIOptions] = useState(false)
  const [aiTopic, setAiTopic] = useState('')
  const [aiTone, setAiTone] = useState('professional')
  const [aiLength, setAiLength] = useState('medium')
  
  // Emoji state
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [emojiSearch, setEmojiSearch] = useState('')
  const [selectedEmojiCategory, setSelectedEmojiCategory] = useState('frequently-used')
  
  // Brand DNA state
  const [brandDna, setBrandDna] = useState<BrandDNA | null>(null)

  // Load brand DNA
  useEffect(() => {
    const loadBrandDna = async () => {
      if (!currentWorkspace) return
      
      try {
        const brandDnaDoc = await DatabaseService.getDoc(
          `brand_dna/${currentWorkspace.id}`
        )
        
        if (brandDnaDoc.exists()) {
          const dnaData = brandDnaDoc.data() as BrandDNA
          setBrandDna(dnaData)
        } else {
          setBrandDna({
            workspaceId: currentWorkspace.id,
            brandIdentity: {
              brandName: currentWorkspace.name
            },
            targetAudience: {},
            contentGuidelines: {}
          })
        }
      } catch (error) {
        console.error('Error loading brand DNA:', error)
      }
    }

    loadBrandDna()
  }, [currentWorkspace])

  // Set default campaign if only one exists
  useEffect(() => {
    if (campaigns.length === 1 && !selectedCampaign) {
      setSelectedCampaign(campaigns[0].id)
    }
  }, [campaigns, selectedCampaign, setSelectedCampaign])

  // Set default date/time for scheduling
  useEffect(() => {
    if (publishMode === 'schedule' && !scheduledDate) {
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 1)
      setScheduledDate(tomorrow.toISOString().split('T')[0])
      setScheduledTime('09:00')
    }
  }, [publishMode, scheduledDate, setScheduledDate, setScheduledTime])

  const insertEmoji = (emoji: string) => {
    setContent(content + emoji)
    setShowEmojiPicker(false)
  }

  const generateAIContent = async () => {
    if (!currentWorkspace || !brandDna?.brandIdentity?.brandName) {
      toast.error('Brand DNA not loaded')
      return
    }

    if (!aiTopic.trim()) {
      toast.error('Please enter a topic')
      return
    }

    setIsGenerating(true)
    try {
      const response = await fetch('/api/posts/generate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          workspaceId: currentWorkspace.id,
          brandName: brandDna.brandIdentity.brandName,
          campaign: {
            name: 'General Content',
            description: aiTopic,
          },
          postNumber: 1,
          totalPosts: 1,
        })
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.details || 'Failed to generate content')
      }

      const result = await response.json()
      
      if (result.success && result.content) {
        setContent(result.content)
        setShowAIOptions(false)
        toast.success('AI content generated successfully!')
      } else {
        throw new Error('No content generated')
      }
    } catch (error) {
      console.error('Error generating AI content:', error)
      toast.error(`Failed to generate AI content: ${error instanceof Error ? error.message : 'Unknown error'}`)
    } finally {
      setIsGenerating(false)
    }
  }

  const handleSubmit = useCallback(async () => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a post')
      return
    }

    if (!currentWorkspace) {
      toast.error('No workspace selected')
      return
    }

    const currentContent = contentRef.current
    const currentPlatforms = selectedPlatformsRef.current
    const currentPublishMode = publishModeRef.current
    const currentScheduledDate = scheduledDateRef.current
    const currentScheduledTime = scheduledTimeRef.current
    const currentCampaign = selectedCampaignRef.current

    if (!currentContent.trim()) {
      toast.error('Please enter post content')
      return
    }

    if (currentPlatforms.length === 0) {
      toast.error('Please select at least one platform')
      return
    }

    // Map selected platform account IDs to platform names
    const selectedPlatformNames = new Set<string>()
    for (const accountId of currentPlatforms) {
      const account = socialAccounts.find(acc => acc.id === accountId)
      if (account?.platform) {
        selectedPlatformNames.add(account.platform)
      }
    }

    // Validate media requirements using platform specs
    const hasVideoFiles = mediaFiles.some(file => file.type === 'video')
    const hasImageFiles = mediaFiles.some(file => file.type === 'image')
    const hasImageOrVideoFiles = hasImageFiles || hasVideoFiles

    // Validate required media for each selected platform
    const platformsMissingMedia: string[] = []
    for (const accountId of currentPlatforms) {
      const account = socialAccounts.find(acc => acc.id === accountId)
      if (!account) continue

      const platform = account.platform.toLowerCase()
      const requiredTypes = getRequiredMediaTypes(platform)
      
      if (requiredTypes.length > 0) {
        const hasRequiredMedia = requiredTypes.some(type => {
          if (type === 'video') return hasVideoFiles
          if (type === 'image') return hasImageOrVideoFiles
          return false
        })
        
        if (!hasRequiredMedia) {
          const specs = getPlatformSpecs(platform)
          const platformName = specs?.displayName || platform
          platformsMissingMedia.push(platformName)
        }
      }
    }

    if (platformsMissingMedia.length > 0) {
      const requiredTypes = getRequiredMediaTypes(platformsMissingMedia[0].toLowerCase())
      const mediaTypeNames = requiredTypes.map(t => t === 'video' ? 'video' : 'image or video').join(' or ')
      toast.error(`${platformsMissingMedia.join(' and ')} require${platformsMissingMedia.length === 1 ? 's' : ''} at least one ${mediaTypeNames}. Please add media to your post.`)
      setIsSubmitting(false)
      return
    }

    // Use selected campaign or first campaign as default, but allow posts without campaigns
    const campaignId = currentCampaign || campaigns[0]?.id || null

    setIsSubmitting(true)
    try {
      let scheduledDateTime: Date
      
      if (currentPublishMode === 'now') {
        scheduledDateTime = new Date()
        // Add 1 minute to ensure it's in the future
        scheduledDateTime.setMinutes(scheduledDateTime.getMinutes() + 1)
      } else {
        if (!currentScheduledDate || !currentScheduledTime) {
          toast.error('Please select a scheduled date and time')
          setIsSubmitting(false)
          return
        }
        scheduledDateTime = new Date(currentScheduledDate)
        const [hours, minutes] = currentScheduledTime.split(':')
        scheduledDateTime.setHours(parseInt(hours), parseInt(minutes), 0, 0)
      }

      // Use existing Firebase URLs or upload new files
      let mediaUrls: string[] = []
      if (mediaFiles.length > 0) {
        // Check if files already have Firebase URLs (uploaded to workspace media)
        const filesNeedingUpload = mediaFiles.filter(file => {
          // If preview is a Firebase URL, it's already uploaded
          return !(file.preview?.startsWith('http') && file.preview.includes('firebasestorage.googleapis.com'))
        })

        if (filesNeedingUpload.length > 0) {
          try {
            toast.info('Uploading media files...')
            const uploadPromises = filesNeedingUpload.map(async (mediaFile) => {
              return await StorageService.uploadPostMedia(user.uid, mediaFile.file)
            })
            const newUrls = await Promise.all(uploadPromises)
            
            // Combine existing Firebase URLs with newly uploaded ones
            const existingUrls = mediaFiles
              .filter(file => file.preview?.startsWith('http') && file.preview.includes('firebasestorage.googleapis.com'))
              .map(file => file.preview)
            
            mediaUrls = [...existingUrls, ...newUrls]
          } catch (error) {
            console.error('Error uploading media files:', error)
            toast.error('Failed to upload media files. Please try again.')
            setIsSubmitting(false)
            return
          }
        } else {
          // All files already have Firebase URLs
          mediaUrls = mediaFiles
            .map(file => file.preview)
            .filter((url): url is string => !!url && url.startsWith('http'))
        }
      }

      // Build content object
      const postContent: ScheduledPost['content'] = {
        text: currentContent
      }

      if (mediaUrls.length > 0) {
        postContent.mediaUrls = mediaUrls
      }

      // Call the API to create the post
      const response = await fetch('/api/posts/create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: user.uid,
          workspaceId: currentWorkspace.id,
          campaignId: campaignId,
          content: postContent,
          scheduledFor: scheduledDateTime.toISOString(),
          platforms: currentPlatforms
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to create post')
      }

      toast.success(currentPublishMode === 'now' ? 'Post published successfully!' : 'Post scheduled successfully!')
      
      // Reset form
      setContent('')
      setMediaFiles([])
      setAiTopic('')
      setSelectedPlatforms([])
      if (campaigns.length > 1) {
        setSelectedCampaign('')
      }
      if (currentPublishMode === 'schedule') {
        setScheduledDate('')
        setScheduledTime('')
      }
      
      onSuccess?.()
    } catch (error) {
      console.error('Error creating post:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to create post. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }, [user?.uid, currentWorkspace, campaigns, mediaFiles, socialAccounts, onSuccess, setContent, setMediaFiles, setScheduledDate, setScheduledTime, setSelectedCampaign, setSelectedPlatforms])

  // Expose publish handler to parent - use refs to avoid infinite loops
  const onPublishReadyRef = useRef(onPublishReady)
  const handleSubmitRef = useRef(handleSubmit)
  const lastCanPublishRef = useRef<boolean | null>(null)
  const lastIsSubmittingRef = useRef<boolean | null>(null)
  
  useEffect(() => {
    onPublishReadyRef.current = onPublishReady
  }, [onPublishReady])
  
  useEffect(() => {
    handleSubmitRef.current = handleSubmit
  }, [handleSubmit])

  useEffect(() => {
    if (onPublishReadyRef.current) {
      const canPublish = !!content.trim() && selectedPlatforms.length > 0
      
      // Only call if state actually changed to prevent infinite loops
      if (
        lastCanPublishRef.current !== canPublish ||
        lastIsSubmittingRef.current !== isSubmitting
      ) {
        lastCanPublishRef.current = canPublish
        lastIsSubmittingRef.current = isSubmitting
        onPublishReadyRef.current(() => handleSubmitRef.current(), isSubmitting, canPublish)
      }
    }
  }, [content, selectedPlatforms.length, isSubmitting])

  return (
    <Card className="border-gray-300 bg-white p-4 sm:p-6">
      <div className="space-y-3 sm:space-y-4">
        {/* Header */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="w-10 h-10 sm:w-12 sm:h-12 rounded-full bg-palette-navy/10 flex items-center justify-center flex-shrink-0">
            <Sparkles className="w-5 h-5 sm:w-6 sm:h-6 text-palette-navy" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-semibold text-palette-navy">Create a post</h2>
            <p className="text-xs sm:text-sm text-gray-500">Create a high-performing post to get your message across.</p>
          </div>
        </div>

        {/* Text Input */}
        <Textarea
          placeholder="What would you like to share?"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={8}
          maxLength={FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT}
          className="border-gray-300 bg-gray-50 text-base sm:text-lg resize-none focus:ring-2 focus:ring-palette-navy/20 placeholder:text-gray-400 min-h-[150px] sm:min-h-[200px] w-full"
          style={{
            height: 'auto',
            minHeight: '150px',
            maxHeight: '400px',
            overflow: 'auto'
          }}
          onInput={(e) => {
            const target = e.target as HTMLTextAreaElement
            target.style.height = 'auto'
            const maxHeight = window.innerWidth < 640 ? 400 : 600
            target.style.height = Math.min(target.scrollHeight, maxHeight) + 'px'
          }}
        />

        {/* Character Count */}
        <div className="flex justify-end">
          <span className="text-sm text-gray-400">
            {content.length}/{FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT}
          </span>
        </div>

        {/* Media Preview */}
        {mediaFiles.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {mediaFiles.map((media, index) => (
              <div key={index} className="relative group w-16 h-16 rounded overflow-hidden bg-gray-100">
                {media.type === 'image' ? (
                  <Image
                    src={media.preview}
                    alt={`Upload ${index + 1}`}
                    width={64}
                    height={64}
                    className="w-full h-full object-cover"
                  />
                ) : media.type === 'video' ? (
                  <video
                    src={media.preview}
                    className="w-full h-full object-cover"
                  />
                ) : media.type === 'pdf' ? (
                  <div className="w-full h-full flex items-center justify-center bg-[#0A66C2]">
                    <File className="w-6 h-6 text-white" />
                  </div>
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-gray-200">
                    <File className="w-6 h-6 text-gray-500" />
                  </div>
                )}
                {/* Remove button */}
                <button
                  onClick={() => {
                    setMediaFiles(mediaFiles.filter((_, i) => i !== index))
                    URL.revokeObjectURL(media.preview)
                  }}
                  className="absolute top-1 right-1 bg-black/60 hover:bg-black/80 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Action Bar */}
        <div className="pt-2 border-t border-gray-200">
          <div className="flex items-center gap-1">
            {/* Emoji */}
            <Popover open={showEmojiPicker} onOpenChange={setShowEmojiPicker}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-gray-600 hover:bg-gray-100 p-2"
                >
                  <Smile className="w-5 h-5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[calc(100vw-2rem)] sm:w-96 max-w-[400px] bg-white border-gray-300 p-0" align="start">
                <div className="flex flex-col h-[300px] sm:h-[400px] max-h-[70vh]">
                  {/* Header */}
                  <div className="p-4 border-b border-gray-200">
                    <h3 className="font-semibold text-palette-navy mb-2">Emojis</h3>
                    <p className="text-sm text-gray-500 mb-3">Click an emoji to add it to your post</p>
                    
                    {/* Search */}
                    <div className="relative">
                      <Input
                        placeholder="Search"
                        value={emojiSearch}
                        onChange={(e) => setEmojiSearch(e.target.value)}
                        className="pl-8 border-gray-300"
                      />
                      <svg className="w-4 h-4 absolute left-2.5 top-3 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
                      </svg>
                    </div>
                  </div>

                  {/* Categories */}
                  <div className="flex gap-1 px-4 py-2 border-b border-gray-200 overflow-x-auto">
                    <button
                      onClick={() => setSelectedEmojiCategory('frequently-used')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'frequently-used' ? 'bg-purple-100' : ''}`}
                      title="Frequently Used"
                    >
                      <span className="text-xl">🕐</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('smileys')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'smileys' ? 'bg-purple-100' : ''}`}
                      title="Smileys & People"
                    >
                      <span className="text-xl">😊</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('animals')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'animals' ? 'bg-purple-100' : ''}`}
                      title="Animals & Nature"
                    >
                      <span className="text-xl">🐶</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('food')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'food' ? 'bg-purple-100' : ''}`}
                      title="Food & Drink"
                    >
                      <span className="text-xl">🍎</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('activities')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'activities' ? 'bg-purple-100' : ''}`}
                      title="Activities"
                    >
                      <span className="text-xl">⚽</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('travel')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'travel' ? 'bg-purple-100' : ''}`}
                      title="Travel & Places"
                    >
                      <span className="text-xl">🚗</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('objects')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'objects' ? 'bg-purple-100' : ''}`}
                      title="Objects"
                    >
                      <span className="text-xl">💡</span>
                    </button>
                    <button
                      onClick={() => setSelectedEmojiCategory('symbols')}
                      className={`p-2 rounded hover:bg-gray-100 ${selectedEmojiCategory === 'symbols' ? 'bg-purple-100' : ''}`}
                      title="Symbols"
                    >
                      <span className="text-xl">🔣</span>
                    </button>
                  </div>

                  {/* Emoji Grid */}
                  <div className="flex-1 overflow-y-auto p-4">
                    {selectedEmojiCategory === 'frequently-used' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Frequently Used</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {['👍', '😊', '😀', '😍', '😆', '😜', '😂', '😭', '😱'].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    
                    {selectedEmojiCategory === 'smileys' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Smileys & People</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '😀', '😃', '😄', '😁', '😆', '😅', '🤣', '😂', '🙂',
                            '🙃', '😉', '😊', '😇', '🥰', '😍', '🤩', '😘', '😗',
                            '😚', '😙', '🥲', '😋', '😛', '😜', '🤪', '😝', '🤑',
                            '🤗', '🤭', '🤫', '🤔', '🤐', '🤨', '😐', '😑', '😶',
                            '😏', '😒', '🙄', '😬', '😮‍💨', '🤥', '😌', '😔', '😪',
                            '🤤', '😴', '😷', '🤒', '🤕', '🤢', '🤮', '🤧', '🥵',
                            '🥶', '🥴', '😵', '🤯', '🤠', '🥳', '🥸', '😎', '🤓',
                            '🧐', '😕', '😟', '🙁', '☹️', '😮', '😯', '😲', '😳',
                            '🥺', '😦', '😧', '😨', '😰', '😥', '😢', '😭', '😱'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'animals' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Animals & Nature</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐨',
                            '🐯', '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🐧', '🐦',
                            '🐤', '🦆', '🦅', '🦉', '🦇', '🐺', '🐗', '🐴', '🦄',
                            '🐝', '🐛', '🦋', '🐌', '🐞', '🐜', '🦟', '🦗', '🕷️',
                            '🌸', '🌺', '🌻', '🌷', '🌹', '🥀', '🌼', '🌵', '🌲',
                            '🌳', '🌴', '🌱', '🍀', '🍃', '🍂', '🍁', '🌾', '🌿'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'food' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Food & Drink</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '🍎', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🍈', '🍒',
                            '🍑', '🥭', '🍍', '🥥', '🥝', '🍅', '🍆', '🥑', '🥦',
                            '🥬', '🥒', '🌶️', '🌽', '🥕', '🧄', '🧅', '🥔', '🍠',
                            '🥐', '🥯', '🍞', '🥖', '🥨', '🧀', '🥚', '🍳', '🧈',
                            '🥞', '🧇', '🥓', '🥩', '🍗', '🍖', '🦴', '🌭', '🍔',
                            '🍟', '🍕', '🥪', '🥙', '🧆', '🌮', '🌯', '🥗', '🥘'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'activities' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Activities</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '⚽', '🏀', '🏈', '⚾', '🥎', '🎾', '🏐', '🏉', '🥏',
                            '🎱', '🪀', '🏓', '🏸', '🏒', '🏑', '🥍', '🏏', '🥅',
                            '⛳', '🪁', '🏹', '🎣', '🤿', '🥊', '🥋', '🎽', '🛹',
                            '🛼', '🛷', '⛸️', '🥌', '🎿', '⛷️', '🏂', '🪂', '🏋️',
                            '🤼', '🤸', '🤺', '⛹️', '🤾', '🏌️', '🏇', '🧘', '🏊',
                            '🚴', '🚵', '🎪', '🎭', '🎨', '🎬', '🎤', '🎧', '🎼'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'travel' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Travel & Places</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒',
                            '🚐', '🛻', '🚚', '🚛', '🚜', '🦯', '🦽', '🦼', '🛴',
                            '🚲', '🛵', '🏍️', '🛺', '🚨', '🚔', '🚍', '🚘', '🚖',
                            '🚡', '🚠', '🚟', '🚃', '🚋', '🚞', '🚝', '🚄', '🚅',
                            '🚈', '🚂', '🚆', '🚇', '🚊', '🚉', '✈️', '🛫', '🛬',
                            '🛩️', '💺', '🛰️', '🚀', '🛸', '🚁', '🛶', '⛵', '🚤'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'objects' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Objects</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '💡', '🔦', '🏮', '🪔', '📱', '💻', '⌨️', '🖥️', '🖨️',
                            '🖱️', '🖲️', '🕹️', '🗜️', '💾', '💿', '📀', '📼', '📷',
                            '📸', '📹', '🎥', '📽️', '🎞️', '📞', '☎️', '📟', '📠',
                            '📺', '📻', '🎙️', '🎚️', '🎛️', '🧭', '⏱️', '⏲️', '⏰',
                            '🕰️', '⌛', '⏳', '📡', '🔋', '🔌', '💡', '🔦', '🕯️',
                            '🪔', '🧯', '🛢️', '💸', '💵', '💴', '💶', '💷', '🪙'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedEmojiCategory === 'symbols' && (
                      <div>
                        <h4 className="text-sm font-semibold text-gray-700 mb-2">Symbols</h4>
                        <div className="grid grid-cols-9 gap-1">
                          {[
                            '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎',
                            '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝',
                            '💟', '☮️', '✝️', '☪️', '🕉️', '☸️', '✡️', '🔯', '🕎',
                            '☯️', '☦️', '🛐', '⛎', '♈', '♉', '♊', '♋', '♌',
                            '♍', '♎', '♏', '♐', '♑', '♒', '♓', '🆔', '⚛️',
                            '🉑', '☢️', '☣️', '📴', '📳', '🈶', '🈚', '🈸', '🈺'
                          ].map((emoji, index) => (
                            <button
                              key={index}
                              onClick={() => insertEmoji(emoji)}
                              className="text-2xl hover:bg-gray-100 rounded p-2 transition-colors"
                            >
                              {emoji}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </PopoverContent>
            </Popover>

            {/* Media Upload Button */}
            <Button
              variant="ghost"
              size="sm"
              className="text-gray-600 hover:bg-gray-100 p-2"
              onClick={() => {
                // Trigger media upload
                const input = document.createElement('input')
                input.type = 'file'
                input.multiple = true

                // Determine accepted file types based on selected platforms
                const selectedPlatformNames = new Set<string>()
                selectedPlatforms.forEach(accountId => {
                  const account = socialAccounts.find(acc => acc.id === accountId)
                  if (account?.platform) {
                    selectedPlatformNames.add(account.platform.toLowerCase())
                  }
                })

                // Build accept string based on platform specs
                const acceptTypes = new Set<string>()
                selectedPlatformNames.forEach(platform => {
                  const specs = getPlatformSpecs(platform)
                  if (specs) {
                    Object.values(specs.mediaTypes).forEach(typeSpec => {
                      if (typeSpec) {
                        typeSpec.mimeTypes.forEach(mime => {
                          // Exclude SVG and WebP files
                          if (mime !== 'image/svg+xml' && mime !== 'image/webp') {
                            acceptTypes.add(mime)
                          }
                        })
                      }
                    })
                  }
                })

                // If no platforms selected, allow common types (excluding SVG and WebP)
                if (acceptTypes.size === 0) {
                  // Use specific image types instead of image/* to exclude SVG and WebP
                  input.accept = 'image/jpeg,image/jpg,image/png,image/gif,image/avif,image/apng,video/*'
                } else {
                  // Filter out image/* and replace with specific types if needed, or just join
                  const filteredTypes = Array.from(acceptTypes).filter(type => type !== 'image/svg+xml' && type !== 'image/webp')
                  // If we have image/*, replace it with specific image types excluding SVG and WebP
                  if (filteredTypes.includes('image/*')) {
                    filteredTypes.splice(filteredTypes.indexOf('image/*'), 1)
                    filteredTypes.push('image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/avif', 'image/apng')
                  }
                  input.accept = filteredTypes.join(',')
                }

                input.onchange = (e) => {
                  const files = (e.target as HTMLInputElement).files
                  if (!files || files.length === 0) return

                  // Process files asynchronously to validate image dimensions
                  ;(async () => {
                    const newMediaFiles: MediaFile[] = []
                    const validationErrors: string[] = []

                    // Process each file
                    for (const file of Array.from(files)) {
                      // Reject SVG files
                      if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
                        validationErrors.push(`${file.name}: SVG files are not allowed`)
                        continue
                      }
                      // Reject WebP files
                      if (file.type === 'image/webp' || file.name.toLowerCase().endsWith('.webp')) {
                        validationErrors.push(`${file.name}: WebP files are not allowed`)
                        continue
                      }

                      // Determine media type
                      let type: 'image' | 'video' | 'pdf' | 'other' = 'other'
                      if (file.type.startsWith('image/')) {
                        type = 'image'
                      } else if (file.type.startsWith('video/')) {
                        type = 'video'
                      } else if (file.type === 'application/pdf') {
                        type = 'pdf'
                      }

                      // Validate against all selected platforms
                      let isValidForAtLeastOnePlatform = false
                      const platformErrors: string[] = []

                      // First, do basic validation
                      for (const platform of Array.from(selectedPlatformNames)) {
                        const existingMedia = mediaFiles.map(f => ({
                          type: (f.type === 'pdf' ? 'document' : f.type) as MediaType
                        }))
                        
                        const validation = validateMediaForPlatform(
                          platform,
                          file,
                          existingMedia
                        )

                        if (validation.valid) {
                          // For images, also check dimensions
                          if (type === 'image') {
                            const dimensionValidation = await validateImageDimensions(platform, file)
                            if (!dimensionValidation.valid && dimensionValidation.error) {
                              platformErrors.push(`${platform}: ${dimensionValidation.error}`)
                            } else {
                              isValidForAtLeastOnePlatform = true
                            }
                          } else {
                            isValidForAtLeastOnePlatform = true
                          }
                        } else {
                          const specs = getPlatformSpecs(platform)
                          const platformName = specs?.displayName || platform
                          platformErrors.push(`${platformName}: ${validation.errors.join(', ')}`)
                        }
                      }

                      if (!isValidForAtLeastOnePlatform && selectedPlatformNames.size > 0) {
                        validationErrors.push(`${file.name}: ${platformErrors.join('; ')}`)
                      } else {
                        newMediaFiles.push({
                          file,
                          preview: URL.createObjectURL(file),
                          type
                        })
                      }
                    }

                    // Show errors if any
                    if (validationErrors.length > 0) {
                      validationErrors.forEach(error => toast.error(error))
                    }

                    // Check for mixing violations across platforms before adding files
                    if (newMediaFiles.length > 0) {
                      const allMediaFiles = [...mediaFiles, ...newMediaFiles]
                      const hasImages = allMediaFiles.some(f => f.type === 'image')
                      const hasVideos = allMediaFiles.some(f => f.type === 'video')

                      // Check each platform for mixing violations
                      let hasMixingViolation = false
                      selectedPlatformNames.forEach(platform => {
                        const specs = getPlatformSpecs(platform)
                        if (specs && hasImages && hasVideos && !specs.canMixImageAndVideo) {
                          toast.error(`${specs.displayName} does not allow mixing images and videos in the same post.`)
                          hasMixingViolation = true
                        }
                      })

                      // Add valid files only if no mixing violations
                      if (!hasMixingViolation) {
                        setMediaFiles([...mediaFiles, ...newMediaFiles])
                      }
                    }
                  })()
                }
                input.click()
              }}
            >
              <ImageIcon className="w-5 h-5" />
            </Button>

            {/* AI Generation */}
            <Popover open={showAIOptions} onOpenChange={setShowAIOptions}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-purple-600 hover:bg-purple-50 p-2"
                >
                  <Sparkles className="w-5 h-5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-[calc(100vw-2rem)] sm:w-80 max-w-[400px] bg-white border-gray-300" align="start">
                <div className="space-y-4">
                  <div>
                    <h3 className="font-semibold text-palette-navy mb-2">AI Content Generation</h3>
                    <p className="text-sm text-gray-500">Generate content based on your Brand DNA</p>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <Label htmlFor="ai-topic" className="text-sm">Topic or Theme</Label>
                      <Input
                        id="ai-topic"
                        placeholder="e.g., Product launch, Industry insights..."
                        value={aiTopic}
                        onChange={(e) => setAiTopic(e.target.value)}
                        className="mt-1 border-gray-300"
                      />
                    </div>

                    <div>
                      <Label htmlFor="ai-tone" className="text-sm">Tone</Label>
                      <Select value={aiTone} onValueChange={setAiTone}>
                        <SelectTrigger className="mt-1 border-gray-300">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="professional">Professional</SelectItem>
                          <SelectItem value="casual">Casual</SelectItem>
                          <SelectItem value="formal">Formal</SelectItem>
                          <SelectItem value="friendly">Friendly</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label htmlFor="ai-length" className="text-sm">Length</Label>
                      <Select value={aiLength} onValueChange={setAiLength}>
                        <SelectTrigger className="mt-1 border-gray-300">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="short">Short</SelectItem>
                          <SelectItem value="medium">Medium</SelectItem>
                          <SelectItem value="long">Long</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <Button
                      onClick={generateAIContent}
                      disabled={isGenerating || !aiTopic.trim()}
                      className="w-full bg-purple-600 hover:bg-purple-700 text-white"
                    >
                      {isGenerating ? (
                        <>
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                          Generating...
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4 mr-2" />
                          Generate
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </div>
        </div>

        {/* Schedule Controls Section */}
        <div className="space-y-4 pt-4 border-t border-gray-200">
            {/* Schedule and Publish Mode Toggle */}
            <div className="flex gap-3">
              <Button
                onClick={() => onPublishModeChange?.(publishMode === 'schedule' ? 'now' : 'schedule')}
                size="sm"
                className={cn(
                  "flex-1 font-semibold transition-all duration-300",
                  publishMode === 'schedule'
                    ? "bg-palette-gold hover:bg-palette-gold/90 text-palette-navy border-2 border-palette-gold/50"
                    : "bg-white text-gray-700 border-2 border-gray-300 hover:border-palette-gold/50 hover:bg-palette-cream/50"
                )}
              >
                <Clock className={cn(
                  "w-4 h-4 mr-2 transition-all",
                  publishMode === 'schedule' && "animate-pulse"
                )} />
                Pick time
              </Button>
              
              {/* Publish/Schedule Button */}
              {onPublish && !hidePublishButton && (
                <Button
                  onClick={onPublish}
                  disabled={!canPublish || isPublishing || isSubmitting}
                  size="sm"
                  className={cn(
                    "flex-1 font-semibold transition-all duration-300",
                    "bg-palette-gold hover:bg-palette-gold/90 text-palette-navy",
                    (!canPublish || isPublishing || isSubmitting) && "opacity-50 cursor-not-allowed"
                  )}
                >
                  {isPublishing || isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      {publishMode === 'now' ? 'Publishing...' : 'Scheduling...'}
                    </>
                  ) : (
                    <>
                      {publishMode === 'now' ? (
                        <>
                          <Plus className="w-4 h-4 mr-2" />
                          Post Now
                        </>
                      ) : (
                        <>
                          <Calendar className="w-4 h-4 mr-2" />
                          Schedule Post
                        </>
                      )}
                    </>
                  )}
                </Button>
              )}
            </div>

            {/* Schedule Date & Time */}
            {publishMode === 'schedule' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-4 border-b border-gray-200">
                <div>
                  <Label htmlFor="scheduled-date" className="text-sm font-semibold text-palette-navy mb-2 block">
                    Date
                  </Label>
                  <Input
                    id="scheduled-date"
                    type="date"
                    value={scheduledDate}
                    onChange={(e) => setScheduledDate(e.target.value)}
                    className="border-gray-300 bg-white hover:border-palette-gold/50 focus:border-palette-gold focus:ring-palette-gold/20 transition-colors"
                  />
                </div>
                <div>
                  <Label htmlFor="scheduled-time" className="text-sm font-semibold text-palette-navy mb-2 block">
                    Time
                  </Label>
                  <Input
                    id="scheduled-time"
                    type="time"
                    value={scheduledTime}
                    onChange={(e) => setScheduledTime(e.target.value)}
                    className="border-gray-300 bg-white hover:border-palette-gold/50 focus:border-palette-gold focus:ring-palette-gold/20 transition-colors"
                  />
                </div>
              </div>
            )}

            {/* Select Accounts Section */}
            <div className="relative">
              <div className="flex items-center gap-3 mb-4">
                <div className="h-px flex-1 bg-gradient-to-r from-transparent via-gray-300 to-transparent" />
                <h3 className="text-xs font-bold text-palette-navy uppercase tracking-widest flex items-center gap-2">
                  <div className="w-1.5 h-1.5 bg-palette-gold rounded-full" />
                  Select Accounts
                  <div className="w-1.5 h-1.5 bg-palette-gold rounded-full" />
                </h3>
                <div className="h-px flex-1 bg-gradient-to-r from-transparent via-gray-300 to-transparent" />
              </div>
              
              <PlatformSelector
                selectedPlatforms={selectedPlatforms}
                onSelectedPlatformsChange={setSelectedPlatforms}
                mode="detailed"
                size="md"
                mediaFiles={mediaFiles}
                isContentEmpty={!content.trim()}
              />
            </div>
        </div>

        {/* Action Buttons - Save as Draft */}
        {onSaveDraft && (
          <div className="flex justify-end pt-4 border-t border-gray-200">
            <Button
              onClick={onSaveDraft}
              disabled={isSavingDraft || !content.trim()}
              variant="outline"
              className="border-gray-300 bg-white hover:bg-gray-50 text-sm sm:text-base"
              size="sm"
            >
              {isSavingDraft ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  <span className="hidden sm:inline">Saving...</span>
                  <span className="sm:hidden">Saving...</span>
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  <span className="hidden sm:inline">Save as Draft</span>
                  <span className="sm:hidden">Draft</span>
                </>
              )}
            </Button>
          </div>
        )}
        
        {/* Fallback Submit Button - Only show if onPublish is not provided */}
        {!onPublish && (
          <div className="flex justify-end pt-4 border-t border-gray-200">
            <Button
              onClick={handleSubmit}
              disabled={!content.trim() || selectedPlatforms.length === 0 || isSubmitting}
              className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold text-sm sm:text-base"
              size="sm"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  <span className="hidden sm:inline">{publishMode === 'now' ? 'Publishing...' : 'Scheduling...'}</span>
                  <span className="sm:hidden">{publishMode === 'now' ? 'Publishing...' : 'Scheduling...'}</span>
                </>
              ) : (
                <>
                  {publishMode === 'now' ? <Plus className="h-4 w-4 mr-2" /> : <Calendar className="h-4 w-4 mr-2" />}
                  <span className="hidden sm:inline">{publishMode === 'now' ? 'Publish Now' : 'Schedule Post'}</span>
                  <span className="sm:hidden">{publishMode === 'now' ? 'Publish' : 'Schedule'}</span>
                </>
              )}
            </Button>
          </div>
        )}
      </div>
    </Card>
  )
}

