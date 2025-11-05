'use client'

import React from 'react'
import { ScheduledPost } from '@/types/database'

interface PlatformStatusBallsProps {
  post: ScheduledPost
  platforms: string[]
}

export function PlatformStatusBalls({ post, platforms }: PlatformStatusBallsProps) {
  if (!post.platformStatus || platforms.length === 0) {
    return null
  }

  const getStatusForPlatform = (platform: string): 'success' | 'failed' | null => {
    const status = post.platformStatus?.[platform as keyof typeof post.platformStatus]
    if (!status) return null
    
    // Handle string status
    if (status === 'success') return 'success'
    if (status === 'failed') return 'failed'
    
    // Handle object status
    if (typeof status === 'object' && status !== null && 'status' in status) {
      if (status.status === 'success') return 'success'
      if (status.status === 'failed') return 'failed'
    }
    
    return null
  }

  const statusBalls = platforms.map((platform) => {
    const status = getStatusForPlatform(platform)
    return { platform, status }
  }).filter(item => item.status !== null)

  if (statusBalls.length === 0) {
    return null
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      {statusBalls.map((item, index) => (
        <div
          key={item.platform}
          className={`relative w-2 h-2 rounded-full animate-flash-ball ${
            item.status === 'success' ? 'bg-green-500' : 'bg-red-500'
          }`}
          style={{
            animationDelay: `${index * 0.15}s`
          }}
          title={item.status === 'success' ? `${item.platform}: Published successfully` : `${item.platform}: Failed to publish`}
        />
      ))}
    </div>
  )
}

