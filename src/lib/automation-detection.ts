/**
 * Is this browser a robot?
 *
 * PostHog already classifies most bots for us at query time, via the `$virt_*`
 * virtual properties (`$virt_is_bot`, `$virt_traffic_type`, `$virt_bot_name`).
 * Those are computed from the user agent AND from operator-published bot IP
 * ranges, they cost nothing, and they apply retroactively to events that were
 * captured long before anyone thought about bots. Bot events arrive classified (`Bot /
 * Ahrefs`, Spider, Sogou, Skype Preview and so on). That is the primary filter and this
 * module does not try to replace it.
 *
 * This exists for the residual — traffic `$virt_*` calls `Regular` that plainly
 * is not: a headless desktop browser walking every marketing URL exactly once
 * with referrer `$direct` and **zero clicks between all of them**.
 *
 * TAGGED, NEVER DROPPED. The events still arrive; they carry `is_automated` so
 * any query can exclude them. Dropping traffic at capture is what made prd
 * unverifiable twice before — once with the internal-account opt-out, once with
 * the user-agent block this module replaces. See `internal-accounts.ts`, which
 * this module deliberately mirrors: no `'use client'`, one exported predicate,
 * the rule stated in one place.
 *
 * The gtag half is the exception and does drop — GA4 has no `$virt_*` equivalent
 * and no raw query layer, so a tag there could never be read back.
 */

/**
 * User-agent substrings, matched case-insensitively.
 *
 * `moto g power` is here for a specific reason. Our own Ahrefs Site Audit runs
 * weekly with "Check PageSpeed Insights" on, which drives Lighthouse over every
 * crawled URL; Lighthouse executes JavaScript, so posthog-js loads and each
 * audited page became an anonymous session. Each looked like a session of about one event
 * with zero clicks, arriving in one weekly spike. It also produced many of the
 * `[GSI_LOGGER]` FedCM errors, because Lighthouse has no Google session, which
 * is what made One Tap look far more broken than it was.
 *
 * The string is Lighthouse's mobile emulation device, not Lighthouse itself.
 * Ahrefs' own crawler never appears in analytics at all — it runs with Execute
 * JavaScript off, so posthog-js never loads for it.
 *
 * This used to be `custom_blocked_useragents: ['moto g power']` in `posthog.init`,
 * which silenced the traffic entirely and would have silenced a real visitor on
 * that phone with it. PostHog now classifies that cohort as `Bot / Ahrefs` on its own, so
 * tagging loses nothing.
 */
const AUTOMATION_USER_AGENTS = [
  'headlesschrome',
  'chrome-lighthouse',
  'moto g power',
] as const

/**
 * The list above is short on purpose. Needles considered and REJECTED:
 *
 * - `puppeteer`, `playwright`, `slimerjs`, `phantomjs` — dead code. Puppeteer
 *   and Playwright drive real Chrome and Firefox with real user agents and put
 *   their own name nowhere; the other two are abandoned. `navigator.webdriver`
 *   is what catches these.
 * - `bot`, `crawler`, `spider`, `slurp` — dead code AND a false positive.
 *   Anything that advertises itself as a crawler in its user agent does not
 *   execute JavaScript, so posthog-js never loads and this function never runs
 *   — that traffic reaches Cloud Run logs, not analytics. `$virt_is_bot` covers
 *   the ones that do, by IP range as well as UA. Meanwhile `bot` substring-
 *   matches `CUBOT`, a real Android phone brand, so the one thing the needle
 *   reliably does is mislabel a human.
 *
 * `moto g power` is kept despite being 100% redundant with `$virt_is_bot`
 * today, because a tag is recoverable in a way the old block was not: a real
 * visitor on that phone still lands in the data, carrying
 * `automation_reason: 'ua:moto g power'`, and can be found and excluded from
 * the exclusion. Drop this needle if `$virt_*` ever stops covering the cohort.
 */

/**
 * Globals that only exist under an automation driver. Cheap, zero false
 * positives, and still worth checking because a driver that spoofs its user
 * agent usually forgets these.
 */
const AUTOMATION_GLOBALS = [
  '_phantom',
  '__nightmare',
  'callPhantom',
  '__selenium_unwrapped',
  '__webdriver_evaluate',
  '__driver_evaluate',
] as const

export type AutomationSignal = {
  isAutomated: boolean
  /** Which check fired. Null when `isAutomated` is false. */
  reason: string | null
}

const HUMAN: AutomationSignal = { isAutomated: false, reason: null }

export type AutomationInputs = {
  userAgent: string
  /** `navigator.webdriver`. Undefined on browsers that predate the property. */
  webdriver: boolean | undefined
  /** Names from AUTOMATION_GLOBALS that are present on `window`/`document`. */
  presentGlobals: readonly string[]
}

/**
 * The rule, as a pure function so it can be tested without a DOM.
 *
 * Ordered by confidence, first hit wins.
 *
 * What is deliberately NOT checked, having been considered and rejected:
 * plugin-count, `window.chrome` absence, `Notification.permission` disagreeing
 * with `navigator.permissions`, empty `navigator.languages`, and canvas/WebGL
 * fingerprinting. Every one of them misfires on real Linux, Firefox and
 * privacy-browser users, every one is trivially spoofed by anything that cared
 * to, and on a small site a false positive costs far more than a
 * missed bot. The Singapore cohort gets caught by the aggregate zero-click rule
 * in HogQL, not by guessing harder in the browser.
 */
export function classifyAutomation(inputs: AutomationInputs): AutomationSignal {
  // The only signal that is a declaration rather than an inference: the WebDriver
  // spec requires conforming drivers to set it.
  if (inputs.webdriver === true) {
    return { isAutomated: true, reason: 'webdriver' }
  }

  const ua = inputs.userAgent.toLowerCase()
  const match = AUTOMATION_USER_AGENTS.find((needle) => ua.includes(needle))
  if (match) {
    return { isAutomated: true, reason: `ua:${match}` }
  }

  const globalName = inputs.presentGlobals[0]
  if (globalName) {
    return { isAutomated: true, reason: `global:${globalName}` }
  }

  return HUMAN
}

let cached: AutomationSignal | undefined

/**
 * Read the signal for the current browser.
 *
 * Memoised: nothing it inspects can change within a page load, and it is called
 * from `before_send`, which runs on every single event.
 *
 * Returns "not automated" on the server. Server-side capture goes through
 * `server-analytics.ts` / agent-service and carries no user agent at all — those
 * events land in PostHog's `Automation / no_user_agent` bucket, which is a
 * classification artefact and must never be read as bot traffic.
 */
export function detectAutomation(): AutomationSignal {
  if (cached) {
    return cached
  }
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return HUMAN
  }

  const scope = window as unknown as Record<string, unknown>
  const doc = document as unknown as Record<string, unknown>

  cached = classifyAutomation({
    userAgent: navigator.userAgent ?? '',
    webdriver: navigator.webdriver,
    presentGlobals: AUTOMATION_GLOBALS.filter(
      (name) => scope[name] !== undefined || doc[name] !== undefined
    ),
  })
  return cached
}
