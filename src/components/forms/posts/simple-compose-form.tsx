"use client"

import React, { useState, useEffect } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { toast } from 'sonner'
import { Campaign, BrandProfile, ScheduledPost } from '@/types/database'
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
  MoreHorizontal,
  Loader2,
  Plus,
  Calendar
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
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { PlatformSelector } from '@/components/ui/platform-selector'

interface SimpleComposeFormProps {
  campaigns: Campaign[]
  onSuccess?: () => void
}

export function SimpleComposeForm({ campaigns, onSuccess }: SimpleComposeFormProps) {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  
  // Form state
  const [content, setContent] = useState('')
  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([])
  const [isGenerating, setIsGenerating] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [selectedCampaign, setSelectedCampaign] = useState('')
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([])
  const [scheduledDate, setScheduledDate] = useState('')
  const [scheduledTime, setScheduledTime] = useState('')
  const [publishMode, setPublishMode] = useState<'now' | 'schedule'>('now')
  
  // AI Generation state
  const [showAIOptions, setShowAIOptions] = useState(false)
  const [aiTopic, setAiTopic] = useState('')
  const [aiTone, setAiTone] = useState('professional')
  const [aiLength, setAiLength] = useState('medium')
  
  // Emoji state
  const [showEmojiPicker, setShowEmojiPicker] = useState(false)
  const [emojiSearch, setEmojiSearch] = useState('')
  const [selectedEmojiCategory, setSelectedEmojiCategory] = useState('frequently-used')
  
  // Brand profile state
  const [brandProfile, setBrandProfile] = useState<BrandProfile | null>(null)
  
  // Available platforms
  const [availablePlatforms, setAvailablePlatforms] = useState<string[]>([])

  // Load brand profile
  useEffect(() => {
    const loadBrandProfile = async () => {
      if (!currentWorkspace) return
      
      try {
        const brandProfileDoc = await DatabaseService.getDoc(
          `brand_profiles/${currentWorkspace.id}`
        )
        
        if (brandProfileDoc.exists()) {
          const profileData = brandProfileDoc.data() as BrandProfile
          setBrandProfile(profileData)
        } else {
          setBrandProfile({
            workspaceId: currentWorkspace.id,
            brandName: currentWorkspace.name,
            website: '',
            industry: '',
            tagline: '',
            mission: '',
            values: '',
            targetAudience: '',
            toneOfVoice: '',
            brandPersonality: '',
            keyMessages: '',
            competitiveDifferentiators: '',
            contentThemes: '',
            doNotMention: ''
          })
        }
      } catch (error) {
        console.error('Error loading brand profile:', error)
      }
    }

    loadBrandProfile()
  }, [currentWorkspace])

  // Check available platforms
  useEffect(() => {
    const checkAvailablePlatforms = async () => {
      if (!currentWorkspace?.settings?.selectedSocialAccounts || !user?.uid) {
        setAvailablePlatforms([])
        return
      }

      const platforms: string[] = []
      const selectedAccounts = currentWorkspace.settings.selectedSocialAccounts

      try {
        const accountsRef = collection(db, 'social_accounts')
        const q = query(
          accountsRef,
          where('workspaceId', '==', currentWorkspace.id),
          where('ownerId', '==', user.uid),
          where('isActive', '==', true)
        )
        const snapshot = await getDocs(q)
        
        const activeAccountsByPlatform: Record<string, string[]> = {
          x: [],
          threads: [],
          linkedin: [],
          facebook: []
        }
        
        snapshot.docs.forEach(doc => {
          const data = doc.data()
          const platform = data.platform as string
          if (platform in activeAccountsByPlatform) {
            activeAccountsByPlatform[platform].push(doc.id)
          }
        })

        // Check each platform - only include if there's at least one valid, active account selected
        if (activeAccountsByPlatform.x.length > 0) {
          const validSelectedIds = (selectedAccounts.x || []).filter(id => id && typeof id === 'string' && id.trim().length > 0)
          const hasActiveAccount = validSelectedIds.length > 0 && 
            validSelectedIds.some(id => activeAccountsByPlatform.x.includes(id))
          if (hasActiveAccount || activeAccountsByPlatform.x.length === 1) {
            platforms.push('x')
          }
        }

        if (activeAccountsByPlatform.threads.length > 0) {
          const validSelectedIds = (selectedAccounts.threads || []).filter(id => id && typeof id === 'string' && id.trim().length > 0)
          const hasActiveAccount = validSelectedIds.length > 0 && 
            validSelectedIds.some(id => activeAccountsByPlatform.threads.includes(id))
          if (hasActiveAccount || activeAccountsByPlatform.threads.length === 1) {
            platforms.push('threads')
          }
        }

        if (activeAccountsByPlatform.linkedin.length > 0) {
          const validSelectedIds = (selectedAccounts.linkedin || []).filter(id => id && typeof id === 'string' && id.trim().length > 0)
          const hasActiveAccount = validSelectedIds.length > 0 && 
            validSelectedIds.some(id => activeAccountsByPlatform.linkedin.includes(id))
          if (hasActiveAccount) {
            platforms.push('linkedin')
          }
        }

        if (selectedAccounts.facebook && selectedAccounts.facebook.length > 0) {
          const validSelectedIds = (selectedAccounts.facebook || []).filter(id => id && typeof id === 'string' && id.trim().length > 0)
          const hasPageSelected = snapshot.docs.some(doc => {
            const data = doc.data()
            return data.platform === 'facebook' && 
                   data.accountType === 'page' && 
                   validSelectedIds.includes(doc.id)
          })
          if (hasPageSelected) {
            platforms.push('facebook')
          }
        }
      } catch (error) {
        console.error('Error checking available platforms:', error)
      }

      setAvailablePlatforms(platforms)
    }

    checkAvailablePlatforms()
  }, [currentWorkspace?.id, currentWorkspace?.settings?.selectedSocialAccounts, user?.uid])

  // Set default campaign if only one exists
  useEffect(() => {
    if (campaigns.length === 1 && !selectedCampaign) {
      setSelectedCampaign(campaigns[0].id)
    }
  }, [campaigns, selectedCampaign])

  // Set default date/time for scheduling
  useEffect(() => {
    if (publishMode === 'schedule' && !scheduledDate) {
      const tomorrow = new Date()
      tomorrow.setDate(tomorrow.getDate() + 1)
      setScheduledDate(tomorrow.toISOString().split('T')[0])
      setScheduledTime('09:00')
    }
  }, [publishMode, scheduledDate])

  const insertEmoji = (emoji: string) => {
    setContent(prev => prev + emoji)
    setShowEmojiPicker(false)
  }

  const generateAIContent = async () => {
    if (!currentWorkspace || !brandProfile?.brandName) {
      toast.error('Brand profile not loaded')
      return
    }

    if (!aiTopic.trim()) {
      toast.error('Please enter a topic')
      return
    }

    setIsGenerating(true)
    try {
      const query = `First, retrieve the document for brand ${brandProfile.brandName} and then generate a post for the brand with ${aiTone} tone. The post should be a ${aiTopic} campaign for general platforms, and the required length is ${aiLength}.`;

      const response = await fetch('/api/generate-brand-content', {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain',
        },
        body: query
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

  const handleSubmit = async () => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a post')
      return
    }

    if (!currentWorkspace) {
      toast.error('No workspace selected')
      return
    }

    if (!content.trim()) {
      toast.error('Please enter post content')
      return
    }

    if (selectedPlatforms.length === 0) {
      toast.error('Please select at least one platform')
      return
    }

    // Use selected campaign or first campaign as default, but allow posts without campaigns
    const campaignId = selectedCampaign || campaigns[0]?.id || null

    setIsSubmitting(true)
    try {
      let scheduledDateTime: Date
      
      if (publishMode === 'now') {
        scheduledDateTime = new Date()
        // Add 1 minute to ensure it's in the future
        scheduledDateTime.setMinutes(scheduledDateTime.getMinutes() + 1)
      } else {
        if (!scheduledDate || !scheduledTime) {
          toast.error('Please select a scheduled date and time')
          setIsSubmitting(false)
          return
        }
        scheduledDateTime = new Date(scheduledDate)
        const [hours, minutes] = scheduledTime.split(':')
        scheduledDateTime.setHours(parseInt(hours), parseInt(minutes), 0, 0)
      }

      // Upload media files if any
      let mediaUrls: string[] = []
      if (mediaFiles.length > 0) {
        try {
          toast.info('Uploading media files...')
          const uploadPromises = mediaFiles.map(async (mediaFile) => {
            return await StorageService.uploadPostMedia(user.uid, mediaFile.file)
          })
          mediaUrls = await Promise.all(uploadPromises)
        } catch (error) {
          console.error('Error uploading media files:', error)
          toast.error('Failed to upload media files. Please try again.')
          setIsSubmitting(false)
          return
        }
      }

      // Build content object
      const postContent: ScheduledPost['content'] = {
        text: content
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
          platforms: selectedPlatforms
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to create post')
      }

      toast.success(publishMode === 'now' ? 'Post published successfully!' : 'Post scheduled successfully!')
      
      // Reset form
      setContent('')
      setMediaFiles([])
      setAiTopic('')
      setSelectedPlatforms([])
      if (campaigns.length > 1) {
        setSelectedCampaign('')
      }
      if (publishMode === 'schedule') {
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
  }

  return (
    <Card className="border-gray-300 bg-white p-6">
      <div className="space-y-4">
        {/* Header */}
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-palette-navy/10 flex items-center justify-center">
            <Sparkles className="w-6 h-6 text-palette-navy" />
          </div>
          <div>
            <h2 className="text-xl font-semibold text-palette-navy">Create a post</h2>
            <p className="text-sm text-gray-500">Create a high-performing post to get your message across.</p>
          </div>
        </div>

        {/* Text Input */}
        <Textarea
          placeholder="What would you like to share?"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={12}
          maxLength={FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT}
          className="border-gray-300 bg-gray-50 text-lg resize-none focus:ring-2 focus:ring-palette-navy/20 placeholder:text-gray-400 min-h-[200px]"
          style={{
            height: 'auto',
            minHeight: '200px',
            maxHeight: '600px',
            overflow: 'hidden'
          }}
          onInput={(e) => {
            const target = e.target as HTMLTextAreaElement
            target.style.height = 'auto'
            target.style.height = Math.min(target.scrollHeight, 600) + 'px'
          }}
        />

        {/* Character Count */}
        <div className="flex justify-end">
          <span className="text-sm text-gray-400">
            {content.length}/{FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT}
          </span>
        </div>

        {/* Campaign Selection */}
        <div className="space-y-2">
          <Label htmlFor="campaign" className="text-sm font-medium text-palette-navy">
            Campaign
          </Label>
          <Select value={selectedCampaign} onValueChange={setSelectedCampaign}>
            <SelectTrigger className="border-gray-300 bg-white">
              <SelectValue placeholder="Select a campaign (optional)" />
            </SelectTrigger>
            <SelectContent>
              {campaigns.map((campaign) => (
                <SelectItem key={campaign.id} value={campaign.id}>
                  {campaign.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Publishing Options */}
        <div className="space-y-3">
          <Label className="text-sm font-medium text-palette-navy">Publishing Options *</Label>
          <div className="flex gap-2">
            <Button
              type="button"
              variant={publishMode === 'now' ? 'default' : 'outline'}
              onClick={() => setPublishMode('now')}
              className={publishMode === 'now' ? 'bg-palette-gold text-palette-navy hover:bg-palette-gold/90' : 'border-gray-300'}
            >
              <Plus className="h-4 w-4 mr-2" />
              Publish Now
            </Button>
            <Button
              type="button"
              variant={publishMode === 'schedule' ? 'default' : 'outline'}
              onClick={() => setPublishMode('schedule')}
              className={publishMode === 'schedule' ? 'bg-palette-gold text-palette-navy hover:bg-palette-gold/90' : 'border-gray-300'}
            >
              <Calendar className="h-4 w-4 mr-2" />
              Schedule
            </Button>
          </div>

          {publishMode === 'schedule' && (
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div>
                <Label htmlFor="scheduled-date" className="text-sm">Scheduled Date *</Label>
                <Input
                  id="scheduled-date"
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="mt-1 border-gray-300"
                />
              </div>
              <div>
                <Label htmlFor="scheduled-time" className="text-sm">Scheduled Time *</Label>
                <Input
                  id="scheduled-time"
                  type="time"
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className="mt-1 border-gray-300"
                />
              </div>
            </div>
          )}
        </div>

        {/* Platform Selection */}
        <div className="space-y-2">
          <Label className="text-sm font-medium text-palette-navy">Platforms *</Label>
          {availablePlatforms.length > 0 ? (
            <PlatformSelector
              value={selectedPlatforms}
              onChange={setSelectedPlatforms}
              availablePlatforms={availablePlatforms}
            />
          ) : (
            <p className="text-sm text-gray-500">
              No social media accounts connected. <a href={`/workspace/${currentWorkspace?.id}/socials`} className="text-palette-gold hover:underline">Connect accounts</a>
            </p>
          )}
        </div>

        {/* Media Preview */}
        {mediaFiles.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {mediaFiles.map((media, index) => (
              <div key={index} className="relative group w-16 h-16 rounded overflow-hidden">
                {media.type === 'image' ? (
                  <Image
                    src={media.preview}
                    alt={`Upload ${index + 1}`}
                    width={64}
                    height={64}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <video
                    src={media.preview}
                    className="w-full h-full object-cover"
                  />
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
        <div className="flex items-center justify-between pt-4 border-t border-gray-200">
          <div className="flex items-center gap-2">
            {/* More Options */}
            <Button
              variant="ghost"
              size="sm"
              className="text-gray-600 hover:bg-gray-100"
            >
              <MoreHorizontal className="w-5 h-5" />
            </Button>

            {/* Emoji */}
            <Popover open={showEmojiPicker} onOpenChange={setShowEmojiPicker}>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-gray-600 hover:bg-gray-100"
                >
                  <Smile className="w-5 h-5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-96 bg-white border-gray-300 p-0" align="start">
                <div className="flex flex-col h-[400px]">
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
              className="text-gray-600 hover:bg-gray-100"
              onClick={() => {
                // Trigger media upload
                const input = document.createElement('input')
                input.type = 'file'
                input.accept = 'image/*,video/*'
                input.multiple = true
                input.onchange = (e) => {
                  const files = (e.target as HTMLInputElement).files
                  if (files) {
                    const newMediaFiles: MediaFile[] = Array.from(files).map(file => ({
                      file,
                      preview: URL.createObjectURL(file),
                      type: file.type.startsWith('image/') ? 'image' : 'video'
                    }))
                    setMediaFiles([...mediaFiles, ...newMediaFiles])
                  }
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
                  className="text-purple-600 hover:bg-purple-50"
                >
                  <Sparkles className="w-5 h-5" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 bg-white border-gray-300" align="start">
                <div className="space-y-4">
                  <div>
                    <h3 className="font-semibold text-palette-navy mb-2">AI Content Generation</h3>
                    <p className="text-sm text-gray-500">Generate content based on your brand profile</p>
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

          {/* Submit Button */}
          <Button
            onClick={handleSubmit}
            disabled={!content.trim() || selectedPlatforms.length === 0 || isSubmitting}
            className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                {publishMode === 'now' ? 'Publishing...' : 'Scheduling...'}
              </>
            ) : (
              <>
                {publishMode === 'now' ? <Plus className="h-4 w-4 mr-2" /> : <Calendar className="h-4 w-4 mr-2" />}
                {publishMode === 'now' ? 'Publish Now' : 'Schedule Post'}
              </>
            )}
          </Button>
        </div>
      </div>
    </Card>
  )
}

