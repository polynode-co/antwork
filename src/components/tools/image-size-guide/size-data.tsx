import {
  InstagramLogo, LinkedinLogo, FacebookLogo, YoutubeLogo, XLogo, TiktokLogo, PinterestLogo,
} from '@/components/socials/platform-logos';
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

/** The file formats the publisher uploads, `.jpg` / `.jpeg` → "JPEG". */
const formats = (platform: string, type: 'image' | 'video') => {
  const extensions = getPlatformSpecs(platform)?.mediaTypes[type]?.extensions ?? [];
  const names = extensions.map((ext) => {
    const bare = ext.replace(/^\./, '').toUpperCase();
    return bare === 'JPG' ? 'JPEG' : bare;
  });
  return [...new Set(names)].join(', ');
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

/** The platforms' own marks, for the places a 24px tab icon is too big. */
export const PLATFORM_LOGO: Record<Platform, typeof InstagramLogo> = {
  instagram: InstagramLogo,
  linkedin: LinkedinLogo,
  x: XLogo,
  facebook: FacebookLogo,
  tiktok: TiktokLogo,
  youtube: YoutubeLogo,
  pinterest: PinterestLogo,
};

export const platformIcons = Object.fromEntries(
  Object.entries(PLATFORM_LOGO).map(([p, Logo]) => [p, <Logo key={p} className="w-6 h-6" />]),
) as Record<Platform, React.ReactNode>;

export const platformSizesData: Record<Platform, ImageSize[]> = {
  instagram: [
    { nameKey: 'profilePicture', width: 320, height: 320, aspectRatio: '1:1', noteKey: 'displaysAs', noteParams: { size: '110x110' } },
    { nameKey: 'feedPostSquare', width: 1080, height: 1080, aspectRatio: '1:1' },
    { nameKey: 'feedPostLandscape', width: 1080, height: 566, aspectRatio: '1.91:1' },
    { nameKey: 'feedPostPortrait', width: 1080, height: 1350, aspectRatio: '4:5' },
    { nameKey: 'stories', width: 1080, height: 1920, aspectRatio: '9:16' },
    { nameKey: 'reels', width: 1080, height: 1920, aspectRatio: '9:16' },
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

// ------------------------------------------------------------ per-platform leaves

/**
 * The URL segment of each platform's leaf, `/tools/image-size-guide/<slug>`.
 *
 * X is `twitter` for the same reason the best-time leaf is: people still
 * search "twitter header size", and one spelling across the tool tree means a
 * cross-link can be derived instead of remembered.
 */
export const SIZE_GUIDE_SLUG: Record<Platform, string> = {
  instagram: 'instagram',
  linkedin: 'linkedin',
  x: 'twitter',
  facebook: 'facebook',
  tiktok: 'tiktok',
  youtube: 'youtube',
  pinterest: 'pinterest',
};

export const sizeGuideHref = (platform: Platform) =>
  `/tools/image-size-guide/${SIZE_GUIDE_SLUG[platform]}`;

/** The size each leaf leads with: the one its head term asks for. */
export const HEADLINE_SIZE: Record<Platform, string> = {
  instagram: 'feedPostPortrait',
  linkedin: 'coverPhoto',
  x: 'headerPhoto',
  facebook: 'coverPhoto',
  tiktok: 'video',
  youtube: 'videoThumbnail',
  pinterest: 'standardPin',
};

/**
 * The leaves that open with a side-by-side of the formats people confuse.
 * "instagram post size" is asked as one question with four answers (feed post,
 * carousel, Story, Reel), so its leaf lays them out in one table before the
 * cards. Each row is a `nameKey` above; the "use it for" line is copy, under
 * `leaves.<platform>.compare.use.<nameKey>`.
 */
export const COMPARE_ROWS: Partial<Record<Platform, string[]>> = {
  instagram: ['feedPostPortrait', 'feedPostSquare', 'feedPostLandscape', 'carousel', 'stories', 'reels'],
};

export const formatDims = (size: ImageSize) => `${size.width} × ${size.height}`;

export function sizeByKey(platform: Platform, nameKey: string): ImageSize | undefined {
  return platformSizesData[platform].find((s) => s.nameKey === nameKey);
}

/**
 * The hub's own placeholders: each platform's headline size, as
 * `{instagram}` "1080 × 1350", `{x}` "1500 × 500", and the two Instagram
 * shapes its hero contrasts. The hub copy used to type these.
 */
export function hubParams(): Record<string, string> {
  const params: Record<string, string> = {};
  for (const platform of GUIDE_PLATFORMS) params[platform] = formatDims(headlineSize(platform));
  params.instagramStory = formatDims(sizeByKey('instagram', 'stories')!);
  return params;
}

export function headlineSize(platform: Platform): ImageSize {
  const key = HEADLINE_SIZE[platform];
  return platformSizesData[platform].find((s) => s.nameKey === key) ?? platformSizesData[platform][0];
}

/**
 * The values a leaf's copy may interpolate: `{feedPostPortrait}` is
 * "1080 × 1350", `{feedPostPortraitRatio}` is "4:5", `{count}` the number of
 * sizes, `{maxImage}` / `{maxVideo}` the publisher's ceilings from the rules
 * file, and a note's dimensions by the note's own parameter
 * (`{coverPhotoMobile}`).
 *
 * This is how the leaves avoid becoming another copy of these numbers: the
 * message files carry the sentence and a placeholder, never the dimension, so
 * a size corrected above is corrected in every FAQ answer and meta
 * description at once. `test/unit/image-size-leaves.test.ts` holds every
 * placeholder in the leaf copy to a key this returns.
 */
export function sizeParams(platform: Platform): Record<string, string | number> {
  const specs = getPlatformSpecs(platform)?.mediaTypes;
  const params: Record<string, string | number> = {
    count: platformSizesData[platform].length,
    maxImage: mediaNote(platform, 'image'),
    maxVideo: mediaNote(platform, 'video'),
    // What the publisher accepts, from the rules file: how many items one post
    // carries, the image formats and ratios it uploads, the video ceiling.
    maxItems: String(specs?.image?.maxItemsPerPost ?? ''),
    imageFormats: formats(platform, 'image'),
    videoFormats: formats(platform, 'video'),
    imageRatios: (specs?.image?.aspectRatios ?? []).join(', '),
    maxVideoMinutes: durationMinutes(platform),
  };
  for (const size of platformSizesData[platform]) {
    params[size.nameKey] = formatDims(size);
    params[`${size.nameKey}Ratio`] = size.aspectRatio;
    // A note's own dimensions, `{coverPhotoMobile}` from `{ mobile: '640x360' }`.
    for (const [key, value] of Object.entries(size.noteParams ?? {})) {
      const name = `${size.nameKey}${key[0].toUpperCase()}${key.slice(1)}`;
      params[name] = value.replace(/(\d+)x(\d+)/g, '$1 × $2');
    }
  }
  return params;
}
