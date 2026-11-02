import type { MetadataRoute } from 'next'

/**
 * Served at /manifest.webmanifest and linked from every page by Next. Logo
 * crawlers and link-preview services read it for a site's name and square
 * icon. `logo.png` and `apple-touch-icon.png` are the mark on an opaque
 * square, since a transparent icon renders on black.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Antwork',
    short_name: 'Antwork',
    description: 'Draft, schedule and publish social posts from your own AI.',
    start_url: '/',
    display: 'browser',
    background_color: '#FDFCF9',
    theme_color: '#FDFCF9',
    icons: [
      { src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
      { src: '/logo.png', sizes: '512x512', type: 'image/png' },
    ],
  }
}
