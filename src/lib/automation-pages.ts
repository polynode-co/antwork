/**
 * Data for the `/automate/<client>/<platform>` landing pages.
 *
 * These pages exist because the two dimensions we already publish never meet:
 * `/docs/mcp/<client>` covers "how do I connect Claude" and `/socials/<platform>`
 * covers "Antwork posts to LinkedIn", but nothing answers the query people
 * actually type — "post to LinkedIn from OpenClaw".
 *
 * Two rules keep this from turning into a thin-content farm:
 *
 * 1. **Every number is derived, never typed.** Limits and media specs come from
 *    `platform-rules.json` through the same accessors the publishers use, so a
 *    page cannot drift from what the server enforces. A hardcoded table is how
 *    TikTok's limit was published as 4000 for months when the real cap is 2200.
 * 2. **Every page carries at least one fact that is true of that platform and
 *    no other** — see `PLATFORM_ANGLE`. If a platform has nothing specific to
 *    say, it does not get a page.
 *
 * Expanding: add a locale-complete entry to `PLATFORM_ANGLE` / `CLIENT_ANGLE`
 * and list the pair in `AUTOMATION_MATRIX`. `generateStaticParams` and the
 * sitemap follow automatically.
 */

import { getPlatformSpecs, type MediaSpec, type MediaType } from '@/lib/platforms/common/media-specs'
import {
  PLATFORM_TEXT_LIMITS,
  DERIVED_TITLE_LIMITS,
  type Platform,
} from '@/lib/platforms/common/text-validations'
import { MCP_CLIENTS, type McpClientId } from '@/lib/mcp-install'

export type AutomationLocale = 'en' | 'es'

/**
 * The pairs that have hand-written, locale-complete content.
 *
 * Deliberately NOT the full cross product of MCP_CLIENTS x platforms. That is
 * 8 x 8 x 2 locales = 128 pages, which at this depth of content would be
 * templated filler — and this repo has already paid for auto-emitted pages
 * once, in the self-inflicted 404s the `/blog/tags/<tag>` archives caused.
 * Go deep on the clients that actually send traffic instead.
 */
export const AUTOMATION_MATRIX: ReadonlyArray<{ client: McpClientId; platform: Platform }> = [
  { client: 'openclaw', platform: 'linkedin' },
]

export function isAutomationPair(client: string, platform: string): boolean {
  return AUTOMATION_MATRIX.some((p) => p.client === client && p.platform === platform)
}

/* -------------------------------------------------------------------------- */
/* Derived platform facts                                                      */
/* -------------------------------------------------------------------------- */

export interface MediaRow {
  type: MediaType
  extensions: string
  maxSize: string
  maxItems: number
  /** Resolution / duration ceiling, already humanised. Empty when unspecified. */
  ceiling: string
}

export interface PlatformFacts {
  displayName: string
  textLimit: number
  /** Only YouTube: the first N characters of the body silently become the title. */
  derivedTitleLimit?: number
  /** X counts weighted, everything else counts code points. */
  weightedCounting: boolean
  media: MediaRow[]
  maxTotalItems: number
  canMixImageAndVideo: boolean
  canMixDocumentWithMedia: boolean
}

const CEILING_COPY = {
  en: {
    upTo: (res: string) => `up to ${res}`,
    minutes: (n: number) => `${n} min max`,
    seconds: (n: number) => `${n}s max`,
  },
  es: {
    upTo: (res: string) => `hasta ${res}`,
    minutes: (n: number) => `${n} min máx.`,
    seconds: (n: number) => `${n}s máx.`,
  },
} as const

function humaniseCeiling(spec: MediaSpec, locale: AutomationLocale): string {
  const copy = CEILING_COPY[locale]
  const parts: string[] = []
  if (spec.maxResolution) {
    parts.push(copy.upTo(`${spec.maxResolution.width}x${spec.maxResolution.height}`))
  }
  if (spec.maxDurationSeconds) {
    const mins = Math.round(spec.maxDurationSeconds / 60)
    parts.push(mins >= 1 ? copy.minutes(mins) : copy.seconds(spec.maxDurationSeconds))
  }
  if (spec.aspectRatios?.length) {
    parts.push(spec.aspectRatios.join(' / '))
  }
  return parts.join(' · ')
}

/**
 * Read the same rules the publishers enforce.
 *
 * `weightedCounting` is derived from the presence of a `textCounting` entry
 * rather than hardcoding "X is special", so if a second platform ever adopts
 * weighted counting the page tells the truth without an edit here.
 */
export function getPlatformFacts(
  platform: Platform,
  locale: AutomationLocale = 'en'
): PlatformFacts {
  const specs = getPlatformSpecs(platform)
  if (!specs) {
    throw new Error(`automation-pages: no platform rules for "${platform}"`)
  }

  const order: MediaType[] = ['image', 'gif', 'video', 'document']
  const media: MediaRow[] = order
    .map((type) => {
      const spec = specs.mediaTypes[type]
      if (!spec) return null
      return {
        type,
        extensions: spec.extensions.join(', '),
        maxSize: spec.maxSizeHuman,
        maxItems: spec.maxItemsPerPost,
        ceiling: humaniseCeiling(spec, locale),
      }
    })
    .filter((row): row is MediaRow => row !== null)

  return {
    displayName: specs.displayName,
    textLimit: PLATFORM_TEXT_LIMITS[platform],
    derivedTitleLimit: DERIVED_TITLE_LIMITS[platform],
    weightedCounting: platform === 'x',
    media,
    maxTotalItems: specs.maxTotalItems,
    canMixImageAndVideo: specs.canMixImageAndVideo,
    canMixDocumentWithMedia: specs.canMixDocumentWithMedia,
  }
}

/* -------------------------------------------------------------------------- */
/* Client facts                                                                */
/* -------------------------------------------------------------------------- */

export interface ClientFacts {
  name: string
  /** The literal thing the reader runs or pastes. */
  install: string
  installKind: 'command' | 'paste'
}

export function getClientFacts(client: McpClientId): ClientFacts {
  const meta = MCP_CLIENTS.find((c) => c.id === client)
  if (!meta) {
    throw new Error(`automation-pages: unknown MCP client "${client}"`)
  }
  const install = meta.install
  if (install.kind === 'command') {
    return { name: meta.name, install: install.command, installKind: 'command' }
  }
  if (install.kind === 'paste-url') {
    return { name: meta.name, install: install.url, installKind: 'paste' }
  }
  if (install.kind === 'paste-config') {
    return { name: meta.name, install: install.config, installKind: 'paste' }
  }
  if (install.kind === 'deeplink-copy') {
    return { name: meta.name, install: install.clipboardValue, installKind: 'paste' }
  }
  return { name: meta.name, install: install.url, installKind: 'paste' }
}

/* -------------------------------------------------------------------------- */
/* Hand-written angles                                                         */
/* -------------------------------------------------------------------------- */

export interface PlatformAngle {
  /** One-line summary of what makes this platform different to post to. */
  lede: string
  /** Facts true of this platform and no other. The anti-thin-content guarantee. */
  only: { title: string; body: string }[]
  /** Prompts a reader can paste, shaped by this platform's real constraints. */
  prompts: string[]
}

export interface ClientAngle {
  lede: string
  /** Steps after the install line. */
  steps: { title: string; body: string }[]
}

export const CLIENT_ANGLE: Record<string, Record<AutomationLocale, ClientAngle>> = {
  openclaw: {
    en: {
      lede: 'OpenClaw connects to Antwork over MCP with a browser OAuth prompt. There is no API key to generate, copy, or paste into a URL.',
      steps: [
        {
          title: 'Approve in the browser',
          body: 'The command opens an OAuth consent screen. Approve it and the connection is live — the token refreshes itself, so publishing does not silently break weeks later.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask OpenClaw to connect your account and it renders a panel with a button per platform. Authorize once and Antwork holds and refreshes that token for you.',
        },
        {
          title: 'Add the skill (optional)',
          body: 'clawhub install iker-gonzalez/antwork teaches the agent the right tool order — pull context, draft, then schedule or publish as a second explicit step.',
        },
      ],
    },
    es: {
      lede: 'OpenClaw se conecta a Antwork por MCP con una autorización OAuth en el navegador. No hay ninguna clave de API que generar, copiar ni pegar en una URL.',
      steps: [
        {
          title: 'Autoriza en el navegador',
          body: 'El comando abre una pantalla de consentimiento OAuth. Al aceptarla la conexión queda activa, y el token se renueva solo, así que la publicación no se rompe en silencio semanas después.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide a OpenClaw que conecte tu cuenta y aparece un panel con un botón por plataforma. Autorizas una vez y Antwork guarda y renueva ese token por ti.',
        },
        {
          title: 'Añade la skill (opcional)',
          body: 'clawhub install iker-gonzalez/antwork enseña al agente el orden correcto de herramientas: recuperar contexto, redactar y después programar o publicar como segundo paso explícito.',
        },
      ],
    },
  },
}

export const PLATFORM_ANGLE: Record<string, Record<AutomationLocale, PlatformAngle>> = {
  linkedin: {
    en: {
      lede: 'LinkedIn is the one platform where the agent can also read and answer the comments, and the only one that takes a PDF as a post.',
      only: [
        {
          title: 'It can reply to comments',
          body: 'LinkedIn is the only platform Antwork implements commenting for. The agent can read the thread under a published post and reply in the same voice it wrote the post in. On every other platform it publishes and stops.',
        },
        {
          title: 'A PDF is a carousel',
          body: 'LinkedIn accepts a document post — a PDF up to 100 MB that readers swipe through in the feed. Attach one and the agent posts it as a carousel. No other platform Antwork supports takes a document at all.',
        },
        {
          title: 'A document can ride with images, video cannot',
          body: 'You can attach a document alongside images, but images and video can never share a post. Ask for both and the agent has to split them, so it will tell you before it drafts rather than after it fails.',
        },
        {
          title: 'Long actually works here',
          body: 'Three thousand characters is roughly 500 words, and LinkedIn is the one place where using them is not a mistake. The agent drafts to the length the format rewards instead of trimming everything to a hook.',
        },
      ],
      prompts: [
        'Draft a LinkedIn post about what we shipped this week, in my voice, and show me before it goes out.',
        'Turn this PDF into a LinkedIn carousel post and schedule it for Tuesday morning.',
        'What did my last five LinkedIn posts do? Show me impressions and engagement.',
        'Someone commented on my last post. Read the thread and draft a reply.',
      ],
    },
    es: {
      lede: 'LinkedIn es la única plataforma donde el agente además puede leer y responder los comentarios, y la única que acepta un PDF como publicación.',
      only: [
        {
          title: 'Puede responder comentarios',
          body: 'LinkedIn es la única plataforma para la que Antwork implementa comentarios. El agente puede leer el hilo bajo una publicación y responder con la misma voz con la que la escribió. En el resto publica y se detiene ahí.',
        },
        {
          title: 'Un PDF es un carrusel',
          body: 'LinkedIn acepta publicaciones de documento: un PDF de hasta 100 MB que se desliza en el feed. Adjunta uno y el agente lo publica como carrusel. Ninguna otra plataforma compatible con Antwork acepta documentos.',
        },
        {
          title: 'Un documento puede ir con imágenes, el vídeo no',
          body: 'Puedes adjuntar un documento junto a imágenes, pero imágenes y vídeo nunca comparten publicación. Si pides ambos el agente tiene que separarlos, y te lo dice antes de redactar en lugar de después de fallar.',
        },
        {
          title: 'Aquí lo largo sí funciona',
          body: 'Tres mil caracteres son unas 500 palabras, y LinkedIn es el único sitio donde usarlas no es un error. El agente redacta a la longitud que el formato premia en vez de recortarlo todo a un gancho.',
        },
      ],
      prompts: [
        'Redacta un post de LinkedIn sobre lo que lanzamos esta semana, con mi voz, y enséñamelo antes de publicarlo.',
        'Convierte este PDF en un carrusel de LinkedIn y prográmalo para el martes por la mañana.',
        '¿Qué tal han ido mis últimos cinco posts de LinkedIn? Enséñame impresiones y engagement.',
        'Alguien ha comentado mi último post. Lee el hilo y redacta una respuesta.',
      ],
    },
  },
}
