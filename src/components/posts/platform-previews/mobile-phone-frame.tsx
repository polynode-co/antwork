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
  hideSidebar?: boolean
  hideThemeToggle?: boolean
}

export function MobilePhoneFrame({
  children,
  theme: themeProp,
  toggleTheme: toggleThemeProp,
  selectedAccounts = [],
  currentAccount,
  onPlatformChange,
  hideSidebar = false,
  hideThemeToggle = false
}: MobilePhoneFrameProps) {
  // Use internal theme management if toggleTheme prop is not provided
  const internalTheme = usePreviewTheme(currentAccount.platform)
  const theme = toggleThemeProp ? themeProp : internalTheme.theme
  const toggleTheme = toggleThemeProp || internalTheme.toggleTheme

  const isDark = theme === 'dark'
  const isTikTok = currentAccount.platform === 'tiktok'
  const isYouTube = currentAccount.platform === 'youtube'
  const hasTransparentBackground = isTikTok || isYouTube
  const statusBarIsDark = hasTransparentBackground ? false : isDark

  const handlePlatformClick = (clickedAccount: SocialAccount) => {
    if (onPlatformChange) {
      onPlatformChange(clickedAccount)
    }
  }

  // Force hide sidebar if hideSidebar is true, regardless of selectedAccounts
  const hasRightSidebar = hideSidebar ? false : (selectedAccounts.length > 1)
  const showThemeToggle = !hideThemeToggle && toggleTheme
  
  return (
    <div className={`flex items-center justify-center pt-0 ${hasRightSidebar || showThemeToggle ? 'gap-6' : ''}`}>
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
              <div className={`absolute top-0 left-0 right-0 h-11 ${hasTransparentBackground ? 'bg-transparent' : (statusBarIsDark ? 'bg-black' : 'bg-white')} z-10 flex items-center justify-between px-6 pt-2`} style={hasTransparentBackground ? { backgroundColor: 'transparent' } : undefined}>
                <div className={`text-[13px] font-semibold ${hasTransparentBackground || statusBarIsDark ? 'text-white' : 'text-black'}`}>9:41</div>
                <div className="flex items-center gap-1.5">
                  {/* Signal bars */}
                  <svg width="18" height="12" viewBox="0 0 18 12" fill="none" className={hasTransparentBackground || statusBarIsDark ? 'text-white' : 'text-black'}>
                    <rect x="0" y="8" width="3" height="4" fill="currentColor" />
                    <rect x="5" y="5" width="3" height="7" fill="currentColor" />
                    <rect x="10" y="2" width="3" height="10" fill="currentColor" />
                    <rect x="15" y="0" width="3" height="12" fill="currentColor" />
                  </svg>
                  {/* WiFi */}
                  <svg width="18" height="12" viewBox="0 0 18 14" fill="none" className={hasTransparentBackground || statusBarIsDark ? 'text-white' : 'text-black'}>
                    <path d="M1.5 5C3.5 3 6 2 9 2C12 2 14.5 3 16.5 5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none"/>
                    <path d="M4 8.5C6 7 7.5 6.5 9 6.5C10.5 6.5 12 7 14 8.5" stroke="currentColor" strokeWidth="3" strokeLinecap="round" fill="none"/>
                    <circle cx="9" cy="12" r="1.5" fill="currentColor"/>
                  </svg>
                  {/* Battery */}
                  <svg width="27" height="13" viewBox="0 0 27 13" fill="none" className={hasTransparentBackground || statusBarIsDark ? 'text-white' : 'text-black'}>
                    <rect x="0.5" y="0.5" width="22" height="12" rx="2.5" stroke="currentColor" opacity="0.35"/>
                    <path opacity="0.4" d="M25 4V9C25.83 8.66 26.5 7.87 26.5 7V6C26.5 5.13 25.83 4.34 25 4Z" fill="currentColor"/>
                    <rect x="2" y="2" width="18" height="9" rx="1" fill="currentColor"/>
                  </svg>
                </div>
              </div>

              {/* Content Area - Scrollable */}
              <div className="flex-1 overflow-y-auto pt-11 pb-8 scrollbar-hide">
                {children}
              </div>

              {/* Home Indicator */}
              <div className={`absolute bottom-2 left-1/2 -translate-x-1/2 w-[134px] h-[5px] ${isDark ? 'bg-white' : 'bg-black'} rounded-full z-10`}></div>
            </div>
          </div>
        </div>
      </div>

      {/* Right side controls - Platform switcher and theme toggle */}
      {(hasRightSidebar || showThemeToggle) && (
        <div className="flex flex-col gap-2 flex-shrink-0">
          {/* Theme toggle button - Top of right sidebar */}
          {showThemeToggle && (
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleTheme}
              className="h-10 w-10 rounded-lg bg-transparent hover:bg-gray-100/80 border-0 shadow-none"
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {isDark ? <Sun className="h-5 w-5 text-gray-700" /> : <Moon className="h-5 w-5 text-gray-700" />}
            </Button>
          )}
          
          {/* Platform switcher menu */}
          {hasRightSidebar && (
            <>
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
            </>
          )}
        </div>
      )}
    </div>
  )
}

