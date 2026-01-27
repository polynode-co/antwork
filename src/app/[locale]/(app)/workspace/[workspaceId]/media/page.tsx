'use client'

import React, { useState, useEffect } from 'react'
import { useTranslations, useLocale } from 'next-intl'
import { useParams } from 'next/navigation'
import Image from 'next/image'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  Image as ImageIcon, 
  Upload, 
  Trash2,
  Download,
  X,
  FileVideo,
  File
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { EmptyState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { CorporateButton } from '@/components/ui/corporate-button'
import { FiltersSearch } from '@/components/ui/filters-search'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { StorageService } from '@/services/storage-service'
import { 
  Dialog, 
  DialogContent, 
  DialogDescription, 
  DialogFooter, 
  DialogHeader, 
  DialogTitle 
} from '@/components/ui/dialog'
import { MediaPreviewDialog } from '@/components/posts/dialogs/media-preview-dialog'
import { Label } from '@/components/ui/label'
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@/components/ui/pagination'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

interface MediaFile {
  id: string
  url: string
  name: string
  type: 'image' | 'video' | 'other'
  size: number
  uploadedAt: Date
  uploadedBy: string
  usedInPosts: number
  source?: 'uploaded' | 'post' // Track where media came from
  tags?: string[] // Tags for organizing media
}

export default function MediaPage() {
  const locale = useLocale()
  const t = useTranslations('media')
  const tFilters = useTranslations('media.filters')
  const tSort = useTranslations('media.sort')
  const tPagination = useTranslations('media.pagination')
  const tEmpty = useTranslations('media.empty')
  const tUpload = useTranslations('media.upload')
  const tDetails = useTranslations('media.details')
  const tBadge = useTranslations('media.badge')
  const tActions = useTranslations('media.actions')
  const tToasts = useTranslations('media.toasts')
  
  const params = useParams()
  const workspaceId = params.workspaceId as string
  
  const { currentWorkspace, scheduledPosts } = useWorkspace()
  const { user } = useAuth()
  
  // State management
  const [mediaFiles, setMediaFiles] = useState<MediaFile[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [typeFilter, setTypeFilter] = useState<string[]>([])
  const [sortBy, setSortBy] = useState<'date' | 'name' | 'size'>('date')
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc')
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [selectedFiles, setSelectedFiles] = useState<File[]>([])
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const [selectedMedia, setSelectedMedia] = useState<MediaFile | null>(null)
  const [viewDialogOpen, setViewDialogOpen] = useState(false)
  const [previewMediaUrls, setPreviewMediaUrls] = useState<string[] | null>(null)
  const [previewMediaIndex, setPreviewMediaIndex] = useState<number>(0)
  const [uploadTags, setUploadTags] = useState<string>('')
  const [tagFilter, setTagFilter] = useState<string[]>([])
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState(25)

  // Load media files
  useEffect(() => {
    if (currentWorkspace && scheduledPosts.length >= 0) {
      loadMediaFiles()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentWorkspace, scheduledPosts, workspaceId])

  const loadMediaFiles = async () => {
    try {
      setLoading(true)

      // 1. Load uploaded media from Firestore
      const token = await user?.getIdToken()
      const response = await fetch(`/api/workspace/${workspaceId}/media`, {
        headers: {
          'Authorization': `Bearer ${token}`,
        },
      })
      const uploadedMediaFiles: MediaFile[] = []
      
      if (response.ok) {
        const { media } = await response.json()
        media.forEach((m: {
          id: string;
          url: string;
          name: string;
          type: 'image' | 'video' | 'other';
          size?: number;
          uploadedAt: string;
          uploadedBy: string;
          usedInPosts?: number;
          tags?: string[];
        }) => {
          uploadedMediaFiles.push({
            id: m.id,
            url: m.url,
            name: m.name,
            type: m.type,
            size: m.size || 0,
            uploadedAt: new Date(m.uploadedAt),
            uploadedBy: m.uploadedBy,
            usedInPosts: m.usedInPosts || 0,
            source: 'uploaded',
            tags: m.tags || []
          })
        })
      }
      
      // 2. Extract media URLs from posts to track usage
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

      // 3. Update usage counts for uploaded media
      uploadedMediaFiles.forEach(file => {
        const usage = mediaUrlsMap.get(file.url)
        if (usage) {
          file.usedInPosts = usage.count
          mediaUrlsMap.delete(file.url) // Remove from map so we don't duplicate
        }
      })

      // 4. Add any remaining media from posts that wasn't in uploaded media
      const postMediaFiles: MediaFile[] = []
      const remainingMedia = Array.from(mediaUrlsMap.entries())
      for (const [url, data] of remainingMedia) {
        try {
          // Extract filename from URL
          const pathMatch = url.match(/\/o\/(.+?)\?/)
          const path = pathMatch ? decodeURIComponent(pathMatch[1]) : ''
          const fileName = path.split('/').pop() || 'unknown'
          
          // Determine file type from URL or extension
          let fileType: 'image' | 'video' | 'other' = 'other'
          if (url.includes('image') || /\.(jpg|jpeg|png|gif|webp)$/i.test(fileName)) {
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
            uploadedAt: data.post.createdAt || new Date(),
            uploadedBy: data.post.ownerId || data.post.createdBy || 'unknown',
            usedInPosts: data.count,
            source: 'post'
          })
        } catch (error) {
          console.error('Error processing media file:', error)
        }
      }

      // 5. Combine both sources
      const allFiles = [...uploadedMediaFiles, ...postMediaFiles]
      setMediaFiles(allFiles)
    } catch (error) {
      console.error('Error loading media files:', error)
      toast.error(tToasts('loadError'))
    } finally {
      setLoading(false)
    }
  }

  // Filter and sort media
  const getFilteredMedia = () => {
    const filtered = mediaFiles.filter(file => {
      // Search filter
      if (searchQuery && !file.name.toLowerCase().includes(searchQuery.toLowerCase())) {
        return false
      }

      // Type filter
      if (typeFilter.length > 0 && !typeFilter.includes(file.type)) {
        return false
      }

      // Tag filter
      if (tagFilter.length > 0) {
        const matchesTag = tagFilter.some(tag => file.tags?.includes(tag))
        if (!matchesTag) return false
      }

      return true
    })

    // Sort
    filtered.sort((a, b) => {
      let comparison = 0
      
      switch (sortBy) {
        case 'date':
          comparison = a.uploadedAt.getTime() - b.uploadedAt.getTime()
          break
        case 'name':
          comparison = a.name.localeCompare(b.name)
          break
        case 'size':
          comparison = a.size - b.size
          break
      }

      return sortOrder === 'asc' ? comparison : -comparison
    })

    return filtered
  }

  const filteredMedia = getFilteredMedia()

  // Pagination calculations
  const totalPages = Math.ceil(filteredMedia.length / itemsPerPage)
  const startIndex = (currentPage - 1) * itemsPerPage
  const endIndex = startIndex + itemsPerPage
  const paginatedMedia = filteredMedia.slice(startIndex, endIndex)

  // Reset to page 1 when filters change or items per page changes
  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, typeFilter, tagFilter, sortBy, sortOrder, itemsPerPage])

  // Handle file upload
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    
    // Validate files
    const validFiles = files.filter(file => {
      const isImage = file.type.startsWith('image/')
      const isVideo = file.type.startsWith('video/')
      const isValidSize = file.size <= 10 * 1024 * 1024 // 10MB

      if (!isImage && !isVideo) {
        toast.error(tToasts('invalidFile', { filename: file.name }))
        return false
      }

      if (!isValidSize) {
        toast.error(tToasts('fileTooLarge', { filename: file.name }))
        return false
      }

      return true
    })

    setSelectedFiles(validFiles)
  }

  const handleUpload = async () => {
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedIn'))
      return
    }

    if (selectedFiles.length === 0) {
      toast.error(tToasts('selectFiles'))
      return
    }

    setUploading(true)
    try {
      toast.info(tToasts('uploading', { count: selectedFiles.length }))
      
      // Parse tags
      const tags = uploadTags
        .split(',')
        .map(tag => tag.trim())
        .filter(tag => tag.length > 0)
      
      // Upload files to Firebase Storage and save metadata to Firestore
      const uploadPromises = selectedFiles.map(async (file) => {
        // Upload to storage
        const url = await StorageService.uploadWorkspaceMedia(workspaceId, file)
        
        // Determine file type
        let fileType: 'image' | 'video' | 'other' = 'other'
        if (file.type.startsWith('image/')) {
          fileType = 'image'
        } else if (file.type.startsWith('video/')) {
          fileType = 'video'
        }
        
        // Save metadata to Firestore
        const token = await user.getIdToken()
        await fetch(`/api/workspace/${workspaceId}/media`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
          },
          body: JSON.stringify({
            url,
            name: file.name,
            type: fileType,
            size: file.size,
            userId: user.uid,
            tags: tags.length > 0 ? tags : []
          })
        })
        
        return url
      })
      
      await Promise.all(uploadPromises)
      
      toast.success(tToasts('uploadSuccess'))
      setSelectedFiles([])
      setUploadTags('')
      setUploadDialogOpen(false)
      
      // Reload media files
      await loadMediaFiles()
    } catch (error) {
      console.error('Error uploading media:', error)
      toast.error(tToasts('uploadError'))
    } finally {
      setUploading(false)
    }
  }

  const handleDelete = async (mediaFile: MediaFile) => {
    if (mediaFile.usedInPosts > 0) {
      toast.error(tToasts('cannotDelete', { count: mediaFile.usedInPosts }))
      return
    }

    try {
      // Delete from Firebase Storage
      await StorageService.deletePostMedia(mediaFile.url)
      
      // Delete from Firestore if it's an uploaded media file
      if (mediaFile.source === 'uploaded') {
        const token = await user?.getIdToken()
        await fetch(`/api/workspace/${workspaceId}/media?mediaId=${mediaFile.id}`, {
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${token}`,
          },
        })
      }
      
      toast.success(tToasts('deleteSuccess'))
      await loadMediaFiles()
    } catch (error) {
      console.error('Error deleting media:', error)
      toast.error(tToasts('deleteError'))
    }
  }

  const getFileIcon = (type: string) => {
    switch (type) {
      case 'image':
        return ImageIcon
      case 'video':
        return FileVideo
      default:
        return File
    }
  }

  const handleDownload = async (mediaFile: MediaFile) => {
    try {
      toast.info(tToasts('downloadPreparing'))
      
      // Use server-side download proxy to force download
      const downloadUrl = `/api/workspace/${workspaceId}/media/download?mediaId=${encodeURIComponent(mediaFile.id)}`
      
      // Fetch the file to monitor progress
      const response = await fetch(downloadUrl)
      
      if (!response.ok) {
        throw new Error('Download failed')
      }
      
      // Get the blob
      const blob = await response.blob()
      
      // Create a download link with the blob
      const blobUrl = window.URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = blobUrl
      link.download = mediaFile.name
      link.style.display = 'none'
      document.body.appendChild(link)
      link.click()
      
      // Cleanup
      setTimeout(() => {
        document.body.removeChild(link)
        window.URL.revokeObjectURL(blobUrl)
      }, 100)
      
      // Show success after download completes
      toast.success(tToasts('downloadSuccess'))
    } catch (error) {
      console.error('Error downloading file:', error)
      toast.error(tToasts('downloadError'))
    }
  }

  // Get all unique tags from media files
  const getAllTags = () => {
    const tagsSet = new Set<string>()
    mediaFiles.forEach(file => {
      if (file.tags) {
        file.tags.forEach(tag => tagsSet.add(tag))
      }
    })
    return Array.from(tagsSet).sort()
  }

  if (!currentWorkspace) {
    return <BrandedLoading variant="inline" />
  }

  return (
    <div className="flex-1 overflow-auto bg-white dark:bg-background">
      <div className="max-w-[1600px] mx-auto py-6 md:py-8">
        {/* Header */}
        <PageHeader
          title={t('title')}
          subtitle={t('subtitle', { workspace: currentWorkspace.name })}
          icon={ImageIcon}
          action={
            <CorporateButton 
              onClick={() => setUploadDialogOpen(true)}
            >
              <Upload className="w-4 h-4 mr-2" />
              {t('uploadMedia')}
            </CorporateButton>
          }
        />

        {/* Filters */}
        <FiltersSearch
          searchPlaceholder={t('searchPlaceholder')}
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          customFilters={[
            {
              label: tFilters('type'),
              allLabel: tFilters('allType'),
              options: [
                { value: 'image', label: tFilters('image') },
                { value: 'video', label: tFilters('video') },
                { value: 'other', label: tFilters('other') },
              ],
              selected: typeFilter,
              onSelectionChange: setTypeFilter,
            },
            {
              label: tFilters('tags'),
              allLabel: tFilters('allTags'),
              options: getAllTags().map(tag => ({ value: tag, label: tag })),
              selected: tagFilter,
              onSelectionChange: setTagFilter,
            },
          ]}
          sortOptions={[
            { value: 'date-desc', label: tSort('dateNewest') },
            { value: 'date-asc', label: tSort('dateOldest') },
            { value: 'name-asc', label: tSort('nameAZ') },
            { value: 'name-desc', label: tSort('nameZA') },
          ]}
          sortValue={`${sortBy}-${sortOrder}`}
          sortByLabel={tSort('sortBy')}
          onSortChange={(value) => {
            const [field, order] = value.split('-')
            setSortBy(field as 'date' | 'name' | 'size')
            setSortOrder(order as 'asc' | 'desc')
          }}
          hideSearchBar={true}
          hideTitle={true}
          selectedLabel={t('selected')}
          className="mb-6"
        />

        {/* Media Grid */}
        {loading ? (
          <BrandedLoading variant="inline" message={t('loading')} />
        ) : filteredMedia.length > 0 ? (
          <>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {paginatedMedia.map((file) => {
              const Icon = getFileIcon(file.type)
              
              return (
                <Card 
                  key={file.id} 
                  className="border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter overflow-hidden group cursor-pointer hover:shadow-lg transition-shadow"
                  onClick={() => {
                    // Open preview dialog directly, like in posts table
                    setPreviewMediaUrls([file.url])
                    setPreviewMediaIndex(0)
                  }}
                >
                  <div className="relative aspect-square bg-gray-100 dark:bg-muted flex items-center justify-center overflow-hidden">
                    {file.type === 'image' ? (
                      (() => {
                        // Check if it's already a proxy URL (old records)
                        const isProxyUrl = file.url.includes('/api/image/proxy-external') || file.url.includes('/api/image/proxy');
                        // Check if it's a Firebase Storage URL
                        const isFirebaseStorage = file.url.includes('firebasestorage.googleapis.com');
                        
                        let imageUrl: string;
                        if (isProxyUrl) {
                          // Old proxy URL - use as-is (proxy endpoint will handle nested URLs)
                          imageUrl = file.url.startsWith('http') ? file.url : `/${file.url}`;
                        } else if (isFirebaseStorage) {
                          // Direct Firebase Storage URL - wrap in proxy
                          imageUrl = `/api/image/proxy?url=${encodeURIComponent(file.url)}`;
                        } else {
                          // Other URL - use as-is
                          imageUrl = file.url;
                        }
                        
                        return (
                          <Image 
                            src={imageUrl} 
                            alt={file.name}
                            fill
                            className="object-contain"
                            unoptimized
                            onError={(e) => {
                              // Fallback if image fails to load
                              const target = e.target as HTMLImageElement;
                              target.style.display = 'none';
                            }}
                          />
                        );
                      })()
                    ) : file.type === 'video' ? (
                      (() => {
                        // Check if it's already a proxy URL (old records)
                        const isProxyUrl = file.url.includes('/api/image/proxy-external') || file.url.includes('/api/image/proxy');
                        // Check if it's a Firebase Storage URL
                        const isFirebaseStorage = file.url.includes('firebasestorage.googleapis.com');
                        
                        let videoUrl: string;
                        if (isProxyUrl) {
                          // Old proxy URL - use as-is (proxy endpoint will handle nested URLs)
                          videoUrl = file.url.startsWith('http') ? file.url : `/${file.url}`;
                        } else if (isFirebaseStorage) {
                          // Direct Firebase Storage URL - wrap in proxy
                          videoUrl = `/api/image/proxy?url=${encodeURIComponent(file.url)}`;
                        } else {
                          // Other URL - use as-is
                          videoUrl = file.url;
                        }
                        
                        return (
                          <video
                            src={videoUrl}
                            className="w-full h-full object-cover"
                            preload="metadata"
                            muted
                            playsInline
                            autoPlay
                            loop
                            onError={(e) => {
                              // Fallback if video fails to load
                              const target = e.target as HTMLVideoElement;
                              target.style.display = 'none';
                            }}
                          >
                            <source src={videoUrl} type="video/mp4" />
                          </video>
                        );
                      })()
                    ) : (
                      <Icon className="w-16 h-16 text-gray-400 dark:text-muted-foreground" />
                    )}
                    
                    {/* Overlay on hover */}
                    <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-white hover:bg-white/20"
                        onClick={(e) => {
                          e.stopPropagation()
                          handleDownload(file)
                        }}
                        title={tActions('titleDownload')}
                      >
                        <Download className="h-4 w-4" />
                      </Button>
                      {file.usedInPosts === 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-white hover:bg-white/20"
                          onClick={(e) => {
                            e.stopPropagation()
                            handleDelete(file)
                          }}
                          title={tActions('titleDelete')}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                  
                  <CardContent className="p-3">
                    <p className="text-sm font-medium text-palette-navy dark:text-palette-cream truncate mb-1">
                      {file.name}
                    </p>
                    <div className="flex items-center justify-between text-xs text-gray-500 dark:text-muted-foreground mb-2">
                      <span className="capitalize">{file.type === 'image' ? tFilters('image') : file.type === 'video' ? tFilters('video') : tFilters('other')}</span>
                      {file.usedInPosts > 0 && (
                        <Badge variant="secondary" className="text-xs">
                          {tBadge('usedIn', { count: file.usedInPosts })}
                        </Badge>
                      )}
                    </div>
                    {file.tags && file.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {file.tags.slice(0, 2).map((tag, idx) => (
                          <Badge key={idx} variant="outline" className="text-xs bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700">
                            {tag}
                          </Badge>
                        ))}
                        {file.tags.length > 2 && (
                          <Badge variant="outline" className="text-xs bg-gray-50 dark:bg-muted text-gray-600 dark:text-muted-foreground border-gray-300 dark:border-palette-cream/10">
                            +{file.tags.length - 2}
                          </Badge>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )
            })}
            </div>

            {/* Pagination */}
            {!loading && filteredMedia.length > 0 && (
              <div className="mt-6 flex items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="text-sm text-gray-700 dark:text-palette-cream font-medium whitespace-nowrap">
                    {tPagination('showing')} <span className="text-palette-navy dark:text-palette-cream font-semibold">{startIndex + 1}</span> {tPagination('to')} <span className="text-palette-navy dark:text-palette-cream font-semibold">{Math.min(endIndex, filteredMedia.length)}</span> {tPagination('of')} <span className="text-palette-navy dark:text-palette-cream font-semibold">{filteredMedia.length}</span> {filteredMedia.length === 1 ? tPagination('item') : tPagination('items')}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm text-gray-600 dark:text-muted-foreground whitespace-nowrap">{tPagination('itemsPerPage')}</span>
                    <Select value={itemsPerPage.toString()} onValueChange={(value) => setItemsPerPage(Number(value))}>
                      <SelectTrigger className="w-20 h-8 text-sm border-gray-300 dark:border-palette-cream/10 hover:border-gray-400 dark:hover:border-border transition-colors">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="25">25</SelectItem>
                        <SelectItem value="50">50</SelectItem>
                        <SelectItem value="100">100</SelectItem>
                        <SelectItem value="200">200</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {totalPages > 1 && (
                  <div className="flex items-center">
                    <Pagination>
                      <PaginationContent>
                        <PaginationItem>
                          <PaginationPrevious
                            href="#"
                            onClick={(e) => {
                              e.preventDefault()
                              if (currentPage > 1) setCurrentPage(currentPage - 1)
                            }}
                            className={currentPage === 1 ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                          />
                        </PaginationItem>
                        
                        {(() => {
                          const pages: (number | 'ellipsis')[] = []
                          
                          // Always show first page
                          pages.push(1)
                          
                          // Add ellipsis if there's a gap after page 1
                          if (currentPage > 3) {
                            pages.push('ellipsis')
                          }
                          
                          // Add pages around current page
                          for (let i = Math.max(2, currentPage - 1); i <= Math.min(totalPages - 1, currentPage + 1); i++) {
                            if (i !== 1 && i !== totalPages) {
                              pages.push(i)
                            }
                          }
                          
                          // Add ellipsis if there's a gap before last page
                          if (currentPage < totalPages - 2) {
                            pages.push('ellipsis')
                          }
                          
                          // Always show last page (if more than 1 page)
                          if (totalPages > 1) {
                            pages.push(totalPages)
                          }
                          
                          // Remove duplicates
                          const uniquePages: (number | 'ellipsis')[] = []
                          let lastWasEllipsis = false
                          pages.forEach((page) => {
                            if (page === 'ellipsis') {
                              if (!lastWasEllipsis) {
                                uniquePages.push('ellipsis')
                                lastWasEllipsis = true
                              }
                            } else {
                              if (!uniquePages.includes(page)) {
                                uniquePages.push(page)
                                lastWasEllipsis = false
                              }
                            }
                          })
                          
                          return uniquePages.map((page, idx) => {
                            if (page === 'ellipsis') {
                              return (
                                <PaginationItem key={`ellipsis-${idx}`}>
                                  <PaginationEllipsis />
                                </PaginationItem>
                              )
                            }
                            return (
                              <PaginationItem key={page}>
                                <PaginationLink
                                  href="#"
                                  onClick={(e) => {
                                    e.preventDefault()
                                    setCurrentPage(page)
                                  }}
                                  isActive={currentPage === page}
                                  className={cn(
                                    "cursor-pointer",
                                    currentPage === page 
                                      ? "bg-gray-200 dark:bg-muted text-gray-900 dark:text-palette-cream border-0 shadow-sm hover:bg-gray-300 dark:hover:bg-muted/80 font-semibold" 
                                      : "hover:bg-gray-100 dark:hover:bg-muted"
                                  )}
                                >
                                  {page}
                                </PaginationLink>
                              </PaginationItem>
                            )
                          })
                        })()}
                        
                        <PaginationItem>
                          <PaginationNext
                            href="#"
                            onClick={(e) => {
                              e.preventDefault()
                              if (currentPage < totalPages) setCurrentPage(currentPage + 1)
                            }}
                            className={currentPage === totalPages ? 'pointer-events-none opacity-50' : 'cursor-pointer'}
                          />
                        </PaginationItem>
                      </PaginationContent>
                    </Pagination>
                  </div>
                )}
              </div>
            )}
          </>
        ) : (
          <EmptyState
            icon={ImageIcon}
            title={
              searchQuery || typeFilter.length > 0
                ? tEmpty('noMatches')
                : tEmpty('noMedia')
            }
            description={
              searchQuery || typeFilter.length > 0
                ? tEmpty('noMatchesDescription')
                : tEmpty('noMediaDescription')
            }
            action={
              !searchQuery && typeFilter.length === 0
                ? {
                    label: tEmpty('uploadFirst'),
                    onClick: () => setUploadDialogOpen(true),
                    icon: Upload,
                  }
                : undefined
            }
          />
        )}
      </div>

      {/* Upload Dialog */}
      <Dialog open={uploadDialogOpen} onOpenChange={setUploadDialogOpen}>
        <DialogContent className="bg-white dark:bg-palette-dark border-gray-300 dark:border-border">
          <DialogHeader>
            <DialogTitle className="text-palette-navy dark:text-palette-cream">{tUpload('title')}</DialogTitle>
            <DialogDescription>
              {tUpload('description')}
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            <div>
              <Label htmlFor="media-upload" className="text-palette-navy dark:text-palette-cream mb-2 block">
                {tUpload('selectFiles')}
              </Label>
              <Input
                id="media-upload"
                type="file"
                multiple
                accept="image/jpeg,image/jpg,image/png,image/gif,image/avif,image/apng,video/*"
                onChange={handleFileSelect}
                className="border-gray-300 dark:border-border"
              />
            </div>

            <div>
              <Label htmlFor="tags" className="text-palette-navy dark:text-palette-cream mb-2 block">
                {tUpload('tags')}
              </Label>
              <Input
                id="tags"
                type="text"
                value={uploadTags}
                onChange={(e) => setUploadTags(e.target.value)}
                placeholder={tUpload('tagsPlaceholder')}
                className="border-gray-300 dark:border-border"
              />
              <p className="text-xs text-gray-500 dark:text-muted-foreground mt-1">
                {tUpload('tagsHelp')}
              </p>
            </div>

            {selectedFiles.length > 0 && (
              <div className="space-y-2">
                <Label className="text-palette-navy dark:text-palette-cream">{tUpload('selectedFiles', { count: selectedFiles.length })}</Label>
                <div className="max-h-48 overflow-y-auto space-y-2">
                  {selectedFiles.map((file, index) => (
                    <div key={index} className="flex items-center justify-between p-2 bg-gray-50 dark:bg-muted rounded border border-gray-200 dark:border-border">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        {file.type.startsWith('image/') ? (
                          <ImageIcon className="h-4 w-4 text-blue-600 dark:text-blue-400 flex-shrink-0" />
                        ) : (
                          <FileVideo className="h-4 w-4 text-purple-600 dark:text-purple-400 flex-shrink-0" />
                        )}
                        <span className="text-sm text-palette-navy dark:text-palette-cream truncate">{file.name}</span>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedFiles(selectedFiles.filter((_, i) => i !== index))}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setUploadDialogOpen(false)
                setSelectedFiles([])
                setUploadTags('')
              }}
              disabled={uploading}
              className="border-gray-300 dark:border-border"
            >
              {tUpload('cancel')}
            </Button>
            <CorporateButton
              onClick={handleUpload}
              disabled={uploading || selectedFiles.length === 0}
              loading={uploading}
            >
              {uploading ? tUpload('uploading') : tUpload('uploadFiles')}
            </CorporateButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Media Dialog - Details Only */}
      {selectedMedia && (
        <Dialog open={viewDialogOpen} onOpenChange={setViewDialogOpen}>
          <DialogContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 max-w-3xl">
            <DialogHeader>
              <DialogTitle className="text-palette-navy dark:text-palette-cream">{tDetails('title')}</DialogTitle>
            </DialogHeader>
            
            <div className="space-y-4 py-4">
              {/* Details */}
              <div className="space-y-3">
                <div>
                  <Label className="text-sm text-gray-500 dark:text-muted-foreground">{tDetails('filename')}</Label>
                  <p className="text-palette-navy dark:text-palette-cream font-medium">{selectedMedia.name}</p>
                </div>
                
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-sm text-gray-500 dark:text-muted-foreground">{tDetails('type')}</Label>
                    <p className="text-palette-navy dark:text-palette-cream font-medium capitalize">{selectedMedia.type === 'image' ? tFilters('image') : selectedMedia.type === 'video' ? tFilters('video') : tFilters('other')}</p>
                  </div>
                  
                  <div>
                    <Label className="text-sm text-gray-500 dark:text-muted-foreground">{tDetails('usedInPosts')}</Label>
                    <p className="text-palette-navy dark:text-palette-cream font-medium">{selectedMedia.usedInPosts} {selectedMedia.usedInPosts === 1 ? tDetails('post') : tDetails('posts')}</p>
                  </div>
                </div>

                <div>
                  <Label className="text-sm text-gray-500 dark:text-muted-foreground">{tDetails('uploaded')}</Label>
                  <p className="text-palette-navy dark:text-palette-cream font-medium">
                    {selectedMedia.uploadedAt.toLocaleDateString(locale, { 
                      weekday: 'long', 
                      year: 'numeric', 
                      month: 'long', 
                      day: 'numeric' 
                    })}
                  </p>
                </div>

                {selectedMedia.tags && selectedMedia.tags.length > 0 && (
                  <div>
                    <Label className="text-sm text-gray-500 dark:text-muted-foreground">{tDetails('tags')}</Label>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {selectedMedia.tags.map((tag, idx) => (
                        <Badge key={idx} variant="outline" className="bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <DialogFooter className="gap-2">
              <Button
                variant="outline"
                onClick={() => handleDownload(selectedMedia)}
                className="border-gray-300 dark:border-palette-cream/10"
              >
                <Download className="h-4 w-4 mr-2" />
                {tDetails('download')}
              </Button>
              
              {selectedMedia.usedInPosts === 0 && (
                <Button
                  variant="destructive"
                  onClick={async () => {
                    await handleDelete(selectedMedia)
                    setViewDialogOpen(false)
                  }}
                  className="bg-red-600 hover:bg-red-700"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  {tDetails('delete')}
                </Button>
              )}
              
              <Button
                onClick={() => setViewDialogOpen(false)}
                className="bg-palette-orange hover:bg-palette-orange/90"
              >
                {tDetails('close')}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* Media Preview Dialog */}
      {previewMediaUrls && previewMediaUrls.length > 0 && (
        <MediaPreviewDialog
          mediaUrls={previewMediaUrls}
          initialIndex={previewMediaIndex}
          open={!!previewMediaUrls}
          onOpenChange={(open) => !open && setPreviewMediaUrls(null)}
        />
      )}
    </div>
  )
}

