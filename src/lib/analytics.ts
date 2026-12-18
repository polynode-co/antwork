// Analytics utility functions for PostHog
'use client'

import { getConfig } from '@/lib/config'
// The SDK comes through the ready gate, never a static import: it loads after
// the page has painted (posthog-lazy.ts).
import { whenPostHogReady } from '@/lib/posthog-ready'
import { afterNextPaint } from '@/lib/after-first-paint'
import { EVENTS, type EventName } from '@/lib/events'
import { normalizeAuthMethod } from '@/lib/auth-method'

// `EventName`, not `string`: an event name that isn't in EVENTS can't be
// grepped, reviewed, or trusted in a funnel. This makes that a compile error.
export function trackEvent(eventName: EventName, parameters?: Record<string, unknown>) {
  const config = getConfig()

  // Track to PostHog if configured. Queue rather than drop when the SDK has not
  // finished initializing — events fired during auth resolution and app startup
  // were racing init and being lost.
  if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
    // Stamped now, captured after the next paint: most events come from click
    // handlers, and the SDK's capture (properties, before_send, the replay's
    // bookkeeping) ran inside the tap, adding to its INP on a phone (#3746).
    const timestamp = new Date()
    deferCapture(() => whenPostHogReady((posthog) => posthog.capture(eventName, parameters, { timestamp })))
  }
}

/** Captures waiting for the next paint, in call order. */
const pendingCaptures: Array<() => void> = []
let flushListening = false

function flushCaptures(): void {
  while (pendingCaptures.length > 0) pendingCaptures.shift()!()
}

function deferCapture(capture: () => void): void {
  pendingCaptures.push(capture)
  if (pendingCaptures.length === 1) afterNextPaint(flushCaptures)
  if (flushListening || typeof document === 'undefined' || typeof window.addEventListener !== 'function') return
  flushListening = true
  // A page that unloads before the next paint (a same-tab link) still sends
  // what it captured: flushed while the SDK's own pagehide send can take it.
  // Capture phase, so this runs before the SDK's listeners on the same target.
  const flushWhenHidden = () => {
    if (document.visibilityState === 'hidden') flushCaptures()
  }
  document.addEventListener('visibilitychange', flushWhenHidden, { capture: true })
  window.addEventListener('pagehide', flushCaptures, { capture: true })
}

export { normalizeAuthMethod }

/**
 * Sign-in funnel.
 *
 * `sign_up` (emitted server-side from `/api/user/send-welcome-email`) fires
 * only after a profile exists, so it sees just the people who made it through. These events sit earlier: they count the attempt, the
 * magic link reaching the inbox, the failure with its reason, and the arrival.
 * `method` is `email` or `google`.
 */
/**
 * Where this page's Google sign-in runs Firebase's handler: `same_origin` on
 * the hosts that proxy it (`SAME_ORIGIN_AUTH_HOSTS`), `firebaseapp` elsewhere.
 * On the Google events, so attempts that end on Firebase's "missing initial
 * state" page (never reported to us: `sign_in_unfinished`, or `sign_in_failed`
 * with `popup-closed-by-user` when the popup is closed) can be compared before
 * and after the handler moved (#185).
 */
export function googleAuthHandler(): 'same_origin' | 'firebaseapp' | null {
  if (typeof window === 'undefined' || !window.location) return null
  return getConfig().firebase.authDomain === window.location.host ? 'same_origin' : 'firebaseapp'
}

function withHandler(method: string, properties: Record<string, unknown>): Record<string, unknown> {
  return method === 'google' ? { ...properties, auth_handler: googleAuthHandler() } : properties
}

export const authAnalytics = {
  attempted: (method: string) => {
    trackEvent(EVENTS.SIGN_IN_ATTEMPTED, withHandler(method, { method }))
  },

  magicLinkSent: (linkId: string, resend = false) => {
    trackEvent(EVENTS.MAGIC_LINK_SENT, { method: 'email', link_id: linkId, resend })
  },

  // The emailed link reached the finish page; pairs with `magicLinkSent` on
  // `link_id`. Links sent before ids existed open with none.
  magicLinkOpened: (linkId: string | null, sameBrowser: boolean) => {
    trackEvent(EVENTS.MAGIC_LINK_OPENED, { method: 'email', link_id: linkId, same_browser: sameBrowser })
  },

  // The link opened in a browser that did not ask for it (another device, a
  // mail app's browser, a mail scanner), so the finish page asks for the email.
  emailPrompted: (linkId: string | null) => {
    trackEvent(EVENTS.MAGIC_LINK_EMAIL_PROMPTED, { method: 'email', link_id: linkId })
  },

  // `linkId` only from the finish page, where a link is what signed them in.
  completed: (method: string, linkId?: string | null) => {
    trackEvent(EVENTS.SIGN_IN_COMPLETED, linkId ? { method, link_id: linkId } : { method })
  },

  failed: (method: string, reason: string, linkId?: string | null) => {
    trackEvent(
      EVENTS.SIGN_IN_FAILED,
      withHandler(method, linkId ? { method, reason, link_id: linkId } : { method, reason }),
    )
  },

  unfinished: (method: 'google', secondsSinceAttempt: number, inARow: number) => {
    trackEvent(
      EVENTS.SIGN_IN_UNFINISHED,
      withHandler(method, { method, seconds_since_attempt: secondsSinceAttempt, in_a_row: inARow }),
    )
  },

  inAppHandoff: (hostApp: string, method: 'scheme' | 'manual') => {
    trackEvent(EVENTS.IN_APP_BROWSER_HANDOFF, { host_app: hostApp, method })
  },
}

/**
 * The internal-account rule (`internal-accounts.ts`) names people, so only its
 * domain half runs in the browser (`internal-domain.ts`); the server sends the
 * rest as `AccessFlags.internal`, passed to `identify` (#2891).
 *
 * The browser half OPTS OUT entirely (below); the server half TAGS
 * `is_internal: true` instead, because dropping server events is what made prd
 * unverifiable for the only person who can verify it.
 */
import { hasInternalDomain } from '@/lib/internal-domain'

// PostHog-specific utilities
/**
 * Every call here queues until the SDK is up rather than dropping.
 *
 * Identity calls happen while auth resolves, which is before the provider's
 * init effect has finished more often than not. Dropping `identify` breaks the
 * anonymous-to-known link for that session: fewer `$identify` people than
 * logins.
 * Queued tasks run in the order they were registered, so a reset that precedes
 * an identify still precedes it when they fire.
 */
/**
 * The signed-in user this page last identified, kept so a later cookie answer
 * can apply it again (`reapplyIdentity`). Memory only, like `app_user_id`.
 */
let currentIdentity: { userId: string; properties?: Record<string, unknown>; opts?: { internal?: boolean } } | null = null

export const posthogAnalytics = {
  // Identify a user in PostHog
  identify: (userId: string, properties?: Record<string, unknown>, opts: { internal?: boolean } = {}) => {
    const config = getConfig()
    currentIdentity = { userId, properties, opts }
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady((posthog) => {
        // Only in prd. Applying this everywhere meant the one person who can
        // check whether instrumentation works was excluded from every
        // environment, so nothing could be verified before it shipped — which
        // is how three events reached production and stayed at zero unnoticed.
        // In dev he IS the test user.
        if (config.environment === 'prd' && (opts.internal || hasInternalDomain(properties?.email))) {
          // Opt out rather than merely skipping identify: skipping would still
          // leave the session captured anonymously, which is what pollutes the
          // raw event tables the scouts read. This also stops session replay.
          //
          // Note the limitation — anything captured *before* sign-in this
          // session is already sent and cannot be recalled. The project-level
          // filter is what covers that half.
          //
          // Since the cookie banner, an opt-out is the "No thanks" state, and
          // `cookieless_mode: 'on_reject'` keeps capturing it without a cookie
          // or replay. Those events still carry `is_internal` only if the
          // device flag (`internal-visitor.ts`) is armed.
          posthog.opt_out_capturing()
          return
        }

        // Only with the analytics cookie accepted (cookie-banner.tsx). A
        // cookieless visitor has no browser identity to tie to a person, and
        // the server's `sign_up` already carries the uid. This used to opt a
        // previously opted-out browser back in here, so a real user would not
        // inherit an internal account's opt-out; an opt-out is now also the
        // visitor's own "No thanks", which only they can undo.
        //
        // Without the cookie a signed-in session is still tied to its user by
        // a property: `app_user_id` rides on every event of the session, held
        // in memory only (cookieless mode persists nothing). The person profile
        // stays unlinked, but the session's clicks can be found by user, which
        // is what was missing when a paying user's web session showed up only
        // as `cookieless_<hash>` (2026-11-09). No email, no consent change.
        if (posthog.get_explicit_consent_status() !== 'granted') {
          posthog.register({ app_user_id: userId })
          return
        }

        posthog.unregister('app_user_id')
        posthog.identify(userId, properties)
      })
    }
  },

  /**
   * Identify again after a cookie answer, for a session that is signed in.
   *
   * Identity is decided once, when auth resolves, and in the EU the cookie
   * question is still pending then, so the session only gets the cookieless
   * `app_user_id` tag. "Accept" afterwards switched PostHog to a fresh
   * anonymous id with neither the tag nor an identify, and every later event
   * of a signed-in user landed on an unknown person (prd, 2026-11-10). After
   * "Accept" this identifies (linking that anonymous id to the user); after
   * "No thanks" it puts the cookieless tag back.
   */
  reapplyIdentity: () => {
    if (currentIdentity) posthogAnalytics.identify(currentIdentity.userId, currentIdentity.properties, currentIdentity.opts)
  },

  // Reset user identification (on logout)
  reset: () => {
    currentIdentity = null
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady((posthog) => {
        // `reset()` also clears the stored cookie answer (posthog-js 1.447),
        // and with `opt_out_capturing_by_default` that drops an accepted
        // visitor back to cookieless without stopping session replay: the
        // recorder's next DOM mutation threw "must be started with a valid
        // sessionManager" (prd 2026-11-13, #2920), and the banner asked again.
        // Signing out is not a cookie answer, so the visitor's own answer goes
        // straight back, in the same tick, which also rebuilds the recorder.
        const consent = posthog.get_explicit_consent_status()
        posthog.unregister('app_user_id')
        posthog.reset()
        if (consent === 'granted') posthog.opt_in_capturing({ captureEventName: false })
        else if (consent === 'denied') posthog.opt_out_capturing()
      })
    }
  },

  // Set user properties
  setPersonProperties: (properties: Record<string, unknown>) => {
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady((posthog) => {
        // Person properties need the identified person, which needs the cookie.
        if (posthog.get_explicit_consent_status() === 'granted') posthog.setPersonProperties(properties)
      })
    }
  },

  // Report a caught exception to PostHog Error Tracking.
  // Queues until the SDK is up: auth and startup failures are exactly the ones
  // that happen before init, and dropping them is why Error Tracking sat empty.
  captureException: (error: unknown, properties?: Record<string, unknown>) => {
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady((posthog) => posthog.captureException(error, properties))
    }
  }
}

/**
 * Activation milestones.
 *
 * signup -> connect an account -> create a post -> publish it is the path a
 * trial user has to walk before Antwork is worth anything to them. Until these
 * fired there was no way to see where people fall out of it: the funnel had to
 * be inferred from pathnames, which cannot distinguish "opened compose" from
 * "actually posted".
 *
 * Names are deliberately past-tense and product-level, not UI-level, so they
 * survive a redesign of the screens that emit them.
 */
/** Marketing-site clicks that lead to /login (or /home when signed in). */
export const marketingAnalytics = {
  startCtaClicked: (placement: StartCtaPlacement, signedIn: boolean) => {
    trackEvent(EVENTS.START_CTA_CLICKED, { placement, signed_in: signedIn })
  },
}

/** Where on the site a repository or self-hosting link sits (`github_link_clicked`). */
export type GitHubLinkLocation =
  | 'header'
  | 'header_mobile'
  | 'header_menu'
  | 'hero_repo'
  | 'hero_self_host'
  | 'footer_github'
  | 'footer_self_host'
  | 'landing_repo_card'
  | 'landing_code_link'
  | 'landing_guide_link'
  | 'landing_copy_command'
  | 'pricing_note'
  | 'compare_hub_card'

export const openSourceAnalytics = {
  githubLinkClicked: (location: GitHubLinkLocation, target: 'repo' | 'guide') => {
    trackEvent(EVENTS.GITHUB_LINK_CLICKED, { location, target })
  },
}

export type StartCtaPlacement =
  | 'hero'
  | 'final'
  | 'nav'
  | 'nav_mobile'
  | 'hero_setup_prompt'
  | 'setup_page_prompt'
  | 'compare_inline'
  | 'compare_end'
  | 'compare_hub_hero'
  | 'compare_hub_end'
  | 'tool_result'
  | 'blog_inline'
  | 'blog_end'
  | 'blog_guide_rail'
  | 'blog_demo'
  | 'blog_demo_end'
  | 'blog_demo_box'
  | 'blog_ai_box'

/** The scheduling demo in a data blog post (`SchedulingDemo`), and its early box (`AutomateBox`). */
export type BlogDemoProps = { slug: string; locale: string; platform: string; variant: 'full' | 'short' | 'box' }

/** Which product step in a blog post was clicked (`blog_cta_clicked`). */
export type BlogCtaPlacement = 'ai_box_link' | 'ai_box_start' | 'product_link' | 'end' | 'guide_rail'

/** The post a blog CTA sits in. */
export type BlogCtaContext = { slug: string; locale: string; platform: string }

export const blogAnalytics = {
  ctaClicked: (context: BlogCtaContext, placement: BlogCtaPlacement, target: string) => {
    trackEvent(EVENTS.BLOG_CTA_CLICKED, { ...context, placement, target })
  },
  demoViewed: (props: BlogDemoProps) => {
    trackEvent(EVENTS.BLOG_DEMO_VIEWED, props)
  },
  demoClicked: (props: BlogDemoProps) => {
    trackEvent(EVENTS.BLOG_DEMO_CLICKED, props)
  },
}

export const activation = {
  socialAccountConnected: (platform: string, properties?: Record<string, unknown>) => {
    trackEvent(EVENTS.SOCIAL_ACCOUNT_CONNECTED, { platform, ...properties })
  },

  postCreated: (properties?: Record<string, unknown>) => {
    trackEvent(EVENTS.POST_CREATED, properties)
  },

  // The user asked for the platform grid. `source` is the affordance that sent
  // them — the connections topbar, the billing strip's "Add another account",
  // or the sidebar widget, which arrives as a navigation rather than a click.
  //
  // This is the denominator `social_connect_started` never had. Without it a
  // user who reached for the picker and picked nothing is indistinguishable
  // from one who never looked for it.
  socialPickerReached: (source: 'topbar' | 'billing_strip' | 'sidebar') => {
    trackEvent(EVENTS.SOCIAL_PICKER_REACHED, { source })
  },

  // The account picker (LinkedIn/YouTube) closed without connecting.
  socialPickerDismissed: (props: {
    reason: 'close_button' | 'cancel' | 'escape_or_overlay'
    platform: string
    selected_count: number
    account_count: number | null
  }) => {
    trackEvent(EVENTS.SOCIAL_PICKER_DISMISSED, props)
  },

  claudeSkillDownloaded: (surface: 'connections') => {
    trackEvent(EVENTS.CLAUDE_SKILL_DOWNLOADED, { surface })
  },

  // The MCP install handoff. `method` is the InstallMethod kind — `deeplink`,
  // `deeplink-copy`, `command`, `paste-url`, `paste-config` — so the funnel can
  // tell a one-click path from a copy-and-paste-into-someone-else's-settings
  // path. Only one of them is ours to fix.
  aiConnectAttempted: (clientId: string, method: string) => {
    trackEvent(EVENTS.AI_CONNECT_ATTEMPTED, { client_id: clientId, method })
  },

  // Fired once per attempt, by the screen that is still polling. Not an error:
  // the user may simply be reading the client's docs. It is the denominator
  // that tells us how many handoffs never come back.
  aiConnectStalled: (clientId: string, method: string, waitedSeconds: number) => {
    trackEvent(EVENTS.AI_CONNECT_STALLED, {
      client_id: clientId,
      method,
      waited_seconds: waitedSeconds,
    })
  },

  aiWalkthroughPlayed: (clientId: string) => {
    trackEvent(EVENTS.AI_WALKTHROUGH_PLAYED, { client_id: clientId })
  },

  /**
   * `surface` says which card: the install panel's, shown in the session a
   * client connects, or the setup-complete one, shown once an AI and an
   * account are both connected and nothing is drafted. `action` is `open_app`
   * when the copy came from the card's "Open <client>" link. `blog` and
   * `compare` are the "Try it in your AI" callouts in articles, where no
   * client is known yet, so they pass `any` as the client.
   */
  aiFirstPromptCopied: (
    clientId: string,
    extra: { surface: 'install_panel' | 'setup_complete' | 'home_needs' | 'blog' | 'compare' | 'consent' | 'first_account'; platform?: string; action?: 'copy' | 'open_app' } = {
      surface: 'install_panel',
    },
  ) => {
    trackEvent(EVENTS.AI_FIRST_PROMPT_COPIED, {
      client_id: clientId,
      surface: extra.surface,
      action: extra.action ?? 'copy',
      ...(extra.platform ? { platform: extra.platform } : {}),
    })
  },

  // Deliberately no `postPublished`. Publishing is asynchronous — even "post
  // now" only queues a Cloud Task — so the browser can assert an intent to
  // publish but never a publish. `post_published` is emitted by the worker in
  // src/app/api/posts/publish/[platform]/route.ts, which is the only code that
  // knows whether the post actually reached the platform.
}

/**
 * Report a user-facing flow that failed or hung.
 *
 * Silent hangs (a spinner that never resolves, a fetch that never returns) throw
 * nothing, so Error Tracking will never see them. This gives those failures a
 * named, queryable event so they can be found without watching a replay.
 */
export function trackFlowFailure(
  flow: string,
  reason: string,
  properties?: Record<string, unknown>
) {
  trackEvent(EVENTS.CLIENT_FLOW_FAILED, { flow, reason, ...properties })
}
