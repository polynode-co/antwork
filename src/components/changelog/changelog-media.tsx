import type { ChangelogMedia as Media } from '@/lib/changelog-shared'
import { cn } from '@/lib/utils'

/**
 * A changelog item's picture. The page plays the clip (muted, looping, the
 * GIF as its poster); without a clip it shows the image. The email only ever
 * gets the image (`src/lib/emails/changelog.ts`).
 */
export function ChangelogMedia({ media, className }: { media: Media; className?: string }) {
  const cls = cn('block w-full border border-rule-strong bg-band', className)
  if (media.video) {
    return (
      <video
        className={cls}
        src={media.video}
        poster={media.image}
        aria-label={media.alt}
        autoPlay
        muted
        loop
        playsInline
        preload="metadata"
      />
    )
  }
  // eslint-disable-next-line @next/next/no-img-element -- an animated GIF must not go through next/image
  return <img className={cls} src={media.image} alt={media.alt} loading="lazy" />
}
