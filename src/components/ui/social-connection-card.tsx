'use client'

import React from 'react';
import { Card } from '@/components/ui/card';
import { Check, Unlink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Image from 'next/image';
import { toast } from 'sonner';

interface SocialConnectionCardProps {
  platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord';
  isConnected: boolean;
  onConnect: () => void;
  onDisconnect?: () => void;
  accountName?: string;
  accountHandle?: string;
  profileImageUrl?: string;
}

const platformConfig = {
  linkedin: {
    name: 'LinkedIn',
    description: 'Connect your LinkedIn profile and company pages',
    logo: (
      <svg viewBox="0 0 24 24" className="w-12 h-12" fill="#0A66C2">
        <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
      </svg>
    ),
    color: 'border-[#0A66C2]',
    bgColor: 'bg-[#0A66C2]/5',
  },
  x: {
    name: 'X',
    description: 'Connect your X account for micro-blogging',
    logo: (
      <svg viewBox="0 0 24 24" className="w-12 h-12" fill="#000000">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
      </svg>
    ),
    color: 'border-gray-800',
    bgColor: 'bg-gray-800/5',
  },
  facebook: {
    name: 'Facebook Pages',
    description: 'Connect your Facebook pages for business posting',
    logo: (
      <svg viewBox="0 0 24 24" className="w-12 h-12" fill="#1877F2">
        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
      </svg>
    ),
    color: 'border-[#1877F2]',
    bgColor: 'bg-[#1877F2]/5',
  },
  threads: {
    name: 'Threads',
    description: 'Connect your Threads account for text-based posts',
    logo: (
      <Image src="/threads-logo.webp" alt="Threads" width={48} height={48} className="object-contain" />
    ),
    color: 'border-gray-800',
    bgColor: 'bg-gray-800/5',
  },
  youtube: {
    name: 'YouTube',
    description: 'Connect your YouTube channel for video uploads',
    logo: (
      <Image src="/youtube-logo.svg" alt="YouTube" width={48} height={48} className="object-contain" />
    ),
    color: 'border-[#FF0000]',
    bgColor: 'bg-[#FF0000]/5',
  },
  instagram: {
    name: 'Instagram',
    description: 'Connect your Instagram Business account (linked to Facebook Page)',
    logo: (
      <Image src="/instagram-logo.png" alt="Instagram" width={48} height={48} className="object-contain" />
    ),
    color: 'border-[#E4405F]',
    bgColor: 'bg-gradient-to-r from-[#E4405F]/5 via-[#F56040]/5 to-[#FCAF45]/5',
  },
  reddit: {
    name: 'Reddit',
    description: 'Connect your Reddit account to post to subreddits',
    logo: (
      <svg viewBox="0 0 24 24" className="w-12 h-12" fill="#FF4500">
        <path d="M12 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0zm5.01 4.744c.688 0 1.25.561 1.25 1.249a1.25 1.25 0 0 1-2.498.056l-2.597-.547-.8 3.747c1.824.07 3.48.632 4.674 1.488.308-.309.73-.491 1.207-.491.968 0 1.754.786 1.754 1.754 0 .716-.435 1.333-1.01 1.614a3.111 3.111 0 0 1 .042.52c0 2.694-3.13 4.87-7.004 4.87-3.874 0-7.004-2.176-7.004-4.87 0-.183.015-.366.043-.534A1.748 1.748 0 0 1 4.028 12c0-.968.786-1.754 1.754-1.754.463 0 .898.196 1.207.49 1.207-.883 2.878-1.43 4.744-1.487l.885-4.182a.342.342 0 0 1 .14-.197.35.35 0 0 1 .238-.042l2.906.617a1.214 1.214 0 0 1 1.108-.701zM9.25 12C8.561 12 8 12.562 8 13.25c0 .687.561 1.248 1.25 1.248.687 0 1.248-.561 1.248-1.249 0-.688-.561-1.249-1.249-1.249zm5.5 0c-.687 0-1.248.561-1.248 1.25 0 .687.561 1.248 1.249 1.248.688 0 1.249-.561 1.249-1.249 0-.687-.562-1.249-1.25-1.249zm-5.466 3.99a.327.327 0 0 0-.231.094.33.33 0 0 0 0 .463c.842.842 2.484.913 2.961.913.477 0 2.105-.056 2.961-.913a.361.361 0 0 0 .029-.463.33.33 0 0 0-.464 0c-.547.533-1.684.73-2.512.73-.828 0-1.979-.196-2.512-.73a.326.326 0 0 0-.232-.095z"/>
      </svg>
    ),
    color: 'border-[#FF4500]',
    bgColor: 'bg-[#FF4500]/5',
  },
  tiktok: {
    name: 'TikTok',
    description: 'Connect your TikTok account to post videos',
    logo: (
      <Image src="/tiktok-logo.svg" alt="TikTok" width={48} height={48} className="object-contain brightness-0 invert" />
    ),
    color: 'border-gray-800',
    bgColor: 'bg-gray-800/5',
  },
  pinterest: {
    name: 'Pinterest',
    description: 'Connect your Pinterest account to create and manage pins',
    logo: (
      <Image src="/pinterest-logo.svg" alt="Pinterest" width={48} height={48} className="object-contain" />
    ),
    color: 'border-[#BD081C]',
    bgColor: 'bg-[#BD081C]/5',
  },
  discord: {
    name: 'Discord',
    description: 'Connect your Discord account to post messages via webhooks',
    logo: (
      <Image 
        src="/discord-logo.svg" 
        alt="Discord" 
        width={48} 
        height={48} 
        className="object-contain" 
        style={{ filter: 'brightness(0) invert(1)' }}
      />
    ),
    color: 'border-[#5865F2]',
    bgColor: 'bg-[#5865F2]/5',
  },
};

export function SocialConnectionCard({
  platform,
  isConnected,
  onConnect,
  onDisconnect,
  accountName,
  accountHandle,
  profileImageUrl,
}: SocialConnectionCardProps) {
  const config = platformConfig[platform];

  const handleClick = () => {
    if (!isConnected) {
      if (platform === 'linkedin') {
        // Show toast message for LinkedIn instead of connecting
        toast.info('LinkedIn integration is coming soon! Stay tuned for updates.', {
          duration: 4000,
        });
        return;
      }
      onConnect();
    }
  };

  const handleDisconnect = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onDisconnect) {
      onDisconnect();
    }
  };

  return (
    <Card 
      className={`p-3 border-2 ${isConnected ? config.color : 'border-palette-navy/20'} bg-palette-cream transition-all ${!isConnected ? 'cursor-pointer hover:bg-palette-cream/80' : ''}`}
      onClick={handleClick}
    >
      <div className="flex items-center gap-3">
        {/* Logo */}
        <div className={`${config.bgColor} p-2 rounded-full flex-shrink-0`}>
          <div className="w-8 h-8 flex items-center justify-center">
            {config.logo}
          </div>
        </div>

        {/* Platform Info */}
        <div className="flex flex-col flex-1">
          <h3 className="text-base font-semibold text-gray-900">{config.name}</h3>
          
          {isConnected ? (
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2 text-green-600">
                <Check className="w-4 h-4" />
                <span className="text-sm font-medium">Connected</span>
              </div>
              {accountName && (
                <div className="flex items-center gap-2">
                  {profileImageUrl && (
                    <Image
                      src={profileImageUrl}
                      alt={accountName}
                      width={24}
                      height={24}
                      className="rounded-full"
                    />
                  )}
                  <div>
                    <p className="text-sm font-medium text-gray-900">{accountName}</p>
                    {accountHandle && (
                      <p className="text-xs text-gray-500">{accountHandle}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-gray-500">{config.description}</p>
          )}
        </div>

        {/* Right Side Actions */}
        <div className="flex items-center gap-2">
          {/* Available Soon Badge for LinkedIn */}
          {platform === 'linkedin' && !isConnected && (
            <span className="text-xs bg-palette-gold text-palette-navy px-2 py-1 rounded-full font-medium">
              Available Soon
            </span>
          )}
          
          {/* Disconnect Button */}
          {isConnected && onDisconnect && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleDisconnect}
              className="text-red-600 hover:text-red-700 hover:bg-red-50"
            >
              <Unlink className="w-4 h-4 mr-2" />
              Disconnect
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}
