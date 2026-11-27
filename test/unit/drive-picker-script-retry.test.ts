/**
 * Loading Google's two libraries for the Drive picker
 * (`src/lib/media/google-drive-picker.ts`): a load that fails on a dropped
 * connection is tried again on the next click. The failed `<script>` used to
 * stay in the page, the retry listened on it, and the promise never settled
 * (#3528), so pressing Google Drive did nothing until a reload.
 */
type Listener = () => void

class FakeScript {
  src = ''
  async = false
  private listeners: Record<string, Listener[]> = {}
  constructor(private doc: FakeDocument) {}
  addEventListener(type: string, fn: Listener) {
    ;(this.listeners[type] ??= []).push(fn)
  }
  fire(type: 'load' | 'error') {
    for (const fn of this.listeners[type] ?? []) fn()
  }
  remove() {
    this.doc.scripts = this.doc.scripts.filter((s) => s !== this)
  }
}

class FakeDocument {
  scripts: FakeScript[] = []
  appended: FakeScript[] = []
  head = {
    appendChild: (script: FakeScript) => {
      this.scripts.push(script)
      this.appended.push(script)
    },
  }
  createElement() {
    return new FakeScript(this)
  }
  querySelector(selector: string) {
    const src = /src="([^"]+)"/.exec(selector)?.[1]
    return this.scripts.find((s) => s.src === src) ?? null
  }
}

const GSI = 'https://accounts.google.com/gsi/client'
const GAPI = 'https://apis.google.com/js/api.js'

let doc: FakeDocument
let win: Record<string, unknown>

function installGoogle() {
  win.google = {
    accounts: { oauth2: { initTokenClient: () => ({ callback: () => {}, requestAccessToken: () => {} }) } },
  }
  win.gapi = { load: (_name: string, callback: () => void) => callback() }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))
const latest = (src: string) => [...doc.appended].reverse().find((s) => s.src === src)!

beforeEach(() => {
  jest.resetModules()
  doc = new FakeDocument()
  win = {}
  ;(globalThis as Record<string, unknown>).document = doc
  ;(globalThis as Record<string, unknown>).window = win
})

afterEach(() => {
  jest.useRealTimers()
  delete (globalThis as Record<string, unknown>).document
  delete (globalThis as Record<string, unknown>).window
})

async function load() {
  return import('@/lib/media/google-drive-picker')
}

export {}

describe('prepareDrivePicker after a failed script load', () => {
  it('appends a fresh script on the next try and resolves', async () => {
    const { prepareDrivePicker, drivePickerReady } = await load()

    const first = prepareDrivePicker()
    latest(GSI).fire('error')
    await expect(first).rejects.toThrow(`Could not load ${GSI}`)
    expect(doc.querySelector(`script[src="${GSI}"]`)).toBeNull()

    const second = prepareDrivePicker()
    await flush()
    expect(doc.appended.filter((s) => s.src === GSI)).toHaveLength(2)
    installGoogle()
    latest(GSI).fire('load')
    latest(GAPI).fire('load')
    await expect(second).resolves.toBeUndefined()
    expect(drivePickerReady()).toBe(true)
  })

  it('rejects again when the retry fails too, so the button can show its toast', async () => {
    const { prepareDrivePicker } = await load()

    const first = prepareDrivePicker()
    latest(GAPI).fire('error')
    await expect(first).rejects.toThrow(`Could not load ${GAPI}`)

    const second = prepareDrivePicker()
    await flush()
    expect(doc.appended.filter((s) => s.src === GAPI)).toHaveLength(2)
    latest(GAPI).fire('error')
    await expect(second).rejects.toThrow(`Could not load ${GAPI}`)
  })

  it("stops waiting on someone else's script that never fires, and the next try loads its own", async () => {
    jest.useFakeTimers()
    const foreign = new FakeScript(doc)
    foreign.src = GSI
    doc.scripts.push(foreign) // One Tap's tag, already failed before we listened.
    const { prepareDrivePicker } = await load()

    const first = prepareDrivePicker()
    const settled = expect(first).rejects.toThrow(`Could not load ${GSI}`)
    jest.advanceTimersByTime(15_000)
    await settled
    expect(doc.querySelector(`script[src="${GSI}"]`)).toBeNull()

    jest.useRealTimers()
    const second = prepareDrivePicker()
    await flush()
    installGoogle()
    latest(GSI).fire('load')
    latest(GAPI).fire('load')
    await expect(second).resolves.toBeUndefined()
  })

  it("uses someone else's script at once when its library is already there", async () => {
    const foreign = new FakeScript(doc)
    foreign.src = GSI
    doc.scripts.push(foreign)
    installGoogle()
    const { prepareDrivePicker } = await load()

    const ready = prepareDrivePicker()
    latest(GAPI).fire('load')
    await expect(ready).resolves.toBeUndefined()
    expect(doc.appended.some((s) => s.src === GSI)).toBe(false)
  })
})
