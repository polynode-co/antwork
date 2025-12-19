'use client'

import React, { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { ScheduledPost, Campaign, PlatformError, PlatformSuccess } from '@/types/database'
import { 
  Calendar, 
  Clock, 
  Target, 
  FileText, 
  Image as ImageIcon, 
  Edit, 
  Trash2,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Archive,
  User,
  UserCheck,
  Loader2,
  Save,
  X as XIcon,
  ExternalLink
} from 'lucide-react'
import Image from 'next/image'
import { UserService } from '@/services/user-service'
import { StorageService } from '@/services/storage-service'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { toast } from 'sonner'
import { MediaUpload, MediaFile } from '@/components/ui/media-upload'
import { PlatformSelector, useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useRouter } from 'next/navigation'
import { getStatusColor, getStatusIconColor, POST_STATUS_COLORS, type PostStatus } from '@/lib/status-constants'
import {
  XPreview,
  LinkedInPreview,
  FacebookPreview,
  ThreadsPreview,
  RedditPreview,
  InstagramPreview,
  YouTubePreview,
  PinterestPreview,
  TikTokPreview
} from '@/components/posts/previews/platform-previews'
import { MobilePhoneFrame } from '@/components/posts/previews/platform-previews/mobile-phone-frame'
import { SocialAccount } from '@/types/database'
import { DeletePostConfirmationDialog } from '../dialogs/delete-post-confirmation-dialog'
import { useTranslations } from 'next-intl'
import { translatePlatformError } from '@/lib/error-translations'

interface PostPreviewDialogProps {
  post: ScheduledPost | null
  campaign?: Campaign
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit?: () => void
  onDelete?: () => void
  onUpdate?: () => void
}

export function PostPreviewDialog({ 
  post, 
  campaign, 
  open, 
  onOpenChange,
  onDelete,
  onUpdate
}: PostPreviewDialogProps) {
  const router = useRouter()
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const { socialAccounts } = useSocialAccounts()
  const tToasts = useTranslations('toasts.common')
  const tErrors = useTranslations('posts.errors')
  const [userNames, setUserNames] = useState<Record<string, string>>({})
  const [loadingUsers, setLoadingUsers] = useState(false)
  
  // Local state for the post to enable instant updates
  const [currentPost, setCurrentPost] = useState<ScheduledPost | null>(post)
  
  // Edit mode state
  const [isEditMode, setIsEditMode] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  
  // Selected platform for preview (one at a time)
  const [selectedPlatformForPreview, setSelectedPlatformForPreview] = useState<string | null>(null)
  
  // Theme state for preview
  const [previewTheme, setPreviewTheme] = useState<'light' | 'dark'>('light')
  
  // Delete confirmation state
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  
  // Form state
  const [editContent, setEditContent] = useState('')
  const [editDate, setEditDate] = useState('')
  const [editTime, setEditTime] = useState('')
  const [editPlatformAccounts, setEditPlatformAccounts] = useState<string[]>([]) // Account IDs
  const [keptMediaUrls, setKeptMediaUrls] = useState<string[]>([])
  const [newMediaFiles, setNewMediaFiles] = useState<MediaFile[]>([])

  // Update local post when prop changes
  useEffect(() => {
    if (post) {
      setCurrentPost(post)
    }
  }, [post])

  // Initialize form data when post changes or edit mode is toggled
  useEffect(() => {
    if (!currentPost || socialAccounts.length === 0) return
    
    // Map platform names from post to account IDs
    const accountIds = socialAccounts
      .filter(account => currentPost.platforms.includes(account.platform as 'x' | 'linkedin' | 'facebook' | 'threads'))
      .map(account => account.id)
    
    setEditContent(currentPost.content.text)
    setEditDate(formatDate(currentPost.scheduledFor))
    setEditTime(formatTime(currentPost.scheduledFor))
    setEditPlatformAccounts(accountIds)
    setKeptMediaUrls(currentPost.content.mediaUrls || [])
    setNewMediaFiles([])
  }, [currentPost, open, socialAccounts])

  // Reset edit mode and selected platform when dialog closes
  useEffect(() => {
    if (!open) {
      setIsEditMode(false)
      setNewMediaFiles([])
      setSelectedPlatformForPreview(null)
      setPreviewTheme('light')
    }
  }, [open])

  // Set initial selected platform when post changes
  useEffect(() => {
    if (!currentPost || socialAccounts.length === 0 || !open) return
    
    // Get unique platforms (handle both platform names and account IDs)
    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
    const uniquePlatforms = new Set<string>()
    
    for (const platformOrId of currentPost.platforms) {
      if (supportedPlatforms.includes(platformOrId)) {
        uniquePlatforms.add(platformOrId)
      } else {
        // Treat as account ID and look up
        const account = socialAccounts.find(acc => acc.id === platformOrId)
        if (account && account.platform) {
          uniquePlatforms.add(account.platform)
        }
      }
    }
    
    const platformsArray = Array.from(uniquePlatforms)
    // Set first platform as selected if none selected yet
    if (platformsArray.length > 0) {
      setSelectedPlatformForPreview(platformsArray[0])
    }
  }, [currentPost, socialAccounts, open])

  // Fetch user names when post changes
  useEffect(() => {
    if (!currentPost) return

    const fetchUserNames = async () => {
      setLoadingUsers(true)
      try {
        const userIds = [currentPost.createdBy, currentPost.updatedBy].filter(Boolean)
        if (userIds.length === 0) {
          setUserNames({})
          return
        }
        
        const users = await UserService.getUsersByIds(userIds)
        
        const names: Record<string, string> = {}
        Object.entries(users).forEach(([userId, user]) => {
          names[userId] = user.displayName || 'Unknown User'
        })
        
        setUserNames(names)
      } catch (error) {
        console.error('Error fetching user names:', error)
      } finally {
        setLoadingUsers(false)
      }
    }

    fetchUserNames()
    // Use post ID and user IDs as dependencies instead of the entire post object
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPost?.id, currentPost?.createdBy, currentPost?.updatedBy])

  if (!currentPost) return null

  // Get platform logo path
  const getPlatformLogo = (platform: string): string | null => {
    switch (platform) {
      case 'linkedin':
        return '/linkedin-logo.svg'
      case 'x':
        return '/x-logo.svg'
      case 'facebook':
        return '/facebook-logo.svg'
      case 'threads':
        return '/threads-logo.webp'
      case 'youtube':
        return '/youtube-logo.svg'
      case 'instagram':
        return '/instagram-logo.png'
      case 'reddit':
        return '/reddit-logo.svg'
      case 'tiktok':
        return '/tiktok-logo.svg'
      case 'pinterest':
        return '/pinterest-logo.svg'
      default:
        return null
    }
  }

  // Get platform display name
  const getPlatformDisplayName = (platform: string): string => {
    switch (platform) {
      case 'x':
        return 'X (Twitter)'
      case 'linkedin':
        return 'LinkedIn'
      case 'facebook':
        return 'Facebook'
      case 'threads':
        return 'Threads'
      case 'youtube':
        return 'YouTube'
      case 'instagram':
        return 'Instagram'
      case 'reddit':
        return 'Reddit'
      case 'tiktok':
        return 'TikTok'
      case 'pinterest':
        return 'Pinterest'
      default:
        return platform
    }
  }

  const getStatusIcon = (status: string) => {
    const iconColor = getStatusIconColor(status as PostStatus)
    switch (status) {
      case 'scheduled':
        return <Clock className={`h-5 w-5 ${iconColor}`} />
      case 'published':
        return <CheckCircle2 className={`h-5 w-5 ${iconColor}`} />
      case 'failed':
        return <AlertCircle className={`h-5 w-5 ${iconColor}`} />
      case 'draft':
        return <Archive className={`h-5 w-5 ${iconColor}`} />
      default:
        return <FileText className={`h-5 w-5 ${POST_STATUS_COLORS.draft.icon}`} />
    }
  }


  const formatDate = (date: Date) => {
    const year = date.getFullYear()
    const month = String(date.getMonth() + 1).padStart(2, '0')
    const day = String(date.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  const formatTime = (date: Date) => {
    const hours = String(date.getHours()).padStart(2, '0')
    const minutes = String(date.getMinutes()).padStart(2, '0')
    return `${hours}:${minutes}`
  }

  const handleEditClick = () => {
    setIsEditMode(true)
  }

  const handleCancelEdit = () => {
    // Reset form to original values
    if (!currentPost) return
    
    // Map platform names from post to account IDs
    const accountIds = socialAccounts
      .filter(account => currentPost.platforms.includes(account.platform as 'x' | 'linkedin' | 'facebook' | 'threads'))
      .map(account => account.id)
    
    setEditContent(currentPost.content.text)
    setEditDate(formatDate(currentPost.scheduledFor))
    setEditTime(formatTime(currentPost.scheduledFor))
    setEditPlatformAccounts(accountIds)
    setKeptMediaUrls(currentPost.content.mediaUrls || [])
    setNewMediaFiles([])
    setIsEditMode(false)
  }

  const handleSaveEdit = async () => {
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedInToUpdate'))
      return
    }

    if (!editContent.trim()) {
      toast.error(tToasts('postContentEmpty'))
      return
    }

    if (editPlatformAccounts.length === 0) {
      toast.error(tToasts('selectAtLeastOneAccount'))
      return
    }

    setIsSaving(true)
    try {
      // Extract unique platform names from selected accounts
      const selectedAccounts = socialAccounts.filter(account => 
        editPlatformAccounts.includes(account.id)
      )
      const platforms = Array.from(new Set(selectedAccounts.map(account => account.platform))) as ('x' | 'linkedin' | 'facebook' | 'threads')[]
      
      // Parse scheduled date and time
      const scheduledDate = new Date(editDate)
      const [hours, minutes] = editTime.split(':')
      scheduledDate.setHours(parseInt(hours), parseInt(minutes))

      // Upload new media files if any
      let newMediaUrls: string[] = []
      if (newMediaFiles.length > 0) {
        // Check if total media (kept + new) exceeds limit
        if (keptMediaUrls.length + newMediaFiles.length > 4) {
          toast.error(`Maximum 4 media files allowed. You have ${keptMediaUrls.length} existing file(s).`)
          return
        }
        
        try {
          toast.info('Uploading new media files...')
          const uploadPromises = newMediaFiles.map(async (mediaFile) => {
            return await StorageService.uploadPostMedia(user.uid, mediaFile.file)
          })
          newMediaUrls = await Promise.all(uploadPromises)
        } catch (error) {
          console.error('Error uploading media files:', error)
          toast.error(tToasts('failedUploadMedia'))
          return
        }
      }
      
      // Combine kept existing media with newly uploaded media
      const mediaUrls = [...keptMediaUrls, ...newMediaUrls]

      // Build content object conditionally
      const content: ScheduledPost['content'] = {
        text: editContent.trim()
      }

      if (mediaUrls.length > 0) {
        content.mediaUrls = mediaUrls
      }

      // Call the API to update the post and reschedule the Cloud Task
      const response = await fetch('/api/posts/update', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          postId: currentPost.id,
          userId: user.uid,
          content,
          scheduledFor: scheduledDate.toISOString(),
          platforms: platforms
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to update post')
      }

      const result = await response.json()
      console.log('Post updated:', result)
      
      // Optimistically update the local post state for instant UI update
      if (currentPost) {
        const updatedPost: ScheduledPost = {
          ...currentPost,
          content,
          scheduledFor: scheduledDate,
          platforms: platforms,
          updatedAt: new Date(),
          updatedBy: user.uid
        }
        setCurrentPost(updatedPost)
      }
      
      toast.success('Post updated successfully!')
      setIsEditMode(false)
      setNewMediaFiles([])
      onUpdate?.()
    } catch (error) {
      console.error('Error updating post:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to update post. Please try again.')
    } finally {
      setIsSaving(false)
    }
  }

  const isPastDate = currentPost.scheduledFor <= new Date()

  const handleDeleteClick = () => {
    setShowDeleteConfirmation(true)
  }

  const handleDeleteConfirm = async () => {
    if (!onDelete) return
    setIsDeleting(true)
    try {
      await onDelete()
    } finally {
      setIsDeleting(false)
      setShowDeleteConfirmation(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl sm:max-w-5xl max-h-[90vh] overflow-y-auto bg-white border border-gray-200">
        <DialogHeader className="pb-4 border-b border-gray-200">
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between pr-8">
              <div className="flex items-center gap-3">
                {getStatusIcon(currentPost.status)}
                {/* Status Badges */}
                <Badge 
                  variant="outline" 
                  className={`text-sm px-3 py-1 ${getStatusColor(currentPost.status as PostStatus)}`}
                >
                  {currentPost.status.charAt(0).toUpperCase() + currentPost.status.slice(1)}
                </Badge>
                {isPastDate && currentPost.status === 'scheduled' && (
                  <Badge variant="outline" className="text-sm px-3 py-1 bg-amber-50 text-amber-700 border-amber-200">
                    Past Due
                  </Badge>
                )}
                <DialogTitle className="text-2xl font-bold text-palette-navy">
                  {isEditMode ? 'Edit Post' : 'Post Preview'}
                </DialogTitle>
              </div>
            <TooltipProvider delayDuration={300}>
              <div className="flex items-center gap-2">
                {isEditMode ? (
                  <>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={handleCancelEdit}
                          disabled={isSaving}
                          className="h-8 w-8 text-gray-600 hover:text-palette-navy hover:bg-gray-100 transition-colors disabled:opacity-50"
                        >
                          <XIcon className="h-4 w-4" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="bg-gray-900 text-white text-xs">
                        <p>Cancel</p>
                      </TooltipContent>
                    </Tooltip>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={handleSaveEdit}
                          disabled={isSaving}
                          className="h-8 w-8 text-green-600 hover:text-green-700 hover:bg-green-50 transition-colors disabled:opacity-50"
                        >
                          {isSaving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Save className="h-4 w-4" />
                          )}
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="bg-gray-900 text-white text-xs">
                        <p>Save changes</p>
                      </TooltipContent>
                    </Tooltip>
                  </>
                ) : (
                  <>
                    {onDelete && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={handleDeleteClick}
                            className="h-8 w-8 text-gray-600 hover:text-red-600 hover:bg-red-50 transition-colors"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="bg-gray-900 text-white text-xs">
                          <p>Delete post</p>
                        </TooltipContent>
                      </Tooltip>
                    )}
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={handleEditClick}
                          className="h-8 w-8 text-gray-600 hover:text-palette-navy hover:bg-gray-100 transition-colors"
                        >
                          <Edit className="h-4 w-4" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="bg-gray-900 text-white text-xs">
                        <p>Edit post</p>
                      </TooltipContent>
                    </Tooltip>
                    {!isEditMode && currentWorkspace?.id && currentPost?.id && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              router.push(`/workspace/${currentWorkspace.id}/posts/${currentPost.id}`)
                            }}
                            className="h-8 w-8 text-gray-600 hover:text-palette-navy hover:bg-gray-100 transition-colors"
                          >
                            <ExternalLink className="h-4 w-4" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="bg-gray-900 text-white text-xs">
                          <p>Open in dedicated page</p>
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </>
                )}
              </div>
            </TooltipProvider>
          </div>
          {/* Metadata and Audit Trail Chips */}
          {!isEditMode && (
            <div className="flex items-center gap-1.5 pt-2 overflow-x-auto">
              {campaign && (
                <Badge 
                  variant="outline" 
                  className="text-xs px-1.5 py-0.5 bg-amber-50 border-amber-200 text-amber-700 whitespace-nowrap"
                >
                  <Target className="h-3 w-3 mr-1" />
                  <span className="ml-1">{campaign.name}</span>
                </Badge>
              )}
              <Badge variant="outline" className="text-xs px-1.5 py-0.5 bg-blue-50 border-blue-200 text-blue-700 whitespace-nowrap">
                <Calendar className="h-3 w-3 mr-1" />
                <span className="font-medium">Date:</span>
                <span className="ml-1">{currentPost.scheduledFor.toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric'
                })}</span>
              </Badge>
              <Badge variant="outline" className="text-xs px-1.5 py-0.5 bg-green-50 border-green-200 text-green-700 whitespace-nowrap">
                <Clock className="h-3 w-3 mr-1" />
                <span className="font-medium">Time:</span>
                <span className="ml-1">{currentPost.scheduledFor.toLocaleTimeString('en-US', {
                  hour: '2-digit',
                  minute: '2-digit',
                  hour12: true
                })}</span>
              </Badge>
              <Badge variant="outline" className="text-xs px-1.5 py-0.5 bg-gray-50 border-gray-200 text-gray-700 whitespace-nowrap">
                <Calendar className="h-3 w-3 mr-1" />
                <span className="font-medium">Created:</span>
                <span className="ml-1">{currentPost.createdAt.toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric'
                })}</span>
              </Badge>
              <Badge variant="outline" className="text-xs px-1.5 py-0.5 bg-gray-50 border-gray-200 text-gray-700 whitespace-nowrap">
                <Clock className="h-3 w-3 mr-1" />
                <span className="font-medium">Updated:</span>
                <span className="ml-1">{currentPost.updatedAt.toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric'
                })}</span>
              </Badge>
              <Badge variant="outline" className="text-xs px-1.5 py-0.5 bg-blue-50 border-blue-200 text-blue-700 whitespace-nowrap">
                <User className="h-3 w-3 mr-1" />
                <span className="font-medium">Created:</span>
                <span className="ml-1">{loadingUsers ? '...' : (userNames[currentPost.createdBy] || 'Unknown').split(' ')[0]}</span>
              </Badge>
              <Badge variant="outline" className="text-xs px-1.5 py-0.5 bg-green-50 border-green-200 text-green-700 whitespace-nowrap">
                <UserCheck className="h-3 w-3 mr-1" />
                <span className="font-medium">Updated:</span>
                <span className="ml-1">{loadingUsers ? '...' : (userNames[currentPost.updatedBy] || 'Unknown').split(' ')[0]}</span>
              </Badge>
            </div>
          )}
        </div>
        </DialogHeader>

        <div className="space-y-6 mt-6">

          {/* Date & Time - Only show in edit mode */}
          {isEditMode && (
            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-start gap-3 p-3 bg-blue-50 rounded-lg border border-blue-200">
                <Calendar className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-blue-600 mb-1">Date</p>
                  <Input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="h-8 text-sm border-gray-300"
                  />
                </div>
              </div>
              <div className="flex items-start gap-3 p-3 bg-green-50 rounded-lg border border-green-200">
                <Clock className="h-5 w-5 text-green-600 flex-shrink-0 mt-0.5" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-green-600 mb-1">Time</p>
                  <Input
                    type="time"
                    value={editTime}
                    onChange={(e) => setEditTime(e.target.value)}
                    className="h-8 text-sm border-gray-300"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Platforms */}
          <div>
            <div className="flex items-center gap-2 mb-4">
              <Target className="h-5 w-5 text-palette-navy" />
              <p className="text-sm font-medium text-gray-700">
                {isEditMode ? 'Select Accounts' : 'Publishing Platforms'}
              </p>
            </div>
            {isEditMode ? (
              <PlatformSelector
                selectedPlatforms={editPlatformAccounts}
                onSelectedPlatformsChange={setEditPlatformAccounts}
                mode="compact"
              />
            ) : (
              <>
                <div className="flex flex-wrap gap-3">
                  {(() => {
                    // Get unique platforms (handle both platform names and account IDs)
                    const supportedPlatforms = ['x', 'linkedin', 'facebook', 'threads', 'youtube', 'instagram', 'reddit', 'tiktok', 'pinterest']
                    const uniquePlatforms = new Set<string>()
                    
                    for (const platformOrId of currentPost.platforms) {
                      if (supportedPlatforms.includes(platformOrId)) {
                        uniquePlatforms.add(platformOrId)
                      } else {
                        // Treat as account ID and look up
                        const account = socialAccounts.find(acc => acc.id === platformOrId)
                        if (account && account.platform) {
                          uniquePlatforms.add(account.platform)
                        }
                      }
                    }
                    
                    return Array.from(uniquePlatforms).map((platform) => {
                      const logoPath = getPlatformLogo(platform)
                      const displayName = getPlatformDisplayName(platform)
                      const platformStatus = currentPost.platformStatus?.[platform as keyof typeof currentPost.platformStatus]
                      const isSelected = selectedPlatformForPreview === platform
                      
                      // Handle both string and object status formats
                      const isStringSuccess = platformStatus === 'success'
                      const isObjectSuccess = typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus && platformStatus.status === 'success'
                      const isSuccess = isStringSuccess || isObjectSuccess
                      const isFailed = platformStatus === 'failed' || (typeof platformStatus === 'object' && platformStatus !== null && 'status' in platformStatus && platformStatus.status === 'failed')
                      
                      return (
                        <button
                          key={platform}
                          type="button"
                          onClick={() => setSelectedPlatformForPreview(platform)}
                          className={`flex items-center gap-2 px-3 py-2.5 rounded-lg transition-all group ${
                            isSelected 
                              ? 'bg-black/10' 
                              : 'bg-white hover:bg-gray-50'
                          }`}
                          title={displayName}
                        >
                          {logoPath ? (
                            <div className="w-6 h-6 flex items-center justify-center flex-shrink-0">
                              <Image
                                src={logoPath}
                                alt={displayName}
                                width={24}
                                height={24}
                                className="object-contain w-full h-full"
                              />
                            </div>
                          ) : (
                            <span className="text-xs font-semibold text-gray-600">{platform}</span>
                          )}
                          {platformStatus && (isSuccess || isFailed) && (
                            <div className="ml-1">
                              {isSuccess ? (
                                <CheckCircle2 className="h-4 w-4 text-green-600" />
                              ) : (
                                <XCircle className="h-4 w-4 text-red-600" />
                              )}
                            </div>
                          )}
                        </button>
                      )
                    })
                  })()}
                </div>
              </>
            )}
          </div>

          <Separator />

          {/* Post Content */}
          <div>
            {isEditMode && (
              <div className="flex items-center gap-2 mb-4">
                <FileText className="h-5 w-5 text-palette-navy" />
                <p className="text-sm font-medium text-gray-700">Post Content</p>
              </div>
            )}
            {isEditMode ? (
              <Textarea
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                rows={6}
                className="w-full p-4 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                placeholder="Write your post content..."
              />
            ) : (() => {
              // Get account for selected platform
              const getAccountForPlatform = (platform: string): SocialAccount | undefined => {
                // First try to find account by platform name
                let account = socialAccounts.find(acc => acc.platform === platform && acc.isActive)
                
                // If not found, try to find by account ID in post.platforms
                if (!account) {
                  const accountId = currentPost.platforms.find(id => {
                    const acc = socialAccounts.find(a => a.id === id)
                    return acc && acc.platform === platform && acc.isActive
                  })
                  if (accountId) {
                    account = socialAccounts.find(acc => acc.id === accountId && acc.isActive)
                  }
                }
                
                return account
              }

              if (!selectedPlatformForPreview) {
                return (
                  <div className="p-5 bg-gray-50 rounded-lg border border-gray-200">
                    <p className="text-gray-500 text-sm text-center">Select a platform to preview</p>
                  </div>
                )
              }

              const account = getAccountForPlatform(selectedPlatformForPreview)
              
              if (!account) {
                return (
                  <div className="p-5 bg-gray-50 rounded-lg border border-gray-200">
                    <p className="text-gray-500 text-sm">No active account found for {getPlatformDisplayName(selectedPlatformForPreview)}</p>
                  </div>
                )
              }

              // Create media types mapping for preview
              const mediaTypesMap = new Map<string, 'image' | 'video' | 'pdf' | 'other'>()
              if (currentPost.content?.mediaUrls) {
                currentPost.content.mediaUrls.forEach(url => {
                  // Determine media type from URL/file extension
                  // Extract path from Firebase Storage URL if needed
                  // Firebase Storage URLs have format: .../o/path%2Fto%2Ffile.mp4?alt=media&token=...
                  const pathMatch = url.match(/\/o\/(.+?)(\?|$)/)
                  const path = pathMatch ? decodeURIComponent(pathMatch[1]) : url
                  
                  let mediaType: 'image' | 'video' | 'pdf' | 'other' = 'other'
                  
                  // Check the decoded path first (more reliable for Firebase Storage URLs)
                  if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(path)) {
                    mediaType = 'image'
                  } else if (/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(path)) {
                    mediaType = 'video'
                  } else if (/\.pdf$/i.test(path)) {
                    mediaType = 'pdf'
                  } else {
                    // Fallback: check original URL in case path extraction fails
                    const urlLower = url.toLowerCase()
                    if (/\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(urlLower)) {
                      mediaType = 'image'
                    } else if (/\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(urlLower)) {
                      mediaType = 'video'
                    } else if (/\.pdf$/i.test(urlLower)) {
                      mediaType = 'pdf'
                    }
                  }
                  
                  mediaTypesMap.set(url, mediaType)
                })
              }

              // Render platform-specific preview content
              const renderPlatformPreviewContent = () => {
                switch (selectedPlatformForPreview) {
                  case 'x':
                    return <XPreview post={currentPost} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
                  case 'linkedin':
                    return <LinkedInPreview post={currentPost} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
                  case 'facebook':
                    return <FacebookPreview post={currentPost} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
                  case 'threads':
                    return <ThreadsPreview post={currentPost} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
                  case 'reddit':
                    return <RedditPreview post={currentPost} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
                  case 'instagram':
                    return <InstagramPreview post={currentPost} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
                  case 'youtube':
                    return <YouTubePreview post={currentPost} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
                  case 'pinterest':
                    return <PinterestPreview post={currentPost} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
                  case 'tiktok':
                    return <TikTokPreview post={currentPost} account={account} mediaTypes={mediaTypesMap} theme={previewTheme} />
                  default:
                    // All supported platforms should have dedicated previews
                    console.warn(`No preview component found for platform: ${selectedPlatformForPreview}`)
                    return <div className="p-4 text-center text-gray-500">Preview not available for this platform</div>
                }
              }

              // Get all accounts for the selected platform (for platform switching if multiple accounts)
              const platformAccounts = socialAccounts.filter(acc => 
                acc.platform === selectedPlatformForPreview && acc.isActive
              )

              // Determine if we should show the account selector
              // Show sidebar if: multiple accounts OR post is published for current platform (to show live URL)
              const platformStatus = selectedPlatformForPreview 
                ? currentPost.platformStatus?.[selectedPlatformForPreview as keyof typeof currentPost.platformStatus]
                : undefined
              const isPublished = platformStatus === 'success' || 
                (typeof platformStatus === 'object' && 
                 platformStatus !== null && 
                 'status' in platformStatus && 
                 (platformStatus as { status: string }).status === 'success')
              const showAccountSelector = platformAccounts.length > 1 || isPublished

              const handleToggleTheme = () => {
                setPreviewTheme(prev => prev === 'light' ? 'dark' : 'light')
              }

              // Instagram preview includes its own MobilePhoneFrame, so render it separately
              if (selectedPlatformForPreview === 'instagram') {
                return (
                  <InstagramPreview 
                    post={currentPost} 
                    account={account} 
                    mediaTypes={mediaTypesMap} 
                    theme={previewTheme}
                    selectedAccounts={showAccountSelector ? platformAccounts : []}
                    toggleTheme={handleToggleTheme}
                  />
                )
              }

              return (
                <MobilePhoneFrame
                  currentAccount={account}
                  selectedAccounts={showAccountSelector ? platformAccounts : []}
                  hideSidebar={!showAccountSelector}
                  hideThemeToggle={false}
                  theme={previewTheme}
                  toggleTheme={handleToggleTheme}
                  post={currentPost}
                >
                  {renderPlatformPreviewContent()}
                </MobilePhoneFrame>
              )
            })()}
          </div>

          {/* Media Attachments - Only show in edit mode since preview already displays media */}
          {isEditMode && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <ImageIcon className="h-5 w-5 text-palette-navy" />
                <p className="text-sm font-medium text-gray-700">
                  Media Attachments ({keptMediaUrls.length + newMediaFiles.length}/4)
                </p>
              </div>
              
              {/* Existing Media */}
              {keptMediaUrls.length > 0 && (
                <div className="grid grid-cols-2 gap-4 mb-4">
                  {keptMediaUrls.map((url, index) => (
                    <div 
                      key={url}
                      className="relative aspect-video bg-gray-100 rounded-lg overflow-hidden border-2 border-gray-200 hover:border-palette-gold/50 transition-colors group"
                    >
                      <Image
                        src={url}
                        alt={`Media ${index + 1}`}
                        fill
                        className="object-cover"
                      />
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        className="absolute top-2 right-2 h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity"
                        onClick={() => {
                          setKeptMediaUrls(prev => prev.filter(u => u !== url))
                          toast.info(tToasts('mediaRemoved'))
                        }}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {/* New Media Upload */}
              {(keptMediaUrls.length + newMediaFiles.length) < 4 && (
                <div className="mt-4">
                  <Label className="text-sm font-medium text-gray-700 mb-2 block">Add New Media</Label>
                  <MediaUpload
                    maxFiles={4 - keptMediaUrls.length}
                    maxFileSize={10}
                    acceptedTypes={['image/*', 'video/*']}
                    value={newMediaFiles}
                    onChange={setNewMediaFiles}
                  />
                </div>
              )}
            </div>
          )}

          {/* Platform Status Details */}
              {currentPost.platformStatus && Object.keys(currentPost.platformStatus).length > 0 && (
                <>
                  <Separator />
                  <div>
                    <div className="flex items-center gap-2 mb-4">
                      <Target className="h-5 w-5 text-palette-navy" />
                      <p className="text-sm font-medium text-gray-700">Platform Publishing Status</p>
                    </div>
                    <div className="space-y-2">
                      {Object.entries(currentPost.platformStatus).map(([platform, status]) => {
                        const logoPath = getPlatformLogo(platform)
                        const displayName = getPlatformDisplayName(platform)
                        // Handle both string and object status formats
                        const isStringSuccess = status === 'success'
                        const isObjectError = typeof status === 'object' && status !== null && 'status' in status && status.status === 'failed'
                        const isObjectSuccess = typeof status === 'object' && status !== null && 'status' in status && status.status === 'success'
                        const isSuccess = isStringSuccess || isObjectSuccess
                        const rawErrorDetails = isObjectError ? status as PlatformError : null
                        const errorDetails = rawErrorDetails ? translatePlatformError(rawErrorDetails, tErrors) : null
                        const successDetails = isObjectSuccess ? status as PlatformSuccess : null
                        
                        return (
                          <div 
                            key={platform}
                            className={`p-3 rounded-lg border transition-all ${
                              isSuccess 
                                ? 'bg-green-50 border-green-200 hover:border-green-300' 
                                : 'bg-red-50 border-red-200 hover:border-red-300'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-2">
                              <div className="flex items-center gap-3">
                                {logoPath ? (
                                  <div className="w-6 h-6 flex items-center justify-center flex-shrink-0">
                                    <Image
                                      src={logoPath}
                                      alt={displayName}
                                      width={24}
                                      height={24}
                                      className="object-contain w-full h-full"
                                    />
                                  </div>
                                ) : (
                                  <div className="w-6 h-6 rounded bg-gray-300 flex items-center justify-center">
                                    <span className="text-xs font-semibold text-gray-600">{platform}</span>
                                  </div>
                                )}
                                <span className="text-sm font-medium text-gray-700">{displayName}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <Badge 
                                  variant={isSuccess ? 'default' : 'destructive'}
                                  className="text-xs"
                                >
                                  {isSuccess ? (
                                    <>
                                      <CheckCircle2 className="h-3 w-3 mr-1" />
                                      Published
                                    </>
                                  ) : (
                                    <>
                                      <XCircle className="h-3 w-3 mr-1" />
                                      Failed
                                    </>
                                  )}
                                </Badge>
                                {successDetails?.publishedUrl && (
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 px-2 text-xs"
                                    onClick={() => window.open(successDetails.publishedUrl, '_blank')}
                                    title={`View on ${displayName}`}
                                  >
                                    <ExternalLink className="h-3 w-3 mr-1" />
                                    View Post
                                  </Button>
                                )}
                              </div>
                            </div>
                            {errorDetails && (
                              <div className="mt-3 pt-3 border-t border-red-200 space-y-2">
                                <div className="flex items-start gap-2">
                                  <AlertCircle className="h-4 w-4 text-red-600 flex-shrink-0 mt-0.5" />
                                  <div className="flex-1 min-w-0">
                                    <div className="flex items-center gap-2 mb-1">
                                      <span className="text-xs font-semibold text-red-700">Error:</span>
                                      {errorDetails.statusCode && (
                                        <Badge variant="outline" className="text-[10px] px-1.5 py-0.5 border-red-300 text-red-700 bg-red-100">
                                          Status {errorDetails.statusCode}
                                        </Badge>
                                      )}
                                    </div>
                                    <p className="text-xs text-red-600 break-words">{errorDetails.errorMessage}</p>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                </>
              )}
        </div>
      </DialogContent>

      {/* Delete Confirmation Dialog */}
      {onDelete && (
        <DeletePostConfirmationDialog
          open={showDeleteConfirmation}
          onOpenChange={setShowDeleteConfirmation}
          onConfirm={async () => {
            await handleDeleteConfirm()
            setShowDeleteConfirmation(false)
          }}
          isDeleting={isDeleting}
        />
      )}
    </Dialog>
  )
}
