'use client';

import React from 'react';
import Image from 'next/image';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Check, MoreVertical, RefreshCw, KeyRound, Unlink, Loader2 } from 'lucide-react';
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
  badgeSize?: 'sm' | 'md' | 'lg'; // Override badge size independently of avatar size
  showConnectedDate?: boolean;
  hideAccountInfo?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  borderColor?: string; // Custom border color class (e.g., 'border-palette-gold')
  hideSelectedIndicator?: boolean; // Hide the built-in selected checkmark indicator
  hideVoiceProfileStatus?: boolean; // Hide the voice profile status dot
  workspaceId?: string; // Workspace ID for API calls
  userId?: string; // User ID for API calls
}

const getPlatformIcon = (platform: string) => {
  switch (platform) {
    case 'linkedin':
      return { icon: 'in', isImage: false };
    case 'x':
      return { icon: '𝕏', isImage: false };
    case 'facebook':
      return { icon: 'f', isImage: false };
    case 'threads':
      return { icon: '/threads-logo.webp', isImage: true };
    case 'youtube':
      return { icon: '/youtube-logo.svg', isImage: true };
    case 'instagram':
      return { icon: '/instagram-logo.png', isImage: true };
    case 'tiktok':
      return { icon: '/tiktok-logo.svg', isImage: true };
    case 'pinterest':
      return { icon: '/pinterest-logo.svg', isImage: true };
    default:
      return { icon: '?', isImage: false };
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
  badgeSize,
  showConnectedDate = true,
  hideAccountInfo = false,
  disabled = false,
  disabledReason,
  borderColor,
  hideSelectedIndicator = false,
  hideVoiceProfileStatus = false,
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
  // Allow badge size to be overridden independently
  const badgeSizes = badgeSize ? sizeClasses[badgeSize] : sizes;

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
            // Profile images are now stored in Firebase Storage (GCS), so we can use Next.js Image
            // consistently for all platforms. The getImageUrl function handles URL processing.
            // If the URL is still an external CDN URL (legacy accounts), fall back to img tag.
            account.profileImageUrl.includes('storage.googleapis.com') ||
            account.profileImageUrl.includes('firebasestorage.googleapis.com') ? (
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
            ) : (
              // Legacy accounts with external CDN URLs - use raw img tag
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
            badgeSizes.badge,
            platformIcon.isImage ? 'p-0.5' : ''
          )}
          style={{
            backgroundColor: account.platform === 'linkedin' ? '#0A66C2' :
                           account.platform === 'youtube' ? '#FFFFFF' :
                           account.platform === 'facebook' ? '#1877F2' :
                           account.platform === 'x' ? '#000000' :
                           account.platform === 'threads' ? '#000000' :
                           account.platform === 'tiktok' ? '#000000' :
                           account.platform === 'pinterest' ? '#FFFFFF' :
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
              width={badgeSizes.badgeImageSize}
              height={badgeSizes.badgeImageSize}
              className={cn(
                'object-contain w-full h-full',
                account.platform === 'tiktok' ? 'brightness-0 invert' : '',
                ''
              )}
            />
          ) : (
            <span className={cn(
              'font-bold',
              badgeSizes.badgeText,
              'text-white'
            )}>
              {platformIcon.icon}
            </span>
          )}
        </div>
        {/* Selected indicator */}
        {!hideSelectedIndicator && ((selectable && selected) || borderColor) ? (
          <div className={cn(
            "absolute top-0 right-0 rounded-full flex items-center justify-center border-2 border-white shadow-md z-10",
            "w-5 h-5 bg-palette-dark dark:bg-palette-orange"
          )}>
            <Check className="w-3 h-3 text-white" />
          </div>
        ) : null}
        {/* Voice profile status indicator */}
        {!hideVoiceProfileStatus && account.voiceProfileStatus && account.voiceProfileStatus !== 'pending' && !selectable && (
          <div
            className={cn(
              "absolute top-0 left-0 rounded-full flex items-center justify-center border-2 border-white dark:border-palette-dark shadow-sm z-10",
              "w-4 h-4",
              account.voiceProfileStatus === 'completed' && "bg-green-500",
              account.voiceProfileStatus === 'failed' && "bg-red-500",
              (account.voiceProfileStatus === 'fetching' || account.voiceProfileStatus === 'analyzing') && "bg-blue-500",
            )}
            title={
              account.voiceProfileStatus === 'completed'
                ? `Voice profile ready${account.voicePostCount ? ` · ${account.voicePostCount} posts` : ''}`
                : account.voiceProfileStatus === 'failed'
                ? 'Voice profile failed'
                : 'Analyzing voice...'
            }
          >
            {(account.voiceProfileStatus === 'fetching' || account.voiceProfileStatus === 'analyzing') ? (
              <Loader2 className="w-2.5 h-2.5 text-white animate-spin" />
            ) : null}
          </div>
        )}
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
          className="mt-2 text-xs text-red-600 dark:text-red-400 opacity-0 group-hover:opacity-100 transition-opacity"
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

