"use client"

import React, { useState, useEffect, useCallback } from 'react'
import Image from 'next/image'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { MediaFile } from '@/components/ui/media-upload'
import { Upload, Image as ImageIcon, Video, File as FileIcon, Loader2, X, Play } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  validateMediaForPlatform,
  validateImageDimensions,
  type MediaType,
} from '@/lib/platforms/client'

// Video thumbnail component for workspace media
function VideoThumbnail({ url }: { url: string }) {
  const [videoUrl, setVideoUrl] = useState<string>(url)
  const [isLoading, setIsLoading] = useState(false)
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    // Fetch signed URL for Firebase Storage videos to avoid CORS issues
    if (url.startsWith('https://firebasestorage.googleapis.com')) {
      setIsLoading(true)
      fetch(`/api/app/media/signed-url?url=${encodeURIComponent(url)}`)
        .then(res => res.json())
        .then(data => {
          if (data.signedUrl) {
            setVideoUrl(data.signedUrl)
          }
        })
        .catch(err => {
          console.warn('Failed to get signed URL for video:', err)
          setVideoUrl(url) // Fallback to original URL
        })
        .finally(() => {
          setIsLoading(false)
        })
    } else {
      setVideoUrl(url)
    }
  }, [url])

  if (hasError || isLoading) {
    return (
      <div className="w-full h-full flex items-center justify-center">
        {isLoading ? (
          <Loader2 className="w-6 h-6 text-gray-400 animate-spin" />
        ) : (
          <Video className="w-8 h-8 text-gray-400" />
        )}
      </div>
    )
  }

  return (
    <div className="relative w-full h-full">
      <video
        src={videoUrl}
        className="w-full h-full object-cover"
        preload="metadata"
        muted
        playsInline
        onError={() => {
          setHasError(true)
        }}
      />
      {/* Play icon overlay */}
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="bg-black/30 rounded-full p-2">
          <Play className="h-6 w-6 text-white fill-white" />
        </div>
      </div>
    </div>
  )
}

interface WorkspaceMediaItem {
  id: string
  url: string
  name: string
  type: 'image' | 'video' | 'other'
  size?: number
  uploadedAt: string
  uploadedBy: string
  tags?: string[]
}

interface MediaSelectionDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelectMedia: (files: MediaFile[]) => void
  workspaceId: string
  selectedPlatforms: string[]
  socialAccounts: Array<{ id: string; platform: string }>
  existingMediaFiles: MediaFile[]
  acceptTypes?: string
}

export function MediaSelectionDialog({
  open,
  onOpenChange,
  onSelectMedia,
  workspaceId,
  selectedPlatforms,
  socialAccounts,
  existingMediaFiles,
  acceptTypes,
}: MediaSelectionDialogProps) {
  const [workspaceMedia, setWorkspaceMedia] = useState<WorkspaceMediaItem[]>([])
  const [loadingMedia, setLoadingMedia] = useState(false)
  const [selectedWorkspaceItems, setSelectedWorkspaceItems] = useState<Set<string>>(new Set())
  const [uploadFiles, setUploadFiles] = useState<File[]>([])

  const loadWorkspaceMedia = useCallback(async () => {
    try {
      setLoadingMedia(true)
      const response = await fetch(`/api/app/workspace/${workspaceId}/media`)
      if (response.ok) {
        const { media } = await response.json()
        setWorkspaceMedia(media || [])
      }
    } catch (error) {
      console.error('Error loading workspace media:', error)
      toast.error('Failed to load workspace media')
    } finally {
      setLoadingMedia(false)
    }
  }, [workspaceId])

  // Load workspace media when dialog opens
  useEffect(() => {
    if (open && workspaceId) {
      loadWorkspaceMedia()
    }
  }, [open, workspaceId, loadWorkspaceMedia])

  const handleWorkspaceItemToggle = (itemId: string) => {
    setSelectedWorkspaceItems(prev => {
      const newSet = new Set(prev)
      if (newSet.has(itemId)) {
        newSet.delete(itemId)
      } else {
        newSet.add(itemId)
      }
      return newSet
    })
  }

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files) return
    setUploadFiles(Array.from(files))
  }

  const handleConfirm = async () => {
    const selectedFiles: MediaFile[] = []

    // Process selected workspace media first
    for (const itemId of Array.from(selectedWorkspaceItems)) {
      const item = workspaceMedia.find(m => m.id === itemId)
      if (!item) continue

      // Create a MediaFile from workspace media
      const mediaFile: MediaFile = {
        file: new File([], item.name), // Placeholder file
        preview: item.url,
        type: item.type === 'video' ? 'video' : item.type === 'image' ? 'image' : 'other',
        firebaseUrl: item.url,
      }
      selectedFiles.push(mediaFile)
    }

    // Process uploaded files
    if (uploadFiles.length > 0) {
      const selectedPlatformNames = new Set<string>()
      selectedPlatforms.forEach(accountId => {
        const account = socialAccounts.find(acc => acc.id === accountId)
        if (account?.platform) {
          selectedPlatformNames.add(account.platform.toLowerCase())
        }
      })

      // Build existing media array from both existingMediaFiles prop AND files already processed in this batch
      const buildExistingMedia = (): Array<{ type: MediaType }> => {
        const existing: Array<{ type: MediaType }> = []
        
        // Add existing media files from prop
        existingMediaFiles.forEach(f => {
          existing.push({
            type: (f.type === 'pdf' ? 'document' : f.type) as MediaType
          })
        })
        
        // Add files already processed in this batch (workspace media + previously validated uploads)
        selectedFiles.forEach(f => {
          if (f.type === 'pdf') {
            existing.push({ type: 'document' })
          } else if (f.type === 'image' || f.type === 'video') {
            existing.push({ type: f.type })
          }
        })
        
        return existing
      }

      for (const file of uploadFiles) {
        // Reject SVG and WebP files
        if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
          toast.error(`${file.name}: SVG files are not allowed`)
          continue
        }
        if (file.type === 'image/webp' || file.name.toLowerCase().endsWith('.webp')) {
          toast.error(`${file.name}: WebP files are not allowed`)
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

        // Validate against selected platforms
        // If no platforms are selected, skip validation and allow all files
        let isValidForAtLeastOnePlatform = true
        if (selectedPlatformNames.size > 0) {
          isValidForAtLeastOnePlatform = false
          
          // Build existing media including files already processed in this batch
          const existingMedia = buildExistingMedia()
          
          for (const platform of Array.from(selectedPlatformNames)) {
            const validation = validateMediaForPlatform(platform, file, existingMedia)
            if (validation.valid) {
              if (type === 'image') {
                const dimensionValidation = await validateImageDimensions(platform, file)
                if (dimensionValidation.valid) {
                  isValidForAtLeastOnePlatform = true
                  break
                } else if (dimensionValidation.error) {
                  // Show dimension error but continue checking other platforms
                  console.warn(`${file.name} dimension validation failed for ${platform}: ${dimensionValidation.error}`)
                }
              } else {
                isValidForAtLeastOnePlatform = true
                break
              }
            }
          }
        }

        if (isValidForAtLeastOnePlatform) {
          selectedFiles.push({
            file,
            preview: URL.createObjectURL(file),
            type,
          })
        } else {
          toast.error(`${file.name}: File is not valid for selected platforms`)
        }
      }
    }

    if (selectedFiles.length > 0) {
      onSelectMedia(selectedFiles)
      onOpenChange(false)
      // Reset state
      setSelectedWorkspaceItems(new Set())
      setUploadFiles([])
    } else {
      // Provide more helpful error message
      if (uploadFiles.length > 0 && selectedPlatforms.length > 0) {
        toast.error('None of the selected files are valid for the selected platforms. Please check file types, sizes, and dimensions.')
      } else {
        toast.error('Please select at least one media file')
      }
    }
  }

  const hasSelection = selectedWorkspaceItems.size > 0 || uploadFiles.length > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-hidden flex flex-col">
        <DialogHeader>
          <DialogTitle>Add Media</DialogTitle>
          <DialogDescription>
            Upload new files or select from your workspace media
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="upload" className="flex-1 flex flex-col overflow-hidden">
          <TabsList className="grid w-full grid-cols-2 gap-8">
            <TabsTrigger value="upload" className="text-black bg-yellow-400 data-[state=active]:bg-yellow-500 data-[state=active]:text-black hover:bg-yellow-500">Upload from Computer</TabsTrigger>
            <TabsTrigger value="workspace" className="text-black bg-yellow-400 data-[state=active]:bg-yellow-500 data-[state=active]:text-black hover:bg-yellow-500">Select from Workspace</TabsTrigger>
          </TabsList>

          <TabsContent value="upload" className="flex-1 overflow-auto mt-4">
            <div className="space-y-4">
              <div className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center">
                <input
                  type="file"
                  id="file-upload"
                  multiple
                  accept={acceptTypes}
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <label htmlFor="file-upload" className="cursor-pointer">
                  <Upload className="w-12 h-12 mx-auto mb-4 text-gray-400" />
                  <p className="text-sm font-medium text-gray-700 mb-1">
                    Click to upload or drag and drop
                  </p>
                  <p className="text-xs text-gray-500">
                    Images, videos, and PDFs
                  </p>
                </label>
              </div>

              {uploadFiles.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-sm font-semibold text-gray-700">Selected Files:</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                    {uploadFiles.map((file, index) => {
                      const previewUrl = URL.createObjectURL(file)
                      const isVideo = file.type.startsWith('video/')
                      const isImage = file.type.startsWith('image/')
                      
                      return (
                        <div key={index} className="relative group">
                          <div className="aspect-square rounded-lg overflow-hidden bg-gray-100 border border-gray-300">
                            {isImage ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={previewUrl}
                                alt={file.name}
                                className="w-full h-full object-cover"
                              />
                            ) : isVideo ? (
                              <div className="relative w-full h-full">
                                <video
                                  src={previewUrl}
                                  className="w-full h-full object-cover"
                                  preload="metadata"
                                  muted
                                  playsInline
                                  onError={(e) => {
                                    const target = e.target as HTMLVideoElement
                                    target.style.display = 'none'
                                    const fallback = target.parentElement?.querySelector('.video-fallback')
                                    if (fallback) {
                                      (fallback as HTMLElement).style.display = 'flex'
                                    }
                                  }}
                                />
                                <div className="video-fallback absolute inset-0 flex items-center justify-center bg-gray-100" style={{ display: 'none' }}>
                                  <Video className="w-8 h-8 text-gray-400" />
                                </div>
                                {/* Play icon overlay */}
                                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                  <div className="bg-black/30 rounded-full p-2">
                                    <Play className="h-6 w-6 text-white fill-white" />
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <FileIcon className="w-8 h-8 text-gray-400" />
                              </div>
                            )}
                          </div>
                          <button
                            onClick={() => {
                              URL.revokeObjectURL(previewUrl)
                              setUploadFiles(prev => prev.filter((_, i) => i !== index))
                            }}
                            className="absolute top-1 right-1 bg-red-500 text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <X className="w-3 h-3" />
                          </button>
                          <p className="text-xs text-gray-600 mt-1 truncate" title={file.name}>
                            {file.name}
                          </p>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </TabsContent>

          <TabsContent value="workspace" className="flex-1 overflow-auto mt-4">
            {loadingMedia ? (
              <div className="flex items-center justify-center py-12">
                <Loader2 className="w-8 h-8 animate-spin text-gray-400" />
              </div>
            ) : workspaceMedia.length === 0 ? (
              <div className="text-center py-12">
                <ImageIcon className="w-12 h-12 mx-auto mb-4 text-gray-400" />
                <p className="text-sm text-gray-600">No media files in your workspace</p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {workspaceMedia.map((item) => {
                  const isSelected = selectedWorkspaceItems.has(item.id)
                  return (
                    <div
                      key={item.id}
                      onClick={() => handleWorkspaceItemToggle(item.id)}
                      className={cn(
                        "relative group cursor-pointer rounded-lg overflow-hidden border-2 transition-all",
                        isSelected
                          ? "border-palette-gold ring-2 ring-palette-gold/20"
                          : "border-gray-300 hover:border-gray-400"
                      )}
                    >
                      <div className="aspect-square bg-gray-100 relative">
                        {item.type === 'image' ? (
                          <Image
                            src={item.url}
                            alt={item.name}
                            width={200}
                            height={200}
                            className="w-full h-full object-cover"
                            unoptimized
                          />
                        ) : item.type === 'video' ? (
                          <VideoThumbnail url={item.url} />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <FileIcon className="w-8 h-8 text-gray-400" />
                          </div>
                        )}
                      </div>
                      {isSelected && (
                        <div className="absolute top-2 right-2 bg-palette-gold text-palette-navy rounded-full p-1">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                          </svg>
                        </div>
                      )}
                      <div className="absolute bottom-0 left-0 right-0 bg-black/60 text-white text-xs p-2 truncate">
                        {item.name}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </TabsContent>
        </Tabs>

        <div className="flex justify-end gap-2 pt-4 border-t border-gray-200">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="text-white bg-black border-black hover:bg-gray-800">
            Cancel
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={!hasSelection}
            className="bg-black hover:bg-gray-800 text-white"
          >
            Add {selectedWorkspaceItems.size + uploadFiles.length > 0 && `(${selectedWorkspaceItems.size + uploadFiles.length})`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

