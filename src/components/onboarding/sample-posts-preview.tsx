'use client';

import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { useTranslations } from 'next-intl';

export interface SamplePostAccount {
  platform: string;
  accountName: string;
  profileImageUrl: string;
}

export interface SamplePost {
  id: string;
  text: string;
  goal: string;
  platforms: string[];
  accounts?: SamplePostAccount[];
}

export type SamplePostsStatus = 'idle' | 'generating' | 'done' | 'error';

interface SamplePostsPreviewProps {
  posts: SamplePost[];
  status: SamplePostsStatus;
  onRetry: () => void;
  brandName?: string;
  connectedAccounts?: SamplePostAccount[];
}

const getPlatformIcon = (platform: string): { icon: string; isImage: boolean; bgColor: string } => {
  switch (platform.toLowerCase()) {
    case 'linkedin':
      return { icon: 'in', isImage: false, bgColor: 'bg-[#0A66C2]' };
    case 'x':
      return { icon: '𝕏', isImage: false, bgColor: 'bg-black' };
    case 'facebook':
      return { icon: 'f', isImage: false, bgColor: 'bg-[#1877F2]' };
    case 'threads':
      return { icon: '/threads-logo.webp', isImage: true, bgColor: 'bg-black' };
    case 'youtube':
      return { icon: '/youtube-logo.svg', isImage: true, bgColor: 'bg-white' };
    case 'instagram':
      return { icon: '/instagram-logo.png', isImage: true, bgColor: 'bg-gradient-to-br from-[#833AB4] via-[#FD1D1D] to-[#F77737]' };
    case 'tiktok':
      return { icon: '/tiktok-logo.svg', isImage: true, bgColor: 'bg-white' };
    case 'pinterest':
      return { icon: '/pinterest-logo.svg', isImage: true, bgColor: 'bg-white' };
    default:
      return { icon: '?', isImage: false, bgColor: 'bg-gray-500' };
  }
};

function PlatformIconBadge({ platform }: { platform: string }) {
  const { icon, isImage, bgColor } = getPlatformIcon(platform);
  return (
    <div className={`w-6 h-6 rounded-full ${bgColor} flex items-center justify-center shrink-0`}>
      {isImage ? (
        <Image src={icon} alt={platform} width={14} height={14} className="object-contain" />
      ) : (
        <span className="text-[10px] font-bold text-white leading-none">{icon}</span>
      )}
    </div>
  );
}

function SkeletonCard() {
  return (
    <div className="bg-white/5 border border-palette-cream/10 rounded-xl p-5 animate-pulse">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-8 h-8 bg-white/10 rounded-full shrink-0" />
        <div className="space-y-1.5 flex-1">
          <div className="h-3.5 bg-white/10 rounded w-24" />
          <div className="h-3 bg-white/10 rounded w-16" />
        </div>
        <div className="w-6 h-6 bg-white/10 rounded-full shrink-0" />
      </div>
      <div className="space-y-2">
        <div className="h-4 bg-white/10 rounded w-full" />
        <div className="h-4 bg-white/10 rounded w-5/6" />
        <div className="h-4 bg-white/10 rounded w-4/6" />
      </div>
    </div>
  );
}

function PostCard({
  post,
  brandName,
  connectedAccounts,
}: {
  post: SamplePost;
  brandName?: string;
  connectedAccounts?: SamplePostAccount[];
}) {
  const accounts = connectedAccounts?.length ? connectedAccounts : post.accounts;
  const primaryAccount = accounts?.find(a => a.profileImageUrl);
  const displayName = accounts?.[0]?.accountName || brandName || 'Your Brand';

  return (
    <div className="bg-white/5 border border-palette-cream/10 rounded-xl p-5 hover:border-palette-cream/20 transition-colors flex flex-col">
      {/* Account header + platform icons */}
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {primaryAccount?.profileImageUrl ? (
            <Image
              src={primaryAccount.profileImageUrl}
              alt={displayName}
              width={32}
              height={32}
              className="rounded-full shrink-0"
            />
          ) : (
            <div className="w-8 h-8 rounded-full bg-palette-orange/20 flex items-center justify-center shrink-0">
              <span className="text-xs font-semibold text-palette-orange">
                {displayName.charAt(0).toUpperCase()}
              </span>
            </div>
          )}
          <div className="min-w-0">
            <p className="text-sm font-medium text-palette-cream truncate">
              {displayName}
            </p>
            <span className="text-[11px] text-palette-orange/80">
              {post.goal}
            </span>
          </div>
        </div>
        {/* Platform icons top right */}
        <div className="flex items-center gap-1.5 shrink-0 ml-2">
          {post.platforms.map((platform) => (
            <PlatformIconBadge key={platform} platform={platform} />
          ))}
        </div>
      </div>

      {/* Post text */}
      <p className="text-sm text-palette-cream/90 leading-relaxed whitespace-pre-wrap flex-1">
        {post.text}
      </p>
    </div>
  );
}

export function SamplePostsPreview({
  posts,
  status,
  onRetry,
  brandName,
  connectedAccounts,
}: SamplePostsPreviewProps) {
  const t = useTranslations('onboarding.steps.samplePosts');

  return (
    <div className="animate-in fade-in duration-300">
      <div className="mb-6 md:mb-8 text-center">
        <h2 className="text-2xl md:text-3xl font-bold text-white mb-2 md:mb-3">
          {t('title')}
        </h2>
        <p className="text-sm md:text-base text-gray-400">
          {status === 'generating' ? t('generating') : t('description')}
        </p>
      </div>

      {/* Generating state */}
      {status === 'generating' && (
        <div className="space-y-4">
          <div className="flex items-center justify-center gap-3 mb-6">
            <div className="w-5 h-5 border-2 border-palette-orange border-t-transparent rounded-full animate-spin" />
            <p className="text-sm text-palette-cream/70">{t('generatingSubtitle')}</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <SkeletonCard key={i} />
            ))}
          </div>
        </div>
      )}

      {/* Error state */}
      {status === 'error' && (
        <div className="text-center py-8">
          <div className="flex items-center justify-center gap-2 mb-4">
            <AlertCircle className="w-5 h-5 text-red-400" />
            <p className="text-sm text-red-300">{t('error')}</p>
          </div>
          <Button
            onClick={onRetry}
            variant="outline"
            className="border-palette-cream/20 text-palette-cream hover:bg-white/10"
          >
            <RotateCcw className="w-4 h-4 mr-2" />
            {t('retry')}
          </Button>
        </div>
      )}

      {/* Done state */}
      {status === 'done' && posts.length > 0 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {posts.map((post) => (
              <PostCard
                key={post.id}
                post={post}
                brandName={brandName}
                connectedAccounts={connectedAccounts}
              />
            ))}
          </div>
          <p className="text-xs text-palette-cream/40 text-center mt-4">
            {t('draftsNote')}
          </p>
        </div>
      )}
    </div>
  );
}
