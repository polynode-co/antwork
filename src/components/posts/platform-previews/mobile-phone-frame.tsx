'use client'

import React from 'react'
import Image from 'next/image'
import { Button } from '@/components/ui/button'
import { Sun, Moon } from 'lucide-react'
import { SocialAccount } from '@/types/database'
import { getPlatformLogo } from '@/lib/platform-utils'
import { usePreviewTheme } from './use-preview-theme'

interface MobilePhoneFrameProps {
  children: React.ReactNode
  theme?: 'light' | 'dark'
  toggleTheme?: () => void
  selectedAccounts?: SocialAccount[]
  currentAccount: SocialAccount
  onPlatformChange?: (account: SocialAccount) => void
}

export function MobilePhoneFrame({
  children,
  theme: themeProp,
  toggleTheme: toggleThemeProp,
  selectedAccounts = [],
  currentAccount,
  onPlatformChange
}: MobilePhoneFrameProps) {
  // Use internal theme management if toggleTheme prop is not provided
  const internalTheme = usePreviewTheme(currentAccount.platform)
  const theme = toggleThemeProp ? themeProp : internalTheme.theme
  const toggleTheme = toggleThemeProp || internalTheme.toggleTheme

  const isDark = theme === 'dark'
  const isTikTok = currentAccount.platform === 'tiktok'
  const isYouTube = currentAccount.platform === 'youtube'
  const hasTransparentBackground = isTikTok || isYouTube

  const handlePlatformClick = (clickedAccount: SocialAccount) => {
    if (onPlatformChange) {
      onPlatformChange(clickedAccount)
    }
  }

  return (
    <div className="flex items-center justify-center gap-6 pt-0">
      {/* Theme toggle button - Left side, outside phone */}
      {toggleTheme && (
        <div className="flex-shrink-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            className="h-10 w-10 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 shadow-md"
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          >
            {isDark ? <Sun className="h-5 w-5 text-gray-700" /> : <Moon className="h-5 w-5 text-gray-700" />}
          </Button>
        </div>
      )}
      
      {/* iPhone Frame - Center */}
      <div className="relative w-[375px] max-w-full flex-shrink-0">
        {/* Phone Chassis */}
        <div className="relative bg-gray-900 rounded-[3rem] p-2 shadow-2xl">
          {/* Screen Bezel */}
          <div className="bg-black rounded-[2.5rem] overflow-hidden">
            {/* Notch/Dynamic Island */}
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[126px] h-[30px] bg-black rounded-b-[1.5rem] z-20">
              {/* Speaker */}
              <div className="absolute top-2 left-1/2 -translate-x-1/2 w-[56px] h-[5px] bg-gray-800 rounded-full"></div>
              {/* Camera */}
              <div className="absolute top-[6px] left-1/2 translate-x-[28px] w-[8px] h-[8px] bg-gray-800 rounded-full"></div>
            </div>

            {/* Screen Content */}
            <div className={`relative ${hasTransparentBackground ? 'bg-transparent' : (isDark ? 'bg-black' : 'bg-white')} min-h-[812px] max-h-[812px] overflow-hidden flex flex-col`}>
              {/* Status Bar */}
              <div className={`absolute top-0 left-0 right-0 h-11 ${hasTransparentBackground ? 'bg-transparent' : (isDark ? 'bg-black' : 'bg-white')} z-10 flex items-center justify-between px-6 pt-2`} style={hasTransparentBackground ? { backgroundColor: 'transparent' } : undefined}>
                <div className={`text-[13px] font-semibold ${hasTransparentBackground || isDark ? 'text-white' : 'text-black'}`}>9:41</div>
                <div className="flex items-center gap-1">
                  <div className={`w-[17px] h-[11px] border ${hasTransparentBackground || isDark ? 'border-white' : 'border-black'} rounded-sm`}>
                    <div className={`w-[13px] h-[7px] ${hasTransparentBackground || isDark ? 'bg-white' : 'bg-black'} rounded-[1px] m-[1px]`}></div>
                  </div>
                  <svg className="w-[17px] h-[11px]" viewBox="0 0 17 11" fill="none">
                    <rect x="0" y="0" width="17" height="11" rx="1" fill={hasTransparentBackground || isDark ? 'white' : 'black'}/>
                    <rect x="2" y="2" width="13" height="7" rx="0.5" fill={hasTransparentBackground || isDark ? 'black' : 'white'}/>
                    <rect x="3" y="3" width="11" height="5" rx="0.5" fill={hasTransparentBackground || isDark ? 'white' : 'black'}/>
                  </svg>
                </div>
              </div>

              {/* Content Area - Scrollable */}
              <div className="flex-1 overflow-y-auto pt-11 pb-8">
                {children}
              </div>

              {/* Home Indicator */}
              <div className={`absolute bottom-2 left-1/2 -translate-x-1/2 w-[134px] h-[5px] ${isDark ? 'bg-white' : 'bg-black'} rounded-full z-10`}></div>
            </div>
          </div>
        </div>
      </div>

      {/* Platform switcher menu - Right side, outside phone */}
      {selectedAccounts.length > 1 && (
        <div className="flex flex-col gap-2 flex-shrink-0">
          {selectedAccounts.map((acc) => {
            const logoPath = getPlatformLogo(acc.platform)
            const isActive = acc.id === currentAccount.id
            return (
              <button
                key={acc.id}
                onClick={() => handlePlatformClick(acc)}
                className={`w-10 h-10 rounded-lg border-2 flex items-center justify-center transition-all ${
                  isActive
                    ? 'border-gray-900 bg-white shadow-lg scale-110'
                    : 'border-gray-300 bg-white hover:border-gray-400 hover:shadow-md'
                }`}
                aria-label={`Switch to ${acc.platform}`}
              >
                {logoPath ? (
                  <Image
                    src={logoPath}
                    alt={acc.platform}
                    width={20}
                    height={20}
                    className="object-contain"
                  />
                ) : (
                  <span className="text-xs font-semibold">{acc.platform.charAt(0).toUpperCase()}</span>
                )}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

