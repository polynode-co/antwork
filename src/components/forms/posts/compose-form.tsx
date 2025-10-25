"use client"

import React, { useState, useEffect } from 'react'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { toast } from 'sonner'
import { Campaign, BrandProfile } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { StorageService } from '@/services/storage-service'
import { DatabaseService } from '@/services/database-service'
import { MediaFile, MediaUpload } from '@/components/ui/media-upload'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { 
  Sparkles, 
  Wand2, 
  Calendar, 
  Send, 
  Loader2,
  FileText
} from 'lucide-react'
import { ScheduledPost } from '@/types/database'

interface ComposeFormProps {
  campaigns: Campaign[]
  onSuccess?: () => void
}

export function ComposeForm({ campaigns, onSuccess }: ComposeFormProps) {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  
  // Form state
  const [content, setContent] = useState('')
  const [selectedCampaign, setSelectedCampaign] = useState('')
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>([])
  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([])
  const [scheduledDate, setScheduledDate] = useState('')
  const [scheduledTime, setScheduledTime] = useState('')
  const [publishMode, setPublishMode] = useState<'now' | 'schedule'>('now')
  
  // AI Generation state
  const [isGenerating, setIsGenerating] = useState(false)
  const [aiTopic, setAiTopic] = useState('')
  const [aiTone, setAiTone] = useState('professional')
  const [aiLength, setAiLength] = useState('medium')
  const [includeHashtags, setIncludeHashtags] = useState(true)
  
  // Available platforms
  const [availablePlatforms, setAvailablePlatforms] = useState<string[]>([])
  
  // Brand profile state
  const [brandProfile, setBrandProfile] = useState<BrandProfile | null>(null)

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
          // Use workspace name as fallback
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
        // Use workspace name as fallback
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

        // Check each platform
        if (activeAccountsByPlatform.x.length > 0) {
          const hasActiveAccount = selectedAccounts.x && selectedAccounts.x.length > 0 && 
            selectedAccounts.x.some(id => activeAccountsByPlatform.x.includes(id))
          if (hasActiveAccount || activeAccountsByPlatform.x.length === 1) {
            platforms.push('x')
          }
        }

        if (activeAccountsByPlatform.threads.length > 0) {
          const hasActiveAccount = selectedAccounts.threads && selectedAccounts.threads.length > 0 && 
            selectedAccounts.threads.some(id => activeAccountsByPlatform.threads.includes(id))
          if (hasActiveAccount || activeAccountsByPlatform.threads.length === 1) {
            platforms.push('threads')
          }
        }

        if (activeAccountsByPlatform.linkedin.length > 0) {
          const hasActiveAccount = selectedAccounts.linkedin && selectedAccounts.linkedin.length > 0 && 
            selectedAccounts.linkedin.some(id => activeAccountsByPlatform.linkedin.includes(id))
          if (hasActiveAccount) {
            platforms.push('linkedin')
          }
        }

        if (selectedAccounts.facebook && selectedAccounts.facebook.length > 0) {
          const hasPageSelected = snapshot.docs.some(doc => {
            const data = doc.data()
            return data.platform === 'facebook' && 
                   data.accountType === 'page' && 
                   selectedAccounts.facebook?.includes(doc.id)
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

  const generateAIContent = async () => {
    if (!currentWorkspace) {
      toast.error('No workspace selected')
      return
    }

    if (!brandProfile?.brandName) {
      toast.error('Brand profile not loaded')
      return
    }

    setIsGenerating(true)
    try {
      const query = `First, retrieve the document for brand ${brandProfile.brandName} and then generate a post for the brand with ${aiTone} tone. The post should be a ${aiTopic || 'general'} campaign for ${selectedPlatforms.length > 0 ? selectedPlatforms.join(', ') : 'general'} platforms, and the required length is ${aiLength}.`;

      console.log('Frontend Request Body (plain text):', query);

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

    if (!content.trim()) {
      toast.error('Please enter post content')
      return
    }

    if (!selectedCampaign) {
      toast.error('Please select a campaign')
      return
    }

    if (selectedPlatforms.length === 0) {
      toast.error('Please select at least one platform')
      return
    }

    try {
      let scheduledDateTime: Date
      
      if (publishMode === 'now') {
        scheduledDateTime = new Date()
        // Add 1 minute to ensure it's in the future
        scheduledDateTime.setMinutes(scheduledDateTime.getMinutes() + 1)
      } else {
        if (!scheduledDate || !scheduledTime) {
          toast.error('Please select a scheduled date and time')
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
          campaignId: selectedCampaign,
          content: postContent,
          scheduledFor: scheduledDateTime.toISOString(),
          platforms: selectedPlatforms
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to create post')
      }

      const result = await response.json()
      console.log('Post created:', result)
      
      toast.success(publishMode === 'now' ? 'Post published successfully!' : 'Post scheduled successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error creating post:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to create post. Please try again.')
    }
  }

  const platformIcons: Record<string, string> = {
    x: '𝕏',
    linkedin: 'in',
    facebook: 'f',
    threads: '@'
  }

  return (
    <div className="space-y-6">
      {/* AI Generation Section */}
      <Card className="border-gray-300 bg-white">
        <CardHeader>
          <CardTitle className="text-lg text-palette-navy flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-purple-600" />
            AI Content Generation
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <Label htmlFor="ai-topic">Topic or Theme</Label>
              <Input
                id="ai-topic"
                placeholder="e.g., Product launch, Industry insights..."
                value={aiTopic}
                onChange={(e) => setAiTopic(e.target.value)}
                className="border-gray-300"
              />
            </div>
            <div>
              <Label htmlFor="ai-tone">Tone</Label>
              <Select value={aiTone} onValueChange={setAiTone}>
                <SelectTrigger className="border-gray-300">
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
              <Label htmlFor="ai-length">Length</Label>
              <Select value={aiLength} onValueChange={setAiLength}>
                <SelectTrigger className="border-gray-300">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="short">Short</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="long">Long</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center space-x-2">
              <input
                type="checkbox"
                id="include-hashtags"
                checked={includeHashtags}
                onChange={(e) => setIncludeHashtags(e.target.checked)}
                className="rounded border-gray-300"
              />
              <Label htmlFor="include-hashtags">Include hashtags</Label>
            </div>
          </div>
          <Button
            onClick={generateAIContent}
            disabled={isGenerating || !aiTopic.trim()}
            className="bg-purple-600 hover:bg-purple-700 text-white"
          >
            {isGenerating ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Wand2 className="h-4 w-4 mr-2" />
                Generate with AI
              </>
            )}
          </Button>
        </CardContent>
      </Card>

      {/* Content Editor */}
      <Card className="border-gray-300 bg-white">
        <CardHeader>
          <CardTitle className="text-lg text-palette-navy flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Post Content
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label htmlFor="content">Content</Label>
            <Textarea
              id="content"
              placeholder="Write your post content here..."
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={6}
              maxLength={FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT}
              className="border-gray-300"
            />
            <div className="text-xs text-gray-500 mt-1">
              {content.length}/{FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT} characters
            </div>
          </div>

          {/* Media Upload */}
          <div>
            <Label className="text-sm font-medium">Media Files</Label>
            <MediaUpload
              value={mediaFiles}
              onChange={setMediaFiles}
              maxFiles={4}
              maxFileSize={10}
              acceptedTypes={['image/*', 'video/*']}
            />
          </div>
        </CardContent>
      </Card>

      {/* Campaign and Platform Selection */}
      <Card className="border-gray-300 bg-white">
        <CardHeader>
          <CardTitle className="text-lg text-palette-navy">Campaign & Platforms</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <Label htmlFor="campaign">Campaign</Label>
            <Select value={selectedCampaign} onValueChange={setSelectedCampaign}>
              <SelectTrigger className="border-gray-300">
                <SelectValue placeholder="Select a campaign" />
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

          <div>
            <Label className="text-sm font-medium">Platforms</Label>
            <div className="flex flex-wrap gap-2 mt-2">
              {availablePlatforms.map((platform) => (
                <Badge
                  key={platform}
                  variant={selectedPlatforms.includes(platform) ? "default" : "outline"}
                  className={`cursor-pointer ${
                    selectedPlatforms.includes(platform)
                      ? 'bg-palette-gold text-palette-navy'
                      : 'hover:bg-gray-100'
                  }`}
                  onClick={() => {
                    if (selectedPlatforms.includes(platform)) {
                      setSelectedPlatforms(selectedPlatforms.filter(p => p !== platform))
                    } else {
                      setSelectedPlatforms([...selectedPlatforms, platform])
                    }
                  }}
                >
                  {platformIcons[platform]} {platform.charAt(0).toUpperCase() + platform.slice(1)}
                </Badge>
              ))}
            </div>
            {availablePlatforms.length === 0 && (
              <p className="text-sm text-gray-500 mt-1">
                No social media accounts connected. <a href={`/workspace/${currentWorkspace?.id}/socials`} className="text-palette-gold hover:underline">Connect accounts</a>
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Publishing Options */}
      <Card className="border-gray-300 bg-white">
        <CardHeader>
          <CardTitle className="text-lg text-palette-navy">Publishing Options</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-4">
            <Button
              variant={publishMode === 'now' ? 'default' : 'outline'}
              onClick={() => setPublishMode('now')}
              className={publishMode === 'now' ? 'bg-palette-gold text-palette-navy' : ''}
            >
              <Send className="h-4 w-4 mr-2" />
              Publish Now
            </Button>
            <Button
              variant={publishMode === 'schedule' ? 'default' : 'outline'}
              onClick={() => setPublishMode('schedule')}
              className={publishMode === 'schedule' ? 'bg-palette-gold text-palette-navy' : ''}
            >
              <Calendar className="h-4 w-4 mr-2" />
              Schedule
            </Button>
          </div>

          {publishMode === 'schedule' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <Label htmlFor="scheduled-date">Date</Label>
                <Input
                  id="scheduled-date"
                  type="date"
                  value={scheduledDate}
                  onChange={(e) => setScheduledDate(e.target.value)}
                  className="border-gray-300"
                />
              </div>
              <div>
                <Label htmlFor="scheduled-time">Time</Label>
                <Input
                  id="scheduled-time"
                  type="time"
                  value={scheduledTime}
                  onChange={(e) => setScheduledTime(e.target.value)}
                  className="border-gray-300"
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Submit Button */}
      <div className="flex justify-end">
        <Button
          onClick={handleSubmit}
          disabled={!content.trim() || !selectedCampaign || selectedPlatforms.length === 0}
          className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy"
        >
          {publishMode === 'now' ? (
            <>
              <Send className="h-4 w-4 mr-2" />
              Publish Post
            </>
          ) : (
            <>
              <Calendar className="h-4 w-4 mr-2" />
              Schedule Post
            </>
          )}
        </Button>
      </div>
    </div>
  )
}
