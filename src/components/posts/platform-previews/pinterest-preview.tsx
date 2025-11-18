'use client'

import React from 'react'
import Image from 'next/image'
import { Home, Search, Plus, MessageCircle, MoreHorizontal, PenLine } from 'lucide-react'
import { ScheduledPost, SocialAccount } from '@/types/database'
import { MOCK_FEED_POSTS, getAvatarColor } from './mock-content'

interface PinterestPreviewProps {
  post: ScheduledPost
  account: SocialAccount
  mediaTypes?: Map<string, 'image' | 'video' | 'pdf' | 'other'>
  theme?: 'light' | 'dark'
}

export function PinterestPreview({ post, account, theme = 'dark' }: PinterestPreviewProps) {

  // Pinterest uses dark theme predominantly
  const isDark = theme === 'dark'
  const bgColor = isDark ? 'bg-black' : 'bg-white'
  const textColor = isDark ? 'text-white' : 'text-gray-900'
  const secondaryTextColor = isDark ? 'text-gray-400' : 'text-gray-600'
  const borderColor = isDark ? 'border-gray-800' : 'border-gray-200'

  // Generate masonry layout with varying heights
  const generatePinHeight = (index: number) => {
    const heights = [180, 240, 200, 280, 220, 260, 190, 250]
    return heights[index % heights.length]
  }

  // Prepare pins data - mix user's content with mock feed
  const userPin = {
    imageUrl: post.content?.mediaUrls?.[0],
    text: post.content?.text || '',
    isUserContent: true
  }

  const mockPins = MOCK_FEED_POSTS.map((feedPost) => ({
    imageUrl: feedPost.imageUrl,
    text: feedPost.text,
    username: feedPost.username,
    isUserContent: false
  })).filter(pin => pin.imageUrl) // Pinterest is image-focused

  // Insert user content at position 0 (top left)
  const allPins = [userPin, ...mockPins]

  return (
    <div className={`w-full h-full ${bgColor} ${textColor} relative overflow-hidden`}>
      {/* Top Navigation */}
      <div className={`flex items-center justify-between px-4 py-3 ${borderColor}`}>
        <div className="flex gap-6">
          <button className={`font-semibold pb-1 border-b-2 border-white`}>
            All
          </button>
          <button className={`${secondaryTextColor} pb-1`}>
            My Pins
          </button>
        </div>
        <button className="p-2 bg-gray-800 rounded-full">
          <PenLine className="w-4 h-4" />
        </button>
      </div>

      {/* Masonry Grid Feed */}
      <div className="overflow-y-auto px-2 pb-20" style={{ height: 'calc(100% - 60px - 60px)' }}>
        <div className="grid grid-cols-2 gap-2 py-2">
          {allPins.map((pin, index) => {
            const height = generatePinHeight(index)
            const mediaUrl = pin.imageUrl
            const hasImage = !!mediaUrl

            return (
              <div 
                key={index} 
                className="rounded-2xl overflow-hidden relative group cursor-pointer"
                style={{ height: `${height}px` }}
              >
                {/* Pin Image or Placeholder */}
                {hasImage ? (
                  <div className="relative w-full h-full">
                    <Image
                      src={mediaUrl}
                      alt="Pin"
                      fill
                      className="object-cover"
                      unoptimized
                    />
                    {/* Hover overlay */}
                    <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-30 transition-all duration-200"></div>
                    
                    {/* More options button */}
                    <button className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity duration-200 bg-gray-900 bg-opacity-80 rounded-full p-1.5">
                      <MoreHorizontal className="w-4 h-4 text-white" />
                    </button>

                    {/* Pin text overlay - only show for user content */}
                    {pin.isUserContent && pin.text && (
                      <div className="absolute bottom-0 left-0 right-0 p-3 bg-gradient-to-t from-black/80 to-transparent">
                        <p className="text-white text-xs line-clamp-2 font-medium">
                          {pin.text}
                        </p>
                      </div>
                    )}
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
      <div className={`absolute bottom-0 left-0 right-0 flex justify-around items-center py-3 px-6 border-t ${borderColor} bg-black`}>
        <button className="flex flex-col items-center">
          <Home className="w-6 h-6 mb-1" fill="white" stroke="none" />
        </button>
        <button className={`flex flex-col items-center ${secondaryTextColor}`}>
          <Search className="w-6 h-6 mb-1" />
        </button>
        <button className={`flex flex-col items-center ${secondaryTextColor}`}>
          <Plus className="w-6 h-6 mb-1" />
        </button>
        <button className={`flex flex-col items-center ${secondaryTextColor}`}>
          <MessageCircle className="w-6 h-6 mb-1" />
        </button>
        <button className={`flex flex-col items-center ${secondaryTextColor}`}>
          {account.profileImageUrl ? (
            <div className="relative w-6 h-6 rounded-full overflow-hidden mb-1">
              <Image
                src={account.profileImageUrl}
                alt="Profile"
                fill
                className="object-cover"
                unoptimized
              />
            </div>
          ) : (
            <div className={`w-6 h-6 rounded-full bg-gradient-to-br ${getAvatarColor(account.accountName || 'user')} mb-1 flex items-center justify-center`}>
              <span className="text-white text-xs font-bold">
                {(account.accountName || 'U')[0].toUpperCase()}
              </span>
            </div>
          )}
        </button>
      </div>
    </div>
  )
}

