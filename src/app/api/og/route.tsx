import { readFileSync } from 'fs'
import { join } from 'path'
import { ImageResponse } from 'next/og'
import { NextRequest } from 'next/server'

export const runtime = 'nodejs'

/**
 * The social-share card, generated on demand.
 *
 * Wired in via generatePageMetadata (src/lib/seo.ts), so every page — the home
 * page included — shares this rather than a static PNG. With no `title` it
 * renders the landing hero: headline, subhead, and the three tilted chips that
 * tell the product story (drafted by your AI → scheduled → posted). With a
 * `title` (blog posts, comparisons, tools) it renders that title under a
 * labelled eyebrow, in the same frame.
 *
 * This is the landing page's own design language, not a separate "share
 * card" look: paper ground with the faint grid, Inter headline, mono meta,
 * ink borders with the hard lift shadow, one flame accent. The previous card
 * was a Playfair serif over an orange "A" square — a brand that no longer
 * exists anywhere else on the site.
 */

// src/lib/colors.ts surfaceColors. Restated because this file cannot import
// Tailwind tokens; keep the two in step.
const PAPER = '#FDFCF9'
const INK = '#1A1A1A'
const INK_SOFT = '#555555'
const INK_WARM = '#8C857D'
const RULE = '#E5E2DC'
const FLAME = '#FF6D1F'
const LIFT = '#525252'
const OK = '#16A34A'
const LINKEDIN = '#0A66C2'

const TYPE_LABELS: Record<string, { en: string; es: string }> = {
  blog: { en: 'Blog', es: 'Blog' },
  feature: { en: 'Feature', es: 'Funcionalidad' },
  tool: { en: 'Free tool', es: 'Herramienta gratis' },
  compare: { en: 'Comparison', es: 'Comparativa' },
  solution: { en: 'Solution', es: 'Solución' },
  docs: { en: 'Docs', es: 'Documentación' },
}

type Locale = 'en' | 'es'

// The hero's own strings, so the card cannot drift from the page it stands
// for. Same import the i18n request config does.
const loadHeroCopy = async (locale: Locale) => {
  const messages = (await import(`@/messages/${locale}.json`)).default as {
    aiNative: {
      hero: {
        headline: string
        subhead: string
        decoScheduled: string
        decoPosted: string
        decoDrafted: string
      }
    }
  }
  return messages.aiNative.hero
}

// Static instances cut from the same variable fonts the site serves
// (public/fonts/*.woff2). Satori reads TTF, not WOFF2, and renders a variable
// font at its default weight only, so the weights are baked in. `public/` is
// copied into the Cloud Run image (Dockerfile), so process.cwd()/public
// resolves in `next dev` and in production. Read lazily and cached, and a
// missing file degrades the card to the bundled default face rather than
// 500-ing at module load.
const FONT_FILES = {
  interSemiBold: 'public/fonts/Inter-SemiBold.ttf',
  interMedium: 'public/fonts/Inter-Medium.ttf',
  mono: 'public/fonts/JetBrainsMono-SemiBold.ttf',
} as const

let fontCache: Record<keyof typeof FONT_FILES, Buffer | null> | undefined
const loadFonts = () => {
  if (fontCache) return fontCache
  const read = (rel: string): Buffer | null => {
    try {
      return readFileSync(join(process.cwd(), rel))
    } catch {
      // error-reporting: log-only — the card renders with the fallback font
      return null
    }
  }
  fontCache = {
    interSemiBold: read(FONT_FILES.interSemiBold),
    interMedium: read(FONT_FILES.interMedium),
    mono: read(FONT_FILES.mono),
  }
  return fontCache
}

/** The Brand Shard mark, inline. Same paths as public/logo.svg. */
const Mark = ({ size }: { size: number }) => (
  <svg width={size} height={size} viewBox="0 0 64 64">
    <path transform="translate(12.028 16.072)" fill="#E5381B" d="M0 0l6.85568 9.89352 14.24503 17.52919 0-0.12316-6.52726-21.0186c0 0-14.45029-6.07569-14.57345-6.28095z" />
    <path transform="translate(26.15 14.963)" fill="#F2AD24" d="M0 0l2.25786 10.05773 5.78832 18.51443 0.08211-0.04105 1.31366-19.04811-9.44195-9.483z" />
    <path transform="translate(2.91 25.965)" fill="#F3671C" d="M0.00462 0l15.14817 0.53368 13.62925 16.54393-0.45158-0.1642-28.12058-16.79025c0 0-0.24631-0.12316-0.20526-0.12316z" />
    <path transform="translate(6.117 34.997)" fill="#EF4A22" d="M5.00834 3.57152l4.59782-3.57152 11.6177 6.40411-5.33675 5.4599-15.88711 2.13471 5.00834-10.4272z" />
    <path transform="translate(35.223 31.999)" fill="#F2691C" d="M0.86209 1.31445l-0.86209 10.05772 0.0821 0c0 0 7.71777-6.81462 7.84093-7.26619 0.12315-0.45157-0.69788-2.54522-0.69789-2.54522 0 0-3.0789-1.60103-3.69467-1.55998-0.20526 0-2.66838 1.31366-2.66838 1.31367z" />
    <path transform="translate(43.269 19.972)" fill="#1D1D1D" d="M17.11867 3.48942l-0.04106-0.24632-6.93778 6.77358-1.27261 1.39576-0.53367-0.41051 6.03463-10.63246c-0.20526-0.20526-0.94419-0.36947-0.94419-0.36947l-5.82938 10.63246c-1.88839-0.57473-4.80308-0.57473-4.80308-0.57473-1.72418 1.0263-2.79153 2.33996-2.79153 2.46311 0 0.32841 1.06735 4.02309 1.47787 4.31046 0.41052 0.32841 2.58628 1.19051 3.32521 1.43682 1.14946 0.32841 8.25144 1.1084 8.5388 1.06735 0.08211 0 0.08211-1.27261-0.12315-1.84734-0.53368-1.47787-2.58627-4.06414-3.73573-5.41885l8.29249-8.08724-0.65682-0.49262z m-11.16614 11.5356c-0.65683-0.04105-1.31367-0.69788-1.27261-1.43682 0.04105-0.69788 0.73893-1.31366 1.47787-1.23156 0.69788 0.08211 1.27261 0.69788 1.14946 1.51892-0.12316 0.69788-0.69788 1.23156-1.35472 1.14946z" />
  </svg>
)

// Lucide geometry (calendar, sparkles, check), drawn by hand because the
// React components don't render in satori.
const stroke = { fill: 'none', stroke: FLAME, strokeWidth: 2.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
const CalendarIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" {...stroke}>
    <path d="M8 2v3" /><path d="M16 2v3" /><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18" />
  </svg>
)
const SparklesIcon = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" {...stroke}>
    <path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z" />
    <path d="M20 2v4" /><path d="M22 4h-4" />
  </svg>
)
const PostedIcon = () => (
  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '24px',
        height: '24px',
        borderRadius: '5px',
        background: LINKEDIN,
        color: PAPER,
        fontFamily: 'Inter SemiBold',
        fontSize: 14,
        lineHeight: 1,
      }}
    >
      in
    </div>
    <svg width="20" height="20" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="12" fill={OK} />
      <path d="M18 8 10 16l-4-4" fill="none" stroke={PAPER} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  </div>
)

/**
 * The tilted chip from the hero: paper, ink border, hard lift shadow. Satori
 * takes box-shadow and rotate, so this is the real thing, not a picture of it.
 */
const Chip = ({ rotate, children }: { rotate: number; children: React.ReactNode }) => (
  <div
    style={{
      display: 'flex',
      alignItems: 'center',
      gap: '12px',
      padding: '14px 20px',
      background: PAPER,
      border: `2px solid ${INK}`,
      borderRadius: '5px',
      boxShadow: `0 4px 0 0 ${LIFT}`,
      transform: `rotate(${rotate}deg)`,
      fontFamily: 'Inter SemiBold',
      fontSize: 22,
      color: INK,
      whiteSpace: 'nowrap',
    }}
  >
    {children}
  </div>
)

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl

  const locale: Locale = searchParams.get('locale') === 'es' ? 'es' : 'en'
  const rawTitle = (searchParams.get('title') || '').trim()
  // Guard against absurdly long titles blowing out the card layout.
  const title = rawTitle.length > 120 ? `${rawTitle.slice(0, 117)}…` : rawTitle
  const typeKey = (searchParams.get('type') || '').toLowerCase()
  const eyebrow = TYPE_LABELS[typeKey]?.[locale]

  const fonts = loadFonts()
  const hero = await loadHeroCopy(locale)

  const isHero = title === ''
  const headlineLines = isHero ? hero.headline.split('\n') : [title]
  // Smaller type for longer headlines so they stay on the card.
  const headlineSize = isHero ? 68 : title.length > 70 ? 54 : title.length > 40 ? 64 : 76

  const grid = {
    backgroundImage: `linear-gradient(to right, rgba(26,26,26,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(26,26,26,0.05) 1px, transparent 1px)`,
    backgroundSize: '48px 48px',
  }

  return new ImageResponse(
    (
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          width: '100%',
          height: '100%',
          background: PAPER,
          ...grid,
          padding: '56px 64px',
          fontFamily: 'Inter Medium',
          color: INK,
        }}
      >
        {/* Header: mark + wordmark, eyebrow on the right for typed pages */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <Mark size={52} />
            <div style={{ display: 'flex', fontFamily: 'Inter SemiBold', fontSize: 34, letterSpacing: '-0.5px' }}>Antwork</div>
          </div>
          {eyebrow ? (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
                padding: '8px 14px',
                border: `1.5px solid ${INK}`,
                borderRadius: '4px',
                boxShadow: `0 3px 0 0 ${LIFT}`,
                fontFamily: 'JetBrains Mono',
                fontSize: 18,
                letterSpacing: '2px',
                textTransform: 'uppercase',
                color: FLAME,
                background: PAPER,
              }}
            >
              <div style={{ display: 'flex', width: '8px', height: '8px', borderRadius: '4px', background: FLAME }} />
              {eyebrow}
            </div>
          ) : null}
        </div>

        {/* Body: the headline runs the full width, as it does on the page;
            the subhead and the chip cluster share the row beneath it. */}
        <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center', gap: '28px' }}>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              fontFamily: 'Inter SemiBold',
              fontSize: headlineSize,
              lineHeight: 1.04,
              letterSpacing: `${-0.025 * headlineSize}px`,
              color: INK,
              maxWidth: '1072px',
            }}
          >
            {headlineLines.map((line, i) => (
              <div key={i} style={{ display: 'flex' }}>{line}</div>
            ))}
          </div>

          {isHero ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '40px' }}>
              <div
                style={{
                  display: 'flex',
                  fontFamily: 'Inter Medium',
                  fontSize: 25,
                  lineHeight: 1.45,
                  color: INK_SOFT,
                  maxWidth: '540px',
                }}
              >
                {hero.subhead.replace(/\n/g, ' ')}
              </div>

              {/* The product story, as the hero tells it: drafted → scheduled → posted */}
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '22px', paddingRight: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
                  <Chip rotate={-3}><SparklesIcon />{hero.decoDrafted}</Chip>
                  <Chip rotate={2}><CalendarIcon />{hero.decoScheduled}</Chip>
                </div>
                <div style={{ display: 'flex', marginRight: '40px' }}>
                  <Chip rotate={-2}><PostedIcon />{hero.decoPosted}</Chip>
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingTop: '22px',
            borderTop: `1.5px solid ${RULE}`,
            fontFamily: 'JetBrains Mono',
            fontSize: 20,
            color: INK_WARM,
          }}
        >
          <div style={{ display: 'flex' }}>antwork.io</div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ display: 'flex', width: '10px', height: '10px', borderRadius: '5px', background: FLAME }} />
            {locale === 'es' ? 'Redacta, programa, publica' : 'Draft, schedule, publish'}
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      // Only the fonts that loaded. next/og errors on an empty font set, so a
      // fully missing directory means no `fonts` key at all and the bundled
      // default face.
      ...(fonts.interSemiBold || fonts.interMedium || fonts.mono
        ? {
            fonts: [
              fonts.interSemiBold && { name: 'Inter SemiBold', data: fonts.interSemiBold, style: 'normal' as const, weight: 600 as const },
              fonts.interMedium && { name: 'Inter Medium', data: fonts.interMedium, style: 'normal' as const, weight: 500 as const },
              fonts.mono && { name: 'JetBrains Mono', data: fonts.mono, style: 'normal' as const, weight: 600 as const },
            ].filter((f): f is NonNullable<typeof f> => Boolean(f)),
          }
        : {}),
    },
  )
}
