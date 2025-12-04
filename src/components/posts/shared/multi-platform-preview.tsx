'use client'

import React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { MessageCircle, Repeat2, Heart, BarChart3, Share, FileText } from 'lucide-react'
import Image from 'next/image'
import { ScheduledPost } from '@/types/database'
import { renderBoldText } from '@/lib/utils'

interface MultiPlatformPreviewProps {
  post: ScheduledPost
  userName?: string
  userHandle?: string
  userAvatar?: string
}

export function MultiPlatformPreview({
  post,
  userName = "User Name",
  userHandle = "username",
  userAvatar
}: MultiPlatformPreviewProps) {
  const displayContent = post.content?.text || ''
  const hasMedia = post.content?.mediaUrls && post.content.mediaUrls.length > 0
  const mediaUrls = post.content?.mediaUrls || []

  const renderXPreview = () => (
    <div className="bg-white border border-gray-300 rounded-lg p-4">
      <div className="flex gap-3">
        <Avatar className="w-12 h-12">
          <AvatarImage src={userAvatar} />
          <AvatarFallback className="bg-palette-navy text-white">
            {userName.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1 mb-1">
            <span className="font-bold text-palette-navy">{userName}</span>
            <span className="text-gray-500">@{userHandle}</span>
          </div>
          <p className="text-palette-navy whitespace-pre-wrap break-words">
            {renderBoldText(displayContent)}
          </p>
          
          {hasMedia && (
            <div className={`mt-3 rounded-2xl overflow-hidden border border-gray-200 ${
              mediaUrls.length === 1 ? '' : 'grid grid-cols-2 gap-0.5'
            }`}>
              {mediaUrls.slice(0, 4).map((url, index) => {
                // Determine media type from URL
                const urlLower = url.toLowerCase()
                const isVideo = /\.(mp4|mov|avi|wmv|flv|webm|mkv|m4v|3gp)$/i.test(urlLower)
                const isImage = /\.(jpg|jpeg|png|gif|webp|bmp|svg)$/i.test(urlLower)
                
                return (
                  <div key={index} className="relative bg-gray-100 aspect-video">
                    {isVideo ? (
                      <video
                        src={url}
                        controls
                        className="w-full h-full object-cover"
                        preload="metadata"
                      />
                    ) : isImage ? (
                      <Image
                        src={url}
                        alt={`Media ${index + 1}`}
                        fill
                        className="object-cover"
                        sizes="(max-width: 600px) 300px, 300px"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-gray-400">
                        <FileText className="w-8 h-8" />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}

          <div className="flex items-center justify-between mt-3 text-gray-500">
            <button className="flex items-center gap-2 hover:text-blue-500 transition-colors">
              <MessageCircle className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className="flex items-center gap-2 hover:text-green-500 transition-colors">
              <Repeat2 className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className="flex items-center gap-2 hover:text-red-500 transition-colors">
              <Heart className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className="flex items-center gap-2 hover:text-blue-500 transition-colors">
              <BarChart3 className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className="hover:text-blue-500 transition-colors">
              <Share className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )

  const renderThreadsPreview = () => (
    <div className="bg-white border border-gray-300 rounded-lg p-4">
      <div className="flex gap-3">
        <div className="flex flex-col items-center">
          <Avatar className="w-10 h-10">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-palette-navy text-white">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          {hasMedia && <div className="w-0.5 bg-gray-300 flex-1 mt-2"></div>}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2">
              <span className="font-bold text-palette-navy">{userName}</span>
            </div>
          </div>
          <p className="text-palette-navy whitespace-pre-wrap break-words mb-3">
            {renderBoldText(displayContent)}
          </p>
          
          {hasMedia && (
            <div className="mb-3 rounded-lg overflow-hidden">
              {mediaUrls.map((url, index) => (
                <div key={index} className="relative bg-gray-100 mb-1 last:mb-0 aspect-video">
                  <Image
                    src={url}
                    alt={`Media ${index + 1}`}
                    fill
                    className="object-cover rounded-lg"
                    sizes="(max-width: 600px) 300px, 300px"
                  />
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center gap-4 text-gray-500">
            <button className="hover:scale-110 transition-transform">
              <Heart className="w-6 h-6" />
            </button>
            <button className="hover:scale-110 transition-transform">
              <MessageCircle className="w-6 h-6" />
            </button>
            <button className="hover:scale-110 transition-transform">
              <Repeat2 className="w-6 h-6" />
            </button>
            <button className="hover:scale-110 transition-transform">
              <Share className="w-6 h-6" />
            </button>
          </div>
        </div>
      </div>
    </div>
  )

  const renderLinkedInPreview = () => (
    <div className="bg-white border border-gray-300 rounded-lg">
      <div className="p-4">
        <div className="flex gap-3 mb-3">
          <Avatar className="w-12 h-12">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-palette-navy text-white">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1">
            <div className="font-semibold text-palette-navy">{userName}</div>
            <div className="text-sm text-gray-500">Just now</div>
          </div>
        </div>
        
        <p className="text-palette-navy whitespace-pre-wrap break-words mb-3">
          {renderBoldText(displayContent)}
        </p>
      </div>

      {hasMedia && (
        <div className="border-t border-gray-200">
          {mediaUrls.map((url, index) => (
            <div key={index} className="relative bg-gray-100 aspect-video">
              <Image
                src={url}
                alt={`Media ${index + 1}`}
                fill
                className="object-cover"
                sizes="(max-width: 600px) 500px, 500px"
              />
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-around border-t border-gray-200 p-2">
        <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
          <span className="text-sm font-medium">Like</span>
        </button>
        <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
          <span className="text-sm font-medium">Comment</span>
        </button>
        <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
          <span className="text-sm font-medium">Repost</span>
        </button>
        <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
          <span className="text-sm font-medium">Send</span>
        </button>
      </div>
    </div>
  )

  const renderFacebookPreview = () => (
    <div className="bg-white border border-gray-300 rounded-lg">
      <div className="p-4">
        <div className="flex gap-3 mb-3">
          <Avatar className="w-10 h-10">
            <AvatarImage src={userAvatar} />
            <AvatarFallback className="bg-palette-navy text-white">
              {userName.charAt(0).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <div className="flex-1">
            <div className="font-semibold text-palette-navy">{userName}</div>
            <div className="text-xs text-gray-500">Just now · 🌎</div>
          </div>
        </div>
        
        <p className="text-palette-navy whitespace-pre-wrap break-words mb-3">
          {renderBoldText(displayContent)}
        </p>
      </div>

      {hasMedia && (
        <div className="border-t border-gray-200">
          {mediaUrls.map((url, index) => (
            <div key={index} className="relative bg-black aspect-video">
              <Image
                src={url}
                alt={`Media ${index + 1}`}
                fill
                className="object-contain"
                sizes="(max-width: 600px) 500px, 500px"
              />
            </div>
          ))}
        </div>
      )}

      <div className="p-2 border-t border-gray-200">
        <div className="flex items-center justify-around">
          <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
            <span className="text-sm font-medium">👍 Like</span>
          </button>
          <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
            <span className="text-sm font-medium">💬 Comment</span>
          </button>
          <button className="flex items-center gap-2 py-2 px-4 hover:bg-gray-100 rounded transition-colors text-gray-600">
            <span className="text-sm font-medium">↗️ Share</span>
          </button>
        </div>
      </div>
    </div>
  )

  const platformConfig: Record<string, { name: string; render: () => React.ReactNode }> = {
    x: {
      name: 'X (Twitter)',
      render: renderXPreview
    },
    threads: {
      name: 'Threads',
      render: renderThreadsPreview
    },
    linkedin: {
      name: 'LinkedIn',
      render: renderLinkedInPreview
    },
    facebook: {
      name: 'Facebook',
      render: renderFacebookPreview
    }
  }

  const platformsToShow = post.platforms.filter(p => platformConfig[p])

  if (platformsToShow.length === 0) {
    return (
      <div className="text-center text-gray-500 py-8">
        No platforms selected for this post
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {platformsToShow.map((platform) => {
        const config = platformConfig[platform]
        if (!config) return null

        return (
          <div key={platform} className="space-y-2">
            <div className="flex items-center gap-2 mb-2">
              <h3 className="text-sm font-semibold text-gray-700">
                {config.name}
              </h3>
            </div>
            {config.render()}
          </div>
        )
      })}
    </div>
  )
}





