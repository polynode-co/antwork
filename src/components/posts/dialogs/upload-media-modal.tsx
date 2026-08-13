'use client'

import React, { useState, useRef, useCallback, useEffect } from 'react'
import { reportHandledError } from '@/lib/error-reporting';
import Image from 'next/image'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { MediaFile } from '@/components/ui/media-upload'
import { Upload, Image as ImageIcon, Film, File as FileIcon, Loader2, X, Play, Check } from 'lucide-react'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { validateMediaForPlatform, type MediaType } from '@/lib/platforms/client'
import { useTranslations } from 'next-intl'
import { useWorkspace } from '@/contexts/workspace-context'

function VideoThumbnail({ url }: { url: string }) {
  const [videoUrl, setVideoUrl] = useState<string>(url)
  const [isLoading, setIsLoading] = useState(false)
  const [hasError, setHasError] = useState(false)

  useEffect(() => {
    setHasError(false)
    if (url.startsWith('https://firebasestorage.googleapis.com')) {
      setIsLoading(true)
      const abortController = new AbortController()
      ;(async () => {
        try {
          const { getAuth } = await import('firebase/auth')
          const auth = getAuth()
          const token = await auth.currentUser?.getIdToken()
          const res = await fetch(`/api/media/signed-url?url=${encodeURIComponent(url)}`, {
            signal: abortController.signal,
            headers: { 'Authorization': `Bearer ${token}` },
          })
          if (!res.ok) throw new Error(`HTTP error! status: ${res.status}`)
          const data = await res.json()
          if (!abortController.signal.aborted && data.signedUrl) {
            setVideoUrl(data.signedUrl)
          }
        } catch (err: unknown) {
          // error-reporting: log-only — an aborted request is the user navigating
          // away
          const error = err as Error
          if (error.name !== 'AbortError' && !abortController.signal.aborted) {
            setVideoUrl(url)
          }
        } finally {
          if (!abortController.signal.aborted) setIsLoading(false)
        }
      })()
      return () => { abortController.abort() }
    } else {
      setVideoUrl(url)
    }
  }, [url])

  if (hasError || isLoading) {
    return (
      <div className="w-full h-full flex items-center justify-center">
        {isLoading ? (
          <Loader2 className="w-6 h-6 text-[#999999] animate-spin" />
        ) : (
          <Film className="w-8 h-8 text-[#999999]" />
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
        onError={() => setHasError(true)}
      />
      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
        <div className="bg-black/40 rounded-full p-2">
          <Play className="h-5 w-5 text-white fill-white" />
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

interface UploadMediaModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelectMedia: (files: MediaFile[]) => void
  workspaceId: string
  selectedPlatforms: string[]
  socialAccounts: Array<{ id: string; platform: string }>
  existingMediaFiles: MediaFile[]
  acceptTypes?: string
}

export function UploadMediaModal({
  open,
  onOpenChange,
  onSelectMedia,
  workspaceId,
  selectedPlatforms,
  socialAccounts,
  existingMediaFiles,
  acceptTypes,
}: UploadMediaModalProps) {
  const t = useTranslations('mediaSelection')
  const tCommon = useTranslations('common')
  const { scheduledPosts } = useWorkspace()
  const [workspaceMedia, setWorkspaceMedia] = useState<WorkspaceMediaItem[]>([])
  const [loadingMedia, setLoadingMedia] = useState(false)
  const [selectedWorkspaceItems, setSelectedWorkspaceItems] = useState<Set<string>>(new Set())
  const [uploadFiles, setUploadFiles] = useState<File[]>([])
  const [dragActive, setDragActive] = useState(false)

  const blobUrlCache = useRef(new Map<File, string>())
  const fileInputRef = useRef<HTMLInputElement>(null)

  const getBlobUrl = useCallback((file: File) => {
    if (!blobUrlCache.current.has(file)) {
      blobUrlCache.current.set(file, URL.createObjectURL(file))
    }
    return blobUrlCache.current.get(file)!
  }, [])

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
        headers: { 'Authorization': `Bearer ${token}` },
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
              tags: m.tags || [],
            })
          })
        }
      }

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

      uploadedMediaFiles.forEach(file => { mediaUrlsMap.delete(file.url) })

      const postMediaFiles: WorkspaceMediaItem[] = []
      for (const [url, data] of Array.from(mediaUrlsMap.entries())) {
        try {
          const pathMatch = url.match(/\/o\/(.+?)\?/)
          const path = pathMatch ? decodeURIComponent(pathMatch[1]) : ''
          const fileName = path.split('/').pop() || 'unknown'

          let fileType: 'image' | 'video' | 'document' | 'other' = 'other'
          if (/\.pdf$/i.test(fileName)) {
            fileType = 'document'
          } else if (url.includes('image') || /\.(jpg|jpeg|png|gif|webp)$/i.test(fileName)) {
            fileType = 'image'
          } else if (url.includes('video') || /\.(mp4|mov|avi|webm)$/i.test(fileName)) {
            fileType = 'video'
          }

          postMediaFiles.push({
            id: url,
            url,
            name: fileName,
            type: fileType,
            size: 0,
            uploadedAt: (data.post.createdAt instanceof Date ? data.post.createdAt : new Date()).toISOString(),
            uploadedBy: data.post.ownerId || data.post.createdBy || 'unknown',
            tags: [],
          })
        } catch {
          // error-reporting: log-only — one post's media could not be read; the
          // loop continues and the library lists everything else.
        }
      }

      setWorkspaceMedia([...uploadedMediaFiles, ...postMediaFiles])
    } catch (error) {
      reportHandledError(error, 'upload_media_modal.load_library')
      toast.error(t('errors.loadFailed'))
    } finally {
      setLoadingMedia(false)
    }
  }, [workspaceId, t, scheduledPosts])

  useEffect(() => {
    if (open && workspaceId) {
      loadWorkspaceMedia()
    }
  }, [open, workspaceId, loadWorkspaceMedia])

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files) return
    setUploadFiles(prev => [...prev, ...Array.from(files)])
    e.target.value = ''
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setDragActive(false)
    const files = e.dataTransfer.files
    if (files && files.length > 0) {
      setUploadFiles(prev => [...prev, ...Array.from(files)])
    }
  }

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true)
    } else if (e.type === 'dragleave') {
      setDragActive(false)
    }
  }

  const handleWorkspaceItemToggle = (itemId: string) => {
    setSelectedWorkspaceItems(prev => {
      const next = new Set(prev)
      if (next.has(itemId)) next.delete(itemId)
      else next.add(itemId)
      return next
    })
  }

  const handleConfirm = async () => {
    const selectedFiles: MediaFile[] = []

    for (const itemId of Array.from(selectedWorkspaceItems)) {
      const item = workspaceMedia.find(m => m.id === itemId)
      if (!item) continue
      const mappedType: MediaFile['type'] =
        item.type === 'video' ? 'video'
        : item.type === 'image' ? 'image'
        : item.type === 'document' ? 'pdf'
        : 'other'
      selectedFiles.push({
        file: new File([], item.name),
        preview: item.url,
        type: mappedType,
        firebaseUrl: item.url,
      })
    }

    if (uploadFiles.length > 0) {
      const selectedPlatformNames = new Set<string>()
      selectedPlatforms.forEach(accountId => {
        const account = socialAccounts.find(acc => acc.id === accountId)
        if (account?.platform) selectedPlatformNames.add(account.platform.toLowerCase())
      })

      const existingMedia: Array<{ type: MediaType }> = [
        ...existingMediaFiles.map(f => ({ type: (f.type === 'pdf' ? 'document' : f.type) as MediaType })),
        ...selectedFiles.map(f => ({ type: (f.type === 'pdf' ? 'document' : f.type) as MediaType })),
      ]

      const invalidFiles: string[] = []
      const platformsArray = Array.from(selectedPlatformNames)

      for (const file of uploadFiles) {
        if (file.type === 'image/svg+xml' || file.name.toLowerCase().endsWith('.svg')) {
          toast.error(t('errors.svgNotAllowed', { fileName: file.name }))
          continue
        }
        if (file.type === 'image/webp' || file.name.toLowerCase().endsWith('.webp')) {
          toast.error(t('errors.webpNotAllowed', { fileName: file.name }))
          continue
        }

        let type: 'image' | 'video' | 'pdf' | 'other' = 'other'
        if (file.type.startsWith('image/')) type = 'image'
        else if (file.type.startsWith('video/')) type = 'video'
        else if (file.type === 'application/pdf') type = 'pdf'

        let isValid = true
        if (platformsArray.length > 0) {
          isValid = false
          for (const platform of platformsArray) {
            const validation = validateMediaForPlatform(platform, file, existingMedia)
            if (validation.valid) { isValid = true; break }
          }
        }

        if (isValid) {
          selectedFiles.push({ file, preview: URL.createObjectURL(file), type })
        } else {
          invalidFiles.push(file.name)
        }
      }

      if (invalidFiles.length === 1) {
        toast.error(t('errors.fileNotValidForPlatforms', { fileName: invalidFiles[0] }))
      } else if (invalidFiles.length > 1) {
        toast.error(t('errors.noValidFilesForPlatforms'))
      }
    }

    if (selectedFiles.length > 0) {
      onSelectMedia(selectedFiles)
      onOpenChange(false)
      setSelectedWorkspaceItems(new Set())
      setUploadFiles([])
    } else if (uploadFiles.length === 0 && selectedWorkspaceItems.size === 0) {
      toast.error(t('errors.noFilesSelected'))
    }
  }

  const hasSelection = selectedWorkspaceItems.size > 0 || uploadFiles.length > 0
  const totalSelected = selectedWorkspaceItems.size + uploadFiles.length

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[85vh] overflow-hidden flex flex-col !p-0 !max-w-[70vw] bg-[#FDFCF9] border-[#E5E2DC] !gap-0"
        style={{ maxWidth: '80vw', width: '80vw' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#E5E2DC]">
          <div>
            <DialogHeader className="!space-y-1">
              <DialogTitle className="text-[22px] font-semibold text-[#1A1A1A] tracking-tight">{t('title')}</DialogTitle>
              <DialogDescription className="font-sans text-sm text-[#777777]">
                {t('description')}
              </DialogDescription>
            </DialogHeader>
          </div>
        </div>

        {/* Tabs */}
        <Tabs defaultValue="upload" className="flex-1 flex flex-col overflow-hidden">
          <div className="px-6 pt-4">
            <TabsList className="grid w-full grid-cols-2 gap-0 bg-[#FAF7F1] p-1 rounded-lg border border-[#E5E2DC] !h-auto">
              <TabsTrigger
                value="upload"
                className="text-sm font-medium font-sans rounded-md py-2.5 px-4 !h-auto m-0 transition-all data-[state=active]:bg-[#FF6D1F] data-[state=active]:text-[#FDFCF9] data-[state=active]:font-semibold data-[state=active]:shadow-md data-[state=inactive]:bg-transparent data-[state=inactive]:text-[#777777]"
              >
                <Upload className="w-3.5 h-3.5 mr-2" />
                {t('tabs.uploadFromComputer')}
              </TabsTrigger>
              <TabsTrigger
                value="workspace"
                className="text-sm font-medium font-sans rounded-md py-2.5 px-4 !h-auto m-0 transition-all data-[state=active]:bg-[#FF6D1F] data-[state=active]:text-[#FDFCF9] data-[state=active]:font-semibold data-[state=active]:shadow-md data-[state=inactive]:bg-transparent data-[state=inactive]:text-[#777777]"
              >
                <ImageIcon className="w-3.5 h-3.5 mr-2" />
                {t('tabs.selectFromWorkspace')}
              </TabsTrigger>
            </TabsList>
          </div>

          {/* Upload Tab */}
          <TabsContent value="upload" className="flex-1 overflow-auto mt-0 px-6 py-4">
            <div className="space-y-5">
              {/* Drop Zone */}
              <div
                className={cn(
                  'border-2 border-dashed rounded-xl p-10 text-center transition-all cursor-pointer group',
                  dragActive
                    ? 'border-[#FF6D1F] bg-[#FF6D1F]/5'
                    : 'border-[#D6D2CA] hover:border-[#FF6D1F]/50 bg-[#FAF7F1]/50 hover:bg-[#FAF7F1]'
                )}
                onDrop={handleDrop}
                onDragOver={handleDrag}
                onDragEnter={handleDrag}
                onDragLeave={handleDrag}
                onClick={() => fileInputRef.current?.click()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={acceptTypes}
                  onChange={handleFileSelect}
                  className="hidden"
                />
                <div className="flex flex-col items-center">
                  <div className="mb-3 p-3 rounded-full bg-[#F0EBE0] group-hover:bg-[#FF6D1F]/10 transition-colors">
                    <Upload className="w-8 h-8 text-[#777777] group-hover:text-[#FF6D1F] transition-colors" />
                  </div>
                  <p className="font-sans text-sm font-medium text-[#1A1A1A] mb-1">
                    {t('upload.instruction')}
                  </p>
                  <p className="font-sans text-xs text-[#777777]">
                    {t('upload.fileTypes')}
                  </p>
                </div>
              </div>

              {/* Upload Previews */}
              {uploadFiles.length > 0 && (
                <div className="space-y-3">
                  <h4 className="font-sans text-sm font-medium text-[#777777]">
                    {t('upload.selectedFiles')} ({uploadFiles.length})
                  </h4>
                  <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                    {uploadFiles.map((file, index) => {
                      const previewUrl = getBlobUrl(file)
                      const isVideo = file.type.startsWith('video/')
                      const isImage = file.type.startsWith('image/')
                      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')

                      return (
                        <div key={index} className="relative group">
                          <div className="aspect-square rounded-xl overflow-hidden bg-[#FAF7F1] border border-[#E5E2DC] hover:border-[#FF6D1F]/50 transition-all">
                            {isImage ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={previewUrl} alt={file.name} className="w-full h-full object-cover" />
                            ) : isVideo ? (
                              <div className="relative w-full h-full">
                                <video src={previewUrl} className="w-full h-full object-cover" preload="metadata" muted playsInline />
                                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                  <div className="bg-black/40 rounded-full p-1.5">
                                    <Play className="h-4 w-4 text-white fill-white" />
                                  </div>
                                </div>
                              </div>
                            ) : isPdf ? (
                              <div className="relative w-full h-full bg-white">
                                <iframe
                                  src={`${previewUrl}#page=1&view=FitH&toolbar=0&navpanes=0&scrollbar=0`}
                                  className="absolute inset-0 w-full h-full pointer-events-none"
                                  title={file.name}
                                />
                                <div className="absolute inset-0" />
                              </div>
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <FileIcon className="w-8 h-8 text-[#999999]" />
                              </div>
                            )}
                          </div>
                          <button
                            onClick={() => setUploadFiles(prev => prev.filter((_, i) => i !== index))}
                            className="absolute -top-1.5 -right-1.5 bg-[#FDFCF9] border border-[#E5E2DC] text-[#777777] hover:text-[#B91C1C] hover:border-[#B91C1C] rounded-full p-1 opacity-0 group-hover:opacity-100 transition-all z-10"
                          >
                            <X className="w-3 h-3" />
                          </button>
                          <p className="font-sans text-xs text-[#777777] mt-1.5 truncate" title={file.name}>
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

          {/* Workspace Tab */}
          <TabsContent value="workspace" className="flex-1 overflow-auto mt-0 px-6 py-4">
            {loadingMedia ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 className="w-8 h-8 animate-spin text-[#FF6D1F]" />
              </div>
            ) : workspaceMedia.length === 0 ? (
              <div className="text-center py-16">
                <div className="inline-flex p-4 rounded-full bg-[#FAF7F1] border border-[#E5E2DC] mb-4">
                  <ImageIcon className="w-10 h-10 text-[#999999]" />
                </div>
                <p className="font-sans text-sm font-medium text-[#1A1A1A]">{t('workspace.emptyState.title')}</p>
                <p className="font-sans text-xs text-[#777777] mt-1">{t('workspace.emptyState.description')}</p>
              </div>
            ) : (
              <div className="grid grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
                {workspaceMedia.map((item) => {
                  const isSelected = selectedWorkspaceItems.has(item.id)
                  return (
                    <div
                      key={item.id}
                      onClick={() => handleWorkspaceItemToggle(item.id)}
                      className={cn(
                        'relative group cursor-pointer rounded-xl overflow-hidden border transition-all',
                        isSelected
                          ? 'border-[#FF6D1F] ring-1 ring-[#FF6D1F]/30'
                          : 'border-[#E5E2DC] hover:border-[#FF6D1F]/50'
                      )}
                    >
                      <div className="aspect-square bg-[#FAF7F1] relative">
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
                            <FileIcon className="w-8 h-8 text-[#999999]" />
                          </div>
                        )}

                        {/* Selection indicator */}
                        {isSelected && (
                          <div className="absolute top-2 right-2 bg-[#FF6D1F] text-[#FDFCF9] rounded-full p-1 shadow-lg">
                            <Check className="w-3.5 h-3.5" strokeWidth={3} />
                          </div>
                        )}

                        {/* Filename overlay */}
                        <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-2 pt-6">
                          <p className="font-sans text-[11px] text-white/95 truncate">{item.name}</p>
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </TabsContent>
        </Tabs>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-[#E5E2DC] bg-[#FAF7F1]">
          <p className="font-sans text-xs text-[#777777]">
            {totalSelected > 0 ? `${totalSelected} file${totalSelected > 1 ? 's' : ''} selected` : 'No files selected'}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="px-4 py-2 text-sm font-sans border-[#E5E2DC] bg-transparent text-[#1A1A1A] hover:text-[#1A1A1A] hover:bg-[#F0EBE0] hover:border-[#D6D2CA]"
            >
              {tCommon('cancel')}
            </Button>
            <Button
              onClick={handleConfirm}
              disabled={!hasSelection}
              className="px-5 py-2 text-sm font-sans bg-[#FF6D1F] hover:bg-[#FF6D1F]/90 text-[#FDFCF9] font-semibold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {t('addButton')} {totalSelected > 0 && `(${totalSelected})`}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
