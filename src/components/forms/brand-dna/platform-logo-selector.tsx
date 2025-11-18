"use client"

import React from 'react'
import Image from 'next/image'
import { Check } from 'lucide-react'
import { getPlatformLogo } from '@/lib/platform-utils'

interface PlatformLogoSelectorProps {
  options: string[]
  selected: string[]
  onChange: (selected: string[]) => void
}

// Platform logo mapping for display names
const getPlatformLogoFromDisplayName = (displayName: string): string | null => {
  const nameMap: Record<string, string> = {
    'Instagram': 'instagram',
    'LinkedIn': 'linkedin',
    'TikTok': 'tiktok',
    'YouTube': 'youtube',
    'YouTube Shorts': 'youtube',
    'Twitter/X': 'x',
    'Facebook': 'facebook',
    'Pinterest': 'pinterest',
    'Reddit': 'reddit',
    'Discord': 'discord',
    'Threads': 'threads'
  }
  const platformKey = nameMap[displayName]
  if (!platformKey) return null
  
  // Use getPlatformLogo for known platforms, or return null for unknown
  return getPlatformLogo(platformKey)
}

export function PlatformLogoSelector({ options, selected, onChange }: PlatformLogoSelectorProps) {
  const togglePlatform = (platform: string) => {
    if (selected.includes(platform)) {
      onChange(selected.filter(item => item !== platform))
    } else {
      // No limit - allow all platforms to be selected
      onChange([...selected, platform])
    }
  }

  return (
    <div className="flex flex-wrap gap-3">
      {options.map((platform) => {
        const isSelected = selected.includes(platform)
        const logoPath = getPlatformLogoFromDisplayName(platform)
        
        return (
          <button
            key={platform}
            type="button"
            onClick={() => togglePlatform(platform)}
            className={`relative w-12 h-12 rounded-lg flex items-center justify-center transition-all duration-200 hover:scale-110 active:scale-95 border-2 ${
              isSelected
                ? 'border-palette-navy bg-palette-navy/10 shadow-md ring-2 ring-palette-navy/20'
                : 'border-gray-200 bg-white hover:border-gray-300 hover:shadow-sm'
            }`}
            title={platform}
          >
            {logoPath ? (
              <Image
                src={logoPath}
                alt={platform}
                width={32}
                height={32}
                className="object-contain w-8 h-8"
              />
            ) : (
              <span className="text-xs font-medium text-gray-600">{platform.charAt(0)}</span>
            )}
            {isSelected && (
              <div className="absolute -top-1 -right-1 w-5 h-5 bg-palette-navy rounded-full flex items-center justify-center border-2 border-white">
                <Check className="w-3 h-3 text-white" />
              </div>
            )}
          </button>
        )
      })}
    </div>
  )
}





