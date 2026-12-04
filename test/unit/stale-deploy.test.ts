import {
  STALE_DEPLOY_RELOAD_TTL_MS,
  canReloadForStaleDeploy,
  isStaleDeployError,
  reloadOnceForStaleDeploy,
} from '@/lib/stale-deploy'

function err(name: string, message: string, stack?: string): Error {
  const e = new Error(message)
  e.name = name
  e.stack = stack ?? `${name}: ${message}\n    at foo (https://antwork.io/src/x.ts:1:1)`
  return e
}

// A stale-deploy failure on /connections, as Chrome reports it.
const MODULE_EVAL_STACK = [
  'TypeError: (0 , t.default) is not a function',
  '    at module evaluation (https://antwork.io/_next/static/chunks/3gohrou56sx_9.js:2:2311)',
  '    at W (https://antwork.io/_next/static/chunks/turbopack-3yv6cmuran_d1.js:2:7853)',
  '    at F (https://antwork.io/_next/static/chunks/turbopack-3yv6cmuran_d1.js:2:7390)',
].join('\n')

// A Connections failure of this kind (#3311): thrown in render, not at module evaluation.
const RENDER_IMPORT_STACK = [
  'TypeError: (0 , ea.O) is not a function',
  '    at e4 (https://antwork.io/_next/static/chunks/1eg99w4ja52-5.js:1:51234)',
  '    at sK (https://antwork.io/_next/static/chunks/2qhd9u9ze7qss.js:32:160277)',
].join('\n')

describe('isStaleDeployError', () => {
  it.each([
    ['ChunkLoadError by name', err('ChunkLoadError', 'anything')],
    [
      'Turbopack chunk fetch',
      err('Error', 'Failed to load chunk /_next/static/chunks/abc.js from module 123'),
    ],
    ['webpack chunk', err('Error', 'Loading chunk 812 failed.')],
    ['webpack CSS chunk', err('Error', 'Loading CSS chunk 12 failed.')],
    ['Chrome dynamic import', err('TypeError', 'Failed to fetch dynamically imported module: https://antwork.io/_next/static/chunks/a.js')],
    ['Safari dynamic import', err('TypeError', 'Importing a module script failed.')],
    ['Firefox dynamic import', err('TypeError', 'error loading dynamically imported module')],
    ['module-evaluation TypeError in a built chunk', err('TypeError', '(0 , t.default) is not a function', MODULE_EVAL_STACK)],
    ['an undefined import called in render (#3311)', err('TypeError', '(0 , ea.O) is not a function', RENDER_IMPORT_STACK)],
    [
      'Firestore refusing the tab\'s db (#3370)',
      err('FirebaseError', 'Expected first argument to doc() to be a CollectionReference, a DocumentReference or FirebaseFirestore'),
    ],
    [
      'a lazy component that resolved to nothing (production)',
      err(
        'Error',
        'Minified React error #306; visit https://react.dev/errors/306?args[]=undefined&args[]= for the full message or use the non-minified dev environment for full errors and additional helpful warnings.'
      ),
    ],
    [
      'a lazy component that resolved to nothing (development)',
      err(
        'Error',
        'Element type is invalid. Received a promise that resolves to: undefined. Lazy element type must resolve to a class or function.'
      ),
    ],
    [
      'an element whose type is undefined (production)',
      err(
        'Error',
        'Minified React error #130; visit https://react.dev/errors/130?args[]=undefined&args[]= for the full message or use the non-minified dev environment for full errors and additional helpful warnings.'
      ),
    ],
    [
      'an element whose type is undefined (development)',
      err(
        'Error',
        "Element type is invalid: expected a string (for built-in components) or a class/function (for composite components) but got: undefined. You likely forgot to export your component from the file it's defined in."
      ),
    ],
  ])('matches %s', (_label, error) => {
    expect(isStaleDeployError(error)).toBe(true)
  })

  it.each([
    ['an ordinary "is not a function" bug', err('TypeError', 'onSave is not a function')],
    [
      '"is not a function" from a handler in a chunk',
      err(
        'TypeError',
        'n.map is not a function',
        'TypeError: n.map is not a function\n    at onClick (https://antwork.io/_next/static/chunks/a.js:1:200)'
      ),
    ],
    [
      'module evaluation outside our chunks',
      err(
        'TypeError',
        'x is not a function',
        'TypeError: x is not a function\n    at module evaluation (https://cdn.example.com/widget.js:1:1)'
      ),
    ],
    [
      'a non-TypeError thrown at module evaluation',
      err('Error', 'boom is not a function', MODULE_EVAL_STACK),
    ],
    [
      'the bundled import-call shape outside our chunks',
      err(
        'TypeError',
        '(0 , ea.O) is not a function',
        'TypeError: (0 , ea.O) is not a function\n    at x (https://cdn.example.com/widget.js:1:1)'
      ),
    ],
    [
      'a method call on a bound value, even in our chunks',
      err(
        'TypeError',
        'ea.O is not a function',
        'TypeError: ea.O is not a function\n    at e4 (https://antwork.io/_next/static/chunks/a.js:1:1)'
      ),
    ],
    [
      // #3579: media-specs guards its rules reads instead, so this shape stays
      // a real bug when it comes from anywhere else.
      'reading a property of undefined in a chunk',
      err(
        'TypeError',
        "Cannot read properties of undefined (reading 'includes')",
        "TypeError: Cannot read properties of undefined (reading 'includes')\n    at d (https://antwork.io/_next/static/chunks/a.js:1:1)"
      ),
    ],
    [
      'an element whose type is an object (a bug, not a missing binding)',
      err(
        'Error',
        'Minified React error #130; visit https://react.dev/errors/130?args[]=object&args[]= for the full message or use the non-minified dev environment for full errors and additional helpful warnings.'
      ),
    ],
    [
      'another minified React error',
      err('Error', 'Minified React error #418; visit https://react.dev/errors/418?args[]=HTML&args[]= for the full message.'),
    ],
    ['a generic error', err('Error', 'Something failed')],
    ['a Firestore error', err('FirebaseError', 'Missing or insufficient permissions.')],
    [
      'another invalid-argument from Firestore',
      err('FirebaseError', 'Expected first argument to collection() to be a CollectionReference, a DocumentReference or FirebaseFirestore'),
    ],
    [
      'the doc() message from something that is not Firebase',
      err('Error', 'Expected first argument to doc() to be a CollectionReference, a DocumentReference or FirebaseFirestore'),
    ],
    ['a string', 'Loading chunk 1 failed' as unknown],
    ['null', null],
    ['undefined', undefined],
  ])('ignores %s', (_label, error) => {
    expect(isStaleDeployError(error)).toBe(false)
  })
})

function memoryStorage() {
  const store = new Map<string, string>()
  return {
    store,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
  }
}

describe('reloadOnceForStaleDeploy', () => {
  const chunkError = err('ChunkLoadError', 'Loading chunk 1 failed.')
  let warn: jest.SpyInstance

  beforeEach(() => {
    warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => warn.mockRestore())

  it('reloads once, then refuses inside the TTL, then allows again after it', () => {
    const storage = memoryStorage()
    const reload = jest.fn()
    let now = 1_000_000

    expect(reloadOnceForStaleDeploy(chunkError, { storage, reload, now: () => now })).toBe(true)
    expect(reload).toHaveBeenCalledTimes(1)

    // The reloaded page hits the same failure: no second reload, so no loop.
    now += 5_000
    expect(reloadOnceForStaleDeploy(chunkError, { storage, reload, now: () => now })).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)

    // A later deploy, well after the window, recovers again.
    now += STALE_DEPLOY_RELOAD_TTL_MS
    expect(reloadOnceForStaleDeploy(chunkError, { storage, reload, now: () => now })).toBe(true)
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('never reloads for an error that is not stale-deploy', () => {
    const storage = memoryStorage()
    const reload = jest.fn()
    expect(reloadOnceForStaleDeploy(err('TypeError', 'x is not a function'), { storage, reload })).toBe(false)
    expect(reload).not.toHaveBeenCalled()
    expect(storage.store.size).toBe(0)
  })

  it('does not reload when storage is unavailable', () => {
    const reload = jest.fn()
    expect(reloadOnceForStaleDeploy(chunkError, { storage: null, reload })).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('does not reload when storage throws on read', () => {
    const reload = jest.fn()
    const storage = {
      getItem: () => {
        throw new Error('SecurityError')
      },
      setItem: () => {},
    }
    expect(reloadOnceForStaleDeploy(chunkError, { storage, reload })).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('does not reload when the marker cannot be written', () => {
    const reload = jest.fn()
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError')
      },
    }
    expect(reloadOnceForStaleDeploy(chunkError, { storage, reload })).toBe(false)
    expect(reload).not.toHaveBeenCalled()
  })

  it('treats a garbage marker as no marker', () => {
    const storage = memoryStorage()
    storage.setItem('antwork:stale-deploy-reload', 'not-a-number')
    expect(canReloadForStaleDeploy({ storage })).toBe(true)
  })

  it('is a no-op on the server', () => {
    expect(canReloadForStaleDeploy()).toBe(false)
  })
})
