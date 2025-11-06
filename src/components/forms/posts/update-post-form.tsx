"use client"

import React, { useState, useEffect } from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { toast } from 'sonner'
import { ScheduledPost } from '@/types/database'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { FORM_STYLES } from '@/components/forms/shared/form-styles'
import { CorporateButton } from '@/components/ui/corporate-button'
import Image from 'next/image'
import { Trash2 } from 'lucide-react'
import { db } from '@/lib/firebase'
import { collection, query, where, getDocs } from 'firebase/firestore'
import { StorageService } from '@/services/storage-service'
import { MediaFile } from '@/components/ui/media-upload'
import { DeletePostConfirmationDialog } from '@/components/posts/delete-post-confirmation-dialog'

interface UpdatePostDialogProps {
  trigger: React.ReactNode
  post: ScheduledPost
  onSuccess?: () => void
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function UpdatePostDialog({ trigger, post, onSuccess, open, onOpenChange }: UpdatePostDialogProps) {
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const [isOpen, setIsOpen] = React.useState(false)
  
  // Use controlled state if open/onOpenChange are provided
  const isControlled = open !== undefined && onOpenChange !== undefined
  const dialogOpen = isControlled ? open : isOpen
  const setDialogOpen = isControlled ? onOpenChange : setIsOpen
  const [isDeleting, setIsDeleting] = React.useState(false)
  const [showDeleteConfirmation, setShowDeleteConfirmation] = React.useState(false)
  const [availablePlatforms, setAvailablePlatforms] = useState<string[]>([])
  const [keptMediaUrls, setKeptMediaUrls] = useState<string[]>(post.content.mediaUrls || [])

  // Reset kept media URLs when dialog opens/closes
  useEffect(() => {
    if (dialogOpen) {
      setKeptMediaUrls(post.content.mediaUrls || [])
    }
  }, [dialogOpen, post.content.mediaUrls])

  // Check available platforms by verifying actual social accounts
  useEffect(() => {
    const checkAvailablePlatforms = async () => {
      if (!currentWorkspace?.settings?.selectedSocialAccounts || !user?.uid) {
        setAvailablePlatforms([])
        return
      }

      const platforms: string[] = []
      const selectedAccounts = currentWorkspace.settings.selectedSocialAccounts

      try {
        // Fetch all active social accounts for this workspace
        const accountsRef = collection(db, 'social_accounts')
        const q = query(
          accountsRef,
          where('workspaceId', '==', currentWorkspace.id),
          where('ownerId', '==', user.uid),
          where('isActive', '==', true)
        )
        const snapshot = await getDocs(q)
        
        // Create a map of platform -> account IDs
        const activeAccountsByPlatform: Record<string, string[]> = {
          x: [],
          threads: [],
          linkedin: [],
          facebook: [],
          youtube: []
        }
        
        snapshot.docs.forEach(doc => {
          const data = doc.data()
          const platform = data.platform as string
          if (platform in activeAccountsByPlatform) {
            activeAccountsByPlatform[platform].push(doc.id)
          }
        })

        // X - verify account exists and is selected
        if (selectedAccounts.x && selectedAccounts.x.length > 0) {
          const hasActiveAccount = selectedAccounts.x.some(id => 
            activeAccountsByPlatform.x.includes(id)
          )
          if (hasActiveAccount) {
            platforms.push('x')
          }
        }

        // Threads - verify account exists and is selected
        if (selectedAccounts.threads && selectedAccounts.threads.length > 0) {
          const hasActiveAccount = selectedAccounts.threads.some(id => 
            activeAccountsByPlatform.threads.includes(id)
          )
          if (hasActiveAccount) {
            platforms.push('threads')
          }
        }

        // YouTube - verify account exists and is selected
        if (selectedAccounts.youtube && selectedAccounts.youtube.length > 0) {
          const hasActiveAccount = selectedAccounts.youtube.some(id => 
            activeAccountsByPlatform.youtube.includes(id)
          )
          if (hasActiveAccount) {
            platforms.push('youtube')
          }
        }

        // LinkedIn - verify account exists and is selected
        if (selectedAccounts.linkedin && selectedAccounts.linkedin.length > 0) {
          const hasActiveAccount = selectedAccounts.linkedin.some(id => 
            activeAccountsByPlatform.linkedin.includes(id)
          )
          if (hasActiveAccount) {
            platforms.push('linkedin')
          }
        }

        // Facebook - verify at least one PAGE is selected
        if (selectedAccounts.facebook && selectedAccounts.facebook.length > 0) {
          const hasPageSelected = snapshot.docs.some(doc => {
            const data = doc.data()
            const isPlatformMatch = data.platform === 'facebook'
            const isPage = (data.accountType as string) === 'page'
            const isSelected = selectedAccounts.facebook?.includes(doc.id) || false
            return isPlatformMatch && isPage && isSelected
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

  // Format date and time from post.scheduledFor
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

  const fields: FormField[] = [
    {
      name: 'content',
      label: 'Post Content',
      type: 'textarea',
      placeholder: 'Write your post content...',
      required: true,
      rows: 4,
      maxLength: FORM_CONSTANTS.MAX_LENGTHS.POST_CONTENT,
      defaultValue: post.content.text
    },
    {
      name: 'scheduledDate',
      label: 'Scheduled Date',
      type: 'date',
      placeholder: 'Select date',
      required: true,
      defaultValue: formatDate(post.scheduledFor)
    },
    {
      name: 'scheduledTime',
      label: 'Scheduled Time',
      type: 'time',
      placeholder: 'Select time',
      required: true,
      defaultValue: formatTime(post.scheduledFor)
    },
    {
      name: 'platforms',
      label: 'Platforms',
      type: 'platform-selector',
      required: true,
      defaultChips: post.platforms,
      availablePlatforms: availablePlatforms
    },
    // Show existing media URLs if any
    ...(post.content.mediaUrls && post.content.mediaUrls.length > 0 ? [{
      name: 'existingMedia',
      label: 'Current Media',
      type: 'custom' as const,
      customRender: () => (
        <div className="space-y-2">
          <div className="text-sm text-palette-navy/70 mb-2">
            {keptMediaUrls.length} file(s) attached
          </div>
          {keptMediaUrls.length > 0 ? (
            <div className="grid grid-cols-2 gap-2">
              {keptMediaUrls.map((url, index) => (
                <div key={url} className="relative aspect-square rounded overflow-hidden border border-palette-navy/20 group">
                  <Image
                    src={url}
                    alt={`Media ${index + 1}`}
                    fill
                    className="object-cover"
                    sizes="(max-width: 768px) 50vw, 200px"
                  />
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
                </div>
              ))}
            </div>
          ) : (
            <div className="text-sm text-palette-navy/60 italic">
              All existing media removed. Upload new files below.
            </div>
          )}
        </div>
      )
    }] : []),
    {
      name: 'media',
      label: 'Add Media Files',
      type: 'media-upload',
      helpText: `Upload images and videos (${4 - keptMediaUrls.length} slots available)`,
      maxFiles: 4 - keptMediaUrls.length,
      maxFileSize: 10,
      acceptedTypes: ['image/*', 'video/*']
    }
  ]

  const handleSubmit = async (data: Record<string, string>, fileData?: Record<string, File | null>, mediaData?: Record<string, MediaFile[]>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to update a post')
      return
    }

    try {
      // Parse scheduled date and time
      const scheduledDate = new Date(data.scheduledDate)
      const [hours, minutes] = data.scheduledTime.split(':')
      scheduledDate.setHours(parseInt(hours), parseInt(minutes))

      // Parse platforms
      const platforms = data.platforms
        .split(', ')
        .map(p => p.toLowerCase())
        .filter(p => ['x', 'linkedin', 'facebook', 'threads'].includes(p)) as ('x' | 'linkedin' | 'facebook' | 'threads')[]

      // Upload new media files if any
      let newMediaUrls: string[] = []
      if (mediaData?.media && mediaData.media.length > 0) {
        // Check if total media (kept + new) exceeds limit
        if (keptMediaUrls.length + mediaData.media.length > 4) {
          toast.error(`Maximum 4 media files allowed. You have ${keptMediaUrls.length} existing file(s).`)
          return
        }
        
        try {
          toast.info('Uploading new media files...')
          const uploadPromises = mediaData.media.map(async (mediaFile) => {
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
        text: data.content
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
          postId: post.id,
          userId: user.uid,
          content,
          scheduledFor: scheduledDate.toISOString(),
          platforms
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to update post')
      }

      const result = await response.json()
      console.log('Post updated:', result)
      
      toast.success('Post updated successfully!')
      onSuccess?.()
    } catch (error) {
      console.error('Error updating post:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to update post. Please try again.')
    }
  }

  const handleDeleteClick = () => {
    setShowDeleteConfirmation(true)
  }

  const handleDeleteConfirm = async () => {
    if (!user?.uid) {
      toast.error('You must be logged in to delete a post')
      return
    }

    setIsDeleting(true)
    try {
      const response = await fetch(`/api/posts/delete?postId=${post.id}`, {
        method: 'DELETE',
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to delete post')
      }

      toast.success('Post deleted successfully!')
      setDialogOpen(false)
      onSuccess?.()
    } catch (error) {
      console.error('Error deleting post:', error)
      toast.error(error instanceof Error ? error.message : 'Failed to delete post. Please try again.')
    } finally {
      setIsDeleting(false)
      setShowDeleteConfirmation(false)
    }
  }

  return (
    <>
      <ActionDialog
        trigger={trigger}
        title="Update Post"
        description="Update your scheduled social media post."
        fields={fields}
        onSubmit={handleSubmit}
        submitLabel="Update Post"
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        footer={({ handleSubmit: submitForm, canSubmit, isLoading, setDialogOpen }) => (
          <div className="flex justify-between gap-3">
            <Button 
              type="button"
              onClick={handleDeleteClick} 
              className="px-6 bg-red-400 text-black hover:bg-red-500 gap-2"
              disabled={isLoading || isDeleting}
            >
              <Trash2 className="w-4 h-4" />
              Delete Post
            </Button>
            <div className="flex gap-3">
              <Button 
                type="button"
                variant="outline" 
                onClick={() => setDialogOpen(false)} 
                className={`px-6 ${FORM_STYLES.secondaryButton}`}
                disabled={isLoading || isDeleting}
              >
                Cancel
              </Button>
              <CorporateButton 
                type="button"
                onClick={submitForm} 
                disabled={!canSubmit || isLoading || isDeleting}
                loading={isLoading}
              >
                {isLoading ? 'Updating...' : 'Update Post'}
              </CorporateButton>
            </div>
          </div>
        )}
      />

      {/* Delete Confirmation Dialog */}
      <DeletePostConfirmationDialog
        open={showDeleteConfirmation}
        onOpenChange={setShowDeleteConfirmation}
        onConfirm={async () => {
          await handleDeleteConfirm()
          setShowDeleteConfirmation(false)
        }}
        isDeleting={isDeleting}
      />
    </>
  )
}

