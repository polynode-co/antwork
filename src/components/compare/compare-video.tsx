import { getConfig } from '@/lib/config';
import type { CompareVideo as CompareVideoData } from '@/lib/compare';

export function compareVideoSrc(file: string) {
  return `https://firebasestorage.googleapis.com/v0/b/${getConfig().firebase.storageBucket}/o/landing%2F${encodeURIComponent(file)}?alt=media`;
}

/**
 * The walkthrough under a comparison's TL;DR. A plain native player: it is
 * watched on purpose, not autoplayed, so the browser's own controls are the
 * right ones. The narration is English, so the Spanish page turns its
 * Spanish subtitles on by default and the English page leaves them available.
 */
export function CompareVideo({ video, locale }: { video: CompareVideoData; locale: string }) {
  const label = locale === 'es' ? 'Vídeo' : 'Video';
  const note =
    locale === 'es'
      ? 'Las pantallas de Antwork son las reales: la página de consentimiento, la tarjeta del post y el calendario. Solo la ventana de Claude está recreada.'
      : "The Antwork screens are the real ones: the consent page, the post card and the calendar. Only Claude's window is recreated.";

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
        className="w-full aspect-video bg-[#FAF7F1] border-[1.5px] border-[#1A1A1A]"
        aria-label={video.title}
      >
        <source src={compareVideoSrc(video.file)} type="video/mp4" />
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
        <b className="font-semibold text-[#1A1A1A]">{video.title}.</b> {note}
      </figcaption>
    </figure>
  );
}
