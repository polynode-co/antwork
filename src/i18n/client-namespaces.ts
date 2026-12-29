/**
 * Which message namespaces reach the BROWSER, per route segment.
 *
 * Passing the whole catalog to `NextIntlClientProvider` put ~440 KB of JSON
 * into every page's RSC payload, on the 404 too: the homepage weighed 626 KB.
 * Server components are unaffected by any of this, they read the full catalog
 * through `src/i18n/request.ts` and `@/lib/translations`.
 *
 * How it fits together:
 * - `[locale]/layout.tsx` provides `root`.
 * - A segment adds its scope with `<IntlScope scope="…">` (or a layout that is
 *   just `scopedLayout('…')`) wrapping everything it renders. Scopes stack: a
 *   page sees its own scope plus every ancestor layout's, merged on the client
 *   by `ScopedMessagesProvider`.
 * - Entries are namespace paths. `'tools.resultCta'` ships just that subtree.
 *
 * `test/unit/intl-scoped-messages.test.ts` walks the import graph from every
 * route file, collects each `useTranslations('…')` that can run on the client,
 * and fails if this map does not cover it. If it fails for you, add the path it
 * names to the scope it names. Do not "fix" it by widening `root`.
 */

export const INTL_SCOPES = {
  /** Everything under `[locale]`, including the 404. Keep this tiny. */
  // `cookieConsent`: the cookie banner, mounted in the locale layout so it can
  // ask on whichever page a visitor lands on, the app included.
  root: ['errors', 'cookieConsent'],

  // ── (public) ──────────────────────────────────────────────────────────────
  /** Marketing chrome: landing header + footer, One Tap, the error page. */
  public: ['aiNative.header', 'aiNative.footer', 'navigation', 'login.magicLink', 'publicError', 'blackFriday', 'holiday'],
  home: [
    'aiNative.firstPrompt',
    'aiNative.installInstructions',
    'aiNative.installPanel',
    'aiNative.pricing',
    'aiNative.pricingPage',
    'aiNative.setupPrompt',
    'aiNative.videoShowcase',
    'aiNative.mcpInstall',
  ],
  about: ['about'],
  blog: ['blogListing', 'blogPost'],
  compare: ['blogPost'],
  developers: ['blogPost'],
  contact: ['contact'],
  partners: ['partners.form'],
  appsumo: ['appsumo.redeem'],
  dataDeletionRequest: ['dataDeletion.request'],
  dataDeletionStatus: ['toasts.common'],
  pricing: ['aiNative.pricingPage', 'plans.upgrade'],
  login: ['aiNative.hero', 'login'],
  authReviewer: ['reviewerAccess'],
  oauthConsent: ['oauthConsent', 'onboarding.questionnaire.foundVia', 'onboarding.questionnaire.activeSocials'],
  connectHandoff: ['connectHandoff', 'socials.instagramCheck', 'socials.platforms', 'socials.connectGuide'],
  /** The public client-link pages (Agency): review, account picker, connect outcome. */
  clientLink: ['clientLink'],
  resetPassword: ['common'],
  verifyEmail: ['verifyEmailPage'],
  docs: ['docsChrome'],
  docsMcp: ['aiNative.setupPrompt'],
  toolsBestTimeToPost: [
    'tools.bestTimeToPost.component',
    'tools.bestTimeToPost.hero',
    'tools.bestTimeToPost.hub',
    'tools.bestTimeToPost.platformPage',
    'tools.resultCta',
  ],
  toolsCharacterCounter: ['tools.characterCounter.component', 'tools.bestTimeToPost.component', 'tools.resultCta'],
  toolsEngagementCalculator: [
    'tools.engagementCalculator.component',
    'tools.bestTimeToPost.component',
    'tools.resultCta',
  ],
  toolsFontGenerator: ['tools.fontGenerator.component', 'tools.resultCta'],
  toolsHashtagGenerator: ['tools.hashtagGenerator.component', 'tools.resultCta'],
  toolsImageSizeGuide: ['tools.imageSizeGuide.component', 'tools.resultCta'],
  toolsInstagramGridPlanner: ['tools.instagramGridPlanner.component', 'tools.resultCta'],
  toolsLinkedinFormatter: ['tools.linkedinFormatter.component', 'tools.resultCta'],
  toolsPostIdeas: ['tools.postIdeas.component', 'tools.postIdeas.ideas', 'tools.resultCta'],
  toolsThreadMaker: ['tools.threadMaker.component', 'tools.resultCta'],

  // ── (app) ─────────────────────────────────────────────────────────────────
  /** The signed-in app. Client-navigated, so it ships once per visit. */
  app: [
    'aiNative.firstPrompt',
    // The plan cards and compare table `/billing` shares with `/pricing`.
    'aiNative.pricingPage.plans',
    'aiNative.pricingPage.compare',
    // The compare table imports the public start link (unused on /billing, under 1 KB).
    'aiNative.header',
    'aiNative.installInstructions',
    'aiNative.installPanel',
    'aiNative.setupPrompt',
    'aiNative.mcpInstall',
    'agency',
    'analytics',
    'developer',
    'apiKeys',
    'webhooks',
    'routines',
    'slack',
    'billing',
    'calendarPage',
    'common',
    'compose',
    'connections',
    'firstAccount',
    'firstRun',
    'home',
    'invite',
    'media',
    'mediaSelection',
    'navigation',
    'oauthConsent',
    'onboarding',
    'plans',
    'onboardingSocials',
    'partnerPage',
    'posts',
    'settings',
    'sidebar',
    'socials',
    'testimonialForm',
    'toasts',
    'youtubeReview',
    'workspace',
    'workspaceSupport',
    'requestFeaturePage',
    'blackFriday',
    'holiday',
  ],
} as const satisfies Record<string, readonly string[]>

export type IntlScopeName = keyof typeof INTL_SCOPES

/**
 * Client files that call `useTranslations()` with no namespace (or
 * `useMessages()`), so the namespace is decided at runtime from a key. Each
 * declares which namespaces those runtime keys live under; the guard test
 * counts them as used wherever the file is reachable, and fails on any new
 * root-level reader that is not listed here.
 */
export const ROOT_MESSAGE_READERS: Record<string, readonly string[]> = {
  // Every `labelKey` / `detailKey` / `stepKeys` entry in `src/lib/mcp-install.ts`.
  'src/components/onboarding/install-instructions.tsx': ['aiNative.mcpInstall'],
  // Reads the parent provider's messages only to merge into them.
  'src/i18n/scoped-messages-provider.tsx': [],
}
