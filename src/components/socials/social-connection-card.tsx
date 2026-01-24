'use client'

import React from 'react';
import { Card } from '@/components/ui/card';
import { Check, Unlink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import Image from 'next/image';
import { toast } from 'sonner';

interface SocialConnectionCardProps {
  platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'tiktok' | 'pinterest';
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
      className={`p-3 border-2 ${isConnected ? config.color : 'border-palette-navy/20 dark:border-palette-cream/20'} bg-white dark:bg-palette-dark transition-all ${!isConnected ? 'cursor-pointer hover:bg-white/80 dark:hover:bg-palette-cream/5' : ''}`}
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
          <h3 className="text-base font-semibold text-gray-900 dark:text-palette-cream">{config.name}</h3>
          
          {isConnected ? (
            <div className="flex flex-col gap-0.5">
              <div className="flex items-center gap-2 text-green-600 dark:text-green-400">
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
                    <p className="text-sm font-medium text-gray-900 dark:text-palette-cream">{accountName}</p>
                    {accountHandle && (
                      <p className="text-xs text-gray-500 dark:text-palette-cream/70">{accountHandle}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-gray-500 dark:text-palette-cream/70">{config.description}</p>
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
              className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 hover:bg-red-50 dark:hover:bg-red-900/20"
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
