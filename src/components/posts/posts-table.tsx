"use client"

import React from 'react'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { ScheduledPost } from '@/types/database'
import { Clock, CheckCircle, FileText, AlertCircle, Twitter, Linkedin, Facebook, AtSign } from 'lucide-react'
import { cn } from '@/lib/utils'
import { POST_STATUS_COLORS } from '@/lib/status-constants'

interface PostsTableProps {
  posts: ScheduledPost[]
  onPostClick?: (post: ScheduledPost) => void
}

const platformConfig: Record<string, { icon: React.ElementType; bgColor: string; color: string }> = {
  x: { icon: Twitter, bgColor: 'bg-black', color: 'text-white' },
  linkedin: { icon: Linkedin, bgColor: 'bg-[#0A66C2]', color: 'text-white' },
  facebook: { icon: Facebook, bgColor: 'bg-[#1877F2]', color: 'text-white' },
  threads: { icon: AtSign, bgColor: 'bg-black', color: 'text-white' },
}

const statusConfig = {
  scheduled: {
    icon: Clock,
    className: `${POST_STATUS_COLORS.scheduled.bg} ${POST_STATUS_COLORS.scheduled.text} ${POST_STATUS_COLORS.scheduled.border} hover:${POST_STATUS_COLORS.scheduled.bg}`,
    label: 'Scheduled'
  },
  published: {
    icon: CheckCircle,
    className: `${POST_STATUS_COLORS.published.bg} ${POST_STATUS_COLORS.published.text} ${POST_STATUS_COLORS.published.border} hover:${POST_STATUS_COLORS.published.bg}`,
    label: 'Published'
  },
  draft: {
    icon: FileText,
    className: `${POST_STATUS_COLORS.draft.bg} ${POST_STATUS_COLORS.draft.text} ${POST_STATUS_COLORS.draft.border} hover:${POST_STATUS_COLORS.draft.bg}`,
    label: 'Draft'
  },
  failed: {
    icon: AlertCircle,
    className: `${POST_STATUS_COLORS.failed.bg} ${POST_STATUS_COLORS.failed.text} ${POST_STATUS_COLORS.failed.border} hover:${POST_STATUS_COLORS.failed.bg}`,
    label: 'Failed'
  },
}

export function PostsTable({ posts, onPostClick }: PostsTableProps) {
  return (
    <div className="rounded-md border border-gray-300 bg-white">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="w-[200px]">Scheduled For</TableHead>
            <TableHead>Content</TableHead>
            <TableHead className="w-[120px]">Platforms</TableHead>
            <TableHead className="w-[120px]">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {posts.length === 0 ? (
            <TableRow>
              <TableCell colSpan={4} className="text-center py-8 text-gray-500">
                No upcoming posts scheduled
              </TableCell>
            </TableRow>
          ) : (
            posts.map((post) => {
              const status = statusConfig[post.status] || statusConfig.draft
              const StatusIcon = status.icon
              
              return (
                <TableRow
                  key={post.id}
                  className="cursor-pointer"
                  onClick={() => onPostClick?.(post)}
                >
                  <TableCell className="font-medium">
                    <div className="flex flex-col">
                      <span className="text-sm text-gray-900">
                        {post.scheduledFor.toLocaleDateString('en-US', {
                          weekday: 'long',
                          month: 'long',
                          day: 'numeric',
                          year: 'numeric'
                        })}
                      </span>
                      <span className="text-xs text-gray-500">
                        at {post.scheduledFor.toLocaleTimeString('en-US', {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <p className="line-clamp-2 text-sm text-gray-700">
                      {post.content.text}
                    </p>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1.5">
                      {post.platforms.map((platform) => {
                        const config = platformConfig[platform]
                        if (!config) return null
                        const Icon = config.icon
                        return (
                          <div
                            key={platform}
                            className={cn(
                              "w-7 h-7 rounded-md flex items-center justify-center",
                              config.bgColor,
                              config.color
                            )}
                            title={platform}
                          >
                            <Icon className="h-4 w-4" />
                          </div>
                        )
                      })}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge className={cn("gap-1", status.className)}>
                      <StatusIcon className="h-3 w-3" />
                      {status.label}
                    </Badge>
                  </TableCell>
                </TableRow>
              )
            })
          )}
        </TableBody>
      </Table>
    </div>
  )
}

