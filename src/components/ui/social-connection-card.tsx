'use client'

import React from 'react';
import { Card } from '@/components/ui/card';
import { Check } from 'lucide-react';
import Image from 'next/image';

interface SocialConnectionCardProps {
  platform: 'linkedin' | 'x' | 'youtube';
  isConnected: boolean;
  onConnect: () => void;
  accountName?: string;
  accountHandle?: string;
  profileImageUrl?: string;
}

const platformConfig = {
  linkedin: {
    name: 'LinkedIn',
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
    logo: (
      <svg viewBox="0 0 24 24" className="w-12 h-12" fill="#000000">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/>
      </svg>
    ),
    color: 'border-gray-800',
    bgColor: 'bg-gray-800/5',
  },
  youtube: {
    name: 'YouTube',
    logo: (
      <svg viewBox="0 0 24 24" className="w-12 h-12" fill="#FF0000">
        <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
      </svg>
    ),
    color: 'border-[#FF0000]',
    bgColor: 'bg-[#FF0000]/5',
  },
};

export function SocialConnectionCard({
  platform,
  isConnected,
  onConnect,
  accountName,
  accountHandle,
  profileImageUrl,
}: SocialConnectionCardProps) {
  const config = platformConfig[platform];

  const handleClick = () => {
    if (!isConnected) {
      onConnect();
    }
  };

  return (
    <Card 
      className={`p-6 border-2 ${isConnected ? config.color : 'border-palette-navy/20'} bg-palette-cream transition-all ${!isConnected ? 'cursor-pointer hover:bg-palette-cream/80' : ''}`}
      onClick={handleClick}
    >
      <div className="flex items-center gap-4">
        {/* Logo */}
        <div className={`${config.bgColor} p-3 rounded-full flex-shrink-0`}>
          <div className="w-10 h-10 flex items-center justify-center">
            {config.logo}
          </div>
        </div>

        {/* Platform Info */}
        <div className="flex flex-col flex-1">
          <h3 className="text-lg font-semibold text-gray-900">{config.name}</h3>
          
          {isConnected ? (
            <div className="flex flex-col gap-1">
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
            <p className="text-sm text-gray-500">Not connected</p>
          )}
        </div>
      </div>
    </Card>
  );
}
