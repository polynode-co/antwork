'use client'

import posthog from 'posthog-js'

import { getConfig } from '@/lib/config'
import { createBeforeSend } from '@/lib/posthog-before-send'
import { isPostHogReady, markPostHogReady } from '@/lib/posthog-ready'

/**
 * Reporting for `global-error.tsx`, where the normal path does not work.
 *
 * PostHog is initialized from an effect in `posthog-provider.tsx`, which is
 * mounted in `[locale]/layout.tsx`. A `global-error.tsx` **replaces the root
 * layout**, so on the failure it exists to catch — a root or locale layout that
 * threw — that provider never renders, `markPostHogReady()` never fires, and
 * every capture queued through `whenPostHogReady` sits in the queue forever.
 *
 * The page told the user "it has been reported." It had not been.
 *
 * So this initializes the SDK itself, minimally, and only if nothing else has.
 * Deliberately no autocapture, no session recording, no pageview: the tree is
 * already broken and the one job here is to get a single exception out.
 */
export function reportCrash(error: unknown, boundary: string): void {
  if (typeof window === 'undefined') {
    return
  }

  const config = getConfig()
  const apiKey = config.analytics.posthog.apiKey
  if (!apiKey) {
    return
  }

  try {
    if (!isPostHogReady()) {
      posthog.init(apiKey, {
        api_host: config.analytics.posthog.host,
        // Same reason as the normal init in posthog-provider.tsx: once ingest
        // is proxied, `api_host` no longer serves the app UI.
        ui_host: config.analytics.posthog.uiHost,
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        // The SDK batches by default, and this page is one reload away from
        // being gone. Send immediately.
        request_batching: false,
        // Stays `identified_only` while the normal provider moves to `always`,
        // and the difference is deliberate. This init runs only when a root or
        // locale layout threw before the provider ever mounted. There is no
        // acquisition question to answer on that path — nothing to attribute, no
        // funnel to enter — so minting a person for an anonymous crash would add
        // a record that exists solely because the app broke.
        person_profiles: 'identified_only',
        // The same consent as the normal init (posthog-provider.tsx): nothing
        // stored in the browser until the visitor has accepted the cookie
        // banner, so a crash cannot be the thing that sets the cookie. A
        // choice already made is read from its stored key and honoured.
        cookieless_mode: 'on_reject',
        opt_out_capturing_by_default: true,
        // Same filters and property stamps as the normal init. Without it, this
        // path files unactionable exceptions (ChunkLoadError, Script error) as
        // issues and sends them with no `$release` or automation tag.
        before_send: createBeforeSend(),
      })
      markPostHogReady()
    }

    posthog.captureException(error, {
      boundary,
      fatal: true,
      // Records that this went out through the crash path rather than the
      // normal provider, so an issue can be traced back to a layout-level
      // failure rather than an ordinary component throw.
      crash_reporter: true,
    })
  } catch {
    // error-reporting: log-only — this IS the reporter of last resort. If it
    // throws, there is nowhere left to send anything, and the fallback UI must
    // still render.
  }
}
