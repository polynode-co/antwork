'use client'

import React, { useState, useEffect } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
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
  UserCheck
} from 'lucide-react'
import Image from 'next/image'
import { UserService } from '@/services/user-service'

interface PostPreviewDialogProps {
  post: ScheduledPost | null
  campaign?: Campaign
  open: boolean
  onOpenChange: (open: boolean) => void
  onEdit?: () => void
  onDelete?: () => void
}

export function PostPreviewDialog({ 
  post, 
  campaign, 
  open, 
  onOpenChange,
  onEdit,
  onDelete 
}: PostPreviewDialogProps) {
  const [userNames, setUserNames] = useState<Record<string, string>>({})
  const [loadingUsers, setLoadingUsers] = useState(false)

  // Fetch user names when post changes
  useEffect(() => {
    if (!post) return

    const fetchUserNames = async () => {
      setLoadingUsers(true)
      try {
        const userIds = [post.createdBy, post.updatedBy].filter(Boolean)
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
  }, [post])

  if (!post) return null

  const platformIcons: Record<string, string> = {
    x: '𝕏',
    linkedin: 'in',
    facebook: 'f',
    threads: '@'
  }

  const platformNames: Record<string, string> = {
    x: 'X (Twitter)',
    linkedin: 'LinkedIn',
    facebook: 'Facebook',
    threads: 'Threads'
  }

  const platformColors: Record<string, string> = {
    x: 'bg-gray-900',
    linkedin: 'bg-[#0A66C2]',
    facebook: 'bg-[#1877F2]',
    threads: 'bg-gray-900'
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'scheduled':
        return <Clock className="h-5 w-5 text-green-600" />
      case 'published':
        return <CheckCircle2 className="h-5 w-5 text-gray-600" />
      case 'failed':
        return <AlertCircle className="h-5 w-5 text-red-600" />
      case 'draft':
        return <Archive className="h-5 w-5 text-blue-600" />
      default:
        return <FileText className="h-5 w-5 text-gray-600" />
    }
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'scheduled':
        return 'bg-green-50 text-green-700 border-green-200'
      case 'published':
        return 'bg-gray-50 text-gray-700 border-gray-200'
      case 'failed':
        return 'bg-red-50 text-red-700 border-red-200'
      case 'draft':
        return 'bg-blue-50 text-blue-700 border-blue-200'
      default:
        return 'bg-gray-50 text-gray-700 border-gray-200'
    }
  }

  const isPastDate = post.scheduledFor <= new Date()

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto bg-white">
        <DialogHeader>
          <div className="flex items-center justify-between">
            <DialogTitle className="text-2xl font-bold text-palette-navy flex items-center gap-3">
              {getStatusIcon(post.status)}
              Post Preview
            </DialogTitle>
            <div className="flex items-center gap-2">
              {onEdit && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={onEdit}
                  className="border-gray-300"
                >
                  <Edit className="h-4 w-4 mr-2" />
                  Edit
                </Button>
              )}
              {onDelete && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={onDelete}
                  className="bg-red-600 hover:bg-red-700"
                >
                  <Trash2 className="h-4 w-4 mr-2" />
                  Delete
                </Button>
              )}
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-6 mt-4">
          {/* Status Badge */}
          <div className="flex items-center gap-3">
            <Badge 
              variant="outline" 
              className={`text-sm px-3 py-1 ${getStatusColor(post.status)}`}
            >
              {post.status.charAt(0).toUpperCase() + post.status.slice(1)}
            </Badge>
            {isPastDate && post.status === 'scheduled' && (
              <Badge variant="outline" className="text-sm px-3 py-1 bg-amber-50 text-amber-700 border-amber-200">
                Past Due
              </Badge>
            )}
          </div>

          {/* Campaign Info */}
          {campaign && (
            <div className="flex items-center gap-3 p-4 bg-gradient-to-r from-palette-cream/30 to-transparent rounded-lg border border-gray-200">
              <Target className="h-5 w-5 text-palette-navy flex-shrink-0" />
              <div>
                <p className="text-xs font-medium text-gray-500">Campaign</p>
                <p className="text-sm font-semibold text-palette-navy">{campaign.name}</p>
              </div>
            </div>
          )}

          {/* Date & Time */}
          <div className="grid grid-cols-2 gap-4">
            <div className="flex items-start gap-3 p-4 bg-blue-50 rounded-lg border border-blue-200">
              <Calendar className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-medium text-blue-600 mb-1">Scheduled Date</p>
                <p className="text-sm font-semibold text-palette-navy">
                  {post.scheduledFor.toLocaleDateString('en-US', { 
                    weekday: 'long',
                    year: 'numeric', 
                    month: 'long', 
                    day: 'numeric' 
                  })}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 p-4 bg-green-50 rounded-lg border border-green-200">
              <Clock className="h-5 w-5 text-green-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-xs font-medium text-green-600 mb-1">Scheduled Time</p>
                <p className="text-sm font-semibold text-palette-navy">
                  {post.scheduledFor.toLocaleTimeString('en-US', { 
                    hour: '2-digit', 
                    minute: '2-digit',
                    hour12: true
                  })}
                </p>
              </div>
            </div>
          </div>

          {/* Platforms */}
          <div>
            <p className="text-sm font-medium text-gray-700 mb-3">Publishing Platforms</p>
            <div className="flex flex-wrap gap-3">
              {post.platforms.map((platform) => (
                <div 
                  key={platform}
                  className="flex items-center gap-2 px-4 py-2 bg-white rounded-lg border-2 border-gray-200 hover:border-palette-gold/50 transition-colors"
                >
                  <div className={`w-8 h-8 ${platformColors[platform]} rounded flex items-center justify-center text-white font-bold`}>
                    {platformIcons[platform]}
                  </div>
                  <span className="text-sm font-medium text-palette-navy">
                    {platformNames[platform]}
                  </span>
                  {/* Show platform-specific status if available */}
                  {post.platformStatus && post.platformStatus[platform as keyof typeof post.platformStatus] && (
                    <div className="ml-2">
                      {post.platformStatus[platform as keyof typeof post.platformStatus] === 'success' ? (
                        <CheckCircle2 className="h-4 w-4 text-green-600" />
                      ) : (
                        <XCircle className="h-4 w-4 text-red-600" />
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <Separator />

          {/* Post Content */}
          <div>
            <div className="flex items-center gap-2 mb-3">
              <FileText className="h-5 w-5 text-palette-navy" />
              <p className="text-sm font-medium text-gray-700">Post Content</p>
            </div>
            <div className="p-4 bg-gray-50 rounded-lg border border-gray-200">
              <p className="text-palette-navy whitespace-pre-wrap leading-relaxed">
                {post.content.text}
              </p>
            </div>
          </div>

          {/* Media Attachments */}
          {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
            <div>
              <div className="flex items-center gap-2 mb-3">
                <ImageIcon className="h-5 w-5 text-palette-navy" />
                <p className="text-sm font-medium text-gray-700">
                  Media Attachments ({post.content.mediaUrls.length})
                </p>
              </div>
              <div className="grid grid-cols-2 gap-4">
                {post.content.mediaUrls.map((url, index) => (
                  <div 
                    key={index}
                    className="relative aspect-video bg-gray-100 rounded-lg overflow-hidden border-2 border-gray-200 hover:border-palette-gold/50 transition-colors group"
                  >
                    <Image
                      src={url}
                      alt={`Media ${index + 1}`}
                      fill
                      className="object-cover"
                    />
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
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Metadata */}
          <Separator />
          <div className="grid grid-cols-2 gap-4 text-xs text-gray-500">
            <div>
              <p className="font-medium mb-1">Created At</p>
              <p>{post.createdAt.toLocaleString('en-US', {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit'
              })}</p>
            </div>
            <div>
              <p className="font-medium mb-1">Last Updated</p>
              <p>{post.updatedAt.toLocaleString('en-US', {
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
                    {loadingUsers ? 'Loading...' : (userNames[post.createdBy] || 'Unknown User')}
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3 p-3 bg-green-50 rounded-lg border border-green-200">
                <UserCheck className="h-4 w-4 text-green-600 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-medium text-green-600 mb-1">Last Updated By</p>
                  <p className="text-sm font-semibold text-palette-navy">
                    {loadingUsers ? 'Loading...' : (userNames[post.updatedBy] || 'Unknown User')}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Platform Status Details */}
          {post.platformStatus && Object.keys(post.platformStatus).length > 0 && (
            <>
              <Separator />
              <div>
                <p className="text-sm font-medium text-gray-700 mb-3">Platform Publishing Status</p>
                <div className="space-y-2">
                  {Object.entries(post.platformStatus).map(([platform, status]) => (
                    <div 
                      key={platform}
                      className="flex items-center justify-between p-3 bg-gray-50 rounded-lg border border-gray-200"
                    >
                      <div className="flex items-center gap-3">
                        <div className={`w-6 h-6 ${platformColors[platform]} rounded flex items-center justify-center text-white text-xs font-bold`}>
                          {platformIcons[platform]}
                        </div>
                        <span className="text-sm font-medium text-palette-navy">
                          {platformNames[platform]}
                        </span>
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
        </div>
      </DialogContent>
    </Dialog>
  )
}
