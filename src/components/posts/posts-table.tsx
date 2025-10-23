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
import { Clock, CheckCircle, FileText, AlertCircle } from 'lucide-react'
import { cn } from '@/lib/utils'

interface PostsTableProps {
  posts: ScheduledPost[]
  onPostClick?: (post: ScheduledPost) => void
}

const platformIcons: Record<string, { icon: string; color: string }> = {
  x: { icon: '𝕏', color: 'bg-black text-white' },
  linkedin: { icon: 'in', color: 'bg-blue-600 text-white' },
  facebook: { icon: 'f', color: 'bg-blue-700 text-white' },
  threads: { icon: '@', color: 'bg-black text-white' },
}

const statusConfig = {
  scheduled: {
    icon: Clock,
    variant: 'outline' as const,
    label: 'Scheduled'
  },
  published: {
    icon: CheckCircle,
    variant: 'default' as const,
    label: 'Published'
  },
  draft: {
    icon: FileText,
    variant: 'secondary' as const,
    label: 'Draft'
  },
  failed: {
    icon: AlertCircle,
    variant: 'destructive' as const,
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
                    <div className="flex gap-1">
                      {post.platforms.map((platform) => {
                        const platformConfig = platformIcons[platform]
                        return (
                          <div
                            key={platform}
                            className={cn(
                              "w-6 h-6 rounded flex items-center justify-center text-xs font-bold",
                              platformConfig.color
                            )}
                            title={platform}
                          >
                            {platformConfig.icon}
                          </div>
                        )
                      })}
                    </div>
                  </TableCell>
                  <TableCell>
                    <Badge variant={status.variant} className="gap-1">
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

