import type { GuideLabels } from '@/components/video/synced-steps-guide'

/**
 * Chrome for `SyncedStepsGuide`, shared by the client hub and its leaves so the
 * same player does not say two different things on two pages.
 */
export const GUIDE_LABELS: Record<'en' | 'es', GuideLabels> = {
  en: {
    follow: 'Steps follow the video',
    pictureInPicture: 'Keep playing in a floating window',
    captions: 'Captions',
    copy: 'Copy',
    copied: 'Copied',
    seekTo: 'Play "{step}" from {time}',
  },
  es: {
    follow: 'Los pasos siguen al vídeo',
    pictureInPicture: 'Seguir viéndolo en una ventana flotante',
    captions: 'Subtítulos',
    copy: 'Copiar',
    copied: 'Copiado',
    seekTo: 'Reproducir «{step}» desde {time}',
  },
}
