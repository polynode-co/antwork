import type { CaptureResult } from 'posthog-js'

import { redactUrlsDeep } from '@/lib/analytics-url-redaction'
import { detectAutomation, trafficTypeOf } from '@/lib/automation-detection'
import { detectInternalVisitor } from '@/lib/internal-visitor'
import { visitorCountry } from '@/lib/visitor-region'

/**
 * Properties only injected scripts read. Add a name only after confirming it
 * appears nowhere in `src/` or our dependencies; `posthog-before-send.test.ts`
 * checks `src/` for every entry.
 */
export const INJECTED_SCRIPT_PROPERTIES = ['standardSelectors', 'waitForRepaint', 'selectedAddress'] as const

/**
 * One of those names as it appears in an engine's TypeError: Chromium's
 * `(reading 'x')` and WebKit's `(evaluating 'a.b.x')`, including WebKit's
 * assignment form `(evaluating 'a.b.x = undefined')` — which is how Brave's
 * injected wallet script (`window.ethereum.selectedAddress = undefined`)
 * reports itself.
 */
const INJECTED_SCRIPT_PROPERTY = new RegExp(
  `\\((?:reading '|evaluating '(?:[\\w$]+\\.)*)(?:${INJECTED_SCRIPT_PROPERTIES.join('|')})(?: = [^']*)?'\\)`
)

/**
 * Globals only injected scripts reference. Same rule as the property list
 * above: add a name only after confirming it appears nowhere in `src/` or our
 * dependencies, and the same test walks `src/` for every entry.
 */
export const INJECTED_SCRIPT_GLOBALS = ['EmptyRanges'] as const

/**
 * One of those names as an engine's ReferenceError: WebKit's `Can't find
 * variable: X` and Chromium's `X is not defined`.
 */
const INJECTED_SCRIPT_GLOBAL = new RegExp(
  `^(?:Can't find variable: (?:${INJECTED_SCRIPT_GLOBALS.join('|')})$|(?:${INJECTED_SCRIPT_GLOBALS.join('|')}) is not defined$)`
)

/**
 * The `before_send` hook, shared by every `posthog.init` in the app.
 *
 * Two inits exist: the normal one in `posthog-provider.tsx`, and a minimal
 * fallback in `crash-reporting.ts` for `global-error.tsx`, which runs when a
 * root or locale layout throws and the provider never mounts. Both MUST pass
 * this same function.
 *
 * Keeping the hook in one place is the point. When it lived inline in the
 * provider, the crash init had none, so exceptions from the most severe
 * boundary in the app skipped every capture-time filter AND every property
 * stamp: an unactionable `ChunkLoadError` from that path still opened an issue,
 * and a genuine layout crash arrived with no environment and no release to tie
 * it to a commit. A filter added in one init only would have the same blind
 * spot again.
 *
 * `before_send` runs on every event unconditionally, including the ones the SDK
 * sends itself before any effect of ours has fired. That is why the property
 * stamps live here and not in `posthog.register()`, whose super properties are
 * cleared by `posthog.reset()` and never re-applied to an already-loaded SDK —
 * exactly how a super property went missing for whole sessions before.
 */
export function createBeforeSend() {
  return (event: CaptureResult | null): CaptureResult | null => {
    if (event?.event === '$exception') {
      const list = (event.properties?.$exception_list ?? []) as Array<{
        type?: string
        value?: string
        mechanism?: { handled?: boolean }
        stacktrace?: { frames?: Array<{ filename?: string }> }
      }>

      // Drop the browser's opaque cross-origin "Script error." at capture time.
      // When a script from another origin throws without CORS opt-in, the
      // browser hands window.onerror a synthetic error carrying no message,
      // file, line, or stack — so it can never be debugged, yet
      // capture_unhandled_errors files each one as a first-class issue that
      // pollutes the inbox the signal scouts read. Anything reaching here as
      // "Script error." is by definition unactionable.
      //
      // The GSI (Google One Tap) loader is the opposite case: that endpoint
      // answers no CORS header, so crossOrigin was removed on 2026-08-02 and its
      // failures arrive with readable third-party frames rather than an opaque
      // "Script error." The frame-origin filter below drops those instead.
      //
      // Filtered in the SDK, not in a PostHog project filter, on purpose:
      // project-level filters do not apply to raw HogQL.
      const isOpaque = list.some(
        (e) => (e?.value ?? '').trim().replace(/\.$/, '') === 'Script error'
      )
      if (isOpaque) return null

      // Drop the client's own webpack chunk-load failure. A slow network (the
      // "timeout" variant) or a chunk file swapped out by a Cloud Run deploy
      // under a tab that stayed open makes an already-loaded page ask for a
      // chunk it can no longer fetch. The stack is pure framework, a reload
      // recovers the user, and no line of our code can prevent it — yet
      // capture_unhandled_rejections files each one as a first-class issue that
      // the signal scouts read.
      //
      // Match on the type, never the message: the message carries the chunk id,
      // so matching it would put that id into the fingerprint and file a fresh
      // issue per chunk. Same treatment as "Script error." above.
      const isChunkLoad = list.some((e) => e?.type === 'ChunkLoadError')
      if (isChunkLoad) return null

      // Drop the browser's aborted-request rejection. When the user navigates
      // away, the browser cancels the in-flight fetch and rejects with a
      // DOMException reading "AbortError: The user aborted a request."
      // capture_unhandled_rejections files it, but isNetworkFailure in
      // client-failure.ts already classifies AbortError as a product event, not
      // a defect — the request never happened, the event carries no stack, and
      // no line of our code can act on it.
      //
      // Match on the value prefix, not the type: the type is DOMException, so a
      // type match would miss it. The message is constant and carries no id, so
      // the fingerprint stays stable. Same treatment as "Script error." and
      // ChunkLoadError above.
      //
      // The type match catches the other shape: an Error *named* AbortError,
      // whose value is only the message. posthog-js raises one when its own
      // request outlives the SDK deadline ("PostHog request timed out after
      // 3000ms", first seen 2026-10-09 on a tab left open for five hours).
      // Nothing of ours is in that request, and isNetworkFailure treats the
      // name the same way.
      const isAborted = list.some(
        (e) => e?.type === 'AbortError' || (e?.value ?? '').startsWith('AbortError')
      )
      if (isAborted) return null

      // Drop Chromium's ResizeObserver loop warning. "ResizeObserver loop
      // completed with undelivered notifications" (and the older "loop limit
      // exceeded") is reported to window.onerror when an observer's callback
      // resizes what it observes within one frame. Floating popovers do it on
      // open (Radix/floating-ui reposition), so it fires from library code with
      // no stack, breaks nothing, and the spec defines it as a benign
      // notification. First seen 2026-10-12: six from one Chrome user opening
      // Compose's Add media and Schedule popovers.
      //
      // The message is constant, so matching it keeps the fingerprint stable.
      const isResizeObserverLoop = list.some((e) => (e?.value ?? '').startsWith('ResizeObserver loop'))
      if (isResizeObserverLoop) return null

      // Drop Firebase Auth's popup race. When the Google sign-in popup reports
      // back after its operation has already settled (the popup answered twice,
      // or was reopened), the SDK's own `onAuthEvent` asserts "INTERNAL
      // ASSERTION FAILED: Pending promise was never set" as an unhandled
      // rejection. The frames are Firebase's, the sign-in itself completes: on
      // 2026-11-05 the user consented 2s later and signed up. None was followed by a failed
      // sign-in.
      //
      // The exact message only: other INTERNAL ASSERTIONs are real (see
      // `firebase.ts`, "Expected a class definition").
      const isFirebasePopupRace = list.some(
        (e) => (e?.value ?? '').trim() === 'INTERNAL ASSERTION FAILED: Pending promise was never set'
      )
      if (isFirebasePopupRace) return null

      // Drop Firebase Auth's uncaught `auth/network-request-failed`. On mobile
      // browsers and Safari the SDK loads Google's sign-in helper iframe as soon
      // as auth starts, on every page, and when the iframe does not answer its
      // ping in time it rejects a promise inside gapi that nobody awaits
      // (`platform_browser/iframe/iframe.ts`). Firebase already ignores the
      // failure itself ("don't halt auth loading") and retries on the next
      // sign-in. Seen from one iOS Chrome visitor on the landing page.
      //
      // Uncaught only: a caught one goes through `classifyAuthFailure` or
      // `classifyClientFailure`, which count it as a network failure without
      // filing anyway. The message is constant, so the match keeps no id.
      const isFirebaseNetworkRejection = list.some(
        (e) =>
          e?.type === 'FirebaseError' &&
          e?.mechanism?.handled !== true &&
          (e?.value ?? '').trim() === 'Firebase: Error (auth/network-request-failed).'
      )
      if (isFirebaseNetworkRejection) return null

      // Drop Firebase Auth's storage poll on a page WebKit took localStorage
      // away from. On mobile browsers `browserLocalPersistence` polls
      // localStorage every second (`persistence/local_storage.ts`), and WebKit
      // answers `window.localStorage` with null once `window.close()` has been
      // called, even when iOS Safari keeps the tab open. Each tick then throws
      // "null is not an object (evaluating 'this.storage.getItem')" from
      // Firebase's `setInterval`. The one page that calls `window.close()`,
      // the consent page's Not now, swaps itself for a reload card when that
      // happens (`localStorageLost`), so nothing is left for us to change.
      // Seen as a burst from one iPhone (#3625).
      //
      // WebKit's exact text only, and uncaught only: `this.storage` appears
      // nowhere in `src/`, and a caught one is something our code reported.
      const isFirebaseStoragePoll = list.some(
        (e) =>
          e?.type === 'TypeError' &&
          e?.mechanism?.handled !== true &&
          (e?.value ?? '').trim() === "null is not an object (evaluating 'this.storage.getItem')"
      )
      if (isFirebaseStoragePoll) return null

      // Drop the injected browser-extension rejection. A content script the
      // visitor's extension injects rejects a promise with a plain object, so
      // posthog-js wraps it as a non-Error rejection reading "Object Not Found
      // Matching Id:N, MethodName:update, ParamCount:4". The signature appears
      // nowhere in our code — no line of ours can act on it — yet
      // capture_unhandled_rejections files each one as a first-class issue that
      // the signal scouts read.
      //
      // Match on the constant substring, never the trailing `Id:N` counter: the
      // counter changes per occurrence, so matching it would put it into the
      // fingerprint and file a fresh issue per id. Same treatment as "Script
      // error.", ChunkLoadError, and AbortError above.
      const isExtensionNoise = list.some((e) =>
        (e?.value ?? '').includes('Object Not Found Matching Id')
      )
      if (isExtensionNoise) return null

      // Drop the frameless DOM-mutation NotFoundError. A browser translation
      // feature, a password manager, or any extension that rewrites the page
      // moves a node React is still tracking, and React's next commit calls
      // `insertBefore` or `removeChild` against a parent that no longer owns
      // it. The browser throws a DOMException, `capture_unhandled_errors`
      // files it, and no line of our code can act on it — the mutation came
      // from outside the bundle.
      //
      // Gated on having NO frames at all, which is what makes this safe to
      // drop rather than a blanket ban on the message. A genuine reconciliation
      // bug in our own tree arrives with `react-dom` frames and our chunk in
      // the stack, and still files. None of these events ever carried a single frame.
      //
      // Match on the DOMException name, never the rest of the message: WebKit
      // says "The object can not be found here" where Chromium names the failed
      // method, so matching the full text would file a fresh issue per engine.
      // Same treatment as the four classes above.
      const isFramelessDomNotFound = list.some(
        (e) =>
          e?.type === 'DOMException' &&
          (e?.value ?? '').startsWith('NotFoundError') &&
          (e?.stacktrace?.frames?.length ?? 0) === 0
      )
      if (isFramelessDomNotFound) return null

      // Drop IndexedDB's "Database deleted by request of the user". The
      // visitor cleared site data while a tab was open, and the browser
      // rejects the open IndexedDB handle (Firebase Auth's persistence) with
      // a frameless DOMException UnknownError. Nothing of ours is in it, and
      // Firebase falls back to memory persistence. prd 2026-11-09, one event
      // on /oauth/consent.
      //
      // Frameless only, like the NotFoundError above.
      const isIndexedDbDeleted = list.some(
        (e) =>
          e?.type === 'DOMException' &&
          (e?.value ?? '').includes('Database deleted by request of the user') &&
          (e?.stacktrace?.frames?.length ?? 0) === 0
      )
      if (isIndexedDbDeleted) return null

      // Drop the frameless network-failure rejection. A fetch whose promise
      // nobody awaited fails because the connection dropped or the laptop
      // slept with the tab open, and the engine rejects with a bare TypeError:
      // "Failed to fetch" (Chromium), "NetworkError when attempting to fetch
      // resource." (Firefox), "Load failed" (WebKit). With no frames there is
      // no line of ours to point at, and isNetworkFailure already treats the
      // same error as a product event wherever we do catch it. Seen in prd (2026-10-09), frameless.
      //
      // Gated on zero frames like the NotFoundError above: one that carries
      // our chunk in the stack is an uncaught fetch in our code and must file.
      const isFramelessNetworkFailure = list.some(
        (e) =>
          e?.type === 'TypeError' &&
          /^(Failed to fetch|NetworkError when attempting to fetch resource|Load failed)/.test(e?.value ?? '') &&
          (e?.stacktrace?.frames?.length ?? 0) === 0
      )
      if (isFramelessNetworkFailure) return null

      // Drop the unhandled throw whose entire stack lives inside Google's One
      // Tap script. `google-one-tap.tsx` loads
      // https://accounts.google.com/gsi/client on every public page, and that
      // endpoint answers no CORS header — so crossOrigin cannot de-anonymise it
      // (see the "Script error." note above) and a throw inside it arrives with
      // readable third-party frames instead. No line of our code sits in that
      // stack, so nothing here is actionable, yet capture_unhandled_errors files
      // each one as a first-class issue that the signal scouts read.
      //
      // Match on the frame origin, never the message or the line number: the
      // minified symbol and the line both shift with each Google release of the
      // script, so matching either would put a per-release value into the
      // fingerprint and file a fresh issue every release. The script URL is
      // stable. Same treatment as the four classes above.
      const frames = list.flatMap((e) => e?.stacktrace?.frames ?? [])
      const isGoogleIdentityScript =
        frames.length > 0 &&
        frames.every((f) =>
          (f?.filename ?? '').startsWith('https://accounts.google.com/gsi/client')
        )
      if (isGoogleIdentityScript) return null

      // Drop the uncaught TypeError thrown by a script the browser or an
      // extension injected into the page. Each name in
      // INJECTED_SCRIPT_PROPERTY is a property some injected script reads off
      // an object it expected to exist, and appears nowhere in our source or
      // our dependencies: `standardSelectors` is Brave iOS's cosmetic-filter
      // script (7 events, one visitor, 22 seconds, its only frame on the page
      // URL itself with no chunk), `selectedAddress` is Brave's injected
      // wallet assigning `window.ethereum.selectedAddress` before the provider
      // exists (4 events from one new user's first two pages on 2026-10-06,
      // its frame `global code` at line 1 of the page URL), and
      // `waitForRepaint` arrived with a single
      // frame that had no source URL or chunk id at all, which is what code
      // evaluated by an extension looks like. No line of ours can act on
      // either, yet capture_unhandled_errors filed each as an issue.
      //
      // Three gates keep it from hiding a bug of ours. The name list is
      // explicit, never a pattern over "Cannot read properties of undefined".
      // The error must be uncaught, because a handled one is something our own
      // catch decided to report. And no frame may come from our bundle
      // (`/_next/`), so if one of these names ever turns up in our code, its
      // throws still file. Same treatment as the classes above.
      const isInjectedScriptTypeError = list.some(
        (e) =>
          e?.type === 'TypeError' &&
          e?.mechanism?.handled !== true &&
          INJECTED_SCRIPT_PROPERTY.test(e?.value ?? '') &&
          !(e?.stacktrace?.frames ?? []).some((f) => (f?.filename ?? '').includes('/_next/'))
      )
      if (isInjectedScriptTypeError) return null

      // Drop the uncaught ReferenceError for a global that only an injected
      // script uses. `EmptyRanges` arrived five times in the same millisecond
      // from one iOS Safari 26.6 visitor on /workspace/new (2026-10-09), with
      // no frames at all, and the name is in neither our source nor
      // node_modules. Same three gates as the TypeError above: an explicit
      // name list, uncaught only, and no frame from our bundle.
      const isInjectedScriptReferenceError = list.some(
        (e) =>
          e?.type === 'ReferenceError' &&
          e?.mechanism?.handled !== true &&
          INJECTED_SCRIPT_GLOBAL.test(e?.value ?? '') &&
          !(e?.stacktrace?.frames ?? []).some((f) => (f?.filename ?? '').includes('/_next/'))
      )
      if (isInjectedScriptReferenceError) return null

      // Drop the uncaught throw from a script Chrome for iOS injects itself.
      // Chrome on iOS runs on WebKit and adds its own minified user scripts to
      // every page (autofill, passwords, translate), and WebKit reports their
      // frames under the page URL. Their throws arrive as a bare `Error`
      // whose message is a minified symbol: `Na` on /connect/tiktok (Chrome
      // iOS 157, 2026-11-21, #3358) and `La` on a workspace page (Chrome iOS
      // 154, 2026-10-14), both at column 338. The `Na` frames sit on lines
      // 202, 203 and 520 of /connect/tiktok, whose HTML is 24 lines long, so
      // nothing we serve runs there.
      //
      // Four gates keep a bug of ours visible: Chrome iOS only, uncaught only,
      // a message of one to three identifier characters (no message our code
      // writes), and at least one frame with every frame on a document rather
      // than a script: no `/_next/` chunk and no `.js` file.
      const isChromeIosInjectedScript =
        event.properties?.$browser === 'Chrome iOS' &&
        list.some(
          (e) =>
            e?.type === 'Error' &&
            e?.mechanism?.handled !== true &&
            /^[A-Za-z_$]{1,3}$/.test(e?.value ?? '') &&
            (e?.stacktrace?.frames?.length ?? 0) > 0 &&
            (e?.stacktrace?.frames ?? []).every((f) => {
              const file = (f?.filename ?? '').split(/[?#]/)[0]
              return file !== '' && !file.includes('/_next/') && !file.endsWith('.js')
            })
        )
      if (isChromeIosInjectedScript) return null

      // Drop the uncaught throw from a Safari extension. Safari hides the URL
      // of every script an extension injects behind `webkit-masked-url://`, so
      // a throw that lives entirely in one arrives with only those frames (and
      // the engine's own `[native code]` ones between them). "Message did
      // timeout" from `_removeTimedOutMessages` came that way twice from one
      // Safari 26.6 visitor on /automate/grok-bot (2026-11-26, #3426): an
      // extension's message bridge timing out, with no line of ours anywhere.
      //
      // Uncaught only, and every frame must be masked or native with at least
      // one masked: a single frame from our bundle or a page URL means the
      // stack passed through code we serve, and it still files.
      const isSafariExtensionScript = list.some((e) => {
        const stack = e?.stacktrace?.frames ?? []
        return (
          e?.mechanism?.handled !== true &&
          stack.some((f) => (f?.filename ?? '').startsWith('webkit-masked-url://')) &&
          stack.every((f) => {
            const file = f?.filename ?? ''
            return file.startsWith('webkit-masked-url://') || file === '[native code]'
          })
        )
      })
      if (isSafariExtensionScript) return null
    }

    // Tag automated traffic, do NOT drop it. See automation-detection.ts for
    // why, and for what this replaces.
    //
    // Both properties are stamped on every event, never just on bots. If only
    // bots carried them, a null would mean "human OR captured before this
    // shipped", and this project has already been burned twice by a filter
    // whose rollout boundary was invisible in the data. It also puts both into
    // the project taxonomy on day one — `$virt_is_bot` is absent from it, and
    // every query against that property warns as a result.
    if (event) {
      const automation = detectAutomation()
      event.properties = {
        ...event.properties,
        is_automated: automation.isAutomated,
        automation_reason: automation.reason,
        // The same answer as `is_automated`, named for the project's
        // "Filter test accounts" rule (`traffic_type is not bot`, beside
        // PostHog's `$virt_is_bot`). Stamped here rather than through
        // `posthog.register()` for the reason in this function's doc comment:
        // a `reset()` clears super properties, this hook runs on every event.
        traffic_type: trafficTypeOf(automation),
        // Our own traffic while signed out. The identify-time opt-out in
        // `analytics.ts` covers the signed-in half by dropping those events
        // outright — which means this hook never runs for them — so this tag
        // is exactly the logged-out window that nothing covered before.
        //
        // Stamped on EVERY event, true or false, never only when true, for the
        // same reason `is_automated` is: a null would mean "external OR
        // captured before this shipped", and a filter whose rollout boundary is
        // invisible in the data has already burned this project twice.
        //
        // Same property name the server writes, on purpose — see the note in
        // `internal-visitor.ts` about the `human_events` column reading it
        // directly. Stamped in every environment, matching `server-analytics.ts`;
        // it is the DEV PROJECT'S test-account FILTER that must never use it,
        // not the property itself, because dev is where instrumentation gets
        // proven and the founder is its only user.
        is_internal: detectInternalVisitor(),
        // The deploy this came from. Browser events carried no release until
        // this was stamped: the source-map upload stamps a `releaseVersion` on
        // the SYMBOL SET, which makes frames de-minify, but never touches the
        // event, so an issue could not be tied to the commit that introduced it.
        //
        // No `app_env` (dropped 2026-10-17): dev and prd are separate PostHog
        // projects, so it read `prd` on every prd event. No `channel` either:
        // PostHog's session-level `$channel_type` is populated and was the
        // better grouping; ours, stamped per event, read `internal` on every
        // in-site navigation.
        $release: process.env.NEXT_PUBLIC_COMMIT_SHA,
        // The visitor's country from the load balancer (visitor-region.ts),
        // cookie or not: PostHog drops the IP of cookieless events before its
        // GeoIP, so this is the only location an EU visitor who hasn't accepted
        // has. A country, read on our side, stored nowhere.
        ...(visitorCountry() ? { country: visitorCountry() } : {}),
        // A bot gets events, never a person record.
        //
        // `person_profiles: 'always'` in the provider exists so PostHog stamps
        // `$initial_referring_domain` / `$initial_utm_*` on the anonymous person
        // and carries them onto the identified one at signup — acquisition
        // attribution that `identified_only` could never produce, because a
        // visitor who never signs up has no person to stamp. Left alone, that
        // flag also mints a person for every crawler, which is exactly the
        // count inflation (crawler pageviews reading as "users") that made
        // someone set `identified_only` in the first place.
        //
        // Suppressing the profile per event fixes the inflation without
        // reintroducing a drop: the event still arrives, still carries
        // `is_automated`, and still appears in the `human_events` view, so the
        // Saturday Lighthouse analysis and every bot query keep working. Only
        // the person record is withheld. Tagged, never dropped — same contract
        // as above.
        //
        // Written ONLY for bots, never `true` for humans. This hook is shared
        // with the crash init in `crash-reporting.ts`, which is deliberately
        // still `identified_only`; forcing `true` here would override that and
        // mint a person for every anonymous crash. Withholding the property
        // lets each init's own `person_profiles` setting decide.
        ...(automation.isAutomated ? { $process_person_profile: false } : {}),
      }
      // The person keeps the first answer, for filtering people rather than
      // events. A bot has no person (above), so in practice this reads `human`
      // on every person minted from here on; a person who later trips a rule
      // keeps `human` here and `bot` on those events.
      event.$set_once = { ...event.$set_once, traffic_type_first: trafficTypeOf(automation) }

      // No credential or id reaches analytics in a URL (#3333): connect links
      // carry `mcpToken`, `userId` and `workspaceId` in the query string, and
      // the SDK copies the page URL into `$current_url`, `$referrer`, web
      // vitals and the person's `$initial_current_url` (`$set_once`).
      event.properties = redactUrlsDeep(event.properties)
      if (event.$set) event.$set = redactUrlsDeep(event.$set)
      if (event.$set_once) event.$set_once = redactUrlsDeep(event.$set_once)
    }
    return event
  }
}
