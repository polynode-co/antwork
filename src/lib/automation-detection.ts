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
  // Below: names no real browser ever puts in its user agent, so they cannot
  // mislabel a human. Puppeteer and Playwright drive real Chrome and Firefox
  // with real user agents by default and `navigator.webdriver` is what catches
  // them; these needles only fire on a setup that names itself, which costs
  // nothing to recognise (#3397).
  'headless',
  'phantomjs',
  'puppeteer',
  'playwright',
] as const

/**
 * The list above is short on purpose. Needles considered and REJECTED:
 *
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

/**
 * What the browser says about itself beyond the user agent, read once per page.
 * Every field is optional: an undefined one skips its check, so a browser that
 * lacks the API is never flagged for lacking it.
 */
export type BrowserShape = {
  /** `typeof window.chrome !== 'undefined'`. */
  hasChromeObject?: boolean
  /** `navigator.plugins.length`. */
  pluginCount?: number
  /** `navigator.pdfViewerEnabled`. */
  pdfViewerEnabled?: boolean
  /** `navigator.languages.length`. */
  languageCount?: number
  outerWidth?: number
  outerHeight?: number
  innerWidth?: number
  /** `document.visibilityState === 'visible'`. */
  visible?: boolean
}

export type AutomationInputs = {
  userAgent: string
  /** `navigator.webdriver`. Undefined on browsers that predate the property. */
  webdriver: boolean | undefined
  /** Names from AUTOMATION_GLOBALS that are present on `window`/`document`. */
  presentGlobals: readonly string[]
  shape?: BrowserShape
}

/**
 * Desktop Chrome, or a desktop browser built on it (Edge, Brave, Opera,
 * Vivaldi), going by the user agent. Every one of them exposes `window.chrome`,
 * reports at least one language and, with the PDF viewer on, the five fixed
 * PDF plugins.
 *
 * Mobile is excluded on purpose: Android WebViews, which is what the Instagram,
 * Facebook and LinkedIn in-app browsers are, carry `Chrome/` in their user agent
 * without the desktop globals, and those are real visitors arriving from a post.
 * Chrome on iOS says `CriOS`, not `Chrome/`, and runs on WebKit. Electron apps
 * are excluded for the same reason as WebViews.
 */
function isDesktopChromeUserAgent(ua: string): boolean {
  return /\bchrome\/\d/.test(ua) && !/android|mobile|electron/.test(ua)
}

/**
 * The browser contradicting its own user agent: a page that says it is desktop
 * Chrome but lacks what desktop Chrome always has. Headless and patched drivers
 * fake the user agent and forget the rest (#3397). First hit wins.
 *
 * Each rule is written so that a real browser cannot meet it, not so that a bot
 * probably does, because a false positive hides a real visitor:
 *
 * - No `window.chrome`: present in every desktop Chromium, incognito included.
 * - No languages: Chrome always reports at least the UI language.
 * - No plugins while the PDF viewer is ON. A user who set Chrome to download
 *   PDFs gets an empty `navigator.plugins` by spec, so the count alone would
 *   flag them; the viewer flag is what makes the empty list impossible.
 * - A zero-size outer window around a visible, non-empty page. A real window is
 *   at least as big as its viewport. Hidden pages (a background tab being
 *   prerendered, a minimised window) are left alone.
 *
 * Deliberately NOT a signal: screen size, OS, browser version, timezone or
 * referrer. A Linux desktop at an unusual resolution is what a real Linux user
 * looks like too.
 */
function contradictsDesktopChrome(ua: string, shape: BrowserShape): string | null {
  if (!isDesktopChromeUserAgent(ua)) return null
  if (shape.hasChromeObject === false) return 'shape:no-window-chrome'
  if (shape.languageCount === 0) return 'shape:no-languages'
  if (shape.pluginCount === 0 && shape.pdfViewerEnabled === true) return 'shape:no-plugins'
  if (
    shape.outerWidth === 0 &&
    shape.outerHeight === 0 &&
    (shape.innerWidth ?? 0) > 0 &&
    shape.visible === true
  ) {
    return 'shape:zero-outer-size'
  }
  return null
}

/**
 * The rule, as a pure function so it can be tested without a DOM.
 *
 * Ordered by confidence, first hit wins.
 *
 * What is deliberately NOT checked, having been considered and rejected:
 * `Notification.permission` disagreeing with `navigator.permissions`, and
 * canvas/WebGL fingerprinting. Both misfire on real Linux, Firefox and
 * privacy-browser users, and a false positive
 * costs far more than a missed bot. The browser-shape checks above were on this
 * list too, unconditionally; they came back gated to desktop Chrome user
 * agents and to states a real Chrome cannot be in, after a real-browser crawler
 * passed every other check (#3397).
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

  const contradiction = inputs.shape ? contradictsDesktopChrome(ua, inputs.shape) : null
  if (contradiction) {
    return { isAutomated: true, reason: contradiction }
  }

  return HUMAN
}

/**
 * `traffic_type`, the value the project's test-account filter reads
 * (`traffic_type is not bot`). Derived from `classifyAutomation` and nothing
 * else, so it and `is_automated` can never disagree.
 */
export type TrafficType = 'bot' | 'human'

export function trafficTypeOf(signal: AutomationSignal): TrafficType {
  return signal.isAutomated ? 'bot' : 'human'
}

function readShape(): BrowserShape {
  const nav = navigator as Navigator & { pdfViewerEnabled?: boolean }
  return {
    hasChromeObject: typeof (window as unknown as { chrome?: unknown }).chrome !== 'undefined',
    pluginCount: nav.plugins?.length,
    pdfViewerEnabled: typeof nav.pdfViewerEnabled === 'boolean' ? nav.pdfViewerEnabled : undefined,
    languageCount: nav.languages ? nav.languages.length : undefined,
    outerWidth: window.outerWidth,
    outerHeight: window.outerHeight,
    innerWidth: window.innerWidth,
    visible: document.visibilityState === 'visible',
  }
}

let cached: AutomationSignal | undefined

/**
 * Read the signal for the current browser.
 *
 * Memoised: it is called from `before_send`, which runs on every single event,
 * and one page load must carry one answer. Only the window size and visibility
 * can move after the first read, and the zero-size rule needs a visible page,
 * so a page first read while hidden can only read as human, never as a bot.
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
    shape: readShape(),
  })
  return cached
}
