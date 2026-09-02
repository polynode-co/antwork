import {
  classifyInternalVisitor,
  detectInternalVisitor,
  resetInternalVisitorCache,
  INTERNAL_VISITOR_STORAGE_KEY,
} from '@/lib/internal-visitor'

/**
 * Guards the signed-out half of internal-traffic tagging.
 *
 * `internal-accounts.ts` keys on email and so knows nothing until sign-in;
 * this module covers the window before that, which on the marketing site is
 * the entire visit. The rules that matter are: an explicit `?internal=0` beats
 * stored state (or the flag is a one-way door on whatever device armed it), and
 * a storage read that THROWS resolves to "not internal" rather than blowing up
 * `before_send` — which runs on every event, so an exception there would take
 * the whole capture path down.
 */
describe('classifyInternalVisitor', () => {
  it('arms on ?internal=1 and asks for it to be persisted', () => {
    expect(classifyInternalVisitor({ search: '?internal=1', stored: null })).toEqual({
      isInternal: true,
      persist: 'set',
    })
  })

  it('stays armed on later visits with no param', () => {
    expect(classifyInternalVisitor({ search: '', stored: '1' })).toEqual({
      isInternal: true,
      persist: 'keep',
    })
  })

  it('disarms on ?internal=0 even when stored', () => {
    // The one-way-door guard. The device most likely to be wrongly armed is a
    // phone, where opening devtools to clear localStorage is not realistic.
    expect(classifyInternalVisitor({ search: '?internal=0', stored: '1' })).toEqual({
      isInternal: false,
      persist: 'clear',
    })
  })

  it('treats an unknown param value as no instruction', () => {
    expect(classifyInternalVisitor({ search: '?internal=yes', stored: null })).toEqual({
      isInternal: false,
      persist: 'keep',
    })
  })

  it('ignores unrelated query params', () => {
    expect(classifyInternalVisitor({ search: '?utm_source=x&ref=y', stored: null })).toEqual({
      isInternal: false,
      persist: 'keep',
    })
  })

  it('reads the param alongside others', () => {
    expect(
      classifyInternalVisitor({ search: '?utm_source=x&internal=1', stored: null }).isInternal
    ).toBe(true)
  })

  it('does not treat a stored junk value as armed', () => {
    expect(classifyInternalVisitor({ search: '', stored: 'true' }).isInternal).toBe(false)
  })
})

describe('detectInternalVisitor', () => {
  const origWindow = (globalThis as Record<string, unknown>).window

  afterEach(() => {
    resetInternalVisitorCache()
    if (origWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window
    } else {
      ;(globalThis as Record<string, unknown>).window = origWindow
    }
  })

  const withWindow = (search: string, storage: Partial<Storage>) => {
    ;(globalThis as Record<string, unknown>).window = {
      location: { search },
      localStorage: storage as Storage,
    }
  }

  it('returns false during SSR, where there is no window', () => {
    delete (globalThis as Record<string, unknown>).window
    expect(detectInternalVisitor()).toBe(false)
  })

  it('writes the flag through on ?internal=1', () => {
    const setItem = jest.fn()
    withWindow('?internal=1', { getItem: () => null, setItem, removeItem: jest.fn() })
    expect(detectInternalVisitor()).toBe(true)
    expect(setItem).toHaveBeenCalledWith(INTERNAL_VISITOR_STORAGE_KEY, '1')
  })

  it('removes the flag on ?internal=0', () => {
    const removeItem = jest.fn()
    withWindow('?internal=0', { getItem: () => '1', setItem: jest.fn(), removeItem })
    expect(detectInternalVisitor()).toBe(false)
    expect(removeItem).toHaveBeenCalledWith(INTERNAL_VISITOR_STORAGE_KEY)
  })

  it('resolves to not-internal when storage access throws', () => {
    // Safari private mode and any browser blocking site data throw on access
    // rather than returning null. `before_send` runs on every event; an
    // exception escaping here would take the whole capture path down.
    withWindow('', {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: jest.fn(),
      removeItem: jest.fn(),
    })
    expect(() => detectInternalVisitor()).not.toThrow()
    expect(detectInternalVisitor()).toBe(false)
  })

  it('still reports the verdict when the WRITE throws', () => {
    // The read can succeed while the write fails on a quota or a blocked
    // origin. The verdict must still hold for this page load; it just will not
    // survive to the next one.
    withWindow('?internal=1', {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
      removeItem: jest.fn(),
    })
    expect(detectInternalVisitor()).toBe(true)
  })

  it('caches, so repeated events do not re-read storage', () => {
    // `before_send` runs on every event, including ones posthog-js sends
    // itself before any effect of ours has fired.
    const getItem = jest.fn(() => '1')
    withWindow('', { getItem, setItem: jest.fn(), removeItem: jest.fn() })
    detectInternalVisitor()
    detectInternalVisitor()
    detectInternalVisitor()
    expect(getItem).toHaveBeenCalledTimes(1)
  })
})
