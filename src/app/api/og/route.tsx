import { readFileSync } from 'fs'
import { join } from 'path'
import { ImageResponse } from 'next/og'
import { NextRequest } from 'next/server'

export const runtime = 'nodejs'

// Branded social-share card generated on demand from ?title & ?type.
// Wired in via generatePageMetadata (src/lib/seo.ts) so every page gets a
// distinct card instead of the single static og-image.png.

const CREAM = '#FDFCF9'
const INK = '#1A1A1A'
const ORANGE = '#FF6D1F'
const MUTED = '#6B6B6B'

const TYPE_LABELS: Record<string, { en: string; es: string }> = {
  blog: { en: 'Blog', es: 'Blog' },
  feature: { en: 'Feature', es: 'Funcionalidad' },
  tool: { en: 'Free tool', es: 'Herramienta gratis' },
  compare: { en: 'Comparison', es: 'Comparativa' },
  solution: { en: 'Solution', es: 'Solución' },
  docs: { en: 'Docs', es: 'Documentación' },
}

// Read the bundled title font from disk. `public/` is copied into the Cloud
// Run standalone image (see Dockerfile), so process.cwd()/public resolves in
// both `next dev` and production. Read lazily + cached so a missing file only
// degrades the card (default font) instead of 500-ing at module load.
let fontCache: Buffer | null | undefined
const loadFont = (): Buffer | null => {
  if (fontCache !== undefined) return fontCache
  try {
    fontCache = readFileSync(join(process.cwd(), 'public/fonts/PlayfairDisplay-Bold.ttf'))
  } catch {
    // error-reporting: log-only — the OG image renders with the fallback font
    fontCache = null
  }
  return fontCache
}

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl

  const locale = searchParams.get('locale') === 'es' ? 'es' : 'en'
  const rawTitle = (searchParams.get('title') || 'Antwork').trim()
  // Guard against absurdly long titles blowing out the card layout.
  const title = rawTitle.length > 120 ? `${rawTitle.slice(0, 117)}…` : rawTitle
  const typeKey = (searchParams.get('type') || '').toLowerCase()
  const eyebrow = TYPE_LABELS[typeKey]?.[locale]

  const playfair = loadFont()

  // Smaller type for longer headlines so they stay on the card.
  const titleSize = title.length > 70 ? 60 : title.length > 40 ? 74 : 88

  return new ImageResponse(
    (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          height: '100%',
          background: CREAM,
          padding: '80px',
          justifyContent: 'space-between',
        }}
      >
        {/* accent bar */}
        <div style={{ display: 'flex', width: '96px', height: '10px', background: ORANGE, borderRadius: '6px' }} />

        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {eyebrow ? (
            <div
              style={{
                display: 'flex',
                fontSize: 30,
                fontWeight: 600,
                letterSpacing: '2px',
                textTransform: 'uppercase',
                color: ORANGE,
              }}
            >
              {eyebrow}
            </div>
          ) : null}
          <div
            style={{
              display: 'flex',
              fontFamily: playfair ? 'Playfair Display' : 'sans-serif',
              fontSize: titleSize,
              fontWeight: 700,
              lineHeight: 1.1,
              color: INK,
              maxWidth: '1000px',
            }}
          >
            {title}
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '20px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: '56px',
              height: '56px',
              background: ORANGE,
              borderRadius: '14px',
              fontSize: 34,
              fontWeight: 700,
              color: CREAM,
            }}
          >
            A
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', fontSize: 34, fontWeight: 700, color: INK }}>antwork.io</div>
            <div style={{ display: 'flex', fontSize: 24, color: MUTED }}>
              {locale === 'es'
                ? 'Contenido para redes sociales con IA'
                : 'AI social media content, on autopilot'}
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      // Omit `fonts` when the file is missing so next/og falls back to its
      // bundled default font instead of erroring on an empty font set.
      ...(playfair
        ? { fonts: [{ name: 'Playfair Display', data: playfair, style: 'normal' as const, weight: 700 as const }] }
        : {}),
    },
  )
}
