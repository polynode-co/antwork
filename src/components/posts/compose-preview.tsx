'use client'

import React from 'react'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { MessageCircle, Repeat2, Heart, BarChart3, Share } from 'lucide-react'
import Image from 'next/image'

export interface MediaFile {
  file: File
  preview: string
  type: 'image' | 'video' | 'other'
}

interface ComposePreviewProps {
  content: string
  mediaFiles: MediaFile[]
  selectedPlatforms: string[]
  userName?: string
  userHandle?: string
  userAvatar?: string
  isLoading?: boolean
}

export function ComposePreview({ 
  content, 
  mediaFiles, 
  selectedPlatforms,
  userName = "User Name",
  userHandle = "username",
  userAvatar,
  isLoading = false
}: ComposePreviewProps) {
  const displayContent = content || "Your post content will appear here..."
  const hasMedia = mediaFiles.length > 0

  // Show preview for the first selected platform, or X by default
  const previewPlatform = selectedPlatforms[0] || 'x'

  // Skeleton Loading Component
  const renderSkeleton = () => (
    <div className="space-y-4 animate-pulse">
      <div className="h-4 bg-gray-200 rounded w-32"></div>
      <div className="bg-white border border-gray-300 rounded-lg p-4">
        <div className="flex gap-3">
          <div className="w-12 h-12 bg-gray-200 rounded-full"></div>
          <div className="flex-1 space-y-3">
            <div className="flex items-center gap-2">
              <div className="h-4 bg-gray-200 rounded w-24"></div>
              <div className="h-3 bg-gray-200 rounded w-20"></div>
            </div>
            <div className="space-y-2">
              <div className="h-4 bg-gray-200 rounded w-full"></div>
              <div className="h-4 bg-gray-200 rounded w-5/6"></div>
              <div className="h-4 bg-gray-200 rounded w-4/6"></div>
            </div>
            <div className="h-48 bg-gray-200 rounded-lg mt-3"></div>
            <div className="flex items-center justify-between mt-3">
              <div className="h-4 bg-gray-200 rounded w-16"></div>
              <div className="h-4 bg-gray-200 rounded w-16"></div>
              <div className="h-4 bg-gray-200 rounded w-16"></div>
              <div className="h-4 bg-gray-200 rounded w-16"></div>
              <div className="h-4 bg-gray-200 rounded w-8"></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )

  if (isLoading) {
    return renderSkeleton()
  }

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
            {displayContent}
          </p>
          
          {hasMedia && (
            <div className={`mt-3 rounded-2xl overflow-hidden border border-gray-200 ${
              mediaFiles.length === 1 ? '' : 'grid grid-cols-2 gap-0.5'
            }`}>
              {mediaFiles.filter(m => m.type === 'image' || m.type === 'video').map((media, index) => (
                <div key={index} className="relative bg-gray-100">
                  {media.type === 'image' ? (
                    <Image
                      src={media.preview}
                      alt={`Preview ${index + 1}`}
                      width={500}
                      height={300}
                      className="w-full h-auto object-cover"
                    />
                  ) : (
                    <video
                      src={media.preview}
                      className="w-full h-auto object-cover"
                      controls
                    />
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between mt-3 text-gray-500">
            <button className="flex items-center gap-2 hover:text-blue-500 transition-colors">
              <MessageCircle className="w-5 h-5" />
              <span className="text-sm">0</span>
            </button>
            <button className="flex items-center gap-2 hover:text-green-500 transition-colors">
              <Repeat2 className="w-5 h-5" />
              <span className="text-sm">20</span>
            </button>
            <button className="flex items-center gap-2 hover:text-red-500 transition-colors">
              <Heart className="w-5 h-5" />
              <span className="text-sm">93</span>
            </button>
            <button className="flex items-center gap-2 hover:text-blue-500 transition-colors">
              <BarChart3 className="w-5 h-5" />
              <span className="text-sm">1115</span>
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
            {displayContent}
          </p>
          
          {hasMedia && (
            <div className="mb-3 rounded-lg overflow-hidden">
              {mediaFiles.filter(m => m.type === 'image' || m.type === 'video').map((media, index) => (
                <div key={index} className="relative bg-gray-100 mb-1 last:mb-0">
                  {media.type === 'image' ? (
                    <Image
                      src={media.preview}
                      alt={`Preview ${index + 1}`}
                      width={500}
                      height={300}
                      className="w-full h-auto object-cover rounded-lg"
                    />
                  ) : (
                    <video
                      src={media.preview}
                      className="w-full h-auto object-cover rounded-lg"
                      controls
                    />
                  )}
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
          {displayContent}
        </p>
      </div>

      {hasMedia && (
        <div className="border-t border-gray-200">
          {mediaFiles.filter(m => m.type === 'image' || m.type === 'video').map((media, index) => (
            <div key={index} className="relative bg-gray-100">
              {media.type === 'image' ? (
                <Image
                  src={media.preview}
                  alt={`Preview ${index + 1}`}
                  width={500}
                  height={300}
                  className="w-full h-auto object-cover"
                />
              ) : (
                <video
                  src={media.preview}
                  className="w-full h-auto object-cover"
                  controls
                />
              )}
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
          {displayContent}
        </p>
      </div>

      {hasMedia && (
        <div className="border-t border-gray-200">
          {mediaFiles.filter(m => m.type === 'image' || m.type === 'video').map((media, index) => (
            <div key={index} className="relative bg-black">
              {media.type === 'image' ? (
                <Image
                  src={media.preview}
                  alt={`Preview ${index + 1}`}
                  width={500}
                  height={300}
                  className="w-full h-auto object-contain"
                />
              ) : (
                <video
                  src={media.preview}
                  className="w-full h-auto object-contain"
                  controls
                />
              )}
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

  return (
    <div className="space-y-4">
      <div className="text-sm text-gray-500 mb-2">
        Preview for {previewPlatform === 'x' ? 'X (Twitter)' : previewPlatform.charAt(0).toUpperCase() + previewPlatform.slice(1)}
      </div>
      {previewPlatform === 'x' && renderXPreview()}
      {previewPlatform === 'threads' && renderThreadsPreview()}
      {previewPlatform === 'linkedin' && renderLinkedInPreview()}
      {previewPlatform === 'facebook' && renderFacebookPreview()}
    </div>
  )
}

