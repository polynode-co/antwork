'use client'

import React, { useState, useEffect } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Image from 'next/image'
import { useWorkspace } from '@/contexts/workspace-context'
import { useAuth } from '@/components/auth/auth-context'
import { 
  ArrowLeft, 
  Image as ImageIcon, 
  Upload, 
  Trash2,
  Search,
  Filter,
  Download,
  X,
  FileVideo,
  File,
  Check
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { CorporateButton } from '@/components/ui/corporate-button'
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
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'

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
  const params = useParams()
  const router = useRouter()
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
  const [selectedMedia, setSelectedMedia] = useState<MediaFile | null>(null)
  const [viewDialogOpen, setViewDialogOpen] = useState(false)
  const [uploadTags, setUploadTags] = useState<string>('')
  const [tagFilter, setTagFilter] = useState<string[]>([])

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
      const response = await fetch(`/api/workspace/${workspaceId}/media`)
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
      toast.error('Failed to load media files')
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

  // Handle file upload
  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || [])
    
    // Validate files
    const validFiles = files.filter(file => {
      const isImage = file.type.startsWith('image/')
      const isVideo = file.type.startsWith('video/')
      const isValidSize = file.size <= 10 * 1024 * 1024 // 10MB

      if (!isImage && !isVideo) {
        toast.error(`${file.name} is not a valid image or video file`)
        return false
      }

      if (!isValidSize) {
        toast.error(`${file.name} exceeds 10MB size limit`)
        return false
      }

      return true
    })

    setSelectedFiles(validFiles)
  }

  const handleUpload = async () => {
    if (!user?.uid) {
      toast.error('You must be logged in to upload media')
      return
    }

    if (selectedFiles.length === 0) {
      toast.error('Please select files to upload')
      return
    }

    setUploading(true)
    try {
      toast.info(`Uploading ${selectedFiles.length} file(s)...`)
      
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
        await fetch(`/api/workspace/${workspaceId}/media`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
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
      
      toast.success('Media uploaded successfully!')
      setSelectedFiles([])
      setUploadTags('')
      setUploadDialogOpen(false)
      
      // Reload media files
      await loadMediaFiles()
    } catch (error) {
      console.error('Error uploading media:', error)
      toast.error('Failed to upload media files')
    } finally {
      setUploading(false)
    }
  }

  const handleDelete = async (mediaFile: MediaFile) => {
    if (mediaFile.usedInPosts > 0) {
      toast.error(`Cannot delete media used in ${mediaFile.usedInPosts} post(s)`)
      return
    }

    try {
      // Delete from Firebase Storage
      await StorageService.deletePostMedia(mediaFile.url)
      
      // Delete from Firestore if it's an uploaded media file
      if (mediaFile.source === 'uploaded') {
        await fetch(`/api/workspace/${workspaceId}/media?mediaId=${mediaFile.id}`, {
          method: 'DELETE'
        })
      }
      
      toast.success('Media deleted successfully')
      await loadMediaFiles()
    } catch (error) {
      console.error('Error deleting media:', error)
      toast.error('Failed to delete media')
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
      toast.info('Preparing download...')
      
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
      toast.success('Download completed!')
    } catch (error) {
      console.error('Error downloading file:', error)
      toast.error('Failed to download file')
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
    return (
      <div className="flex items-center justify-center h-full">
        <BrandedLoading />
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Header */}
        <div className="mb-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/dashboard`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Dashboard
          </Button>

          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-palette-navy/5">
                <ImageIcon className="w-8 h-8 text-palette-navy" />
              </div>
              <div>
                <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Media Library</h1>
                <p className="text-palette-navy/60 text-lg">
                  Manage media files for {currentWorkspace.name}
                </p>
              </div>
            </div>
            <CorporateButton 
              onClick={() => setUploadDialogOpen(true)}
            >
              <Upload className="w-4 h-4 mr-2" />
              Upload Media
            </CorporateButton>
          </div>
        </div>

        {/* Stats Overview */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-8">
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-palette-cream rounded-lg flex items-center justify-center">
                  <ImageIcon className="h-6 w-6 text-palette-navy" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">
                    {mediaFiles.length}
                  </p>
                  <p className="text-sm text-gray-500">Total Media</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-blue-50 rounded-lg flex items-center justify-center">
                  <ImageIcon className="h-6 w-6 text-blue-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">
                    {mediaFiles.filter(f => f.type === 'image').length}
                  </p>
                  <p className="text-sm text-gray-500">Images</p>
                </div>
              </div>
            </CardContent>
          </Card>
          
          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-purple-50 rounded-lg flex items-center justify-center">
                  <FileVideo className="h-6 w-6 text-purple-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">
                    {mediaFiles.filter(f => f.type === 'video').length}
                  </p>
                  <p className="text-sm text-gray-500">Videos</p>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card className="border-gray-300 bg-white">
            <CardContent className="pt-6">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-green-50 rounded-lg flex items-center justify-center">
                  <Check className="h-6 w-6 text-green-600" />
                </div>
                <div>
                  <p className="text-2xl font-bold text-palette-navy">
                    {mediaFiles.filter(f => f.usedInPosts > 0).length}
                  </p>
                  <p className="text-sm text-gray-500">In Use</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filters and Search */}
        <Card className="mb-6 border-gray-300 bg-white">
          <CardHeader>
            <CardTitle className="text-lg text-palette-navy flex items-center gap-2">
              <Filter className="h-5 w-5" />
              Filters & Search
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Search Bar */}
            <div className="relative">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
              <Input
                placeholder="Search media by filename..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10 border-gray-300"
              />
            </div>

            {/* Filter Controls */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="text-sm font-medium text-gray-700 mb-2 block">Type</label>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="w-full justify-start border-gray-300 bg-white">
                      {typeFilter.length === 0 ? 'All Types' : `${typeFilter.length} selected`}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="bg-white border-gray-300 min-w-[200px]">
                    {['image', 'video', 'other'].map((type) => {
                      const isSelected = typeFilter.includes(type)
                      return (
                        <DropdownMenuItem
                          key={type}
                          onClick={(e) => {
                            e.preventDefault()
                            if (isSelected) {
                              setTypeFilter(typeFilter.filter(t => t !== type))
                            } else {
                              setTypeFilter([...typeFilter, type])
                            }
                          }}
                          className="cursor-pointer flex items-center justify-between"
                        >
                          <Label className="cursor-pointer capitalize">{type}</Label>
                          {isSelected && <Check className="h-4 w-4 text-palette-navy" />}
                        </DropdownMenuItem>
                      )
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div>
                <label className="text-sm font-medium text-gray-700 mb-2 block">Tags</label>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" className="w-full justify-start border-gray-300 bg-white">
                      {tagFilter.length === 0 ? 'All Tags' : `${tagFilter.length} selected`}
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="bg-white border-gray-300 min-w-[200px] max-h-[300px] overflow-y-auto">
                    {getAllTags().length === 0 ? (
                      <div className="px-2 py-4 text-sm text-gray-500 text-center">
                        No tags yet
                      </div>
                    ) : (
                      getAllTags().map((tag) => {
                        const isSelected = tagFilter.includes(tag)
                        return (
                          <DropdownMenuItem
                            key={tag}
                            onClick={(e) => {
                              e.preventDefault()
                              if (isSelected) {
                                setTagFilter(tagFilter.filter(t => t !== tag))
                              } else {
                                setTagFilter([...tagFilter, tag])
                              }
                            }}
                            className="cursor-pointer flex items-center justify-between"
                          >
                            <Label className="cursor-pointer">{tag}</Label>
                            {isSelected && <Check className="h-4 w-4 text-palette-navy" />}
                          </DropdownMenuItem>
                        )
                      })
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div>
                <label className="text-sm font-medium text-gray-700 mb-2 block">Sort By</label>
                <Select value={`${sortBy}-${sortOrder}`} onValueChange={(value) => {
                  const [field, order] = value.split('-')
                  setSortBy(field as 'date' | 'name' | 'size')
                  setSortOrder(order as 'asc' | 'desc')
                }}>
                  <SelectTrigger className="border-gray-300">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="date-desc">Date (Newest)</SelectItem>
                    <SelectItem value="date-asc">Date (Oldest)</SelectItem>
                    <SelectItem value="name-asc">Name (A-Z)</SelectItem>
                    <SelectItem value="name-desc">Name (Z-A)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="flex items-end">
                <Button
                  variant="outline"
                  onClick={() => {
                    setSearchQuery('')
                    setTypeFilter([])
                    setTagFilter([])
                  }}
                  className="w-full border-gray-300"
                >
                  Clear Filters
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Media Grid */}
        {loading ? (
          <div className="flex items-center justify-center py-12">
            <BrandedLoading />
          </div>
        ) : filteredMedia.length > 0 ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
            {filteredMedia.map((file) => {
              const Icon = getFileIcon(file.type)
              
              return (
                <Card 
                  key={file.id} 
                  className="border-gray-300 bg-white overflow-hidden group cursor-pointer hover:shadow-lg transition-shadow"
                  onClick={() => {
                    setSelectedMedia(file)
                    setViewDialogOpen(true)
                  }}
                >
                  <div className="relative aspect-square bg-gray-100 flex items-center justify-center overflow-hidden">
                    {file.type === 'image' ? (
                      <Image 
                        src={file.url} 
                        alt={file.name}
                        fill
                        className="object-cover"
                        unoptimized
                      />
                    ) : (
                      <Icon className="w-16 h-16 text-gray-400" />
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
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                  
                  <CardContent className="p-3">
                    <p className="text-sm font-medium text-palette-navy truncate mb-1">
                      {file.name}
                    </p>
                    <div className="flex items-center justify-between text-xs text-gray-500 mb-2">
                      <span className="capitalize">{file.type}</span>
                      {file.usedInPosts > 0 && (
                        <Badge variant="secondary" className="text-xs">
                          Used in {file.usedInPosts}
                        </Badge>
                      )}
                    </div>
                    {file.tags && file.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {file.tags.slice(0, 2).map((tag, idx) => (
                          <Badge key={idx} variant="outline" className="text-xs bg-blue-50 text-blue-700 border-blue-300">
                            {tag}
                          </Badge>
                        ))}
                        {file.tags.length > 2 && (
                          <Badge variant="outline" className="text-xs bg-gray-50 text-gray-600 border-gray-300">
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
        ) : (
          <Card className="border-gray-300 bg-white">
            <CardContent className="flex flex-col items-center justify-center py-12">
              <div className="w-16 h-16 bg-palette-gold/10 rounded-full flex items-center justify-center mb-4">
                <ImageIcon className="h-8 w-8 text-palette-gold" />
              </div>
              <h3 className="text-lg font-semibold text-palette-navy mb-2">
                {searchQuery || typeFilter.length > 0 ? 'No media matches your filters' : 'No media files yet'}
              </h3>
              <p className="text-palette-navy/60 text-sm text-center max-w-sm mb-6">
                {searchQuery || typeFilter.length > 0
                  ? 'Try adjusting your filters or search terms'
                  : 'Upload your first media file to get started'}
              </p>
              {(!searchQuery && typeFilter.length === 0) && (
                <CorporateButton 
                  onClick={() => setUploadDialogOpen(true)}
                >
                  <Upload className="w-4 h-4 mr-2" />
                  Upload First Media
                </CorporateButton>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Upload Dialog */}
      <Dialog open={uploadDialogOpen} onOpenChange={setUploadDialogOpen}>
        <DialogContent className="bg-white border-gray-300">
          <DialogHeader>
            <DialogTitle className="text-palette-navy">Upload Media Files</DialogTitle>
            <DialogDescription>
              Upload images and videos to your media library (max 10MB per file)
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            <div>
              <Label htmlFor="media-upload" className="text-palette-navy mb-2 block">
                Select Files
              </Label>
              <Input
                id="media-upload"
                type="file"
                multiple
                accept="image/*,video/*"
                onChange={handleFileSelect}
                className="border-gray-300"
              />
            </div>

            <div>
              <Label htmlFor="tags" className="text-palette-navy mb-2 block">
                Tags (optional)
              </Label>
              <Input
                id="tags"
                type="text"
                value={uploadTags}
                onChange={(e) => setUploadTags(e.target.value)}
                placeholder="e.g., product, campaign, social"
                className="border-gray-300"
              />
              <p className="text-xs text-gray-500 mt-1">
                Separate multiple tags with commas
              </p>
            </div>

            {selectedFiles.length > 0 && (
              <div className="space-y-2">
                <Label className="text-palette-navy">Selected Files ({selectedFiles.length})</Label>
                <div className="max-h-48 overflow-y-auto space-y-2">
                  {selectedFiles.map((file, index) => (
                    <div key={index} className="flex items-center justify-between p-2 bg-gray-50 rounded border border-gray-200">
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        {file.type.startsWith('image/') ? (
                          <ImageIcon className="h-4 w-4 text-blue-600 flex-shrink-0" />
                        ) : (
                          <FileVideo className="h-4 w-4 text-purple-600 flex-shrink-0" />
                        )}
                        <span className="text-sm text-palette-navy truncate">{file.name}</span>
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
              className="border-gray-300"
            >
              Cancel
            </Button>
            <CorporateButton
              onClick={handleUpload}
              disabled={uploading || selectedFiles.length === 0}
              loading={uploading}
            >
              {uploading ? 'Uploading...' : 'Upload Files'}
            </CorporateButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Media Dialog */}
      {selectedMedia && (
        <Dialog open={viewDialogOpen} onOpenChange={setViewDialogOpen}>
          <DialogContent className="bg-white border-gray-300 max-w-3xl">
            <DialogHeader>
              <DialogTitle className="text-palette-navy">Media Details</DialogTitle>
            </DialogHeader>
            
            <div className="space-y-4 py-4">
              {/* Preview */}
              <div className="relative aspect-video bg-gray-100 rounded-lg overflow-hidden flex items-center justify-center">
                {selectedMedia.type === 'image' ? (
                  <div className="relative w-full h-full">
                    <Image 
                      src={selectedMedia.url} 
                      alt={selectedMedia.name}
                      fill
                      className="object-contain"
                      unoptimized
                    />
                  </div>
                ) : selectedMedia.type === 'video' ? (
                  <video 
                    src={selectedMedia.url} 
                    controls
                    className="max-w-full max-h-full"
                  />
                ) : (
                  <File className="w-24 h-24 text-gray-400" />
                )}
              </div>

              {/* Details */}
              <div className="space-y-3">
                <div>
                  <Label className="text-sm text-gray-500">Filename</Label>
                  <p className="text-palette-navy font-medium">{selectedMedia.name}</p>
                </div>
                
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <Label className="text-sm text-gray-500">Type</Label>
                    <p className="text-palette-navy font-medium capitalize">{selectedMedia.type}</p>
                  </div>
                  
                  <div>
                    <Label className="text-sm text-gray-500">Used in Posts</Label>
                    <p className="text-palette-navy font-medium">{selectedMedia.usedInPosts} post(s)</p>
                  </div>
                </div>

                <div>
                  <Label className="text-sm text-gray-500">Uploaded</Label>
                  <p className="text-palette-navy font-medium">
                    {selectedMedia.uploadedAt.toLocaleDateString('en-US', { 
                      weekday: 'long', 
                      year: 'numeric', 
                      month: 'long', 
                      day: 'numeric' 
                    })}
                  </p>
                </div>

                {selectedMedia.tags && selectedMedia.tags.length > 0 && (
                  <div>
                    <Label className="text-sm text-gray-500">Tags</Label>
                    <div className="flex flex-wrap gap-2 mt-1">
                      {selectedMedia.tags.map((tag, idx) => (
                        <Badge key={idx} variant="outline" className="bg-blue-50 text-blue-700 border-blue-300">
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
                className="border-gray-300"
              >
                <Download className="h-4 w-4 mr-2" />
                Download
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
                  Delete
                </Button>
              )}
              
              <Button
                onClick={() => setViewDialogOpen(false)}
                className="bg-palette-navy hover:bg-palette-navy/90"
              >
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

