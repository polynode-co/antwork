"use client"

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import Image from 'next/image'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { MediaFile } from '@/components/ui/media-upload'
import { Upload, Image as ImageIcon, Video, File as FileIcon, Loader2, X, Play, Eye } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import {
  validateMediaForPlatform,
  type MediaType,
} from '@/lib/platforms/client'
import { useTranslations } from 'next-intl'
import { useWorkspace } from '@/contexts/workspace-context'

// Video thumbnail component for workspace media
function VideoThumbnail({ url }: { url: string }) {
  const [videoUrl, setVideoUrl] = useState<string>(url)
  const [isLoading, setIsLoading] = useState(false)
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    // Reset error state when URL changes
    setHasError(false)

    // Fetch signed URL for Firebase Storage videos to avoid CORS issues
    if (url.startsWith('https://firebasestorage.googleapis.com')) {
      setIsLoading(true)
      const abortController = new AbortController()

      // Use IIFE to handle async token retrieval
      ;(async () => {
        try {
          const { getAuth } = await import('firebase/auth')
          const auth = getAuth()
          const token = await auth.currentUser?.getIdToken()

          const res = await fetch(`/api/media/signed-url?url=${encodeURIComponent(url)}`, {
            signal: abortController.signal,
            headers: {
              'Authorization': `Bearer ${token}`,
            },
          })

          if (!res.ok) {
            throw new Error(`HTTP error! status: ${res.status}`)
          }

          const data = await res.json()
          if (!abortController.signal.aborted && data.signedUrl) {
            setVideoUrl(data.signedUrl)
          }
        } catch (err: unknown) {
          const error = err as Error
          if (error.name !== 'AbortError' && !abortController.signal.aborted) {
            console.warn('Failed to get signed URL for video:', err)
            setVideoUrl(url) // Fallback to original URL
          }
        } finally {
          if (!abortController.signal.aborted) {
            setIsLoading(false)
          }
        }
      })()

      return () => {
        abortController.abort()
      }
    } else {
      setVideoUrl(url)
    }
  }, [url])

  const handleVideoError = useCallback(() => {
    setHasError(true)
  }, [])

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
        onError={handleVideoError}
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
  type: 'image' | 'video' | 'document' | 'other'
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
  const t = useTranslations('mediaSelection')
  const tCommon = useTranslations('common')
  const { scheduledPosts } = useWorkspace()
  const [workspaceMedia, setWorkspaceMedia] = useState<WorkspaceMediaItem[]>([])
  const [loadingMedia, setLoadingMedia] = useState(false)
  const [selectedWorkspaceItems, setSelectedWorkspaceItems] = useState<Set<string>>(new Set())
  const [uploadFiles, setUploadFiles] = useState<File[]>([])
  const [previewItem, setPreviewItem] = useState<WorkspaceMediaItem | null>(null)
  const [previewUploadFile, setPreviewUploadFile] = useState<File | null>(null)

  // Cache blob URLs per File object to avoid re-creating on every render
  const blobUrlCache = useRef(new Map<File, string>())

  const getBlobUrl = useCallback((file: File) => {
    if (!blobUrlCache.current.has(file)) {
      blobUrlCache.current.set(file, URL.createObjectURL(file))
    }
    return blobUrlCache.current.get(file)!
  }, [])

  // Cleanup stale blob URLs when files are removed
  useEffect(() => {
    const currentFiles = new Set(uploadFiles)
    const staleFiles: File[] = []
    blobUrlCache.current.forEach((url, file) => {
      if (!currentFiles.has(file)) {
        URL.revokeObjectURL(url)
        staleFiles.push(file)
      }
    })
    staleFiles.forEach(file => blobUrlCache.current.delete(file))
  }, [uploadFiles])

  // Cleanup all blob URLs on unmount
  useEffect(() => {
    const cache = blobUrlCache.current
    return () => {
      cache.forEach(url => URL.revokeObjectURL(url))
      cache.clear()
    }
  }, [])

  const loadWorkspaceMedia = useCallback(async () => {
    try {
      setLoadingMedia(true)
      const { getAuth } = await import('firebase/auth')
      const auth = getAuth()
      const token = await auth.currentUser?.getIdToken()
      const response = await fetch(`/api/workspace/${workspaceId}/media`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      })

      const uploadedMediaFiles: WorkspaceMediaItem[] = []

      if (response.ok) {
        const { media } = await response.json()
        if (media) {
          media.forEach((m: WorkspaceMediaItem) => {
            uploadedMediaFiles.push({
              id: m.id,
              url: m.url,
              name: m.name,
              type: m.type,
              size: m.size || 0,
              uploadedAt: m.uploadedAt,
              uploadedBy: m.uploadedBy,
              tags: m.tags || []
            })
          })
        }
      }

      // Also extract media from posts (similar to media page)
      const workspacePosts = scheduledPosts.filter(p => p.workspaceId === workspaceId)
      const mediaUrlsMap = new Map<string, { count: number; post: typeof scheduledPosts[0] }>()

      workspacePosts.forEach(post => {
        if (post.content?.mediaUrls) {
          post.content.mediaUrls.forEach(url => {
            const existing = mediaUrlsMap.get(url)
            if (existing) {
              existing.count++
            } else {
              mediaUrlsMap.set(url, { count: 1, post })
            }
          })
        }
      })

      // Remove media URLs that are already in uploaded media
      uploadedMediaFiles.forEach(file => {
        mediaUrlsMap.delete(file.url)
      })

      // Add remaining media from posts
      const postMediaFiles: WorkspaceMediaItem[] = []
      const remainingMedia = Array.from(mediaUrlsMap.entries())
      for (const [url, data] of remainingMedia) {
        try {
          // Extract filename from URL
          const pathMatch = url.match(/\/o\/(.+?)\?/)
          const path = pathMatch ? decodeURIComponent(pathMatch[1]) : ''
          const fileName = path.split('/').pop() || 'unknown'

          // Determine file type from URL or extension
          let fileType: 'image' | 'video' | 'document' | 'other' = 'other'
          if (/\.pdf$/i.test(fileName)) {
            fileType = 'document'
          } else if (url.includes('image') || /\.(jpg|jpeg|png|gif|webp)$/i.test(fileName)) {
            fileType = 'image'
          } else if (url.includes('video') || /\.(mp4|mov|avi|webm)$/i.test(fileName)) {
            fileType = 'video'
          }

          postMediaFiles.push({
            id: url, // Use URL as ID for post media
            url,
            name: fileName,
            type: fileType,
            size: 0,
            uploadedAt: (data.post.createdAt instanceof Date ? data.post.createdAt : new Date()).toISOString(),
            uploadedBy: data.post.ownerId || data.post.createdBy || 'unknown',
            tags: []
          })
        } catch (error) {
          console.error('Error processing media file:', error)
        }
      }

      // Combine both sources
      const allMedia = [...uploadedMediaFiles, ...postMediaFiles]
      setWorkspaceMedia(allMedia)
    } catch (error) {
      console.error('Error loading workspace media:', error)
      toast.error(t('errors.loadFailed'))
    } finally {
      setLoadingMedia(false)
    }
  }, [workspaceId, t, scheduledPosts])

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
    // Append new files instead of replacing
    setUploadFiles(prev => [...prev, ...Array.from(files)])
    // Reset input to allow selecting the same files again
    e.target.value = ''
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    const files = e.dataTransfer.files
    if (files && files.length > 0) {
      // Append new files instead of replacing
      setUploadFiles(prev => [...prev, ...Array.from(files)])
    }
  }

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
  }

  const handleConfirm = async () => {
    const selectedFiles: MediaFile[] = []

    // Process selected workspace media first
    for (const itemId of Array.from(selectedWorkspaceItems)) {
      const item = workspaceMedia.find(m => m.id === itemId)
      if (!item) continue

      // Create a MediaFile from workspace media
      const mappedType: MediaFile['type'] =
        item.type === 'video' ? 'video'
        : item.type === 'image' ? 'image'
        : item.type === 'document' ? 'pdf'
        : 'other'
      const mediaFile: MediaFile = {
        file: new File([], item.name), // Placeholder file
        preview: item.url,
        type: mappedType,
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

      // Collect invalid file names to show a single consolidated toast
      const invalidFiles: string[] = []

      // Build existing media once before the loop (includes workspace selections)
      const existingMedia = buildExistingMedia()
      const platformsArray = Array.from(selectedPlatformNames)

      for (const file of uploadFiles) {
        // Reject SVG and WebP files
        if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
          toast.error(t('errors.svgNotAllowed', { fileName: file.name }))
          continue
        }
        if (file.type === 'image/webp' || file.name.toLowerCase().endsWith('.webp')) {
          toast.error(t('errors.webpNotAllowed', { fileName: file.name }))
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
        if (platformsArray.length > 0) {
          isValidForAtLeastOnePlatform = false

          for (const platform of platformsArray) {
            const validation = validateMediaForPlatform(platform, file, existingMedia)
            if (validation.valid) {
              isValidForAtLeastOnePlatform = true
              break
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
          invalidFiles.push(file.name)
        }
      }

      // Show a single toast for all invalid files instead of one per file + summary
      if (invalidFiles.length > 0) {
        if (invalidFiles.length === 1) {
          toast.error(t('errors.fileNotValidForPlatforms', { fileName: invalidFiles[0] }))
        } else {
          toast.error(t('errors.noValidFilesForPlatforms'))
        }
      }
    }

    if (selectedFiles.length > 0) {
      onSelectMedia(selectedFiles)
      onOpenChange(false)
      // Reset state
      setSelectedWorkspaceItems(new Set())
      setUploadFiles([])
    } else if (uploadFiles.length === 0 && selectedWorkspaceItems.size === 0) {
      toast.error(t('errors.noFilesSelected'))
    }
  }

  const hasSelection = selectedWorkspaceItems.size > 0 || uploadFiles.length > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent 
        className="max-h-[85vh] overflow-hidden flex flex-col p-8 !max-w-[70vw] bg-white dark:bg-palette-dark border-gray-300 dark:border-border" 
        style={{ maxWidth: '85vw', width: '85vw' }}
      >
        <DialogHeader className="pb-6">
          <DialogTitle className="text-2xl font-bold text-palette-navy dark:text-palette-cream">{t('title')}</DialogTitle>
          <DialogDescription className="text-base mt-2 text-palette-navy/70 dark:text-palette-cream/60">
            {t('description')}
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="upload" className="flex-1 flex flex-col overflow-hidden">
          <TabsList className="grid w-full grid-cols-2 gap-0 mb-6 bg-gray-100 dark:bg-palette-dark-lighter p-1 rounded-lg border border-gray-200 dark:border-palette-cream/10 !h-auto shadow-inner">
            <TabsTrigger
              value="upload"
              className="text-sm font-medium transition-all duration-200 rounded-md py-2.5 px-4 !h-auto m-0 data-[state=active]:bg-palette-dark data-[state=active]:dark:bg-palette-orange data-[state=active]:text-white data-[state=active]:font-semibold data-[state=active]:shadow-md data-[state=active]:border data-[state=active]:border-palette-dark data-[state=active]:dark:border-palette-orange data-[state=active]:ring-1 data-[state=active]:ring-palette-dark/50 data-[state=active]:dark:ring-palette-orange/50 data-[state=inactive]:bg-transparent data-[state=inactive]:text-gray-500 data-[state=inactive]:dark:text-palette-cream/70"
            >
              {t('tabs.uploadFromComputer')}
            </TabsTrigger>
            <TabsTrigger
              value="workspace"
              className="text-sm font-medium transition-all duration-200 rounded-md py-2.5 px-4 !h-auto m-0 data-[state=active]:bg-palette-dark data-[state=active]:dark:bg-palette-orange data-[state=active]:text-white data-[state=active]:font-semibold data-[state=active]:shadow-md data-[state=active]:border data-[state=active]:border-palette-dark data-[state=active]:dark:border-palette-orange data-[state=active]:ring-1 data-[state=active]:ring-palette-dark/50 data-[state=active]:dark:ring-palette-orange/50 data-[state=inactive]:bg-transparent data-[state=inactive]:text-gray-500 data-[state=inactive]:dark:text-palette-cream/70"
            >
              {t('tabs.selectFromWorkspace')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="upload" className="flex-1 overflow-auto mt-0">
            <div className="space-y-6">
              <div 
                className="border-2 border-dashed border-gray-300 dark:border-border rounded-xl p-12 text-center bg-gray-50/50 dark:bg-palette-dark-lighter/50 hover:border-palette-orange/50 dark:hover:border-palette-orange/50 hover:bg-gray-50 dark:hover:bg-[#333333]/50 transition-all cursor-pointer group"
                onDrop={handleDrop}
                onDragOver={handleDragOver}
              >
                <input
                  type="file"
                  id="file-upload"
                  multiple
                  accept={acceptTypes}
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <label htmlFor="file-upload" className="cursor-pointer flex flex-col items-center">
                  <div className="mb-4 p-4 rounded-full bg-white dark:bg-palette-dark group-hover:bg-palette-orange/10 dark:group-hover:bg-palette-orange/20 transition-colors">
                    <Upload className="w-10 h-10 mx-auto text-gray-400 dark:text-palette-cream/60 group-hover:text-palette-orange transition-colors" />
                  </div>
                  <p className="text-base font-semibold text-gray-800 dark:text-palette-cream mb-1">
                    {t('upload.instruction')}
                  </p>
                  <p className="text-sm text-gray-500 dark:text-palette-cream/60">
                    {t('upload.fileTypes')}
                  </p>
                </label>
              </div>

              {uploadFiles.length > 0 && (
                <div className="space-y-4">
                  <h4 className="text-base font-semibold text-gray-800 dark:text-palette-cream">{t('upload.selectedFiles')}</h4>
                  <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
                    {uploadFiles.map((file, index) => {
                      const previewUrl = getBlobUrl(file)
                      const isVideo = file.type.startsWith('video/')
                      const isImage = file.type.startsWith('image/')
                      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')

                      return (
                        <div key={index} className="relative group">
                          <div className="aspect-square rounded-xl overflow-hidden bg-gray-100 dark:bg-palette-dark-lighter border-2 border-gray-200 dark:border-border shadow-sm hover:shadow-md hover:border-palette-orange/50 dark:hover:border-palette-orange/50 transition-all">
                            {isImage ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={previewUrl}
                                alt={file.name}
                                className="w-full h-full object-cover"
                              />
                            ) : isPdf ? (
                              <div className="relative w-full h-full bg-white">
                                <iframe
                                  src={`${previewUrl}#page=1&view=FitH&toolbar=0&navpanes=0&scrollbar=0`}
                                  className="absolute inset-0 w-full h-full pointer-events-none"
                                  title={file.name}
                                />
                                <div className="absolute inset-0" />
                              </div>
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
                                <div className="video-fallback absolute inset-0 flex items-center justify-center bg-gray-100 dark:bg-palette-dark-lighter" style={{ display: 'none' }}>
                                  <Video className="w-8 h-8 text-gray-400 dark:text-palette-cream/60" />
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
                                <FileIcon className="w-8 h-8 text-gray-400 dark:text-palette-cream/60" />
                              </div>
                            )}
                          </div>
                          {/* Preview button */}
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              setPreviewUploadFile(file)
                            }}
                            className="absolute top-2 left-2 bg-black/60 hover:bg-black/80 text-white rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-all shadow-lg z-10"
                            title={t('preview')}
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => {
                              setUploadFiles(prev => prev.filter((_, i) => i !== index))
                            }}
                            className="absolute top-2 right-2 bg-red-500 text-white rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-all shadow-lg"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                          <p className="text-sm text-gray-700 dark:text-palette-cream mt-2 truncate font-medium" title={file.name}>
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

          <TabsContent value="workspace" className="flex-1 overflow-auto mt-0">
            {loadingMedia ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="w-10 h-10 animate-spin text-palette-orange" />
              </div>
            ) : workspaceMedia.length === 0 ? (
              <div className="text-center py-16">
                <div className="inline-flex p-4 rounded-full bg-gray-100 dark:bg-palette-dark-lighter mb-4">
                  <ImageIcon className="w-12 h-12 text-gray-400 dark:text-palette-cream/60" />
                </div>
                <p className="text-base text-gray-600 dark:text-palette-cream font-medium">{t('workspace.emptyState.title')}</p>
                <p className="text-sm text-gray-500 dark:text-palette-cream/60 mt-1">{t('workspace.emptyState.description')}</p>
              </div>
            ) : (
              <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-5">
                {workspaceMedia.map((item) => {
                  const isSelected = selectedWorkspaceItems.has(item.id)
                  return (
                    <div
                      key={item.id}
                      onClick={() => handleWorkspaceItemToggle(item.id)}
                      className={cn(
                        "relative group cursor-pointer rounded-xl overflow-hidden border-2 transition-all shadow-sm hover:shadow-md",
                        isSelected
                          ? "border-palette-orange ring-2 ring-palette-orange/30 shadow-md"
                          : "border-gray-200 dark:border-border hover:border-palette-orange/50 dark:hover:border-palette-orange/50"
                      )}
                    >
                      <div className="aspect-square bg-gray-100 dark:bg-palette-dark-lighter relative">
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
                        ) : item.type === 'document' ? (
                          (() => {
                            const isFirebaseStorage = item.url.includes('firebasestorage.googleapis.com')
                            const pdfUrl = isFirebaseStorage
                              ? `/api/image/proxy?url=${encodeURIComponent(item.url)}`
                              : item.url
                            return (
                              <div className="relative w-full h-full bg-white">
                                <iframe
                                  src={`${pdfUrl}#page=1&view=FitH&toolbar=0&navpanes=0&scrollbar=0`}
                                  className="absolute inset-0 w-full h-full pointer-events-none"
                                  title={item.name}
                                />
                                <div className="absolute inset-0" />
                              </div>
                            )
                          })()
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <FileIcon className="w-8 h-8 text-gray-400 dark:text-palette-cream/60" />
                          </div>
                        )}
                      </div>
                      {/* Preview button */}
                      <button
                        onClick={(e) => {
                          e.stopPropagation()
                          setPreviewItem(item)
                        }}
                        className="absolute top-2 left-2 bg-black/60 hover:bg-black/80 text-white rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-all shadow-lg z-10"
                        title={t('preview')}
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      {isSelected && (
                        <div className="absolute top-2 right-2 bg-palette-orange text-white rounded-full p-1.5 shadow-lg">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
                          </svg>
                        </div>
                      )}
                      <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-black/60 text-white text-sm p-3 truncate font-medium">
                        {item.name}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </TabsContent>
        </Tabs>

        <div className="flex justify-end gap-3 pt-6 mt-6 border-t border-gray-200 dark:border-border">
          <Button 
            variant="outline" 
            onClick={() => onOpenChange(false)} 
            className="px-6 py-2.5 border-gray-300 dark:border-border text-gray-700 dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter hover:border-gray-400 dark:hover:border-border transition-all"
          >
            {tCommon('cancel')}
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={!hasSelection}
            className="px-6 py-2.5 bg-palette-dark dark:bg-palette-orange hover:bg-palette-dark/80 text-white disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm hover:shadow-md font-medium"
          >
            {t('addButton')} {selectedWorkspaceItems.size + uploadFiles.length > 0 && `(${selectedWorkspaceItems.size + uploadFiles.length})`}
          </Button>
        </div>
      </DialogContent>

      {/* Preview Dialog for Workspace Media */}
      <Dialog open={!!previewItem} onOpenChange={(open) => !open && setPreviewItem(null)}>
        <DialogContent className="max-w-[90vw] max-h-[90vh] p-0 overflow-hidden bg-white dark:bg-palette-dark border-gray-300 dark:border-border">
          {previewItem && <PreviewContent item={previewItem} onClose={() => setPreviewItem(null)} />}
        </DialogContent>
      </Dialog>

      {/* Preview Dialog for Uploaded Files */}
      <Dialog open={!!previewUploadFile} onOpenChange={(open) => !open && setPreviewUploadFile(null)}>
        <DialogContent className="max-w-[90vw] max-h-[90vh] p-0 overflow-hidden bg-white dark:bg-palette-dark border-gray-300 dark:border-border">
          {previewUploadFile && <PreviewUploadFileContent file={previewUploadFile} onClose={() => setPreviewUploadFile(null)} />}
        </DialogContent>
      </Dialog>
    </Dialog>
  )
}

// Preview content component to handle video URL fetching
function PreviewContent({ item, onClose }: { item: WorkspaceMediaItem; onClose: () => void }) {
  const t = useTranslations('mediaSelection')
  const tCommon = useTranslations('common')
  const [videoUrl, setVideoUrl] = useState<string>(item.url)
  const [isLoadingVideo, setIsLoadingVideo] = useState(false)

  useEffect(() => {
    if (item.type === 'video' && item.url.startsWith('https://firebasestorage.googleapis.com')) {
      setIsLoadingVideo(true)
      // Use IIFE to handle async token retrieval
      ;(async () => {
        try {
          const { getAuth } = await import('firebase/auth')
          const auth = getAuth()
          const token = await auth.currentUser?.getIdToken()

          const res = await fetch(`/api/media/signed-url?url=${encodeURIComponent(item.url)}`, {
            headers: {
              'Authorization': `Bearer ${token}`,
            },
          })
          const data = await res.json()
          if (data.signedUrl) {
            setVideoUrl(data.signedUrl)
          }
        } catch (err) {
          console.warn('Failed to get signed URL for video:', err)
          setVideoUrl(item.url) // Fallback to original URL
        } finally {
          setIsLoadingVideo(false)
        }
      })()
    } else {
      setVideoUrl(item.url)
    }
  }, [item.url, item.type])

  return (
    <div className="relative w-full h-full flex flex-col">
      <DialogHeader className="px-6 pt-6 pb-4">
        <DialogTitle className="text-lg font-semibold text-palette-navy dark:text-palette-cream">{item.name}</DialogTitle>
      </DialogHeader>
      <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-gray-50 dark:bg-palette-dark-lighter/50">
        {item.type === 'image' ? (
          <div className="relative max-w-full max-h-[70vh]">
            <Image
              src={item.url}
              alt={item.name}
              width={1200}
              height={1200}
              className="max-w-full max-h-[70vh] w-auto h-auto object-contain rounded-lg shadow-lg"
              unoptimized
            />
          </div>
        ) : item.type === 'video' ? (
          <div className="relative max-w-full max-h-[70vh] w-full">
            {isLoadingVideo ? (
              <div className="flex items-center justify-center p-12">
                <Loader2 className="w-8 h-8 animate-spin text-gray-400 dark:text-palette-cream/60" />
              </div>
            ) : (
              <video
                src={videoUrl}
                controls
                className="max-w-full max-h-[70vh] w-auto h-auto rounded-lg shadow-lg"
                style={{ maxHeight: '70vh' }}
              />
            )}
          </div>
        ) : item.type === 'document' ? (
          (() => {
            const isFirebaseStorage = item.url.includes('firebasestorage.googleapis.com')
            const pdfUrl = isFirebaseStorage
              ? `/api/image/proxy?url=${encodeURIComponent(item.url)}`
              : item.url
            return (
              <div className="w-full" style={{ height: '70vh' }}>
                <iframe
                  src={pdfUrl}
                  className="w-full h-full rounded-lg shadow-lg bg-white"
                  title={item.name}
                />
              </div>
            )
          })()
        ) : (
          <div className="flex flex-col items-center justify-center p-12">
            <FileIcon className="w-16 h-16 text-gray-400 dark:text-palette-cream/60 mb-4" />
            <p className="text-gray-600 dark:text-palette-cream font-medium">{item.name}</p>
            <p className="text-sm text-gray-500 dark:text-palette-cream/60 mt-2">{t('previewDialog.previewNotAvailable')}</p>
          </div>
        )}
      </div>
      <div className="px-6 pb-6 pt-4 border-t border-gray-200 dark:border-border">
        <div className="flex justify-between items-center text-sm text-gray-600 dark:text-palette-cream/70">
          <div>
            {item.size && (
              <span>{t('previewDialog.size')}: {(item.size / 1024 / 1024).toFixed(2)} MB</span>
            )}
          </div>
          <Button
            onClick={onClose}
            className="px-4 py-2"
          >
            {tCommon('close')}
          </Button>
        </div>
      </div>
    </div>
  )
}

// Preview content component for uploaded files
function PreviewUploadFileContent({ file, onClose }: { file: File; onClose: () => void }) {
  const t = useTranslations('mediaSelection')
  const tCommon = useTranslations('common')
  // Create blob URL only once when file changes
  const previewUrl = useMemo(() => {
    return URL.createObjectURL(file)
  }, [file])

  const isVideo = file.type.startsWith('video/')
  const isImage = file.type.startsWith('image/')
  const isPdf = file.type === 'application/pdf'

  // Cleanup blob URL on unmount
  useEffect(() => {
    return () => {
      URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  return (
    <div className="relative w-full h-full flex flex-col">
      <DialogHeader className="px-6 pt-6 pb-4">
        <DialogTitle className="text-lg font-semibold text-palette-navy dark:text-palette-cream">{file.name}</DialogTitle>
      </DialogHeader>
      <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-gray-50 dark:bg-palette-dark-lighter/50">
        {isImage ? (
          <div className="relative max-w-full max-h-[70vh] flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewUrl}
              alt={file.name}
              className="max-w-full max-h-[70vh] w-auto h-auto object-contain rounded-lg shadow-lg"
              onError={(e) => {
                console.error('Failed to load image preview:', file.name)
                const target = e.target as HTMLImageElement
                target.style.display = 'none'
              }}
            />
          </div>
        ) : isVideo ? (
          <div className="relative max-w-full max-h-[70vh] w-full">
            <video
              src={previewUrl}
              controls
              className="max-w-full max-h-[70vh] w-auto h-auto rounded-lg shadow-lg"
              style={{ maxHeight: '70vh' }}
            />
          </div>
        ) : isPdf ? (
          <div className="w-full" style={{ height: '70vh' }}>
            <iframe
              src={previewUrl}
              className="w-full h-full rounded-lg shadow-lg bg-white"
              title={file.name}
            />
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center p-12">
            <FileIcon className="w-16 h-16 text-gray-400 dark:text-palette-cream/60 mb-4" />
            <p className="text-gray-600 dark:text-palette-cream font-medium">{file.name}</p>
            <p className="text-sm text-gray-500 dark:text-palette-cream/60 mt-2">{t('previewDialog.previewNotAvailable')}</p>
          </div>
        )}
      </div>
      <div className="px-6 pb-6 pt-4 border-t border-gray-200 dark:border-border">
        <div className="flex justify-between items-center text-sm text-gray-600 dark:text-palette-cream/70">
          <div>
            <span>{t('previewDialog.size')}: {(file.size / 1024 / 1024).toFixed(2)} MB</span>
            {file.type && (
              <span className="ml-4">{t('previewDialog.type')}: {file.type}</span>
            )}
          </div>
          <Button
            onClick={onClose}
            className="px-4 py-2"
          >
            {tCommon('close')}
          </Button>
        </div>
      </div>
    </div>
  )
}

