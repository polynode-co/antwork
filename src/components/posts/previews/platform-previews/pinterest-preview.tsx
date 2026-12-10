'use client'

import { isStorageDownloadUrl } from '@/lib/media/storage-origin'
import React from 'react'
import Image from 'next/image'
import { Home, Search, Plus, MessageCircle, MoreHorizontal, PenLine, Play } from 'lucide-react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { MOCK_FEED_POSTS, getAvatarColor } from './mock-content'
import { useVideoHandling } from './use-video-handling'
import { getImageUrl } from '@/lib/image-utils'
import { MockControl } from './mock-control'

interface PinterestPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

export const PinterestPreview = React.memo(function PinterestPreview({ post, account, mediaTypes, theme = 'dark' }: PinterestPreviewProps) {

  // Pinterest uses dark theme predominantly
  const isDark = theme === 'dark'
  const bgColor = isDark ? 'bg-black' : 'bg-white'
  const textColor = isDark ? 'text-white' : 'text-gray-900'
  const secondaryTextColor = isDark ? 'text-gray-400' : 'text-gray-600'
  const borderColor = isDark ? 'border-gray-800' : 'border-gray-200'

  // Use video handling hook to detect videos
  const mediaUrls = React.useMemo(() => post.content?.mediaUrls || [], [post.content?.mediaUrls])
  
  // Deduplicate media URLs to prevent duplicate rendering
  const uniqueMediaUrls = React.useMemo(() => {
    const seen = new Set<string>()
    return mediaUrls.filter(url => {
      if (seen.has(url)) {
        return false
      }
      seen.add(url)
      return true
    })
  }, [mediaUrls])
  
  const { videoSignedUrls, videoLoadingStates, isVideo } = useVideoHandling(uniqueMediaUrls, mediaTypes)

  // Generate masonry layout with varying heights
  const generatePinHeight = (index: number) => {
    const heights = [180, 240, 200, 280, 220, 260, 190, 250]
    return heights[index % heights.length]
  }

  // Prepare pins data - mix user's content with mock feed
  const userMediaUrl = uniqueMediaUrls[0]
  const userIsVideo = userMediaUrl ? isVideo(userMediaUrl) : false
  
  const userPin = {
    mediaUrl: userMediaUrl,
    text: post.content?.text || '',
    isUserContent: true,
    isVideo: userIsVideo
  }

  const mockPins = MOCK_FEED_POSTS.map((feedPost) => ({
    mediaUrl: feedPost.imageUrl,
    text: feedPost.text,
    username: feedPost.username,
    isUserContent: false,
    isVideo: false
  })).filter(pin => pin.mediaUrl) // Pinterest is image-focused

  // Insert user content at position 0 (top left)
  const allPins = [userPin, ...mockPins]

  return (
    <div className={`${bgColor} ${textColor} flex flex-col h-full`}>
      {/* Top Navigation - Fixed at top */}
      <div className={`sticky top-0 z-30 flex items-center justify-between px-4 py-4 ${bgColor} border-b ${borderColor}`}>
        <div className="flex gap-8">
          <MockControl className={`font-semibold text-lg pb-1 border-b-2 border-white`}>
            All
          </MockControl>
          <MockControl className={`${secondaryTextColor} text-lg pb-1`}>
            My Pins
          </MockControl>
        </div>
        <MockControl className="p-2.5 bg-gray-800 rounded-full">
          <PenLine className="w-5 h-5" />
        </MockControl>
      </div>

      {/* Masonry Grid Feed - Scrollable */}
      <div className="flex-1 overflow-y-auto px-2">
        <div className="grid grid-cols-2 gap-2 py-2">
          {allPins.map((pin, index) => {
            const height = generatePinHeight(index)
            const mediaUrl = pin.mediaUrl
            const hasMedia = !!mediaUrl
            const pinIsVideo = pin.isVideo || false

            // Get video URL - use signed URL if available, otherwise use original URL
            const getVideoUrl = () => {
              if (!mediaUrl || !pinIsVideo) return ''
              
              // Check if we have a signed URL for this video
              const signedUrl = videoSignedUrls.get(mediaUrl)
              if (signedUrl) {
                return signedUrl
              }
              
              // If it's a Firebase Storage URL and we're still loading, wait for signed URL
              const isFirebaseStorageUrl = isStorageDownloadUrl(mediaUrl)
              const mediaIsLoading = videoLoadingStates.get(mediaUrl) ?? false
              
              if (isFirebaseStorageUrl && mediaIsLoading) {
                // Still loading signed URL, return empty to show loading state
                return ''
              }
              
              // For blob URLs, other public URLs, or Firebase Storage URLs that failed to get signed URL,
              // use the original URL directly
              return mediaUrl
            }
            
            const videoUrl = pinIsVideo ? getVideoUrl() : ''
            const isLoading = pinIsVideo && mediaUrl ? (videoLoadingStates.get(mediaUrl) ?? false) : false

            return (
              <div 
                key={`pin-${mediaUrl || pin.text}-${index}`} 
                className="rounded-2xl overflow-hidden relative group cursor-pointer"
                style={{ height: `${height}px` }}
              >
                {/* Pin Media (Image or Video) or Placeholder */}
                {hasMedia ? (
                  <div className="relative w-full h-full">
                    {pinIsVideo ? (
                      <>
                        {isLoading || !videoUrl ? (
                          // Loading state for video
                          <div className="w-full h-full bg-gray-800 flex items-center justify-center">
                            <div className="animate-pulse text-gray-500">Loading video...</div>
                          </div>
                        ) : (
                          // Video element (no autoplay)
                          <video
                            src={videoUrl}
                            className="w-full h-full object-cover"
                            muted
                            playsInline
                            preload="metadata"
                            poster="" // Could add a poster image if available
                          />
                        )}
                        {/* Play button overlay for videos */}
                        <div className="absolute inset-0 flex items-center justify-center bg-black bg-opacity-0 group-hover:bg-opacity-30 transition-all duration-200">
                          <div className="bg-white bg-opacity-90 rounded-full p-3 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                            <Play className="w-6 h-6 text-black fill-black ml-1" />
                          </div>
                        </div>
                      </>
                    ) : (
                      // Image element
                      <Image
                        src={getImageUrl(mediaUrl) || mediaUrl}
                        alt="Pin"
                        fill
                        className="object-cover"
                        unoptimized
                      />
                    )}
                    {/* Hover overlay */}
                    <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-20 transition-all duration-200"></div>
                    
                    {/* More options button - always visible */}
                    <MockControl className="absolute top-2 right-2 bg-gray-900 bg-opacity-90 rounded-full p-1.5 hover:bg-opacity-100 transition-all">
                      <MoreHorizontal className="w-4 h-4 text-white" />
                    </MockControl>
                  </div>
                ) : (
                  <div className="w-full h-full bg-gray-800 flex items-center justify-center p-4">
                    <p className="text-sm text-center line-clamp-4">
                      {pin.text}
                    </p>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* Bottom Navigation - Fixed at bottom */}
      <div className={`sticky z-30 flex justify-around items-center py-3.5 bg-black border-t ${borderColor}`} style={{ bottom: '-2rem', marginBottom: '-2rem' }}>
        <MockControl className="flex flex-col items-center">
          <Home className="w-7 h-7" fill="white" stroke="none" />
        </MockControl>
        <MockControl className={`flex flex-col items-center ${secondaryTextColor}`}>
          <Search className="w-7 h-7" />
        </MockControl>
        <MockControl className={`flex flex-col items-center ${secondaryTextColor}`}>
          <Plus className="w-7 h-7" />
        </MockControl>
        <MockControl className={`flex flex-col items-center ${secondaryTextColor}`}>
          <MessageCircle className="w-7 h-7" />
        </MockControl>
        <MockControl className={`flex flex-col items-center ${secondaryTextColor}`}>
          {account.profileImageUrl ? (
            <div className="relative w-7 h-7 rounded-full overflow-hidden">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={account.profileImageUrl}
                alt="Profile"
                className="object-cover w-full h-full"
                crossOrigin="anonymous"
                referrerPolicy="no-referrer"
                onError={(e) => { (e.target as HTMLImageElement).style.display = 'none' }}
              />
            </div>
          ) : (
            <div className={`w-7 h-7 rounded-full bg-gradient-to-br ${getAvatarColor(account.accountName || 'user')} flex items-center justify-center`}>
              <span className="text-white text-xs font-bold">
                {(account.accountName || 'U')[0].toUpperCase()}
              </span>
            </div>
          )}
        </MockControl>
      </div>
    </div>
  )
})
