'use client';

import React from 'react';
import Image from 'next/image';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Check, MoreVertical, RefreshCw, KeyRound, Unlink } from 'lucide-react';
import type { SocialAccount } from '@/types/database';
import { cn } from '@/lib/utils';
import { getImageUrl } from '@/lib/image-utils';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { socialMediaColors } from '@/lib/colors';

interface ConnectedSocialAccountProps {
  account: SocialAccount;
  onDisconnect?: (accountId: string, accountName: string, platform: string) => void;
  onRefresh?: (accountId: string, accountName: string, platform: string) => void;
  onReauthenticate?: (accountId: string, accountName: string, platform: string) => void;
  showDisconnect?: boolean;
  showActions?: boolean; // Show dropdown menu with all actions
  // Selection props
  selectable?: boolean;
  selected?: boolean;
  onSelect?: (accountId: string) => void;
  size?: 'sm' | 'md' | 'lg';
  showConnectedDate?: boolean;
  hideAccountInfo?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  borderColor?: string; // Custom border color class (e.g., 'border-palette-gold')
  workspaceId?: string; // Workspace ID for API calls
  userId?: string; // User ID for API calls
}

const getPlatformIcon = (platform: string) => {
  switch (platform) {
    case 'linkedin':
      return { icon: 'in', color: `bg-[${socialMediaColors.linkedin}]`, isImage: false };
    case 'x':
      return { icon: '𝕏', color: `bg-[${socialMediaColors.x}]`, isImage: false };
    case 'facebook':
      return { icon: 'f', color: `bg-[${socialMediaColors.facebook}]`, isImage: false };
    case 'threads':
      return { icon: '/threads-logo.webp', color: `bg-[${socialMediaColors.threads}]`, isImage: true };
    case 'youtube':
      return { icon: '/youtube-logo.svg', color: `bg-[${socialMediaColors.youtube}]`, isImage: true };
    case 'instagram':
      return { icon: '/instagram-logo.png', color: `bg-gradient-to-r from-[${socialMediaColors.instagram.start}] to-[${socialMediaColors.instagram.end}]`, isImage: true };
    case 'tiktok':
      return { icon: '/tiktok-logo.svg', color: `bg-[${socialMediaColors.tiktok}]`, isImage: true };
    case 'pinterest':
      return { icon: '/pinterest-logo.svg', color: `bg-[${socialMediaColors.pinterest}]`, isImage: true };
    default:
      return { icon: '?', color: 'bg-gray-500', isImage: false };
  }
};

const getIcon = (name: string) => {
  if (name.length <= 2) return name.toUpperCase();
  return name.substring(0, 1).toUpperCase();
};

export function ConnectedSocialAccount({
  account,
  onDisconnect,
  onRefresh,
  onReauthenticate,
  showDisconnect = false,
  showActions = false,
  selectable = false,
  selected = false,
  onSelect,
  size = 'md',
  showConnectedDate = true,
  hideAccountInfo = false,
  disabled = false,
  disabledReason,
  borderColor,
}: ConnectedSocialAccountProps) {
  const platformIcon = getPlatformIcon(account.platform);

  // Size variants
  const sizeClasses = {
    sm: {
      avatar: 'w-12 h-12',
      badge: 'w-5 h-5',
      badgeText: 'text-[10px]',
      badgeImageSize: 14,
      name: 'text-xs',
      handle: 'text-[10px]',
      maxWidth: 'max-w-[80px]',
    },
    md: {
      avatar: 'w-16 h-16 sm:w-20 sm:h-20',
      badge: 'w-6 h-6 sm:w-7 sm:h-7',
      badgeText: 'text-xs',
      badgeImageSize: 22,
      name: 'text-sm sm:text-base',
      handle: 'text-xs sm:text-sm',
      maxWidth: 'max-w-[100px] sm:max-w-[120px]',
    },
    lg: {
      avatar: 'w-20 h-20 sm:w-24 sm:h-24',
      badge: 'w-7 h-7 sm:w-8 sm:h-8',
      badgeText: 'text-xs sm:text-sm',
      badgeImageSize: 26,
      name: 'text-sm sm:text-base',
      handle: 'text-xs sm:text-sm',
      maxWidth: 'max-w-[120px] sm:max-w-[150px]',
    },
  };

  const sizes = sizeClasses[size];

  const handleClick = () => {
    if (selectable && onSelect && !disabled) {
      onSelect(account.id);
    }
  };

  const content = (
    <>
      {/* Profile Picture with Platform Badge */}
      <div className="relative pt-1 pr-1">
        <Avatar
          className={cn(
            sizes.avatar,
            borderColor 
              ? 'border-4 transition-all relative overflow-hidden'
              : 'border-2 shadow-md transition-all relative overflow-hidden',
            borderColor 
              ? borderColor
              : (selectable
                ? selected
                  ? 'border-gray-300 dark:border-gray-300 ring-2 ring-gray-300 dark:ring-gray-300/30'
                  : disabled
                  ? 'border-gray-200 dark:border-palette-cream/20 opacity-50 cursor-not-allowed'
                  : 'border-gray-200 dark:border-palette-cream/20 hover:border-gray-300 dark:hover:border-palette-cream/40 cursor-pointer'
                : 'border-gray-200 dark:border-palette-cream/20 group-hover:shadow-lg'),
            selectable && !disabled && 'cursor-pointer'
          )}
          onClick={selectable && !disabled ? handleClick : undefined}
        >
          {account.profileImageUrl ? (
            (account.platform === 'tiktok' || account.platform === 'instagram' || account.platform === 'facebook') ? (
              // For TikTok, Instagram, and Facebook, use regular img tag to bypass Next.js optimization
              // These platforms' CDNs often block requests from image optimization services
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={account.profileImageUrl}
                alt={account.accountName}
                className="w-full h-full object-cover rounded-full"
                crossOrigin="anonymous"
                referrerPolicy="no-referrer"
                onError={(e) => {
                  const target = e.target as HTMLImageElement;
                  target.style.display = 'none';
                }}
              />
            ) : (
              <Image
                src={getImageUrl(account.profileImageUrl) || account.profileImageUrl}
                alt={account.accountName}
                fill
                sizes="(max-width: 768px) 64px, 80px"
                className="object-cover"
                quality={95}
                onError={(e) => {
                  const target = e.target as HTMLImageElement;
                  target.style.display = 'none';
                }}
              />
            )
          ) : null}
          <AvatarFallback className="bg-gradient-to-br from-gray-400 to-gray-600 dark:from-palette-cream/20 dark:to-palette-cream/10 text-white dark:text-palette-cream font-bold">
            {getIcon(account.accountName)}
          </AvatarFallback>
        </Avatar>
        {/* Platform Icon Badge */}
        <div
          className={cn(
            `absolute -bottom-1 -right-1 rounded-full flex items-center justify-center border-2 border-white dark:border-palette-dark shadow-md transition-all`,
            sizes.badge,
            platformIcon.isImage ? 'p-0.5' : ''
          )}
          style={{ 
            backgroundColor: account.platform === 'linkedin' ? '#0A66C2' :
                           account.platform === 'youtube' ? '#FF0000' :
                           account.platform === 'facebook' ? '#1877F2' :
                           account.platform === 'x' ? '#000000' :
                           account.platform === 'threads' ? '#000000' :
                           account.platform === 'tiktok' ? '#000000' :
                           account.platform === 'pinterest' ? '#BD081C' :
                           account.platform === 'instagram' ? undefined : // Use gradient for Instagram
                           '#6B7280', // gray-500 fallback
            ...(account.platform === 'instagram' ? {
              backgroundImage: 'linear-gradient(to right, #E4405F, #FCAF45)'
            } : {})
          }}
        >
          {platformIcon.isImage ? (
            <Image
              src={platformIcon.icon}
              alt={account.platform}
              width={sizes.badgeImageSize}
              height={sizes.badgeImageSize}
              className={cn(
                'object-contain w-full h-full',
                account.platform === 'youtube' ? 'brightness-0 invert' : '',
                account.platform === 'tiktok' ? 'brightness-0 invert' : '',
                account.platform === 'pinterest' ? 'brightness-0 invert' : ''
              )}
            />
          ) : (
            <span className={cn(
              'font-bold',
              sizes.badgeText,
              'text-white'
            )}>
              {platformIcon.icon}
            </span>
          )}
        </div>
        {/* Selected indicator */}
        {(selectable && selected) || borderColor ? (
          <div className={cn(
            "absolute top-0 right-0 rounded-full flex items-center justify-center border-2 border-white shadow-md z-10",
            "w-5 h-5 bg-palette-orange dark:bg-palette-orange"
          )}>
            <Check className="w-3 h-3 text-white" />
          </div>
        ) : null}
      </div>

      {/* Account Info */}
      {!hideAccountInfo && !selectable && (
        <div className="mt-2 text-center w-full">
          <p className={cn('font-medium text-gray-900 dark:text-palette-cream truncate w-full mx-auto', sizes.name, sizes.maxWidth)}>
            {account.accountName}
          </p>
          {account.accountHandle && (
            <p className={cn('text-gray-500 dark:text-palette-cream/70 truncate w-full mx-auto', sizes.handle, sizes.maxWidth)}>
              {account.accountHandle}
            </p>
          )}
          {showConnectedDate && (
            <p className="text-xs text-gray-400 dark:text-palette-cream/60 mt-1">
              {account.connectedAt?.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </p>
          )}
        </div>
      )}

      {/* Action Buttons */}
      {showActions && (
        <div className="mt-2 opacity-0 group-hover:opacity-100 transition-opacity">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                onClick={(e) => e.stopPropagation()}
                className="text-xs text-gray-600 dark:text-palette-cream/70 hover:text-gray-900 dark:hover:text-palette-cream p-1 rounded hover:bg-gray-100 dark:hover:bg-palette-cream/10"
                aria-label={`Manage ${account.accountName}`}
              >
                <MoreVertical className="w-4 h-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bg-white dark:bg-palette-dark border-gray-300 dark:border-palette-cream/20">
              {onRefresh && account.refreshToken && 
               account.platform !== 'facebook' && 
               account.platform !== 'threads' && (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    onRefresh(account.id, account.accountName, account.platform);
                  }}
                  className="cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4 mr-2" />
                  Refresh Token
                </DropdownMenuItem>
              )}
              {onReauthenticate && (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    onReauthenticate(account.id, account.accountName, account.platform);
                  }}
                  className="cursor-pointer"
                >
                  <KeyRound className="w-4 h-4 mr-2" />
                  Reauthenticate
                </DropdownMenuItem>
              )}
              {onDisconnect && (
                <>
                  {(onRefresh && account.refreshToken && account.platform !== 'facebook' && account.platform !== 'threads') || onReauthenticate ? <DropdownMenuSeparator /> : null}
                  <DropdownMenuItem
                    onClick={(e) => {
                      e.stopPropagation();
                      onDisconnect(account.id, account.accountName, account.platform);
                    }}
                    className="cursor-pointer text-red-600 dark:text-red-400 focus:text-red-700 dark:focus:text-red-300 focus:bg-red-50 dark:focus:bg-red-900/20"
                  >
                    <Unlink className="w-4 h-4 mr-2" />
                    Disconnect
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      {/* Disconnect Button (optional - for backward compatibility) */}
      {showDisconnect && !showActions && onDisconnect && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDisconnect(account.id, account.accountName, account.platform);
          }}
          className="mt-2 text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 opacity-0 group-hover:opacity-100 transition-opacity"
          aria-label={`Disconnect ${account.accountName}`}
        >
          Disconnect
        </button>
      )}

    </>
  );

  if (selectable) {
    return (
      <button
        type="button"
        onClick={handleClick}
        disabled={disabled}
        className={cn(
          'relative flex flex-col items-center group transition-all',
          selected && 'scale-105',
          disabled && 'opacity-50 cursor-not-allowed'
        )}
        aria-label={disabled ? (disabledReason || `${account.accountName} is disabled`) : `Select ${account.accountName}`}
        aria-pressed={selected}
        title={disabled ? disabledReason : undefined}
      >
        {content}
      </button>
    );
  }

  return (
    <div className="relative flex flex-col items-center group">{content}</div>
  );
}

