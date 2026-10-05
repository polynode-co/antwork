import { getConfig } from '@/lib/config';

/**
 * A narrated walkthrough recorded from the real product. The file lives in the
 * public-read `landing/` path of the env's Firebase Storage bucket, versioned by
 * name like the landing video, so only its name is stored with the page.
 */
export interface WalkthroughVideo {
  file: string;
  poster: string;
  /** Subtitle tracks by locale, served from public/. */
  captions: Record<string, string>;
  title: string;
  description: string;
  /** What is real on screen and what was added, shown under the player. */
  note: string;
  /** Seconds. */
  duration: number;
  /** Width / height, when the file is not 16:9. */
  aspect?: number;
  /**
   * The written setup steps the video narrates, in order, when the page renders
   * the steps beside it. `start` is read off the English captions (the narration
   * is English on every locale, so one list serves both); `step` names the setup
   * message it narrates ('prereq' or step N of the client's `setupMessages`);
   * `copyUrl` marks the step that asks for the MCP server URL.
   */
  chapters?: WalkthroughChapter[];
  uploadDate: string;
}

export interface WalkthroughChapter {
  /** Seconds. */
  start: number;
  step: 'prereq' | 1 | 2 | 3 | 4;
  copyUrl?: boolean;
}

export function walkthroughVideoSrc(file: string) {
  return `https://firebasestorage.googleapis.com/v0/b/${getConfig().firebase.storageBucket}/o/landing%2F${encodeURIComponent(file)}?alt=media`;
}

/**
 * Google rejects a bare `2026-09-26` uploadDate ("missing a timezone"), and a
 * page carrying one loses its video rich result. Content keeps the readable
 * date; the markup gets midnight UTC.
 */
function withTimezone(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00:00Z` : date;
}

/** VideoObject JSON-LD for a walkthrough, so the page can be indexed as having one. */
export function walkthroughVideoStructuredData(video: WalkthroughVideo, siteUrl: string, locale: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'VideoObject',
    name: video.title,
    description: video.description,
    thumbnailUrl: `${siteUrl}${video.poster}`,
    uploadDate: withTimezone(video.uploadDate),
    duration: `PT${Math.round(video.duration)}S`,
    contentUrl: walkthroughVideoSrc(video.file),
    // The narration is English everywhere; /es gets Spanish subtitles.
    inLanguage: 'en',
    ...(locale === 'es' ? { subtitleLanguage: 'es' } : {}),
  };
}

/**
 * A plain native player: it is watched on purpose, not autoplayed, so the
 * browser's own controls are the right ones. The narration is English, so a
 * non-English page turns its own subtitles on by default and the English page
 * leaves them available.
 */
export function WalkthroughVideoPlayer({ video, locale }: { video: WalkthroughVideo; locale: string }) {
  const label = locale === 'es' ? 'Vídeo' : 'Video';

  return (
    <figure className="my-10 flex flex-col gap-3">
      <span className="font-sans text-[11px] font-bold tracking-[0.16em] uppercase text-[#FF6D1F]">
        {label} · {Math.round(video.duration)}s
      </span>
      <video
        controls
        playsInline
        preload="metadata"
        poster={video.poster}
        className="w-full bg-[#FAF7F1] border-[1.5px] border-[#1A1A1A]"
        style={{ aspectRatio: video.aspect ?? 16 / 9 }}
        aria-label={video.title}
      >
        <source src={walkthroughVideoSrc(video.file)} type="video/mp4" />
        {Object.entries(video.captions).map(([lang, src]) => (
          <track
            key={lang}
            kind="subtitles"
            src={src}
            srcLang={lang}
            label={lang === 'es' ? 'Español' : 'English'}
            default={lang === locale && locale !== 'en'}
          />
        ))}
      </video>
      <figcaption className="font-sans text-[13.5px] leading-[1.6] text-[#777777]">
        <b className="font-semibold text-[#1A1A1A]">{video.title}.</b> {video.note}
      </figcaption>
    </figure>
  );
}
