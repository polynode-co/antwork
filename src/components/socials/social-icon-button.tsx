'use client'

import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import Image from 'next/image'

interface SocialIconButtonProps {
  platform: 'linkedin' | 'x' | 'facebook' | 'threads' | 'youtube' | 'instagram' | 'reddit' | 'tiktok' | 'pinterest' | 'discord'
  onConnect: () => void
  disabled?: boolean
}

const platformConfig = {
  linkedin: {
    name: 'LinkedIn',
    icon: 'in',
    color: 'bg-[#0A66C2] hover:bg-[#004182]',
    description: 'Connect your LinkedIn personal profile or company page',
    isImage: false,
  },
  x: {
    name: 'X (Twitter)',
    icon: '𝕏',
    color: 'bg-black hover:bg-gray-800',
    description: 'Connect your X (Twitter) account',
    isImage: false,
  },
  facebook: {
    name: 'Facebook',
    icon: 'f',
    color: 'bg-[#1877F2] hover:bg-[#0C5DBD]',
    description: 'Connect your Facebook business page',
    isImage: false,
  },
  threads: {
    name: 'Threads',
    icon: '/threads-logo.webp',
    color: 'bg-black hover:bg-gray-800',
    description: 'Connect your Threads account',
    isImage: true,
  },
  youtube: {
    name: 'YouTube',
    icon: '/youtube-logo.svg',
    color: 'bg-white hover:bg-gray-100 border-2 border-gray-200',
    description: 'Connect your YouTube channel for video uploads',
    isImage: true,
  },
  instagram: {
    name: 'Instagram',
    icon: '/instagram-logo.png',
    color: 'bg-gradient-to-r from-[#E4405F] via-[#F56040] to-[#FCAF45] hover:from-[#C13584] hover:via-[#E1306C]',
    description: 'Connect your Instagram Business account (linked to Facebook Page)',
    isImage: true,
  },
  reddit: {
    name: 'Reddit',
    icon: '/reddit-logo.svg',
    color: 'bg-white hover:bg-gray-100 border-2 border-gray-200',
    description: 'Connect your Reddit account to post to subreddits',
    isImage: true,
  },
  tiktok: {
    name: 'TikTok',
    icon: '/tiktok-logo.svg',
    color: 'bg-black hover:bg-gray-800',
    description: 'Connect your TikTok account to post videos',
    isImage: true,
  },
  pinterest: {
    name: 'Pinterest',
    icon: '/pinterest-logo.svg',
    color: 'bg-white hover:bg-gray-100 border-2 border-gray-200',
    description: 'Connect your Pinterest account to create pins',
    isImage: true,
  },
  discord: {
    name: 'Discord',
    icon: '/discord-logo.svg',
    color: 'bg-[#5865F2] hover:bg-[#4752C4]',
    description: 'Connect your Discord account to post messages',
    isImage: true,
  },
}

export function SocialIconButton({ platform, onConnect, disabled }: SocialIconButtonProps) {
  const config = platformConfig[platform]

  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            onClick={onConnect}
            disabled={disabled}
            className={`w-16 h-16 rounded-2xl ${config.color} text-white text-2xl font-bold shadow-lg transition-all hover:scale-105 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100 flex items-center justify-center`}
          >
            {config.isImage ? (
              <Image 
                src={config.icon} 
                alt={config.name} 
                width={32} 
                height={32} 
                className={`object-contain ${platform === 'tiktok' ? 'brightness-0 invert' : ''}`}
                style={platform === 'discord' ? { filter: 'brightness(0) invert(1)' } : undefined}
              />
            ) : (
              config.icon
            )}
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="bg-gray-900 text-white px-4 py-2 max-w-xs">
          <p className="font-semibold mb-1">{config.name}</p>
          {disabled ? (
            <p className="text-xs text-gray-300">Account limit reached. Upgrade your plan to connect more accounts.</p>
          ) : (
            <p className="text-xs text-gray-300">{config.description}</p>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

