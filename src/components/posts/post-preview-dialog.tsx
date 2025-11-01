'use client'

import React, { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { ScheduledPost, Campaign } from '@/types/database'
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
  X as XIcon
} from 'lucide-react'
import Image from 'next/image'
import { renderBoldText } from '@/lib/utils'
import { UserService } from '@/services/user-service'
import { StorageService } from '@/services/storage-service'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { toast } from 'sonner'
import { MediaUpload, MediaFile } from '@/components/ui/media-upload'
import { PlatformSelector, useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { useRouter } from 'next/navigation'
import { getStatusColor, getStatusIconColor, POST_STATUS_COLORS, type PostStatus } from '@/lib/status-constants'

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
  const [userNames, setUserNames] = useState<Record<string, string>>({})
  const [loadingUsers, setLoadingUsers] = useState(false)
  
  // Local state for the post to enable instant updates
  const [currentPost, setCurrentPost] = useState<ScheduledPost | null>(post)
  
  // Edit mode state
  const [isEditMode, setIsEditMode] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  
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

  // Reset edit mode when dialog closes
  useEffect(() => {
    if (!open) {
      setIsEditMode(false)
      setNewMediaFiles([])
    }
  }, [open])

  // Fetch user names when post changes
  useEffect(() => {
    if (!currentPost) return

    const fetchUserNames = async () => {
      setLoadingUsers(true)
      try {
        const userIds = [currentPost.createdBy, currentPost.updatedBy].filter(Boolean)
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
  }, [currentPost])

  if (!currentPost) return null

  const platformIcons: Record<string, string> = {
    x: 'X',
    linkedin: 'in',
    facebook: 'f',
    threads: '@',
    youtube: 'YT',
    instagram: 'IG',
    reddit: 'r',
    tiktok: 'TT',
    pinterest: 'P'
  }

  const platformNames: Record<string, string> = {
    x: 'X (Twitter)',
    linkedin: 'LinkedIn',
    facebook: 'Facebook',
    threads: 'Threads',
    youtube: 'YouTube',
    instagram: 'Instagram',
    reddit: 'Reddit',
    tiktok: 'TikTok',
    pinterest: 'Pinterest'
  }

  const platformColors: Record<string, string> = {
    x: 'bg-gray-900',
    linkedin: 'bg-[#0A66C2]',
    facebook: 'bg-[#1877F2]',
    threads: 'bg-gray-900',
    youtube: 'bg-[#FF0000]',
    instagram: 'bg-gradient-to-r from-[#E4405F] via-[#F56040] to-[#FCAF45]',
    reddit: 'bg-[#FF4500]',
    tiktok: 'bg-black',
    pinterest: 'bg-[#BD081C]'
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
      toast.error('You must be logged in to update a post')
      return
    }

    if (!editContent.trim()) {
      toast.error('Post content cannot be empty')
      return
    }

    if (editPlatformAccounts.length === 0) {
      toast.error('Please select at least one account')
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
          toast.error('Failed to upload media files. Please try again.')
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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl sm:max-w-5xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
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
            <div className="flex items-center gap-3">
              {isEditMode ? (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleCancelEdit}
                    disabled={isSaving}
                    className="border-2 border-gray-300 hover:border-gray-400 hover:bg-gray-50 text-palette-navy font-medium"
                  >
                    <XIcon className="h-4 w-4 mr-2" />
                    Cancel
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleSaveEdit}
                    disabled={isSaving}
                    className="border-2 border-green-300 hover:border-green-400 hover:bg-green-50 text-green-700 font-medium"
                  >
                    {isSaving ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save className="h-4 w-4 mr-2" />
                        Save
                      </>
                    )}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleEditClick}
                    className="border-2 border-gray-300 hover:border-palette-navy hover:bg-gray-50 text-palette-navy font-medium"
                  >
                    <Edit className="h-4 w-4 mr-2" />
                    Edit
                  </Button>
                  {onDelete && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={onDelete}
                      className="border-2 border-red-200 hover:border-red-300 hover:bg-red-50 text-red-600 font-medium"
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      Delete
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-6 mt-4">

          {/* Campaign, Date & Time - Single Row */}
          <div className={`grid gap-4 ${campaign ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {/* Campaign Info */}
            {campaign && (
              <button
                onClick={() => {
                  if (currentWorkspace?.id && campaign.id) {
                    router.push(`/workspace/${currentWorkspace.id}/campaigns/${campaign.id}`)
                  }
                }}
                className="flex items-center gap-3 p-4 bg-gradient-to-r from-palette-cream/30 to-transparent rounded-lg border border-gray-200 hover:border-palette-gold transition-colors cursor-pointer text-left"
              >
                <Target className="h-5 w-5 text-palette-navy flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-medium text-gray-500">Campaign</p>
                  <p className="text-sm font-semibold text-palette-navy truncate">{campaign.name}</p>
                </div>
              </button>
            )}

            {/* Date */}
            <div className="flex items-start gap-3 p-4 bg-blue-50 rounded-lg border border-blue-200">
              <Calendar className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-blue-600 mb-1">Scheduled Date</p>
                {isEditMode ? (
                  <Input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="h-8 text-sm"
                  />
                ) : (
                  <p className="text-sm font-semibold text-palette-navy">
                    {currentPost.scheduledFor.toLocaleDateString('en-US', { 
                      month: 'numeric',
                      day: 'numeric', 
                      year: 'numeric'
                    })}
                  </p>
                )}
              </div>
            </div>

            {/* Time */}
            <div className="flex items-start gap-3 p-4 bg-green-50 rounded-lg border border-green-200">
              <Clock className="h-5 w-5 text-green-600 flex-shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-green-600 mb-1">Scheduled Time</p>
                {isEditMode ? (
                  <Input
                    type="time"
                    value={editTime}
                    onChange={(e) => setEditTime(e.target.value)}
                    className="h-8 text-sm"
                  />
                ) : (
                  <p className="text-sm font-semibold text-palette-navy">
                    {currentPost.scheduledFor.toLocaleTimeString('en-US', { 
                      hour: '2-digit', 
                      minute: '2-digit',
                      hour12: true
                    })}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Platforms */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-3">
              {isEditMode ? 'Select Accounts' : 'Publishing Platforms'}
            </p>
            {isEditMode ? (
              <PlatformSelector
                selectedPlatforms={editPlatformAccounts}
                onSelectedPlatformsChange={setEditPlatformAccounts}
                mode="compact"
              />
            ) : (
              <div className="flex flex-wrap gap-3">
                {currentPost.platforms.map((platform) => {
                  return (
                    <div 
                      key={platform}
                      className="flex items-center gap-2 px-4 py-2 bg-white rounded-lg border-2 border-gray-200 hover:border-palette-gold/50 transition-colors"
                    >
                      <div 
                        className={`w-8 h-8 ${platformColors[platform]} rounded flex items-center justify-center text-white font-bold`}
                        title={platformNames[platform]}
                      >
                        {platformIcons[platform]}
                      </div>
                      {/* Show platform-specific status if available */}
                      {currentPost.platformStatus && currentPost.platformStatus[platform as keyof typeof currentPost.platformStatus] && (
                        <div className="ml-2">
                          {currentPost.platformStatus[platform as keyof typeof currentPost.platformStatus] === 'success' ? (
                            <CheckCircle2 className="h-4 w-4 text-green-600" />
                          ) : (
                            <XCircle className="h-4 w-4 text-red-600" />
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <Separator />

          {/* Post Content */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <FileText className="h-5 w-5 text-palette-navy" />
              <p className="text-sm font-medium text-gray-700">Post Content</p>
            </div>
            {isEditMode ? (
              <Textarea
                value={editContent}
                onChange={(e) => setEditContent(e.target.value)}
                rows={6}
                className="w-full p-4 border border-gray-300 rounded-lg"
                placeholder="Write your post content..."
              />
            ) : (
              <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
                <p className="text-palette-navy whitespace-pre-wrap leading-relaxed">
                  {renderBoldText(currentPost.content.text)}
                </p>
              </div>
            )}
          </div>

          {/* Media Attachments */}
          {(isEditMode || (currentPost.content.mediaUrls && currentPost.content.mediaUrls.length > 0)) && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <ImageIcon className="h-5 w-5 text-palette-navy" />
                <p className="text-sm font-medium text-gray-700">
                  Media Attachments {isEditMode ? `(${keptMediaUrls.length + newMediaFiles.length}/4)` : `(${currentPost.content.mediaUrls?.length || 0})`}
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
                      {isEditMode ? (
                        <Button
                          type="button"
                          size="sm"
                          variant="destructive"
                          className="absolute top-2 right-2 h-8 w-8 p-0 opacity-0 group-hover:opacity-100 transition-opacity"
                          onClick={() => {
                            setKeptMediaUrls(prev => prev.filter(u => u !== url))
                            toast.info('Media removed')
                          }}
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      ) : (
                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                          <Button
                            variant="secondary"
                            size="sm"
                            className="opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={() => window.open(url, '_blank')}
                          >
                            View Full Size
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* New Media Upload (Edit Mode Only) */}
              {isEditMode && (keptMediaUrls.length + newMediaFiles.length) < 4 && (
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

          {/* Metadata */}
          {!isEditMode && (
            <>
              <Separator />
              <div className="grid grid-cols-2 gap-4 text-xs text-gray-500">
                <div>
                  <p className="font-medium mb-1">Created At</p>
                  <p>{currentPost.createdAt.toLocaleString('en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                  })}</p>
                </div>
                <div>
                  <p className="font-medium mb-1">Last Updated</p>
                  <p>{currentPost.updatedAt.toLocaleString('en-US', {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit'
                  })}</p>
                </div>
              </div>

              {/* Audit Trail */}
              <Separator />
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <UserCheck className="h-5 w-5 text-palette-navy" />
                  <p className="text-sm font-medium text-gray-700">Audit Trail</p>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex items-start gap-3 p-3 bg-blue-50 rounded-lg border border-blue-200">
                    <User className="h-4 w-4 text-blue-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-medium text-blue-600 mb-1">Created By</p>
                      <p className="text-sm font-semibold text-palette-navy">
                        {loadingUsers ? 'Loading...' : (userNames[currentPost.createdBy] || 'Unknown User')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3 p-3 bg-green-50 rounded-lg border border-green-200">
                    <UserCheck className="h-4 w-4 text-green-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-medium text-green-600 mb-1">Last Updated By</p>
                      <p className="text-sm font-semibold text-palette-navy">
                        {loadingUsers ? 'Loading...' : (userNames[currentPost.updatedBy] || 'Unknown User')}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Platform Status Details */}
              {currentPost.platformStatus && Object.keys(currentPost.platformStatus).length > 0 && (
                <>
                  <Separator />
                  <div>
                    <p className="text-sm font-medium text-gray-700 mb-3">Platform Publishing Status</p>
                    <div className="space-y-2">
                      {Object.entries(currentPost.platformStatus).map(([platform, status]) => (
                        <div 
                          key={platform}
                          className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-200"
                        >
                          <div className="flex items-center gap-3">
                            <div 
                              className={`w-6 h-6 ${platformColors[platform]} rounded flex items-center justify-center text-white text-xs font-bold`}
                              title={platformNames[platform]}
                            >
                              {platformIcons[platform]}
                            </div>
                          </div>
                          <Badge 
                            variant={status === 'success' ? 'default' : 'destructive'}
                            className="text-xs"
                          >
                            {status === 'success' ? (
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
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
