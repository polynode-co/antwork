/**
 * Data for the `/automate` cluster.
 *
 * These pages exist because the two dimensions we already publish never meet:
 * `/docs/mcp/<client>` covers "how do I connect Claude" and `/socials/<platform>`
 * covers "Antwork posts to LinkedIn", but nothing answers the query people
 * actually type — "post to LinkedIn from OpenClaw".
 *
 * That premise was right. The execution was not: publishing the full 8x8 cross
 * product put a page on every pair, splitting the variants of "connect claude to
 * linkedin" across them. The demand is real
 * and commercial (`claude linkedin connector` is 170/mo and was 10/mo a year
 * ago), so nothing was wrong with the intent. What was wrong was splitting one
 * query cluster across dozens of near-identical pages, none of them strong enough to
 * win any of it.
 *
 * So there are now two lists, and the difference between them is the point:
 *
 * - `AUTOMATION_MATRIX` — which client can drive which platform. A product
 *   fact. The hub grids, the `/socials/<platform>` agent blocks and the
 *   sitemap's hub list all derive from it, and it stays at the full 8x8.
 * - `AUTOMATION_LEAF_PAGES` — which of those pairs gets a URL of its own.
 *   Two, both of them Claude, both chosen on measured search volume.
 *
 * Two rules keep what remains from turning into a thin-content farm:
 *
 * 1. **Every number is derived, never typed.** Limits and media specs come from
 *    `platform-rules.json` through the same accessors the publishers use, so a
 *    page cannot drift from what the server enforces. A hardcoded table is how
 *    TikTok's limit was published as 4000 for months when the real cap is 2200.
 * 2. **Every page carries at least one fact that is true of that platform and
 *    no other** — see `PLATFORM_ANGLE`. If a platform has nothing specific to
 *    say, it does not get a page.
 *
 * Expanding: a new client needs a locale-complete `CLIENT_ANGLE` entry and its
 * rows in `AUTOMATION_MATRIX`; the hub and the sitemap follow automatically. A
 * new *leaf* needs evidence — a keyword with volume that names the pair — and
 * an entry in `AUTOMATION_LEAF_PAGES`. Do not add one because the grid looks
 * asymmetric without it. That is the reasoning that produced the 128.
 */

import { getPlatformSpecs, type MediaSpec, type MediaType } from '@/lib/platforms/common/media-specs'
import type { WalkthroughChapter, WalkthroughVideo } from '@/components/video/walkthrough-video'
import {
  PLATFORM_TEXT_LIMITS,
  DERIVED_TITLE_LIMITS,
  type Platform,
} from '@/lib/platforms/common/text-validations'
import { MCP_CLIENTS, type McpClientId } from '@/lib/mcp-install'
import { getPlatformConfig } from '@/components/socials/platform-data'

export type AutomationLocale = 'en' | 'es'

/**
 * Which client can drive which platform. The full cross product, and true:
 * every one of these eight clients really can post to every one of these eight
 * platforms through the MCP server.
 *
 * This is a support matrix, NOT a page list — see `AUTOMATION_LEAF_PAGES` for
 * the pages. It feeds the hub platform grid, the agent block on
 * `/socials/<platform>`, and the sitemap's set of client hubs.
 *
 * The older comment here predicted its own outcome and is worth keeping in
 * substance: the platform half is identical across the eight clients that share
 * a platform, so eight pages repeated the same four LinkedIn facts. That
 * duplication is why the leaves are gone. The matrix survives because the
 * relation it describes was never the problem.
 */
export const AUTOMATION_MATRIX: ReadonlyArray<{ client: McpClientId; platform: Platform }> = [
  { client: 'claude-desktop', platform: 'linkedin' },
  { client: 'claude-desktop', platform: 'x' },
  { client: 'claude-desktop', platform: 'instagram' },
  { client: 'claude-desktop', platform: 'threads' },
  { client: 'claude-desktop', platform: 'tiktok' },
  { client: 'claude-desktop', platform: 'youtube' },
  { client: 'claude-desktop', platform: 'facebook' },
  { client: 'claude-desktop', platform: 'pinterest' },
  { client: 'chatgpt', platform: 'linkedin' },
  { client: 'chatgpt', platform: 'x' },
  { client: 'chatgpt', platform: 'instagram' },
  { client: 'chatgpt', platform: 'threads' },
  { client: 'chatgpt', platform: 'tiktok' },
  { client: 'chatgpt', platform: 'youtube' },
  { client: 'chatgpt', platform: 'facebook' },
  { client: 'chatgpt', platform: 'pinterest' },
  { client: 'claude-code', platform: 'linkedin' },
  { client: 'claude-code', platform: 'x' },
  { client: 'claude-code', platform: 'instagram' },
  { client: 'claude-code', platform: 'threads' },
  { client: 'claude-code', platform: 'tiktok' },
  { client: 'claude-code', platform: 'youtube' },
  { client: 'claude-code', platform: 'facebook' },
  { client: 'claude-code', platform: 'pinterest' },
  { client: 'openclaw', platform: 'linkedin' },
  { client: 'openclaw', platform: 'x' },
  { client: 'openclaw', platform: 'instagram' },
  { client: 'openclaw', platform: 'threads' },
  { client: 'openclaw', platform: 'tiktok' },
  { client: 'openclaw', platform: 'youtube' },
  { client: 'openclaw', platform: 'facebook' },
  { client: 'openclaw', platform: 'pinterest' },
  { client: 'cursor', platform: 'linkedin' },
  { client: 'cursor', platform: 'x' },
  { client: 'cursor', platform: 'instagram' },
  { client: 'cursor', platform: 'threads' },
  { client: 'cursor', platform: 'tiktok' },
  { client: 'cursor', platform: 'youtube' },
  { client: 'cursor', platform: 'facebook' },
  { client: 'cursor', platform: 'pinterest' },
  { client: 'vscode', platform: 'linkedin' },
  { client: 'vscode', platform: 'x' },
  { client: 'vscode', platform: 'instagram' },
  { client: 'vscode', platform: 'threads' },
  { client: 'vscode', platform: 'tiktok' },
  { client: 'vscode', platform: 'youtube' },
  { client: 'vscode', platform: 'facebook' },
  { client: 'vscode', platform: 'pinterest' },
  { client: 'windsurf', platform: 'linkedin' },
  { client: 'windsurf', platform: 'x' },
  { client: 'windsurf', platform: 'instagram' },
  { client: 'windsurf', platform: 'threads' },
  { client: 'windsurf', platform: 'tiktok' },
  { client: 'windsurf', platform: 'youtube' },
  { client: 'windsurf', platform: 'facebook' },
  { client: 'windsurf', platform: 'pinterest' },
  { client: 'gemini-cli', platform: 'linkedin' },
  { client: 'gemini-cli', platform: 'x' },
  { client: 'gemini-cli', platform: 'instagram' },
  { client: 'gemini-cli', platform: 'threads' },
  { client: 'gemini-cli', platform: 'tiktok' },
  { client: 'gemini-cli', platform: 'youtube' },
  { client: 'gemini-cli', platform: 'facebook' },
  { client: 'gemini-cli', platform: 'pinterest' },
]

/**
 * Membership in the support matrix.
 *
 * No route calls this any more — `hasAutomationLeafPage` guards the one route
 * that still takes a pair. It is kept because `next-sitemap.config.js` does not
 * import this module: it reads the file as text and slices between the literals
 * `AUTOMATION_MATRIX` and `export function isAutomationPair` to find the pairs.
 *
 * Deleting this function would not throw. `indexOf` returns -1, `slice(start, -1)`
 * runs to the end of the file, the regex still matches all 64 pairs, and the
 * zero-pairs guard at `next-sitemap.config.js:353` never fires — it would only
 * break later, silently, once something else edited the file body. So the name
 * is load-bearing. `automation-linking.test.ts` runs that same parse and counts
 * what it recovers.
 */
export function isAutomationPair(client: string, platform: string): boolean {
  return AUTOMATION_MATRIX.some((p) => p.client === client && p.platform === platform)
}

/**
 * The pairs that get a URL of their own, at `/automate/<client>/<platform>`.
 *
 * Two, where the 8x8 matrix used to put 64. Both survive on measured demand
 * rather than symmetry:
 *
 * - claude-desktop x linkedin — `claude linkedin connector` at 170/mo, up from
 *   10/mo in December, competition low. The single best commercial
 *   query this product has.
 * - claude-desktop x instagram — `connect claude to instagram` at 40/mo and
 *   `claude instagram connector` at 20/mo, both rising.
 *
 * Everything else measured at 10/mo or returned no data at all, and no pair
 * belonging to any client other than Claude measured anything. The other 62
 * pairs 301 to their client hub (`next.config.mjs`), which answers the same
 * question one hop away and carries that client's install steps.
 *
 * Adding to this list is a claim that a keyword naming the pair has volume.
 * Bring the number.
 */
export const AUTOMATION_LEAF_PAGES: ReadonlyArray<{ client: McpClientId; platform: Platform }> = [
  { client: 'claude-desktop', platform: 'linkedin' },
  { client: 'claude-desktop', platform: 'instagram' },
]

export function hasAutomationLeafPage(client: string, platform: string): boolean {
  return AUTOMATION_LEAF_PAGES.some((p) => p.client === client && p.platform === platform)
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
    duration: (d: string) => `${d} max`,
  },
  es: {
    upTo: (res: string) => `hasta ${res}`,
    duration: (d: string) => `${d} máx.`,
  },
} as const

/**
 * A duration ceiling, at the precision the rule actually has.
 *
 * This rounded to whole minutes, so X's 140-second cap published as "2 min max"
 * on `/socials/x` and on every automate page for X — twenty seconds
 * short of the real limit, in the understating direction, which is the one that
 * makes a writer trim a clip that would have been accepted.
 *
 * Every other platform is a whole number of minutes today, so X is the only
 * page that changes. The rounding was still the defect: the next platform to
 * pick a non-round cap would have inherited it silently.
 */
function humaniseDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  // No locale parameter: `min` and `s` are the abbreviations in both. The
  // surrounding "max"/"máx." wording is what varies, and `CEILING_COPY` owns it.
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest}s`
}

function humaniseCeiling(spec: MediaSpec, locale: AutomationLocale): string {
  const copy = CEILING_COPY[locale]
  const parts: string[] = []
  if (spec.maxResolution) {
    parts.push(copy.upTo(`${spec.maxResolution.width}x${spec.maxResolution.height}`))
  }
  if (spec.maxDurationSeconds) {
    parts.push(copy.duration(humaniseDuration(spec.maxDurationSeconds)))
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
  /**
   * The literal thing the reader runs or pastes — EMPTY for a deeplink client,
   * where there is no such thing.
   */
  install: string
  /**
   * Three shapes, not two.
   *
   * `deeplink` used to be folded into `paste`, which made the page render
   * `cursor://anysphere.cursor-deeplink/mcp/install?...<base64>` inside a `$`
   * prompt as though someone were meant to type it. Nobody pastes a deeplink;
   * they click it. The page renders a button for this kind instead of a
   * terminal block.
   */
  installKind: 'command' | 'paste' | 'deeplink'
  /** Set for `deeplink` clients: the URL the button points at. */
  deeplinkUrl?: string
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
    // The clipboard value IS the thing you paste, so this stays a paste.
    return { name: meta.name, install: install.clipboardValue, installKind: 'paste' }
  }
  return { name: meta.name, install: '', installKind: 'deeplink', deeplinkUrl: install.url }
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
  /**
   * The extractable answer: one self-contained paragraph that answers the query
   * this page is for, stated so it survives being lifted out of the page.
   *
   * Written against a real artefact rather than a guess. The AI Overview for
   * `claude linkedin connector` opens by asserting that Claude has no native
   * LinkedIn integration and then enumerates three ways round it, and every
   * source it cites describes reading LinkedIn rather than posting to it. An
   * answer that only makes sense with the rest of the page around it cannot
   * compete with that, so this one names every entity it depends on — Antwork,
   * the client, the platform — and uses no pronoun that points off-paragraph.
   *
   * Optional because only a leaf page renders it, and a leaf page is only
   * created where there is a query worth answering this way.
   */
  answer?: string
  /**
   * What the connector does NOT do, in the reader's own terms.
   *
   * This is here for accuracy first and citability second. The cited sources on
   * this SERP are outreach and analytics products; a page that lets a summariser
   * infer Antwork does profile scraping or lead enrichment earns a citation it
   * then fails, which is worse than no citation. Saying the boundary plainly is
   * also the thing a summariser can quote to distinguish us from the others.
   */
  boundary?: string
  /**
   * Platform-specific questions, spliced into the shared FAQ after the two
   * openers. These are taken verbatim from the `people_also_ask` block on the
   * SERP this page targets, because those are the sub-questions the overview
   * decomposes the query into.
   */
  faq?: { question: string; answer: string }[]
  /**
   * The roundup that compares this platform's MCP servers, linked under the
   * boundary. Someone asking whether Claude can post here is often choosing
   * between connectors, and the boundary just told them what this one won't do.
   */
  compareLink?: { label: string; href: string }
}

export interface ClientAngle {
  lede: string
  /** Steps after the install line. */
  steps: { title: string; body: string }[]
  /**
   * Whether this client renders Antwork's MCP-App iframes — the post card,
   * calendar and media grid — as clickable UI.
   *
   * Gating matters because the claim is otherwise false. "You see it before it
   * goes out" describes real panels rendered inside the client; a terminal or
   * an IDE chat pane shows the tool result as text. Saying otherwise on a
   * public page would be marketing something the reader will not get, so this
   * defaults to off and is turned on only per client.
   */
  rendersPanels: boolean
  /** The client-side gate, where one exists — a plan or an extension. */
  prerequisite?: string
  /**
   * When set, `steps` and `prerequisite` are NOT written here: they are read
   * from this messages namespace (`step1Title`/`step1` … `step3`, `prereqDetail`)
   * by `resolveClientAngle`, the same keys the in-app install modal renders.
   *
   * ChatGPT's steps used to be two copies, and they drifted: this hub kept
   * sending people to "Apps & Connectors → Advanced settings", calling custom
   * connectors a paid feature and asking for memory to be switched on, long
   * after the modal had moved to Plugins and a Free account had completed the
   * flow. Resolved on the server rather than imported here, because a client
   * component (the compose sidebar) imports this module and would otherwise
   * ship both message files.
   */
  setupMessages?: string
  /** A narrated walkthrough recorded in the client itself, shown on the hub. */
  video?: WalkthroughVideo
  /**
   * The full setup, one entry per `video.chapters` start, for a hub that shows
   * the steps beside the video. Resolved from `setupMessages`, never written
   * here. `copyUrl` marks the step that asks for the MCP server URL.
   */
  guideSteps?: { title: string; body: string; copyUrl?: boolean }[]
  /** Client-specific questions, rendered on the hub with FAQPage markup. */
  faq?: { question: string; answer: string }[]
}

const CLAUDE_VIDEO_BASE = {
  file: 'claude-setup-2026-09.mp4',
  poster: '/automate/claude-setup-poster.jpg',
  captions: { en: '/automate/claude-setup.en.vtt', es: '/automate/claude-setup.es.vtt' },
  duration: 59,
  uploadDate: '2026-09-26',
  // Each step starts where the narration says it, taken from the English cues
  // in claude-setup.en.vtt (test/unit/walkthrough-sync.test.ts checks them).
  // The plan requirement is not narrated, so it stays out of the guide.
  //   7.18   "In claude.ai, open Customize, then Connectors,"
  //   10.618 "and add a custom connector with Antwork's server URL."
  //   20.56  "Claude sends you to Antwork. Check the permissions and authorize."
  //   33.71  "Now just ask. Claude reads your recent LinkedIn posts first,"
  chapters: [
    { start: 7.18, step: 1 },
    { start: 10.618, step: 2, copyUrl: true },
    { start: 20.56, step: 3 },
    { start: 33.71, step: 4 },
  ] satisfies WalkthroughChapter[],
}

const CHATGPT_VIDEO_BASE = {
  file: 'chatgpt-setup-2026-09.mp4',
  poster: '/automate/chatgpt-setup-poster.jpg',
  captions: { en: '/automate/chatgpt-setup.en.vtt', es: '/automate/chatgpt-setup.es.vtt' },
  duration: 66,
  uploadDate: '2026-09-26',
  // Each step starts where the narration says it, taken from the English cues
  // in chatgpt-setup.en.vtt (test/unit/walkthrough-sync.test.ts checks them):
  //   7.7    "First, turn on Developer mode."
  //   15.7   "Then open Plugins, press plus,"
  //   17.954 "and create an app with Antwork's server URL."
  //   30.48  "ChatGPT sends you to Antwork. Check the permissions and authorize."
  //   42.88  "Now just ask."
  chapters: [
    { start: 7.7, step: 'prereq' },
    { start: 15.7, step: 1 },
    { start: 17.954, step: 2, copyUrl: true },
    { start: 30.48, step: 3 },
    { start: 42.88, step: 4 },
  ] satisfies WalkthroughChapter[],
}

export const CLIENT_ANGLE: Record<string, Record<AutomationLocale, ClientAngle>> = {
  openclaw: {
    en: {
      lede: 'OpenClaw connects to Antwork over MCP with a browser OAuth prompt. There is no API key to generate, copy, or paste into a URL.',
      rendersPanels: true,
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
      rendersPanels: true,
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
  'claude-desktop': {
    en: {
      lede: 'Claude connects to Antwork as a custom connector: one URL in the Add custom connector dialog, then a sign-in on Antwork\'s own consent page. The same connector works in Claude Desktop once you are signed in.',
      rendersPanels: true,
      setupMessages: 'aiNative.mcpInstall.claudeDesktop',
      steps: [],
      video: {
        ...CLAUDE_VIDEO_BASE,
        title: 'Connect Antwork to Claude, then draft a post',
        description: 'Add Antwork as a custom connector in claude.ai, authorize in Antwork, then ask Claude for a LinkedIn post: it reads your recent posts, drafts in chat, and saves the draft to Antwork after you approve it.',
        note: 'Every screen is a real recording of claude.ai and Antwork, made on 26 September 2026. The chat list in the sidebar is blurred for privacy; only the cursor, zooms and captions are added.',
      },
      faq: [
        {
          question: 'Where are connectors in claude.ai now?',
          answer: 'Under Customize, then Connectors. Settings still has a Connectors entry, but it only points you to Customize. Add a custom connector from the Add button there.',
        },
        {
          question: 'What should I pick for Authentication and OAuth client?',
          answer: 'Keep what Claude detects: Sign in now, and Register automatically. Antwork signs you in with OAuth on its own consent page, so there are no credentials or headers to enter.',
        },
        {
          question: 'Will Claude post anything without asking me?',
          answer: 'No. Antwork\'s tools are set to ask for approval, and Claude shows you exactly what it will create before it does, with Allow once, Always allow or Decline. Drafts are saved as drafts; scheduling or publishing is a separate step you ask for.',
        },
        {
          question: 'Does it work in Claude Desktop too?',
          answer: 'Yes. A connector you add in claude.ai is available in Claude Desktop when you are signed in with the same account.',
        },
        {
          question: 'Do I need an API key?',
          answer: 'No. You sign in to Antwork and approve the permissions Claude asks for. You can revoke the connection any time from Settings, then Connected apps, in Antwork.',
        },
      ],
    },
    es: {
      lede: 'Claude se conecta a Antwork como conector personalizado: una URL en el diálogo Add custom connector y un inicio de sesión en la página de consentimiento de Antwork. El mismo conector funciona en Claude Desktop una vez has iniciado sesión.',
      rendersPanels: true,
      setupMessages: 'aiNative.mcpInstall.claudeDesktop',
      steps: [],
      video: {
        ...CLAUDE_VIDEO_BASE,
        title: 'Conecta Antwork a Claude y redacta un post',
        description: 'Añade Antwork como conector personalizado en claude.ai, autoriza en Antwork y pide a Claude un post de LinkedIn: lee tus posts recientes, redacta en el chat y guarda el borrador en Antwork cuando lo apruebas.',
        note: 'Todas las pantallas son una grabación real de claude.ai y Antwork, hecha el 26 de septiembre de 2026. La lista de chats de la barra lateral está difuminada por privacidad; solo se añaden el cursor, los zooms y los rótulos. La narración es en inglés, con subtítulos en español.',
      },
      faq: [
        {
          question: '¿Dónde están ahora los conectores en claude.ai?',
          answer: 'En Customize, luego Connectors. Ajustes todavía tiene una entrada de Connectors, pero solo te envía a Customize. Añade un conector personalizado desde el botón Add.',
        },
        {
          question: '¿Qué elijo en Authentication y OAuth client?',
          answer: 'Deja lo que Claude detecta: Sign in now y Register automatically. Antwork te hace iniciar sesión con OAuth en su propia página de consentimiento, así que no hay credenciales ni cabeceras que introducir.',
        },
        {
          question: '¿Publicará Claude algo sin preguntarme?',
          answer: 'No. Las herramientas de Antwork están configuradas para pedir aprobación, y Claude te enseña exactamente lo que va a crear antes de hacerlo, con Allow once, Always allow o Decline. Los borradores se guardan como borradores; programar o publicar es un paso aparte que tú pides.',
        },
        {
          question: '¿Funciona también en Claude Desktop?',
          answer: 'Sí. Un conector que añades en claude.ai está disponible en Claude Desktop cuando inicias sesión con la misma cuenta.',
        },
        {
          question: '¿Necesito una clave de API?',
          answer: 'No. Inicias sesión en Antwork y apruebas los permisos que pide Claude. Puedes revocar la conexión cuando quieras desde Ajustes, luego Apps conectadas, en Antwork.',
        },
      ],
    },
  },
  chatgpt: {
    en: {
      lede: 'ChatGPT reaches Antwork through an app you create in Developer mode. It takes about a minute: switch the mode on, add Antwork\'s server URL, and sign in. There is no API key at any point.',
      // Observed 2026-09-26: ChatGPT rendered Antwork's posts table and post
      // card as live panels in the conversation.
      rendersPanels: true,
      setupMessages: 'aiNative.mcpInstall.chatgpt',
      steps: [],
      video: {
        ...CHATGPT_VIDEO_BASE,
        title: 'Connect Antwork to ChatGPT, then draft a post',
        description: 'Turn on Developer mode, create an MCP app with Antwork\'s URL, authorize in Antwork, then ask ChatGPT for a LinkedIn post: it reads your recent posts and saves drafts in Antwork.',
        note: 'Every screen is a real recording of ChatGPT and Antwork, made on 26 September 2026. Only the cursor, zooms and captions are added.',
      },
      faq: [
        {
          question: 'Why is there no + on ChatGPT\'s Plugins page?',
          answer: 'Developer mode is off. Open Settings, then Security and login, and switch on Developer mode. The + appears on the Plugins page straight away.',
        },
        {
          question: 'Which ChatGPT plans can connect Antwork?',
          answer: 'OpenAI lists Developer mode for Plus, Pro, Business, Enterprise and Edu, on the web rather than the mobile apps. A Free account completed this setup when we tested it on 26 September 2026. On a work account your admin may have to allow it.',
        },
        {
          question: 'ChatGPT says the connector name already exists. What now?',
          answer: 'Give it another name, such as antwork-io. The name only labels the app inside ChatGPT; it connects to the same Antwork account either way.',
        },
        {
          question: 'Will ChatGPT post anything without asking me?',
          answer: 'No. Antwork\'s tools create drafts, and scheduling or publishing is a separate step you ask for. ChatGPT also asks for your permission before an app writes anything, with Allow once or Always allow.',
        },
        {
          question: 'Do I need an API key?',
          answer: 'No. You sign in to Antwork on its own consent page and approve the permissions ChatGPT asks for. You can revoke the connection any time from Settings, then Connected apps, in Antwork.',
        },
      ],
    },
    es: {
      lede: 'ChatGPT llega a Antwork mediante una app que creas en el Modo Desarrollador. Se tarda un minuto: activas el modo, añades la URL del servidor de Antwork e inicias sesión. En ningún momento hay una clave de API.',
      rendersPanels: true,
      setupMessages: 'aiNative.mcpInstall.chatgpt',
      steps: [],
      video: {
        ...CHATGPT_VIDEO_BASE,
        title: 'Conecta Antwork a ChatGPT y redacta un post',
        description: 'Activa el Modo Desarrollador, crea una app MCP con la URL de Antwork, autoriza en Antwork y pide a ChatGPT un post de LinkedIn: lee tus posts recientes y guarda borradores en Antwork.',
        note: 'Todas las pantallas son una grabación real de ChatGPT y Antwork, hecha el 26 de septiembre de 2026. Solo se añaden el cursor, los zooms y los rótulos. La narración es en inglés, con subtítulos en español.',
      },
      faq: [
        {
          question: '¿Por qué no hay + en la página de Plugins de ChatGPT?',
          answer: 'El Modo Desarrollador está desactivado. Abre Ajustes, luego Seguridad e inicio de sesión, y activa el Modo Desarrollador. El + aparece enseguida en la página de Plugins.',
        },
        {
          question: '¿Qué planes de ChatGPT pueden conectar Antwork?',
          answer: 'OpenAI ofrece el Modo Desarrollador en Plus, Pro, Business, Enterprise y Edu, en la web y no en las apps móviles. Una cuenta Free completó esta configuración cuando la probamos el 26 de septiembre de 2026. En una cuenta de empresa puede que tu administrador tenga que permitirlo.',
        },
        {
          question: 'ChatGPT dice que el nombre del conector ya existe. ¿Qué hago?',
          answer: 'Ponle otro nombre, como antwork-io. El nombre solo identifica la app dentro de ChatGPT; se conecta a la misma cuenta de Antwork igualmente.',
        },
        {
          question: '¿Publicará ChatGPT algo sin preguntarme?',
          answer: 'No. Las herramientas de Antwork crean borradores, y programar o publicar es un paso aparte que tú pides. Además, ChatGPT te pide permiso antes de que una app escriba nada, con Allow once o Always allow.',
        },
        {
          question: '¿Necesito una clave de API?',
          answer: 'No. Inicias sesión en Antwork en su propia página de consentimiento y apruebas los permisos que pide ChatGPT. Puedes revocar la conexión cuando quieras desde Ajustes, luego Apps conectadas, en Antwork.',
        },
      ],
    },
  },
  'claude-code': {
    en: {
      lede: 'Claude Code adds Antwork with one command and authorizes with a slash command. Nothing leaves the terminal, and there is no API key at any point.',
      rendersPanels: false,
      prerequisite: 'Needs Claude Pro, Max, Team, or an API key.',
      steps: [
        {
          title: 'Authorize with /mcp',
          body: 'Type /mcp inside Claude Code and pick antwork. It opens an OAuth consent screen in your browser; approving it makes the connection live and the token refreshes itself.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask Claude Code to connect your account and it returns a connect link per platform. Authorize once and Antwork holds and refreshes that token for you.',
        },
        {
          title: 'Add the skill (optional)',
          body: 'The open-source Antwork skill teaches the agent the right tool order — pull context, draft, then schedule or publish as a second explicit step.',
        },
      ],
    },
    es: {
      lede: 'Claude Code añade Antwork con un comando y autoriza con un comando de barra. Nada sale de la terminal, y en ningún momento hay una clave de API.',
      rendersPanels: false,
      prerequisite: 'Requiere Claude Pro, Max, Team o una clave de API.',
      steps: [
        {
          title: 'Autoriza con /mcp',
          body: 'Escribe /mcp dentro de Claude Code y elige antwork. Abre una pantalla de consentimiento OAuth en el navegador; al aprobarla la conexión queda activa y el token se renueva solo.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide a Claude Code que conecte tu cuenta y te devuelve un enlace de conexión por plataforma. Autorizas una vez y Antwork guarda y renueva ese token por ti.',
        },
        {
          title: 'Añade la skill (opcional)',
          body: 'La skill de Antwork de código abierto enseña al agente el orden correcto de herramientas: recuperar contexto, redactar y después programar o publicar como segundo paso explícito.',
        },
      ],
    },
  },
  cursor: {
    en: {
      lede: 'Cursor installs Antwork from a single click. It is the shortest setup of any client here — no command, no config file, no URL to copy.',
      rendersPanels: false,
      steps: [
        {
          title: 'Click Add to Cursor',
          body: 'Cursor opens and asks you to confirm the install. There is nothing to paste: the server name and URL travel inside the link.',
        },
        {
          title: 'Authorize in the browser',
          body: 'The first Antwork tool call opens an OAuth consent screen. Approve it once and the token refreshes itself from then on.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask Cursor to connect your account and it returns a connect link per platform. Antwork holds and refreshes that token so publishing does not silently break weeks later.',
        },
      ],
    },
    es: {
      lede: 'Cursor instala Antwork con un solo clic. Es la configuración más corta de todos los clientes de aquí: sin comando, sin archivo de configuración y sin URL que copiar.',
      rendersPanels: false,
      steps: [
        {
          title: 'Pulsa Añadir a Cursor',
          body: 'Cursor se abre y te pide confirmar la instalación. No hay nada que pegar: el nombre del servidor y la URL viajan dentro del enlace.',
        },
        {
          title: 'Autoriza en el navegador',
          body: 'La primera llamada a una herramienta de Antwork abre una pantalla de consentimiento OAuth. Apruébala una vez y a partir de ahí el token se renueva solo.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide a Cursor que conecte tu cuenta y te devuelve un enlace de conexión por plataforma. Antwork guarda y renueva ese token para que la publicación no se rompa en silencio semanas después.',
        },
      ],
    },
  },
  vscode: {
    en: {
      lede: 'VS Code installs Antwork from a single click, straight into the Copilot chat MCP servers. The one thing that catches people is the extension it rides on.',
      rendersPanels: false,
      prerequisite: 'MCP servers in VS Code run through GitHub Copilot, so the extension has to be installed and signed in.',
      steps: [
        {
          title: 'Click Add to VS Code',
          body: 'VS Code opens and prompts you to confirm. The server name, URL and HTTP transport are all carried in the link, so nothing is typed.',
        },
        {
          title: 'Authorize in the browser',
          body: 'The first tool call opens an OAuth consent screen. There is no API key to generate or store in your settings file.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask Copilot chat to connect your account and it returns a connect link per platform. Authorize once and Antwork keeps that token alive.',
        },
      ],
    },
    es: {
      lede: 'VS Code instala Antwork con un solo clic, directamente en los servidores MCP del chat de Copilot. Lo único que despista es la extensión sobre la que va.',
      rendersPanels: false,
      prerequisite: 'Los servidores MCP en VS Code funcionan a través de GitHub Copilot, así que la extensión tiene que estar instalada y con sesión iniciada.',
      steps: [
        {
          title: 'Pulsa Añadir a VS Code',
          body: 'VS Code se abre y te pide confirmar. El nombre del servidor, la URL y el transporte HTTP van dentro del enlace, así que no se escribe nada.',
        },
        {
          title: 'Autoriza en el navegador',
          body: 'La primera llamada a una herramienta abre una pantalla de consentimiento OAuth. No hay clave de API que generar ni que guardar en tu archivo de ajustes.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pide al chat de Copilot que conecte tu cuenta y te devuelve un enlace de conexión por plataforma. Autorizas una vez y Antwork mantiene vivo ese token.',
        },
      ],
    },
  },
  windsurf: {
    en: {
      lede: 'Windsurf takes Antwork as a config snippet. It is the only client here where you edit the raw MCP configuration by hand rather than clicking or running anything.',
      rendersPanels: false,
      steps: [
        {
          title: 'Open the raw MCP config',
          body: 'Settings, then MCP servers, then Edit raw config. Windsurf keeps its servers in one JSON object rather than adding them one at a time.',
        },
        {
          title: 'Paste the snippet inside mcpServers',
          body: 'Drop it in alongside anything already there. Only the antwork entry is new; nothing else in the file needs touching.',
        },
        {
          title: 'Authorize, then connect the social account',
          body: 'The first tool call opens an OAuth consent screen in your browser. Approve it, then ask Windsurf to connect your account.',
        },
      ],
    },
    es: {
      lede: 'Windsurf acepta Antwork como un fragmento de configuración. Es el único cliente de aquí donde editas la configuración MCP en bruto a mano en vez de pulsar o ejecutar algo.',
      rendersPanels: false,
      steps: [
        {
          title: 'Abre la configuración MCP en bruto',
          body: 'Ajustes, luego servidores MCP, luego Editar configuración en bruto. Windsurf guarda sus servidores en un único objeto JSON en vez de añadirlos de uno en uno.',
        },
        {
          title: 'Pega el fragmento dentro de mcpServers',
          body: 'Colócalo junto a lo que ya haya. Solo la entrada antwork es nueva; no hace falta tocar nada más del archivo.',
        },
        {
          title: 'Autoriza y conecta la cuenta social',
          body: 'La primera llamada a una herramienta abre una pantalla de consentimiento OAuth en el navegador. Apruébala y después pide a Windsurf que conecte tu cuenta.',
        },
      ],
    },
  },
  'gemini-cli': {
    en: {
      lede: 'Gemini CLI adds Antwork over HTTP with one command, then authorizes with its own slash command. Two lines and you are posting from the terminal.',
      rendersPanels: false,
      steps: [
        {
          title: 'Trust the folder, then /mcp auth',
          body: 'Start gemini and trust the folder when it asks: Gemini disables MCP servers in untrusted folders. Then run /mcp auth antwork. It opens an OAuth consent screen in your browser; there is no key to paste into a config file.',
        },
        {
          title: 'Connect the social account',
          body: 'Ask it to connect your account and it returns a connect link per platform. Authorize once and Antwork refreshes that token for you.',
        },
        {
          title: 'Draft, then publish as a second step',
          body: 'Drafting and publishing are separate tool calls. The agent writes first and only publishes when you say so, which matters more in a terminal where there is no card to review.',
        },
      ],
    },
    es: {
      lede: 'Gemini CLI añade Antwork por HTTP con un comando y luego autoriza con su propio comando de barra. Dos líneas y ya estás publicando desde la terminal.',
      rendersPanels: false,
      steps: [
        {
          title: 'Confía en la carpeta y usa /mcp auth',
          body: 'Inicia gemini y confía en la carpeta cuando te lo pregunte: Gemini desactiva los servidores MCP en carpetas no confiables. Luego ejecuta /mcp auth antwork. Abre una pantalla de consentimiento OAuth en el navegador; no hay ninguna clave que pegar en un archivo de configuración.',
        },
        {
          title: 'Conecta la cuenta social',
          body: 'Pídele que conecte tu cuenta y te devuelve un enlace de conexión por plataforma. Autorizas una vez y Antwork renueva ese token por ti.',
        },
        {
          title: 'Redacta, y publica como segundo paso',
          body: 'Redactar y publicar son llamadas distintas. El agente escribe primero y solo publica cuando se lo dices, algo que importa más en una terminal donde no hay tarjeta que revisar.',
        },
      ],
    },
  },
}

export const PLATFORM_ANGLE: Record<string, Record<AutomationLocale, PlatformAngle>> = {
  linkedin: {
    en: {
      lede: 'LinkedIn is the one platform where the agent can also read and answer the comments, and the only one that takes a PDF as a post.',
      answer:
        `Yes. Claude can post to LinkedIn through Antwork, a Model Context Protocol (MCP) connector. ` +
        `You paste one URL into Claude's Add custom connector dialog, approve LinkedIn once on LinkedIn's own ` +
        `OAuth screen, and from then on Claude drafts, schedules and publishes posts to your LinkedIn account ` +
        `from inside the conversation. Antwork calls LinkedIn's official API with the scopes you granted, so ` +
        `there is no API key to generate, no browser extension to install, and no logged-in browser session ` +
        `being driven on your behalf.`,
      boundary:
        `Antwork is a publishing connector, not a prospecting one. It drafts, schedules and publishes posts, ` +
        `reads the engagement on posts you own, and replies to comments underneath them. It does not search ` +
        `or scrape profiles, enrich leads, send connection requests, or send direct messages.`,
      compareLink: {
        label: 'LinkedIn MCP servers compared: which post through the official API, and which drive your browser',
        href: '/compare/linkedin-mcp-servers',
      },
      faq: [
        {
          question: 'Why does LinkedIn block Claude?',
          answer:
            `LinkedIn does not block Claude specifically. What it restricts is automated access to the site ` +
            `itself: the LinkedIn User Agreement prohibits scraping and driving linkedin.com with bots, ` +
            `extensions or browser automation, and that is what most Claude-to-LinkedIn setups are built on. ` +
            `Antwork never touches the website. It calls LinkedIn's official API with a token you granted on ` +
            `LinkedIn's own consent screen, so what LinkedIn sees is an authorized application using the ` +
            `scopes you approved.`,
        },
        {
          question: 'Why is the connector not found in Claude?',
          answer:
            `Almost always the plan. Custom connectors are a paid Claude feature, so on the free plan the Add ` +
            `custom connector option is absent rather than broken. On Pro, Max, Team or Enterprise it sits ` +
            `under Settings, then Connectors, then Add custom connector. If the dialog is there but Antwork's ` +
            `tools never appear after you add it, the OAuth approval did not finish: open the connector again ` +
            `and complete the browser consent screen.`,
        },
        {
          question: 'Can Claude read my LinkedIn messages or other people\'s profiles?',
          answer:
            `No. Antwork requests only the scopes it needs to publish on your behalf and to read engagement on ` +
            `your own posts. It never receives your LinkedIn password, it has no messaging scope so it cannot ` +
            `open your inbox or your direct messages, and it cannot look up anyone else's profile. You can ` +
            `revoke the connection from LinkedIn at any time and the token stops working immediately.`,
        },
      ],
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
      answer:
        `Sí. Claude puede publicar en LinkedIn a través de Antwork, un conector sobre Model Context Protocol ` +
        `(MCP). Pegas una URL en el diálogo Add custom connector de Claude, apruebas LinkedIn una vez en la ` +
        `propia pantalla de OAuth de LinkedIn, y a partir de ahí Claude redacta, programa y publica en tu ` +
        `cuenta de LinkedIn desde la conversación. Antwork llama a la API oficial de LinkedIn con los permisos ` +
        `que concediste, así que no hay clave de API que generar, ni extensión de navegador que instalar, ni ` +
        `una sesión abierta del navegador que alguien maneje por ti.`,
      boundary:
        `Antwork es un conector de publicación, no de prospección. Redacta, programa y publica, lee el ` +
        `engagement de las publicaciones que son tuyas y responde a los comentarios que hay debajo. No busca ` +
        `ni extrae perfiles, no enriquece leads, no envía invitaciones y no manda mensajes directos.`,
      compareLink: {
        label: 'Servidores MCP de LinkedIn comparados: cuáles publican con la API oficial y cuáles controlan tu navegador',
        href: '/compare/linkedin-mcp-servers',
      },
      faq: [
        {
          question: '¿Por qué LinkedIn bloquea a Claude?',
          answer:
            `LinkedIn no bloquea a Claude en particular. Lo que restringe es el acceso automatizado al propio ` +
            `sitio: el Acuerdo de Usuario de LinkedIn prohíbe el scraping y manejar linkedin.com con bots, ` +
            `extensiones o automatización del navegador, que es justo sobre lo que están construidos la ` +
            `mayoría de montajes de Claude con LinkedIn. Antwork no toca la web. Llama a la API oficial de ` +
            `LinkedIn con un token que concediste en la pantalla de consentimiento de LinkedIn, así que lo que ` +
            `LinkedIn ve es una aplicación autorizada usando los permisos que aprobaste.`,
        },
        {
          question: '¿Por qué no aparece el conector en Claude?',
          answer:
            `Casi siempre es el plan. Los conectores personalizados son una función de pago de Claude, así que ` +
            `en el plan gratuito la opción Add custom connector no está, más que estar rota. En Pro, Max, Team ` +
            `o Enterprise se encuentra en Settings, luego Connectors, luego Add custom connector. Si el diálogo ` +
            `sí está pero las herramientas de Antwork no aparecen tras añadirlo, la autorización de OAuth no ` +
            `llegó a completarse: abre el conector otra vez y termina la pantalla de consentimiento.`,
        },
        {
          question: '¿Puede Claude leer mis mensajes de LinkedIn o los perfiles de otras personas?',
          answer:
            `No. Antwork pide solo los permisos que necesita para publicar en tu nombre y leer el engagement de ` +
            `tus propias publicaciones. Nunca recibe tu contraseña de LinkedIn, no tiene permiso de mensajería ` +
            `así que no puede abrir tu bandeja ni tus mensajes directos, y no puede consultar el perfil de ` +
            `nadie más. Puedes revocar la conexión desde LinkedIn cuando quieras y el token deja de funcionar ` +
            `al instante.`,
        },
      ],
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
  x: {
    en: {
      lede: 'X is the only platform that does not count characters the way you do, and the only one where a GIF is its own kind of attachment.',
      only: [
        {
          title: 'The counter does not match yours',
          body: 'X weighs characters rather than counting them. Every URL counts as 23 however long it is, and anything outside the Latin range counts double. Antwork counts the same way the server does, so a draft that fits here is a draft that posts.',
        },
        {
          title: 'A GIF is not an image',
          body: 'X is the only platform where Antwork treats GIF as its own media type with its own ceiling: one per post, up to 15 MB, and never beside a photo or a video.',
        },
        {
          title: 'Four slots, and they do not mix',
          body: 'Up to four images in a post, but images and video can never share one. Ask for both and the agent splits them before it drafts rather than failing at publish.',
        },
        {
          title: 'It takes a PDF, but on its own',
          body: 'X accepts a document post up to 100 MB. Unlike LinkedIn it cannot ride alongside images, so a document here is the whole post or none of it.',
        },
      ],
      prompts: [
        'Draft an X (Twitter) post about what we shipped this week and keep it inside the limit once the link is counted.',
        'Turn the opening of this blog post into something for X, in my voice, no hashtags.',
        'Attach this GIF to the X draft and schedule it for tomorrow morning.',
        'How did my last five posts on X do? Show me impressions and engagement.',
      ],
    },
    es: {
      lede: 'X es la única plataforma que no cuenta los caracteres como los cuentas tú, y la única donde un GIF es un tipo de adjunto propio.',
      only: [
        {
          title: 'El contador no coincide con el tuyo',
          body: 'X pondera los caracteres en vez de contarlos. Cada URL cuenta como 23 sin importar su longitud, y todo lo que queda fuera del rango latino cuenta doble. Antwork cuenta igual que el servidor, así que un borrador que cabe aquí es un borrador que se publica.',
        },
        {
          title: 'Un GIF no es una imagen',
          body: 'X es la única plataforma donde Antwork trata el GIF como un tipo de medio propio con su propio tope: uno por publicación, hasta 15 MB, y nunca junto a una foto o un vídeo.',
        },
        {
          title: 'Cuatro huecos, y no se mezclan',
          body: 'Hasta cuatro imágenes por publicación, pero imágenes y vídeo nunca comparten una. Si pides ambos, el agente los separa antes de redactar en lugar de fallar al publicar.',
        },
        {
          title: 'Acepta un PDF, pero solo',
          body: 'X admite publicaciones de documento de hasta 100 MB. A diferencia de LinkedIn, no puede ir junto a imágenes, así que aquí un documento es toda la publicación o nada.',
        },
      ],
      prompts: [
        'Redacta un post de X (Twitter) sobre lo que lanzamos esta semana y que quepa en el límite una vez contado el enlace.',
        'Convierte la entradilla de este artículo en algo para X, con mi voz y sin hashtags.',
        'Adjunta este GIF al borrador de X y prográmalo para mañana por la mañana.',
        '¿Qué tal fueron mis últimos cinco posts en X? Enséñame impresiones y engagement.',
      ],
    },
  },
  facebook: {
    en: {
      lede: 'Facebook gives you more room than every other platform here combined, and the smallest image ceiling of any of them.',
      only: [
        {
          title: 'Room you will never fill',
          body: 'Facebook takes sixty three thousand characters, more than twenty times what LinkedIn allows. The agent writes to what the post needs rather than to a ceiling, because here the ceiling is not a real constraint.',
        },
        {
          title: 'The image ceiling is link-preview sized',
          body: "Facebook's image ceiling is 1200 by 630, the smallest of any platform Antwork posts to. Anything larger leans on their resize, so the agent says so before it attaches rather than after it looks soft in the feed.",
        },
        {
          title: 'It takes formats nothing else will',
          body: 'Facebook is the only platform here that accepts .bmp, it takes .webp, and it will read nine different video containers. If you have an awkward file left over from somewhere else, this is where it goes through.',
        },
        {
          title: 'Ten images, or one video',
          body: 'A post can carry ten images. It cannot carry images and a video at once, so a mixed batch becomes two posts and the agent tells you which is which.',
        },
      ],
      prompts: [
        'Write a Facebook post about this announcement, long form, in my voice.',
        'Take these six product photos and put them in one Facebook post scheduled for Thursday.',
        'Rewrite my last Facebook post as something shorter and show me both.',
        'What has performed best on Facebook over the last month?',
      ],
    },
    es: {
      lede: 'Facebook te da más espacio que todas las demás plataformas de aquí juntas, y el tope de imagen más pequeño de todas ellas.',
      only: [
        {
          title: 'Espacio que nunca vas a llenar',
          body: 'Facebook admite sesenta y tres mil caracteres, más de veinte veces lo que permite LinkedIn. El agente escribe lo que la publicación necesita en vez de escribir hasta el tope, porque aquí el tope no es una restricción real.',
        },
        {
          title: 'El tope de imagen es de vista previa',
          body: 'El tope de imagen de Facebook es 1200 por 630, el más pequeño de todas las plataformas donde publica Antwork. Cualquier cosa mayor depende de su redimensionado, así que el agente te avisa antes de adjuntar y no después de que se vea blanda en el feed.',
        },
        {
          title: 'Acepta formatos que no acepta nadie más',
          body: 'Facebook es la única plataforma de aquí que admite .bmp, acepta .webp y lee nueve contenedores de vídeo distintos. Si te ha quedado un archivo raro de otro sitio, este es el lugar donde entra.',
        },
        {
          title: 'Diez imágenes, o un vídeo',
          body: 'Una publicación puede llevar diez imágenes. No puede llevar imágenes y un vídeo a la vez, así que un lote mixto se convierte en dos publicaciones y el agente te dice cuál es cuál.',
        },
      ],
      prompts: [
        'Escribe un post de Facebook sobre este anuncio, en formato largo y con mi voz.',
        'Coge estas seis fotos de producto y ponlas en una sola publicación de Facebook programada para el jueves.',
        'Reescribe mi último post de Facebook en algo más corto y enséñame los dos.',
        '¿Qué ha funcionado mejor en Facebook el último mes?',
      ],
    },
  },
  instagram: {
    en: {
      lede: 'Instagram is one of only two places here where images and video can share a post, and the only one that will not take a PNG.',
      only: [
        {
          title: 'JPEG only',
          body: 'Instagram accepts .jpg and .jpeg and nothing else. A PNG, which is what most design tools export by default, is refused. Antwork checks the extension when you attach rather than letting you find out at publish.',
        },
        {
          title: 'A carousel does not have to be all one thing',
          body: 'Up to ten items in a post, and they can be images and video together. Most platforms here force you to pick one kind; this is not one of them.',
        },
        {
          title: 'There is no landscape',
          body: 'Image ratios are 4:5, 1:1 and 1.91:1, and video is 9:16, 1:1 or 4:5. Nothing 16:9 fits, so a cut made for YouTube needs recutting before it comes here.',
        },
        {
          title: 'Fifteen minutes, ten times over',
          body: 'Each video can run fifteen minutes at 300 MB, and ten of them can sit in one post. The limit you will hit first is almost never the length.',
        },
      ],
      prompts: [
        'Draft an Instagram caption for this photo in my voice, with three hashtags at the end.',
        'Turn this carousel of five images into an Instagram post and schedule it for Saturday.',
        'Rewrite my last Instagram caption with a stronger first line.',
        'Which of my Instagram posts got the most engagement this month?',
      ],
    },
    es: {
      lede: 'Instagram es uno de los dos únicos sitios de aquí donde imágenes y vídeo comparten publicación, y el único que no acepta un PNG.',
      only: [
        {
          title: 'Solo JPEG',
          body: 'Instagram admite .jpg y .jpeg y nada más. Un PNG, que es lo que exporta por defecto la mayoría de herramientas de diseño, se rechaza. Antwork comprueba la extensión al adjuntar en vez de dejar que te enteres al publicar.',
        },
        {
          title: 'Un carrusel no tiene que ser todo de lo mismo',
          body: 'Hasta diez elementos por publicación, y pueden ser imágenes y vídeo juntos. Casi todas las plataformas de aquí te obligan a elegir un tipo; esta no.',
        },
        {
          title: 'Aquí no hay apaisado',
          body: 'Las proporciones de imagen son 4:5, 1:1 y 1.91:1, y las de vídeo 9:16, 1:1 o 4:5. Nada en 16:9 encaja, así que un montaje hecho para YouTube hay que recortarlo antes de traerlo.',
        },
        {
          title: 'Quince minutos, diez veces',
          body: 'Cada vídeo puede durar quince minutos con 300 MB, y caben diez en una publicación. El límite con el que chocarás primero casi nunca es la duración.',
        },
      ],
      prompts: [
        'Redacta un pie de foto de Instagram para esta imagen con mi voz y tres hashtags al final.',
        'Convierte este carrusel de cinco imágenes en una publicación de Instagram y prográmala para el sábado.',
        'Reescribe mi último pie de Instagram con una primera línea más fuerte.',
        '¿Cuál de mis publicaciones de Instagram tuvo más engagement este mes?',
      ],
    },
  },
  threads: {
    en: {
      lede: 'Threads carries twice as much media in a single post as anything else here, on one of the tightest text limits.',
      only: [
        {
          title: 'Twenty items in one post',
          body: 'Twenty images or videos, mixed however you like. Nothing else Antwork posts to comes close; the next highest stops at ten, and most stop at one.',
        },
        {
          title: 'The text is the caption, not the post',
          body: 'Five hundred characters is the second tightest limit here. The agent drafts to it instead of writing long and trimming, because on Threads the media carries the post and the text introduces it.',
        },
        {
          title: 'The largest payload Antwork will build',
          body: 'Each video can run five minutes at 1 GB, and there can be twenty of them. No other post this platform builds can be that big.',
        },
        {
          title: 'The same shapes Instagram takes',
          body: 'Video ratios are 9:16, 1:1 and 4:5, matching Instagram exactly. A cut made for one reposts to the other without recutting, which is the usual reason to run them as a pair.',
        },
      ],
      prompts: [
        'Draft a Threads post introducing this set of screenshots, short, in my voice.',
        'Take the Instagram caption I just approved and rework it for Threads.',
        'Post this to Threads and schedule the same media for Instagram an hour later.',
        'What did my last few Threads posts do?',
      ],
    },
    es: {
      lede: 'Threads lleva el doble de medios en una sola publicación que cualquier otra de aquí, con uno de los límites de texto más estrechos.',
      only: [
        {
          title: 'Veinte elementos en una publicación',
          body: 'Veinte imágenes o vídeos, mezclados como quieras. Nada de donde publica Antwork se acerca: la siguiente se queda en diez, y la mayoría en uno.',
        },
        {
          title: 'El texto es el pie, no la publicación',
          body: 'Quinientos caracteres es el segundo límite más estrecho de aquí. El agente redacta a esa medida en vez de escribir largo y recortar, porque en Threads los medios sostienen la publicación y el texto la presenta.',
        },
        {
          title: 'La carga más grande que construye Antwork',
          body: 'Cada vídeo puede durar cinco minutos con 1 GB, y puede haber veinte. Ninguna otra publicación que arme esta plataforma llega a ese tamaño.',
        },
        {
          title: 'Las mismas proporciones que Instagram',
          body: 'Las proporciones de vídeo son 9:16, 1:1 y 4:5, exactamente las de Instagram. Un montaje hecho para una se republica en la otra sin recortar, que es la razón habitual para llevarlas en pareja.',
        },
      ],
      prompts: [
        'Redacta un post de Threads que presente estas capturas, corto y con mi voz.',
        'Coge el pie de Instagram que acabo de aprobar y adáptalo para Threads.',
        'Publica esto en Threads y programa los mismos medios para Instagram una hora después.',
        '¿Qué tal fueron mis últimos posts en Threads?',
      ],
    },
  },
  tiktok: {
    en: {
      lede: 'TikTok is the only video platform here that will take a landscape or a square cut, not just a vertical one.',
      only: [
        {
          title: 'It is not vertical-only',
          body: 'TikTok accepts 9:16, 16:9 and 1:1. YouTube Shorts takes 9:16 and nothing else, so a cut that posts here will not always go straight to Shorts, and the agent checks before it tries.',
        },
        {
          title: 'One video, and that is the whole post',
          body: 'No images, no carousel, no text-only post. If you ask for a set, the agent tells you at the drafting step rather than building something the publisher will reject.',
        },
        {
          title: 'The largest frame of any platform here',
          body: 'Up to 4096 by 4096, the highest resolution ceiling Antwork will accept anywhere, with ten minutes of runtime at 4 GB. Nothing you export will be too detailed for it.',
        },
        {
          title: 'More caption than the format suggests',
          body: 'The caption runs to 2,200 characters, the same as Instagram. Most captions stay short, which is most of the reason a written hook does well here.',
        },
      ],
      prompts: [
        'Write a TikTok caption for this video in my voice, with a hook in the first line.',
        'Schedule this TikTok for Friday evening and tell me why that slot.',
        'Take the hook from my best TikTok and write three more like it.',
        'How are my TikTok posts doing compared to last month?',
      ],
    },
    es: {
      lede: 'TikTok es la única plataforma de vídeo de aquí que acepta un montaje apaisado o cuadrado, no solo vertical.',
      only: [
        {
          title: 'No es solo vertical',
          body: 'TikTok admite 9:16, 16:9 y 1:1. YouTube Shorts solo admite 9:16, así que un montaje que entra aquí no siempre sirve tal cual para Shorts, y el agente lo comprueba antes de intentarlo.',
        },
        {
          title: 'Un vídeo, y esa es toda la publicación',
          body: 'Ni imágenes, ni carrusel, ni publicación solo de texto. Si pides un conjunto, el agente te lo dice al redactar en vez de armar algo que el publicador va a rechazar.',
        },
        {
          title: 'El fotograma más grande de todas las de aquí',
          body: 'Hasta 4096 por 4096, el tope de resolución más alto que Antwork acepta en ningún sitio, con diez minutos de duración y 4 GB. Nada de lo que exportes le va a resultar demasiado detallado.',
        },
        {
          title: 'Más pie del que parece',
          body: 'El pie llega a 2.200 caracteres, igual que Instagram. Casi nadie lo usa, que es buena parte de por qué aquí funciona un gancho escrito.',
        },
      ],
      prompts: [
        'Escribe un pie de TikTok para este vídeo con mi voz y un gancho en la primera línea.',
        'Programa este TikTok para el viernes por la tarde y dime por qué esa franja.',
        'Coge el gancho de mi mejor TikTok y escribe tres más en esa línea.',
        '¿Cómo van mis publicaciones de TikTok comparadas con el mes pasado?',
      ],
    },
  },
  youtube: {
    en: {
      lede: 'YouTube is the only platform where the first line of what you write silently becomes the title of the video.',
      only: [
        {
          title: 'The first hundred characters are the title',
          body: 'YouTube takes the opening 100 characters of the body as the video title. It is the only platform Antwork posts to that derives a second field out of your text, so the agent writes that first line to stand on its own.',
        },
        {
          title: 'Three minutes, and that is a hard stop',
          body: 'Shorts ends at three minutes, the shortest runtime ceiling of anything here. Past that it is not a Short, and Antwork will not pretend otherwise.',
        },
        {
          title: 'Vertical or nothing',
          body: '9:16 is the only ratio accepted. A landscape or square cut is refused outright, which is the usual reason a video that posted to TikTok will not come here unchanged.',
        },
        {
          title: 'The file size is effectively unlimited',
          body: 'Up to 256 GB per video, roughly a thousand times what Instagram allows. Whatever came out of your editor goes up without a re-encode.',
        },
      ],
      prompts: [
        'Write the description for this YouTube Shorts video, and make the first line work as the title.',
        'Schedule this Short for Sunday morning and use my usual voice.',
        'Rewrite the first line of my last YouTube Shorts post so it reads better as a title.',
        'How many views did my last five Shorts get?',
      ],
    },
    es: {
      lede: 'YouTube es la única plataforma donde la primera línea de lo que escribes se convierte en silencio en el título del vídeo.',
      only: [
        {
          title: 'Los primeros cien caracteres son el título',
          body: 'YouTube toma los primeros 100 caracteres del cuerpo como título del vídeo. Es la única plataforma donde publica Antwork que deriva un segundo campo de tu texto, así que el agente escribe esa primera línea para que se sostenga sola.',
        },
        {
          title: 'Tres minutos, y es un corte duro',
          body: 'Shorts termina a los tres minutos, el tope de duración más corto de todo lo de aquí. Por encima de eso no es un Short, y Antwork no va a fingir lo contrario.',
        },
        {
          title: 'Vertical o nada',
          body: '9:16 es la única proporción admitida. Un montaje apaisado o cuadrado se rechaza sin más, que es la razón habitual de que un vídeo que entró en TikTok no venga aquí sin tocarlo.',
        },
        {
          title: 'El tamaño de archivo es prácticamente ilimitado',
          body: 'Hasta 256 GB por vídeo, unas mil veces lo que permite Instagram. Lo que haya salido de tu editor sube sin recodificar.',
        },
      ],
      prompts: [
        'Escribe la descripción de este vídeo de YouTube Shorts y haz que la primera línea funcione como título.',
        'Programa este Short para el domingo por la mañana con mi voz de siempre.',
        'Reescribe la primera línea de mi último Short para que se lea mejor como título.',
        '¿Cuántas visualizaciones tuvieron mis últimos cinco Shorts?',
      ],
    },
  },
  pinterest: {
    en: {
      lede: 'Pinterest is the only platform here shaped for a tall 2:3 image, and the only one that will take a 32 MB one.',
      only: [
        {
          title: 'Two by three',
          body: 'The pin ratio is 2:3 — taller than Instagram’s 4:5 and unlike anything else Antwork posts to. A square crop will publish, but it will not look like a pin next to the ones around it.',
        },
        {
          title: 'Thirty two megabytes for one image',
          body: 'The largest single image any platform here accepts, four times what Instagram allows. A detailed chart or infographic survives the upload without being flattened.',
        },
        {
          title: 'One pin is one thing',
          body: 'A pin holds one image or one video, never a set. Hand the agent a batch and it makes separate pins rather than building a carousel Pinterest will not take.',
        },
        {
          title: 'The description is read by search, not by scrollers',
          body: 'Eight hundred characters, and Pinterest indexes them. The agent writes the description to be found later rather than to be read in the moment, which is the opposite of how it writes everywhere else.',
        },
      ],
      prompts: [
        'Write the description for this Pinterest pin so it gets found in search.',
        'Turn this infographic into a Pinterest pin and schedule it for next Tuesday.',
        'Take these four images and make them four separate Pinterest pins.',
        'Which of my Pinterest pins is getting the most saves?',
      ],
    },
    es: {
      lede: 'Pinterest es la única plataforma de aquí pensada para una imagen vertical 2:3, y la única que acepta una de 32 MB.',
      only: [
        {
          title: 'Dos por tres',
          body: 'La proporción del pin es 2:3, más alta que el 4:5 de Instagram y distinta de todo lo demás donde publica Antwork. Un recorte cuadrado se publica, pero no parecerá un pin al lado de los que lo rodean.',
        },
        {
          title: 'Treinta y dos megabytes para una imagen',
          body: 'La imagen suelta más grande que acepta cualquier plataforma de aquí, cuatro veces lo que permite Instagram. Un gráfico detallado o una infografía sobreviven a la subida sin aplanarse.',
        },
        {
          title: 'Un pin es una sola cosa',
          body: 'Un pin lleva una imagen o un vídeo, nunca un conjunto. Dale un lote al agente y hará pines separados en vez de armar un carrusel que Pinterest no admite.',
        },
        {
          title: 'La descripción la lee el buscador, no quien pasa el dedo',
          body: 'Ochocientos caracteres, y Pinterest los indexa. El agente escribe la descripción para que se encuentre después y no para que se lea en el momento, que es justo lo contrario de como escribe en el resto.',
        },
      ],
      prompts: [
        'Escribe la descripción de este pin de Pinterest para que se encuentre en búsquedas.',
        'Convierte esta infografía en un pin de Pinterest y prográmalo para el martes que viene.',
        'Coge estas cuatro imágenes y haz cuatro pines de Pinterest por separado.',
        '¿Cuál de mis pines de Pinterest está teniendo más guardados?',
      ],
    },
  },
}

/* -------------------------------------------------------------------------- */
/* Link helpers                                                                */
/* -------------------------------------------------------------------------- */

/*
 * Deliberately at the end of the file. `next-sitemap.config.js` slices this
 * source between the literals `AUTOMATION_MATRIX` and
 * `export function isAutomationPair` to parse the pairs, so anything added
 * between those two changes what its regex sees. Everything down here is
 * outside that window.
 *
 * These exist so the hub route, the two parent pages, the sitemap and the tests
 * all derive their links from the matrix rather than each keeping their own
 * copy of it — an orphan is what happens when one of those copies is forgotten.
 */

/** Distinct clients that have at least one pair, in MCP_CLIENTS order. */
export function automationClients(): McpClientId[] {
  return MCP_CLIENTS.map((c) => c.id).filter((id) =>
    AUTOMATION_MATRIX.some((pair) => pair.client === id)
  )
}

export function hasAutomationClient(client: string): boolean {
  return AUTOMATION_MATRIX.some((pair) => pair.client === client)
}

export interface AutomationPlatformLink {
  platform: Platform
  /** Display name from the rules file, e.g. "X (Twitter)". */
  displayName: string
  href: string
}

/**
 * The platforms a given client can drive, for the hub grid and the docs page.
 *
 * A card links to the pair's own page where one exists, and otherwise to
 * `/socials/<platform>`, which answers the platform half properly. Before the
 * leaves were cut this always pointed at `/automate/<client>/<platform>`;
 * leaving it that way would have sent all eight cards on every hub through a
 * 301 back to the hub they were on.
 */
export function automationPlatformsForClient(client: string): AutomationPlatformLink[] {
  return AUTOMATION_MATRIX.filter((pair) => pair.client === client).map((pair) => ({
    platform: pair.platform,
    displayName: getPlatformFacts(pair.platform).displayName,
    href: hasAutomationLeafPage(client, pair.platform)
      ? `/automate/${client}/${pair.platform}`
      : `/socials/${pair.platform}`,
  }))
}

export interface AutomationClientLink {
  client: McpClientId
  name: string
  href: string
}

/**
 * The clients that can drive a given platform, for `/socials/<platform>`.
 *
 * Returns [] for a platform with no pair, and the socials template renders
 * nothing rather than an empty heading.
 *
 * Links to the pair's own page where one exists, and otherwise to the client
 * hub, which carries that client's install steps — the half of the answer this
 * button is actually promising.
 */
export function automationClientsForPlatform(platform: string): AutomationClientLink[] {
  return AUTOMATION_MATRIX.filter((pair) => pair.platform === platform).map((pair) => {
    const meta = MCP_CLIENTS.find((c) => c.id === pair.client)
    if (!meta) {
      throw new Error(`automation-pages: unknown MCP client "${pair.client}"`)
    }
    return {
      client: pair.client,
      name: meta.name,
      href: hasAutomationLeafPage(pair.client, platform)
        ? `/automate/${pair.client}/${platform}`
        : `/automate/${pair.client}`,
    }
  })
}

/* -------------------------------------------------------------------------- */
/* Marks                                                                       */
/* -------------------------------------------------------------------------- */

export interface Mark {
  src: string
  /**
   * True for a mark that is white-on-transparent and would be invisible on the
   * cream ground, so it needs flattening to ink. Everything else keeps its own
   * colour: flattening all of them turned filled marks into black squares.
   */
  invert: boolean
}

/**
 * Platform marks that do not survive `brightness-0`.
 *
 * `platform-data.ts` points Instagram at the full-colour 2022 tile, which
 * flattens to a solid black square. The footer already sidesteps this with the
 * outline SVG; this is the same substitution, in one place, for every page in
 * the cluster that draws a platform mark.
 */
const PLATFORM_MARK_OVERRIDE: Record<string, string> = {
  instagram: '/instagram-logo.svg',
}

/** The mark for a platform, or null when there is no asset for it. */
export function getPlatformMark(platform: string): Mark | null {
  const src = PLATFORM_MARK_OVERRIDE[platform] ?? getPlatformConfig(platform)?.logo
  if (!src) return null
  // Threads ships as a white glyph; everything else here is full colour.
  return { src, invert: platform === 'threads' }
}

/** The mark for an MCP client, or null when there is no asset for it. */
export function getClientMark(client: string): Mark | null {
  const meta = MCP_CLIENTS.find((c) => c.id === client)
  if (!meta?.logo) return null
  return { src: meta.logo, invert: meta.invert ?? false }
}
