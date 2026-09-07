import { InstagramLogo, LinkedinLogo, FacebookLogo, YoutubeLogo } from '@/components/socials/platform-logos';
import { getPlatformSpecs, shortsMaxDurationSeconds } from '@/lib/platforms/common/media-specs';

/**
 * The dimensions in this file are recommendations — the pixel sizes a network
 * renders a profile picture, a cover or a story at. `platform-rules.json`
 * carries none of that; its `maxResolution` is an upload ceiling, a different
 * quantity. So the widths and heights below stay typed, and this is the one
 * place they are written down.
 *
 * The `maxSize` / `maxDuration` notes are a different matter: those ARE in the
 * rules file, and typing them here made this a fifth copy of numbers the repo
 * has had wrong before. It was wrong here too — TikTok's video ceiling was
 * published as 287 MB against the 4 GB the rules file carries and the publisher
 * enforces. They are read now.
 */
const mediaNote = (platform: string, type: 'image' | 'video') =>
  getPlatformSpecs(platform)?.mediaTypes[type]?.maxSizeHuman ?? '';

/** Minutes, unitless — the note string carries "minutes" so it can be Spanish.
 *  It read "Máx 3 minutes" before. */
const durationMinutes = (platform: string) => {
  const seconds = getPlatformSpecs(platform)?.mediaTypes.video?.maxDurationSeconds;
  return seconds ? String(seconds / 60) : '';
};

/** The Shorts row is about the Shorts boundary, not YouTube's upload ceiling.
 *  Reading `maxDurationSeconds` here said "Máx 3 minutes" only for as long as
 *  the two happened to be the same number. */
const shortsMinutes = (platform: string) => {
  const seconds = shortsMaxDurationSeconds(platform);
  return seconds ? String(seconds / 60) : '';
};

export type Platform = 'instagram' | 'linkedin' | 'x' | 'facebook' | 'tiktok' | 'youtube' | 'pinterest';

export interface ImageSize {
  nameKey: string; // Translation key
  width: number;
  height: number;
  aspectRatio: string;
  noteKey?: string; // Translation key for note
  noteParams?: Record<string, string>; // Parameters for note translation
}

export interface PlatformData {
  name: string;
  icon: React.ReactNode;
  sizes: ImageSize[];
}

export const platformIcons: Record<Platform, React.ReactNode> = {
  instagram: <InstagramLogo className="w-6 h-6" />,
  linkedin: <LinkedinLogo className="w-6 h-6" />,
  x: <div className="w-6 h-6 font-bold flex items-center justify-center">𝕏</div>,
  facebook: <FacebookLogo className="w-6 h-6" />,
  tiktok: <div className="w-6 h-6 font-bold flex items-center justify-center text-lg">♪</div>,
  youtube: <YoutubeLogo className="w-6 h-6" />,
  pinterest: <div className="w-6 h-6 font-bold flex items-center justify-center text-lg">℗</div>,
};

export const platformSizesData: Record<Platform, ImageSize[]> = {
  instagram: [
    { nameKey: 'profilePicture', width: 320, height: 320, aspectRatio: '1:1', noteKey: 'displaysAs', noteParams: { size: '110x110' } },
    { nameKey: 'feedPostSquare', width: 1080, height: 1080, aspectRatio: '1:1' },
    { nameKey: 'feedPostLandscape', width: 1080, height: 566, aspectRatio: '1.91:1' },
    { nameKey: 'feedPostPortrait', width: 1080, height: 1350, aspectRatio: '4:5' },
    { nameKey: 'stories', width: 1080, height: 1920, aspectRatio: '9:16' },
    { nameKey: 'reels', width: 1080, height: 1920, aspectRatio: '9:16' },
    { nameKey: 'igtvCover', width: 420, height: 654, aspectRatio: '1:1.55' },
    { nameKey: 'carousel', width: 1080, height: 1080, aspectRatio: '1:1' },
  ],
  linkedin: [
    { nameKey: 'profilePicture', width: 400, height: 400, aspectRatio: '1:1', noteKey: 'displaysAs', noteParams: { size: '300x300' } },
    { nameKey: 'coverPhoto', width: 1584, height: 396, aspectRatio: '4:1' },
    { nameKey: 'feedPost', width: 1200, height: 627, aspectRatio: '1.91:1' },
    { nameKey: 'companyLogo', width: 300, height: 300, aspectRatio: '1:1' },
    { nameKey: 'companyCover', width: 1128, height: 191, aspectRatio: '5.9:1' },
    { nameKey: 'linkPreview', width: 1200, height: 627, aspectRatio: '1.91:1' },
    { nameKey: 'blogPost', width: 1200, height: 627, aspectRatio: '1.91:1' },
    { nameKey: 'carousel', width: 1080, height: 1080, aspectRatio: '1:1' },
  ],
  x: [
    { nameKey: 'profilePicture', width: 400, height: 400, aspectRatio: '1:1', noteKey: 'displaysAs', noteParams: { size: '48x48-200x200' } },
    { nameKey: 'headerPhoto', width: 1500, height: 500, aspectRatio: '3:1' },
    { nameKey: 'inStreamPhoto', width: 1600, height: 900, aspectRatio: '16:9', noteKey: 'maxSize', noteParams: { size: mediaNote('x', 'image') } },
    { nameKey: 'inStreamPhotoMobile', width: 1200, height: 675, aspectRatio: '16:9' },
    { nameKey: 'cardImage', width: 800, height: 418, aspectRatio: '1.91:1' },
    { nameKey: 'cardImageApp', width: 800, height: 800, aspectRatio: '1:1' },
  ],
  facebook: [
    { nameKey: 'profilePicture', width: 180, height: 180, aspectRatio: '1:1', noteKey: 'displaysAs', noteParams: { size: '170x170' } },
    { nameKey: 'coverPhoto', width: 820, height: 312, aspectRatio: '2.7:1', noteKey: 'desktopMobile', noteParams: { desktop: '820x312', mobile: '640x360' } },
    { nameKey: 'feedPost', width: 1200, height: 630, aspectRatio: '1.91:1' },
    { nameKey: 'stories', width: 1080, height: 1920, aspectRatio: '9:16' },
    { nameKey: 'eventCover', width: 1920, height: 1080, aspectRatio: '16:9' },
    { nameKey: 'linkPreview', width: 1200, height: 630, aspectRatio: '1.91:1' },
    { nameKey: 'videoUpload', width: 1280, height: 720, aspectRatio: '16:9', noteKey: 'minSize', noteParams: { size: '1080x1080' } },
  ],
  tiktok: [
    { nameKey: 'profilePicture', width: 200, height: 200, aspectRatio: '1:1' },
    { nameKey: 'video', width: 1080, height: 1920, aspectRatio: '9:16', noteKey: 'maxSize', noteParams: { size: mediaNote('tiktok', 'video') } },
    { nameKey: 'videoAlternative', width: 720, height: 1280, aspectRatio: '9:16' },
    { nameKey: 'thumbnail', width: 1080, height: 1920, aspectRatio: '9:16' },
  ],
  youtube: [
    { nameKey: 'profilePicture', width: 800, height: 800, aspectRatio: '1:1', noteKey: 'displaysAs', noteParams: { size: '98x98-900x900' } },
    { nameKey: 'channelArt', width: 2560, height: 1440, aspectRatio: '16:9', noteKey: 'safeArea', noteParams: { size: '1546x423' } },
    { nameKey: 'videoThumbnail', width: 1280, height: 720, aspectRatio: '16:9', noteKey: 'minSize', noteParams: { size: '640x360' } },
    { nameKey: 'videoUpload', width: 1920, height: 1080, aspectRatio: '16:9', noteKey: 'maxSize', noteParams: { size: mediaNote('youtube', 'video') } },
    { nameKey: 'shorts', width: 1080, height: 1920, aspectRatio: '9:16', noteKey: 'maxDuration', noteParams: { minutes: shortsMinutes('youtube') } },
    { nameKey: 'story', width: 1080, height: 1920, aspectRatio: '9:16' },
  ],
  pinterest: [
    { nameKey: 'profilePicture', width: 165, height: 165, aspectRatio: '1:1' },
    { nameKey: 'standardPin', width: 1000, height: 1500, aspectRatio: '2:3', noteKey: 'optimalRatio' },
    { nameKey: 'squarePin', width: 1000, height: 1000, aspectRatio: '1:1' },
    { nameKey: 'longPin', width: 1000, height: 2100, aspectRatio: '1:2.1', noteKey: 'maxRecommended' },
    { nameKey: 'boardCover', width: 600, height: 600, aspectRatio: '1:1' },
    { nameKey: 'storyPin', width: 1080, height: 1920, aspectRatio: '9:16' },
  ],
};

/**
 * The platforms the guide renders, in order.
 *
 * Lives here rather than in `guide.tsx` for the same reason the font table
 * moved: `guide.tsx` is `'use client'`, and a server component importing a
 * value out of it receives a proxy that stringifies to an error message rather
 * than the value.
 */
export const GUIDE_PLATFORMS: Platform[] = [
  'instagram', 'linkedin', 'x', 'facebook', 'tiktok', 'youtube', 'pinterest',
];
