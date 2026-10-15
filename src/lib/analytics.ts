// Analytics utility functions for PostHog
'use client'

import { getConfig } from '@/lib/config'
import posthog from 'posthog-js'
import { whenPostHogReady } from '@/lib/posthog-ready'
import { EVENTS, type EventName } from '@/lib/events'
import { normalizeAuthMethod } from '@/lib/auth-method'

// Extend PostHog type to include internal __loaded property
declare module 'posthog-js' {
  interface PostHog {
    __loaded: boolean
  }
}

// `EventName`, not `string`: an event name that isn't in EVENTS can't be
// grepped, reviewed, or trusted in a funnel. This makes that a compile error.
export function trackEvent(eventName: EventName, parameters?: Record<string, unknown>) {
  const config = getConfig()

  // Track to PostHog if configured. Queue rather than drop when the SDK has not
  // finished initializing — events fired during auth resolution and app startup
  // were racing init and being lost.
  if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
    whenPostHogReady(() => posthog.capture(eventName, parameters))
  }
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
export const authAnalytics = {
  attempted: (method: string) => {
    trackEvent(EVENTS.SIGN_IN_ATTEMPTED, { method })
  },

  magicLinkSent: () => {
    trackEvent(EVENTS.MAGIC_LINK_SENT, { method: 'email' })
  },

  completed: (method: string) => {
    trackEvent(EVENTS.SIGN_IN_COMPLETED, { method })
  },

  failed: (method: string, reason: string) => {
    trackEvent(EVENTS.SIGN_IN_FAILED, { method, reason })
  },

  inAppHandoff: (hostApp: string, method: 'scheme' | 'manual') => {
    trackEvent(EVENTS.IN_APP_BROWSER_HANDOFF, { host_app: hostApp, method })
  },
}

/**
 * The internal-account rule now lives in `internal-accounts.ts` so the server
 * can apply it too — this module is `'use client'` and an API route cannot
 * import it. Re-exported here because every existing call site and test
 * imports it from `@/lib/analytics`.
 *
 * The browser half OPTS OUT entirely (below); the server half TAGS
 * `is_internal: true` instead, because dropping server events is what made prd
 * unverifiable for the only person who can verify it.
 */
import { isInternalEmail } from '@/lib/internal-accounts'

export { isInternalEmail }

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
export const posthogAnalytics = {
  // Identify a user in PostHog
  identify: (userId: string, properties?: Record<string, unknown>) => {
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady(() => {
        // Only in prd. Applying this everywhere meant the one person who can
        // check whether instrumentation works was excluded from every
        // environment, so nothing could be verified before it shipped — which
        // is how three events reached production and stayed at zero unnoticed.
        // In dev he IS the test user.
        if (config.environment === 'prd' && isInternalEmail(properties?.email)) {
          // Opt out rather than merely skipping identify: skipping would still
          // leave the session captured anonymously, which is what pollutes the
          // raw event tables the scouts read. This also stops session replay.
          //
          // Note the limitation — anything captured *before* sign-in this
          // session is already sent and cannot be recalled. The project-level
          // filter is what covers that half.
          posthog.opt_out_capturing()
          return
        }

        // A real user on a browser an internal account used earlier must not
        // inherit that opt-out, or their whole session goes missing silently.
        if (posthog.has_opted_out_capturing()) {
          posthog.opt_in_capturing()
        }

        posthog.identify(userId, properties)
      })
    }
  },

  // Reset user identification (on logout)
  reset: () => {
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady(() => {
        posthog.reset()

        // `reset()` clears registered super properties along with the
        // distinct_id, and `app_env` is only registered once, in `init`'s
        // `loaded` callback — which does not run again on an already-loaded
        // SDK. So every reset silently stripped `app_env` from every
        // subsequent event until a full page load.
        //
        // Observed in dev on 2026-08-02: a signup produced three resets from
        // auth-state churn, and the `sign_up` events themselves came through
        // with no `app_env` at all. `surface` survived only because the
        // pageview effect re-registers it on each route change.
        posthog.register({ app_env: config.environment })

        // Deliberately re-enabling on logout. The alternative — staying opted
        // out — silently drops every later visitor on a shared or demo machine,
        // and losing real data is the worse failure. An internal user browsing
        // anonymously after logout is indistinguishable from any visitor, and
        // gets filtered by nothing; that is the accepted cost.
        if (posthog.has_opted_out_capturing()) {
          posthog.opt_in_capturing()
        }
      })
    }
  },

  // Set user properties
  setPersonProperties: (properties: Record<string, unknown>) => {
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady(() => posthog.setPersonProperties(properties))
    }
  },

  // Report a caught exception to PostHog Error Tracking.
  // Queues until the SDK is up: auth and startup failures are exactly the ones
  // that happen before init, and dropping them is why Error Tracking sat empty.
  captureException: (error: unknown, properties?: Record<string, unknown>) => {
    const config = getConfig()
    if (config.analytics.posthog.apiKey && typeof window !== 'undefined') {
      whenPostHogReady(() => posthog.captureException(error, properties))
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

  /**
   * The always-on manager's setup prompt left the page. `action` is `open_app`
   * when it went through "Open in Claude", which also prefills the chat.
   * `day` and `budget` are the schedule the user chose, so we can see which
   * cadence people actually pick.
   */
  managerSetupCopied: (extra: { action: 'copy' | 'open_app'; days: string; budget: number; client_id: string }) => {
    trackEvent(EVENTS.MANAGER_SETUP_COPIED, extra)
  },

  managerRunOpened: (extra: { action: 'copy' | 'open_app'; client_id: string }) => {
    trackEvent(EVENTS.MANAGER_RUN_OPENED, extra)
  },

  managerNudgeSet: (extra: { enabled: boolean; days?: string; budget?: number; client_id: string }) => {
    trackEvent(EVENTS.MANAGER_NUDGE_SET, extra)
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
    extra: { surface: 'install_panel' | 'setup_complete' | 'home_needs' | 'blog' | 'compare'; platform?: string; action?: 'copy' | 'open_app' } = {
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

  // `placement` separates Home's strip from the sidebar's setup card, which
  // offers the same next step on every page. Not `surface`: that is the
  // registered web/mcp super property, and an event-level value would replace it.
  // Absent on events before 2026-10-12, which were all the strip.
  activationChecklistOpened: (
    step: string,
    stepsDone: number,
    placement: 'home_strip' | 'sidebar' = 'home_strip',
  ) => {
    trackEvent(EVENTS.ACTIVATION_CHECKLIST_OPENED, { step, steps_done: stepsDone, placement })
  },

  activationChecklistDismissed: (stepsDone: number) => {
    trackEvent(EVENTS.ACTIVATION_CHECKLIST_DISMISSED, { steps_done: stepsDone })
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
