/**
 * The monthly post limit's refusal outside the composer (#3484): the schedule
 * dialog, the post's page, the Posts list and the calendar said "Upgrade" in a
 * toast with nothing to press, while the composer sent the person to billing.
 * Each now shows the toast with the composer's link (`billingHref`, Pro,
 * `reason=post_limit`).
 *
 * The dialog is rendered through React DOM's reconciler with `DialogContent`
 * capturing its children, so its Schedule button's handler can be pressed
 * without a DOM.
 */
import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { ScheduledPost } from '@/types/database'

const toastError = jest.fn()
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: (...args: unknown[]) => toastError(...args) } }))
jest.mock('@/components/auth/auth-context', () => ({
  useAuth: () => ({ user: { uid: 'uid-1', getIdToken: async () => 'token' } }),
}))
jest.mock('@/lib/client-failure', () => ({ reportClientFailure: jest.fn() }))
jest.mock('@/lib/error-reporting', () => ({ reportHandledError: jest.fn() }))
jest.mock('@/components/workspace/compose/date-time-picker', () => ({ DateTimePicker: () => null }))
let dialogChildren: React.ReactNode = null
jest.mock('@/components/ui/dialog', () => ({
  Dialog: ({ children }: { children: React.ReactNode }) => children,
  DialogContent: ({ children }: { children: React.ReactNode }) => {
    dialogChildren = children
    return null
  },
  DialogTitle: () => null,
}))
// next-intl ships ESM jest cannot load; this reads the real English messages.
jest.mock('next-intl', () => {
  const en = jest.requireActual('@/messages/en.json')
  return {
    useLocale: () => 'en',
    useTranslations: (ns: string) => (key: string, values: Record<string, unknown> = {}) => {
      const text = `${ns}.${key}`.split('.').reduce((node: any, part) => node?.[part], en) // eslint-disable-line @typescript-eslint/no-explicit-any
      return String(text ?? key).replace(/\{(\w+)\}/g, (m, name) => (name in values ? String(values[name]) : m))
    },
  }
})

import { isPostLimitRefusal, offerPostLimitUpgrade, postLimitHref } from '@/components/posts/shared/post-limit-offer'
import { SchedulePostModal } from '@/components/posts/dialogs/schedule-post-modal'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const assign = jest.fn()
;(globalThis as { window?: unknown }).window = { location: { assign } }

const BILLING = '/workspace/w1/settings?section=billing&plan=pro&reason=post_limit'

const REFUSAL = "You've used all 10 posts on the Free plan for this cycle. Upgrade, or delete a scheduled post to free a slot."

describe('isPostLimitRefusal', () => {
  it("reads one post's code, the retry route's error and a batch's rows", () => {
    expect(isPostLimitRefusal({ error: REFUSAL, code: 'post_quota_exceeded' })).toBe(true)
    expect(isPostLimitRefusal({ error: 'post_quota_exceeded', used: 10, limit: 10 })).toBe(true)
    expect(
      isPostLimitRefusal({
        success: true,
        results: [
          { postId: 'a', success: true },
          { postId: 'b', success: false, error: REFUSAL, code: 'post_quota_exceeded' },
        ],
      }),
    ).toBe(true)
  })

  it('is false for any other refusal, including the daily cap (also a 429)', () => {
    expect(isPostLimitRefusal({ error: 'Over the limit', code: 'daily_cap_reached' })).toBe(false)
    expect(isPostLimitRefusal({ results: [{ success: false, code: 'token_invalid' }] })).toBe(false)
    expect(isPostLimitRefusal(null)).toBe(false)
    expect(isPostLimitRefusal('post_quota_exceeded')).toBe(false)
  })
})

describe('offerPostLimitUpgrade', () => {
  beforeEach(() => {
    toastError.mockReset()
    assign.mockReset()
  })

  it("is the composer's link: the workspace's billing on Pro, saying why", () => {
    expect(postLimitHref('w1')).toBe(BILLING)
    expect(postLimitHref()).toBe('/billing?plan=pro&reason=post_limit')
  })

  it('shows the refusal with a See plans action that opens it', () => {
    offerPostLimitUpgrade({ message: REFUSAL, workspaceId: 'w1', label: 'See plans' })
    expect(toastError).toHaveBeenCalledTimes(1)
    const [message, options] = toastError.mock.calls[0]
    expect(message).toBe(REFUSAL)
    expect(options.action.label).toBe('See plans')
    options.action.onClick()
    expect(assign).toHaveBeenCalledWith(BILLING)
  })
})

/** The host element in `node` whose props pass `match`. */
function findElement(node: React.ReactNode, match: (props: Record<string, unknown>) => boolean): React.ReactElement | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, match)
      if (found) return found
    }
    return null
  }
  if (!React.isValidElement(node)) return null
  const props = node.props as Record<string, unknown>
  if (typeof node.type === 'string' && match(props)) return node
  return findElement(props.children as React.ReactNode, match)
}

function stubContainer(): Element {
  const noop = () => {}
  const ownerDocument = { addEventListener: noop, removeEventListener: noop, defaultView: { HTMLIFrameElement: class {} } }
  return {
    nodeType: 1,
    nodeName: 'DIV',
    tagName: 'DIV',
    namespaceURI: 'http://www.w3.org/1999/xhtml',
    ownerDocument,
    addEventListener: noop,
    removeEventListener: noop,
    removeChild: noop,
    appendChild: noop,
    firstChild: null,
    lastChild: null,
    childNodes: [],
  } as unknown as Element
}

describe('SchedulePostModal at the post limit', () => {
  let root: Root
  const originalFetch = global.fetch
  const fetchMock = jest.fn()
  const tomorrow = new Date(Date.now() + 86_400_000)
  const version = (id: string) =>
    ({ id, workspaceId: 'w1', status: 'draft', platform: 'linkedin', scheduledFor: tomorrow }) as unknown as ScheduledPost

  beforeEach(() => {
    toastError.mockReset()
    assign.mockReset()
    fetchMock.mockReset()
    global.fetch = fetchMock as unknown as typeof fetch
    root = createRoot(stubContainer())
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    global.fetch = originalFetch
  })

  async function pressSchedule(versions: ScheduledPost[]) {
    await act(async () => {
      root.render(
        React.createElement(SchedulePostModal, { post: versions[0], versions, open: true, onOpenChange: () => {} }),
      )
    })
    const button = findElement(dialogChildren, (p) => p.type === 'button' && 'disabled' in p)
    expect(button).not.toBeNull()
    await act(async () => {
      await (button!.props as { onClick: () => Promise<void> }).onClick()
    })
  }

  it('every version refused in one postIds call: the toast links to billing', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({
        success: false,
        error: REFUSAL,
        code: 'post_quota_exceeded',
        results: [
          { postId: 'a', success: false, error: REFUSAL, code: 'post_quota_exceeded' },
          { postId: 'b', success: false, error: REFUSAL, code: 'post_quota_exceeded' },
        ],
      }),
    })
    await pressSchedule([version('a'), version('b')])

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ postIds: ['a', 'b'], status: 'scheduled' })
    expect(toastError).toHaveBeenCalledTimes(1)
    const [message, options] = toastError.mock.calls[0]
    expect(message).toContain('Upgrade, or delete a scheduled post')
    expect(options.action.label).toBe('See plans')
    options.action.onClick()
    expect(assign).toHaveBeenCalledWith(BILLING)
  })

  it('one post refused: the same link', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, json: async () => ({ error: REFUSAL, code: 'post_quota_exceeded' }) })
    await pressSchedule([version('a')])
    const [message, options] = toastError.mock.calls[0]
    expect(message).toBe(REFUSAL)
    options.action.onClick()
    expect(assign).toHaveBeenCalledWith(BILLING)
  })

  it('any other refusal stays a plain toast', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 400, json: async () => ({ error: 'Reconnect LinkedIn', code: 'token_invalid' }) })
    await pressSchedule([version('a')])
    expect(toastError).toHaveBeenCalledWith('Reconnect LinkedIn')
  })
})
