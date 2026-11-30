'use client'

import { useTranslations } from 'next-intl'

/**
 * Where a published YouTube video is removed when Antwork cannot delete it:
 * its page in YouTube Studio (#3669). Its own file because `t.rich` keeps to
 * one namespace per file (`rich-text-values.test.ts`).
 */
export function YouTubeStudioDeleteNote({ studioUrl }: { studioUrl: string }) {
  const t = useTranslations('posts.delete')
  return (
    <span>
      {t.rich('notDeletableYouTube', {
        link: (chunks) => (
          <a href={studioUrl} target="_blank" rel="noopener noreferrer" className="underline text-ink">
            {chunks}
          </a>
        ),
      })}
    </span>
  )
}
