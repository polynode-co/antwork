"use client";

import React from 'react';
import Image from 'next/image';
import { ScheduledPost } from '@/types/database';
import { getImageUrl } from '@/lib/image-utils';

interface PostCardProps {
  post: ScheduledPost;
  onClick?: () => void;
  className?: string;
}

export function PostCard({ post, onClick, className = '' }: PostCardProps) {
  const time = post.scheduledFor.toLocaleTimeString([], { 
    hour: '2-digit', 
    minute: '2-digit' 
  });

  const platformIcons: Record<string, string> = {
    x: 'X',
    linkedin: 'in',
    facebook: 'f',
    threads: '@',
    youtube: 'YT',
    instagram: 'IG',
    tiktok: 'TT',
    pinterest: 'P'
  };

  // Debug: Log the post data
  console.log('PostCard rendering:', {
    status: post.status,
    platforms: post.platforms,
    platformStatus: post.platformStatus,
    showStatus: (post.status === 'published' || post.status === 'failed')
  });

  return (
    <div 
      className={`bg-palette-dark-lighter dark:bg-palette-dark-lighter text-palette-cream dark:text-palette-cream p-3 rounded cursor-pointer hover:bg-palette-dark-lighter/80 dark:hover:bg-palette-dark-lighter/80 hover:shadow-md transition-all duration-200 border border-palette-cream/10 dark:border-palette-cream/10 ${className}`}
      onClick={onClick}
    >
      <div className="flex items-center justify-between mb-2">
        <span className="font-semibold">{time}</span>
        <div className="flex gap-2">
          {post.platforms.map((platform: string) => {
            const status = post.platformStatus?.[platform as 'x' | 'linkedin' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest'];
            const showStatus = (post.status === 'published' || post.status === 'failed') && status;
            
            // Determine background color based on status
            let bgColor = '';
            if (showStatus) {
              bgColor = status === 'success' ? 'bg-green-500' : 'bg-red-500';
            }
            
            return (
              <div key={platform} className="relative">
                <span 
                  className={`text-sm inline-block px-1 rounded ${bgColor}`}
                  title={showStatus ? (status === 'success' ? 'Published successfully' : 'Failed to publish') : ''}
                >
                  {platformIcons[platform]}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      
      <div className="text-sm">{post.content.text}</div>
      {post.platformTexts && Object.keys(post.platformTexts).length > 0 && (
        <span className="inline-flex items-center gap-1 mt-1 text-[10px] font-medium text-purple-300 bg-purple-900/20 px-1.5 py-0.5 rounded-full">
          <span>⚡</span>
          <span>Platform optimized</span>
        </span>
      )}
      
      {/* Display hashtags */}
      {post.content.hashtags && post.content.hashtags.length > 0 && (
        <div className="text-xs text-palette-cream/70 dark:text-palette-cream/70 mt-1">
          {post.content.hashtags.join(' ')}
        </div>
      )}
      
      {/* Display media files */}
      {post.content.mediaUrls && post.content.mediaUrls.length > 0 && (
        <div className="mt-2 space-y-1">
          <div className="text-xs text-palette-cream/70 dark:text-palette-cream/70 font-medium">
            Media ({post.content.mediaUrls.length}):
          </div>
          <div className="flex flex-wrap gap-1">
            {post.content.mediaUrls.map((url, index) => {
              // Determine if it's an image or video based on file extension
              const isImage = /\.(jpg|jpeg|png|gif|webp)$/i.test(url);
              const isVideo = /\.(mp4|mov|avi|webm)$/i.test(url);
              
              // Use proxy endpoint for Firebase Storage URLs
              const imageUrl = isImage ? getImageUrl(url) || url : url;
              
              return (
                <div key={index} className="relative">
                  {isImage ? (
                    <Image
                      src={imageUrl}
                      alt={`Media ${index + 1}`}
                      width={40}
                      height={40}
                      className="rounded object-cover border border-palette-cream/10 dark:border-palette-cream/10"
                      unoptimized
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        target.style.display = 'none';
                      }}
                    />
                  ) : isVideo ? (
                    <div className="w-10 h-10 bg-palette-dark-lighter dark:bg-palette-dark-lighter rounded flex items-center justify-center border border-palette-cream/10 dark:border-palette-cream/10">
                      <span className="text-xs">🎥</span>
                    </div>
                  ) : (
                    <div className="w-10 h-10 bg-palette-dark-lighter dark:bg-palette-dark-lighter rounded flex items-center justify-center border border-palette-cream/10 dark:border-palette-cream/10">
                      <span className="text-xs">📎</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
