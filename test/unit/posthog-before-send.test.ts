import fs from 'fs'
import path from 'path'

import type { CaptureResult } from 'posthog-js'

import { createBeforeSend, INJECTED_SCRIPT_GLOBALS, INJECTED_SCRIPT_PROPERTIES } from '@/lib/posthog-before-send'
import { detectAutomation } from '@/lib/automation-detection'
import { detectInternalVisitor } from '@/lib/internal-visitor'

// Mocked so the bot branch is reachable. The real `detectAutomation` reads
// `navigator`, and these tests run under `jest-environment-node`, where it
// short-circuits to "human" — so without this the automated path could never
// be exercised at all.
jest.mock('@/lib/automation-detection', () => ({
  ...jest.requireActual('@/lib/automation-detection'),
  detectAutomation: jest.fn(() => ({ isAutomated: false, reason: null })),
}))

// Mocked for the same reason: the real `detectInternalVisitor` reads `window`,
// which `jest-environment-node` does not have, so it would short-circuit to
// false and the internal branch could never be exercised.
jest.mock('@/lib/internal-visitor', () => ({
  detectInternalVisitor: jest.fn(() => false),
}))

const mockDetect = detectAutomation as jest.MockedFunction<typeof detectAutomation>
const mockInternal = detectInternalVisitor as jest.MockedFunction<typeof detectInternalVisitor>

/**
 * Guards the shared `before_send`.
 *
 * The hook filters unactionable exceptions and stamps `app_env`, `$release`,
 * and the automation tag on every event. It is passed to two `posthog.init`
 * calls — the normal provider and the `global-error.tsx` crash path. A
 * ChunkLoadError once skipped the crash init and opened a fresh issue four days
 * after the filter shipped, because the filter lived in only one init. These
 * tests hold the filter and the stamps in the one place both inits now use.
 */
const exception = (
  list: Array<{
    type?: string
    value?: string
    mechanism?: { handled?: boolean }
    stacktrace?: { frames?: Array<{ filename?: string }> }
  }>
): CaptureResult =>
  ({
    event: '$exception',
    properties: { $exception_list: list },
  }) as unknown as CaptureResult

const GSI = 'https://accounts.google.com/gsi/client'

describe('createBeforeSend', () => {
  const beforeSend = createBeforeSend()

  it('drops the client ChunkLoadError by type', () => {
    expect(beforeSend(exception([{ type: 'ChunkLoadError' }]))).toBeNull()
  })

  it('drops the opaque cross-origin "Script error."', () => {
    expect(beforeSend(exception([{ value: 'Script error.' }]))).toBeNull()
  })

  it('drops the aborted-request rejection by value prefix', () => {
    const value = 'AbortError: The user aborted a request.'
    expect(beforeSend(exception([{ type: 'DOMException', value }]))).toBeNull()
  })

  it("drops the SDK's own request timeout, an Error named AbortError", () => {
    const value = 'PostHog request timed out after 3000ms'
    expect(beforeSend(exception([{ type: 'AbortError', value }]))).toBeNull()
  })

  it.each([
    'ResizeObserver loop completed with undelivered notifications.',
    'ResizeObserver loop limit exceeded',
  ])('drops the benign ResizeObserver warning: %s', (value) => {
    expect(beforeSend(exception([{ type: 'Error', value }]))).toBeNull()
  })

  it('keeps a real error that merely mentions ResizeObserver', () => {
    const value = "TypeError: Cannot read properties of null (reading 'observe') in ResizeObserver setup"
    expect(beforeSend(exception([{ type: 'TypeError', value }]))).not.toBeNull()
  })

  it("drops Firebase Auth's popup race assertion", () => {
    const value = 'INTERNAL ASSERTION FAILED: Pending promise was never set'
    expect(beforeSend(exception([{ type: 'Error', value }]))).toBeNull()
  })

  it("drops Firebase Auth's uncaught network-request-failed, keeps a caught one", () => {
    const value = 'Firebase: Error (auth/network-request-failed).'
    expect(beforeSend(exception([{ type: 'FirebaseError', value, mechanism: { handled: false } }]))).toBeNull()
    expect(beforeSend(exception([{ type: 'FirebaseError', value, mechanism: { handled: true } }]))).not.toBeNull()
    expect(
      beforeSend(
        exception([{ type: 'FirebaseError', value: 'Firebase: Error (auth/internal-error).', mechanism: { handled: false } }])
      )
    ).not.toBeNull()
  })

  it("drops Firebase Auth's storage poll on a page WebKit took localStorage from, keeps a caught one", () => {
    const value = "null is not an object (evaluating 'this.storage.getItem')"
    expect(beforeSend(exception([{ type: 'TypeError', value, mechanism: { handled: false } }]))).toBeNull()
    expect(beforeSend(exception([{ type: 'TypeError', value, mechanism: { handled: true } }]))).not.toBeNull()
    expect(
      beforeSend(exception([{ type: 'TypeError', value: "null is not an object (evaluating 'this.cache.getItem')" }]))
    ).not.toBeNull()
  })

  it('keeps any other Firebase internal assertion', () => {
    const value = 'INTERNAL ASSERTION FAILED: Expected a class definition'
    expect(beforeSend(exception([{ type: 'Error', value }]))).not.toBeNull()
  })

  it('drops the injected browser-extension rejection by value substring', () => {
    const value =
      'Non-Error promise rejection captured with value: Object Not Found Matching Id:10, MethodName:update, ParamCount:4'
    expect(beforeSend(exception([{ value }]))).toBeNull()
  })

  it('drops the extension rejection regardless of the trailing Id counter', () => {
    const value =
      'Non-Error promise rejection captured with value: Object Not Found Matching Id:42, MethodName:update, ParamCount:4'
    expect(beforeSend(exception([{ value }]))).toBeNull()
  })

  it('drops the throw whose whole stack lives inside Google One Tap', () => {
    // Every frame is the GSI script; no line of ours can act on it.
    expect(
      beforeSend(
        exception([
          {
            type: 'Error',
            value: 'pa',
            stacktrace: { frames: [{ filename: GSI }, { filename: GSI }] },
          },
        ])
      )
    ).toBeNull()
  })

  it('drops it regardless of the per-release line number in the message', () => {
    // The message and line shift per Google release (the two prd events already
    // differ by line); the frame origin is what stays stable.
    const send = (value: string) =>
      beforeSend(
        exception([{ type: 'Error', value, stacktrace: { frames: [{ filename: GSI }] } }])
      )
    expect(send('pa')).toBeNull()
    expect(send('qb')).toBeNull()
  })

  it('keeps a throw that only passes through Google One Tap', () => {
    // One frame of ours in the stack means the fix could be ours — keep it.
    const result = beforeSend(
      exception([
        {
          type: 'TypeError',
          value: 'x is undefined',
          stacktrace: {
            frames: [{ filename: GSI }, { filename: 'https://antwork.io/_next/static/chunk.js' }],
          },
        },
      ])
    )
    expect(result).not.toBeNull()
  })

  it('drops the frameless DOM-mutation NotFoundError', () => {
    // An extension moved a node React was tracking, so React's next commit hit
    // a parent that no longer owned it. Nothing in our bundle can act on it.
    expect(
      beforeSend(
        exception([
          {
            type: 'DOMException',
            value:
              "NotFoundError: Failed to execute 'insertBefore' on 'Node': The node before which the new node is to be inserted is not a child of this node.",
          },
        ])
      )
    ).toBeNull()
  })

  it('drops it on the WebKit wording too', () => {
    // Chromium names the failed method, WebKit says only "The object can not be
    // found here" — matching the whole message would file one issue per engine.
    expect(
      beforeSend(
        exception([
          { type: 'DOMException', value: 'NotFoundError: The object can not be found here.' },
        ])
      )
    ).toBeNull()
  })

  it.each(['Failed to fetch', 'NetworkError when attempting to fetch resource.', 'Load failed'])(
    'drops the frameless network-failure TypeError (%s)',
    (value) => {
      expect(beforeSend(exception([{ type: 'TypeError', value }]))).toBeNull()
    }
  )

  it('keeps a network-failure TypeError that carries our frames', () => {
    const result = beforeSend(
      exception([
        {
          type: 'TypeError',
          value: 'Failed to fetch',
          stacktrace: { frames: [{ filename: 'https://antwork.io/_next/static/chunk.js' }] },
        },
      ])
    )
    expect(result).not.toBeNull()
  })

  it('keeps a NotFoundError that carries frames', () => {
    // The zero-frame gate is the whole safety margin: a real reconciliation bug
    // in our own tree arrives with react-dom and our chunk in the stack, and
    // must still file. This class never has a frame.
    const result = beforeSend(
      exception([
        {
          type: 'DOMException',
          value: "NotFoundError: Failed to execute 'removeChild' on 'Node'.",
          stacktrace: {
            frames: [{ filename: 'https://antwork.io/_next/static/chunk.js' }],
          },
        },
      ])
    )
    expect(result).not.toBeNull()
  })

  it('keeps a frameless DOMException that is not a NotFoundError', () => {
    const result = beforeSend(
      exception([{ type: 'DOMException', value: 'QuotaExceededError: storage is full' }])
    )
    expect(result).not.toBeNull()
  })

  it("drops IndexedDB's frameless 'Database deleted by request of the user'", () => {
    expect(
      beforeSend(
        exception([{ type: 'DOMException', value: 'UnknownError: Database deleted by request of the user' }])
      )
    ).toBeNull()
  })

  it("keeps a 'Database deleted' DOMException that carries frames", () => {
    const result = beforeSend(
      exception([
        {
          type: 'DOMException',
          value: 'UnknownError: Database deleted by request of the user',
          stacktrace: { frames: [{ filename: 'https://antwork.io/_next/static/chunk.js' }] },
        },
      ])
    )
    expect(result).not.toBeNull()
  })

  it("drops Brave iOS's injected cosmetic-filter TypeError (WebKit wording)", () => {
    // The prd event: its only frame is the page URL itself, no chunk.
    expect(
      beforeSend(
        exception([
          {
            type: 'TypeError',
            value: "undefined is not an object (evaluating 'n.standardSelectors')",
            mechanism: { handled: false },
            stacktrace: { frames: [{ filename: 'https://antwork.io/' }] },
          },
        ])
      )
    ).toBeNull()
  })

  it("drops Brave's injected wallet assignment (WebKit assignment wording)", () => {
    // The prd event: `global code` at line 1 of the page URL, uncaught.
    expect(
      beforeSend(
        exception([
          {
            type: 'TypeError',
            value: "undefined is not an object (evaluating 'window.ethereum.selectedAddress = undefined')",
            mechanism: { handled: false },
            stacktrace: { frames: [{ filename: 'https://antwork.io/home' }] },
          },
        ])
      )
    ).toBeNull()
  })

  it('drops the frameless-source injected TypeError (Chromium wording)', () => {
    expect(
      beforeSend(
        exception([
          {
            type: 'TypeError',
            value: "Cannot read properties of undefined (reading 'waitForRepaint')",
            mechanism: { handled: false },
            stacktrace: { frames: [{}] },
          },
        ])
      )
    ).toBeNull()
  })

  it('keeps an injected-name TypeError that has a frame in our bundle', () => {
    // If one of these names ever reaches our code, its throws must still file.
    const result = beforeSend(
      exception([
        {
          type: 'TypeError',
          value: "Cannot read properties of undefined (reading 'waitForRepaint')",
          mechanism: { handled: false },
          stacktrace: {
            frames: [{ filename: 'https://antwork.io/_next/static/chunks/abc.js' }],
          },
        },
      ])
    )
    expect(result).not.toBeNull()
  })

  it('keeps an injected-name TypeError that our own catch reported', () => {
    const result = beforeSend(
      exception([
        {
          type: 'TypeError',
          value: "undefined is not an object (evaluating 'n.standardSelectors')",
          mechanism: { handled: true },
        },
      ])
    )
    expect(result).not.toBeNull()
  })

  it('keeps an ordinary undefined read that names any other property', () => {
    const result = beforeSend(
      exception([
        {
          type: 'TypeError',
          value: "Cannot read properties of undefined (reading 'selectors')",
          mechanism: { handled: false },
          stacktrace: { frames: [{}] },
        },
      ])
    )
    expect(result).not.toBeNull()
  })

  it('drops the frameless injected ReferenceError (WebKit wording)', () => {
    const result = beforeSend(
      exception([
        {
          type: 'ReferenceError',
          value: "Can't find variable: EmptyRanges",
          mechanism: { handled: false },
          stacktrace: { frames: [] },
        },
      ])
    )
    expect(result).toBeNull()
  })

  it('drops it on the Chromium wording too', () => {
    const result = beforeSend(
      exception([
        { type: 'ReferenceError', value: 'EmptyRanges is not defined', mechanism: { handled: false } },
      ])
    )
    expect(result).toBeNull()
  })

  it('keeps an injected-global ReferenceError that has a frame in our bundle', () => {
    const result = beforeSend(
      exception([
        {
          type: 'ReferenceError',
          value: "Can't find variable: EmptyRanges",
          mechanism: { handled: false },
          stacktrace: { frames: [{ filename: 'https://antwork.io/_next/static/chunks/app.js' }] },
        },
      ])
    )
    expect(result).not.toBeNull()
  })

  it('keeps a ReferenceError for any other global', () => {
    const result = beforeSend(
      exception([
        { type: 'ReferenceError', value: "Can't find variable: EmptyRangesX", mechanism: { handled: false } },
      ])
    )
    expect(result).not.toBeNull()
  })

  describe("Chrome for iOS's own injected scripts", () => {
    // The prd event (#3358): an uncaught `Error: Na`, every frame on the page
    // document, lines that do not exist in the HTML we serve.
    const chromeIos = (
      entry: Parameters<typeof exception>[0][number],
      browser = 'Chrome iOS'
    ): CaptureResult => {
      const event = exception([entry])
      event.properties = { ...event.properties, $browser: browser }
      return event
    }
    const pageFrames = {
      frames: [
        { filename: 'https://antwork.io/connect/tiktok' },
        { filename: 'https://antwork.io/connect/tiktok' },
        { filename: 'https://antwork.io/connect/tiktok' },
      ],
    }

    it('drops the bare minified-symbol Error framed on the page document', () => {
      expect(
        beforeSend(chromeIos({ type: 'Error', value: 'Na', mechanism: { handled: false }, stacktrace: pageFrames }))
      ).toBeNull()
    })

    it('keeps the same throw on any other browser', () => {
      expect(
        beforeSend(
          chromeIos({ type: 'Error', value: 'Na', mechanism: { handled: false }, stacktrace: pageFrames }, 'Mobile Safari')
        )
      ).not.toBeNull()
    })

    it('keeps it when a frame is in our bundle', () => {
      const stacktrace = {
        frames: [...pageFrames.frames, { filename: 'https://antwork.io/_next/static/chunks/app.js' }],
      }
      expect(
        beforeSend(chromeIos({ type: 'Error', value: 'Na', mechanism: { handled: false }, stacktrace }))
      ).not.toBeNull()
    })

    it('keeps it when it has no frames', () => {
      expect(
        beforeSend(
          chromeIos({ type: 'Error', value: 'Na', mechanism: { handled: false }, stacktrace: { frames: [] } })
        )
      ).not.toBeNull()
    })

    it('keeps one our own catch reported', () => {
      expect(
        beforeSend(chromeIos({ type: 'Error', value: 'Na', mechanism: { handled: true }, stacktrace: pageFrames }))
      ).not.toBeNull()
    })

    it('keeps a real message', () => {
      expect(
        beforeSend(
          chromeIos({ type: 'Error', value: 'Not found', mechanism: { handled: false }, stacktrace: pageFrames })
        )
      ).not.toBeNull()
    })
  })

  describe('a Safari extension script (#3426)', () => {
    // The prd event: "Message did timeout" from `_removeTimedOutMessages`.
    const MASKED = 'webkit-masked-url://hidden/'
    const masked = {
      frames: [{ filename: MASKED }, { filename: MASKED }, { filename: '[native code]' }, { filename: MASKED }],
    }
    const timeout = (stacktrace: { frames: Array<{ filename?: string }> }, handled = false) =>
      exception([{ type: 'Error', value: 'Message did timeout', mechanism: { handled }, stacktrace }])

    it('drops an uncaught throw whose frames are all masked or native', () => {
      expect(beforeSend(timeout(masked))).toBeNull()
    })

    it('keeps it when a frame is in our bundle or on a page we serve', () => {
      for (const filename of ['https://antwork.io/_next/static/chunks/app.js', 'https://antwork.io/automate/grok-bot']) {
        expect(beforeSend(timeout({ frames: [...masked.frames, { filename }] }))).not.toBeNull()
      }
    })

    it('keeps native-only and frameless throws, and one our own catch reported', () => {
      expect(beforeSend(timeout({ frames: [{ filename: '[native code]' }] }))).not.toBeNull()
      expect(beforeSend(timeout({ frames: [] }))).not.toBeNull()
      expect(beforeSend(timeout(masked, true))).not.toBeNull()
    })
  })

  it('lists only names that appear nowhere else in src/', () => {
    // The whole justification for dropping these is that no code of ours reads
    // them. Walk src/ so adding one we do use fails here, not silently in prd.
    const root = path.join(__dirname, '../../src')
    const self = path.join(root, 'lib/posthog-before-send.ts')
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
        const p = path.join(dir, d.name)
        return d.isDirectory() ? walk(p) : /\.(tsx?|jsx?|mjs)$/.test(d.name) ? [p] : []
      })
    const offenders = walk(root).filter(
      (file) =>
        file !== self &&
        [...INJECTED_SCRIPT_PROPERTIES, ...INJECTED_SCRIPT_GLOBALS].some((name) =>
          fs.readFileSync(file, 'utf8').includes(name)
        )
    )
    expect(offenders).toEqual([])
  })

  it('keeps a real exception and stamps release and automation', () => {
    process.env.NEXT_PUBLIC_COMMIT_SHA = 'abc123'
    const result = beforeSend(exception([{ type: 'TypeError', value: 'x is undefined' }]))
    expect(result).not.toBeNull()
    expect(result?.properties).toMatchObject({
      $release: 'abc123',
      is_automated: false,
      automation_reason: null,
    })
  })

  it('stamps non-exception events too, without app_env or channel', () => {
    process.env.NEXT_PUBLIC_COMMIT_SHA = 'abc123'
    const pageview = { event: '$pageview', properties: {} } as unknown as CaptureResult
    const props = beforeSend(pageview)?.properties
    expect(props).toMatchObject({ $release: 'abc123', is_automated: false })
    expect(props).not.toHaveProperty('app_env')
    expect(props).not.toHaveProperty('channel')
  })
})

/**
 * The signed-out internal tag.
 *
 * The identify-time `opt_out_capturing()` in `analytics.ts` drops signed-in
 * internal events outright, so this hook never runs for them — which makes this
 * stamp exactly the logged-out window that nothing covered before: without it,
 * only identified internal events were marked, and anonymous ones sat with the
 * real people.
 */
describe('createBeforeSend and the internal-visitor tag', () => {
  const beforeSend = createBeforeSend()
  const pageview = () => ({ event: '$pageview', properties: {} }) as unknown as CaptureResult

  afterEach(() => {
    mockInternal.mockReturnValue(false)
  })

  it('stamps is_internal on every event, not only when true', () => {
    // A null would mean "external OR captured before this shipped". This
    // project has twice been burned by a filter whose rollout boundary was
    // invisible in the data, which is why `is_automated` is stamped both ways.
    expect(beforeSend(pageview())?.properties).toMatchObject({ is_internal: false })
  })

  it('tags our own signed-out traffic', () => {
    mockInternal.mockReturnValue(true)
    expect(beforeSend(pageview())?.properties).toMatchObject({ is_internal: true })
  })

  it('tags rather than drops, so the traffic stays queryable', () => {
    // Dropping would make the pollution vanish AND make "how much of that was
    // me" permanently unanswerable — the trap the identify-time opt-out fell
    // into. The `human_events` view reads this column off the property.
    mockInternal.mockReturnValue(true)
    expect(beforeSend(pageview())).not.toBeNull()
  })

  it('stamps it on exceptions too', () => {
    mockInternal.mockReturnValue(true)
    const result = beforeSend(exception([{ type: 'TypeError', value: 'x is undefined' }]))
    expect(result?.properties).toMatchObject({ is_internal: true })
  })
})

/**
 * The person-profile half of the automation tag.
 *
 * `person_profiles: 'always'` in the provider is what finally gives PostHog an
 * anonymous person to stamp `$initial_referring_domain` on, which is the whole
 * point of switching it. It also mints a person for every crawler unless
 * something stops it — the count inflation that made someone pick
 * `identified_only` in the first place. These tests hold the thing that stops it.
 */
describe('createBeforeSend and person profiles', () => {
  const beforeSend = createBeforeSend()
  const pageview = () => ({ event: '$pageview', properties: {} }) as unknown as CaptureResult

  afterEach(() => {
    mockDetect.mockReturnValue({ isAutomated: false, reason: null })
  })

  it('withholds the person profile from automated traffic', () => {
    mockDetect.mockReturnValue({ isAutomated: true, reason: 'user_agent' })
    expect(beforeSend(pageview())?.properties).toMatchObject({
      is_automated: true,
      $process_person_profile: false,
    })
  })

  it('still captures the automated event rather than dropping it', () => {
    // Tagged, never dropped. A drop is what made prd unverifiable twice before,
    // and it would take the event out of the `human_events` view that the
    // Saturday Lighthouse analysis reads.
    mockDetect.mockReturnValue({ isAutomated: true, reason: 'user_agent' })
    expect(beforeSend(pageview())).not.toBeNull()
  })

  it('stamps traffic_type on every event, bot or human, and sets the first one on the person', () => {
    // Read by the project's "Filter test accounts" rule (`traffic_type is not
    // bot`). Stamped both ways for the same reason `is_automated` is.
    const human = beforeSend(pageview())
    expect(human?.properties).toMatchObject({ traffic_type: 'human' })
    expect(human?.$set_once).toMatchObject({ traffic_type_first: 'human' })

    mockDetect.mockReturnValue({ isAutomated: true, reason: 'shape:no-window-chrome' })
    const bot = beforeSend(pageview())
    expect(bot?.properties).toMatchObject({
      traffic_type: 'bot',
      is_automated: true,
      automation_reason: 'shape:no-window-chrome',
    })
    expect(bot?.$set_once).toMatchObject({ traffic_type_first: 'bot' })
  })

  it('keeps the SDK’s own $set_once values beside traffic_type_first', () => {
    const event = {
      event: '$pageview',
      properties: {},
      $set_once: { $initial_referring_domain: 'example.com' },
    } as unknown as CaptureResult
    expect(beforeSend(event)?.$set_once).toEqual({
      $initial_referring_domain: 'example.com',
      traffic_type_first: 'human',
    })
  })

  it('leaves the property unset for humans, so each init decides', () => {
    // Never `true`. This hook is shared with the crash init in
    // `crash-reporting.ts`, which stays `identified_only` on purpose — writing
    // `true` here would override it and mint a person for anonymous crashes.
    expect(beforeSend(pageview())?.properties).not.toHaveProperty('$process_person_profile')
  })
})
