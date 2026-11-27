/**
 * #3506: a publish on a newly started worker could fail its first attempt with
 * `UND_ERR_CONNECT_TIMEOUT` caused by an `AggregateError` of `ETIMEDOUT`s,
 * 3 to 5 s into the request.
 */
import type dns from 'node:dns'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import {
  CONNECT_ATTEMPT_TIMEOUT_MS,
  isWorkerService,
  lengthenConnectAttempts,
  warmWorkerRoutes,
  workerRoutes,
} from '@/lib/server-startup'

/**
 * prd's failure, offline: the host resolves to IPv4 then IPv6 (as Meta's and
 * LinkedIn's do), IPv6 is refused at once (Cloud Run has no IPv6 route), and a
 * synchronous stall starts while the IPv4 connect is in flight. The IPv4
 * handshake completes during the stall, but the attempt's timer runs before
 * the loop sees it.
 */
function connectThroughStall(stallMs: number): Promise<string> {
  return new Promise((resolve) => {
    const server = net.createServer((s) => s.end()).listen(0, '127.0.0.1', () => {
      const { port } = server.address() as net.AddressInfo
      const lookup = ((_host: string, _opts: unknown, cb: (err: null, addresses: dns.LookupAddress[]) => void) =>
        cb(null, [
          { address: '127.0.0.1', family: 4 },
          { address: '::1', family: 6 },
        ])) as unknown as net.LookupFunction
      // Inside an I/O callback, as a route loading on a request's arrival is.
      fs.stat('.', () => {
        const socket = net.connect({ host: 'example.test', port, lookup, autoSelectFamily: true })
        const done = (outcome: string) => {
          socket.destroy()
          server.close()
          resolve(outcome)
        }
        socket.on('connect', () => done('connected'))
        socket.on('error', (error: NodeJS.ErrnoException) => done(`${error.constructor.name} ${error.code}`))
        const end = Date.now() + stallMs
        while (Date.now() < end) {
          // the stall
        }
      })
    })
  })
}

describe('outbound connects on a stalled event loop', () => {
  const nodeDefault = net.getDefaultAutoSelectFamilyAttemptTimeout()
  afterEach(() => net.setDefaultAutoSelectFamilyAttemptTimeout(nodeDefault))

  it("with Node's per-address attempt, a 1 s stall fails the connect the way prd's did", async () => {
    expect(nodeDefault).toBeLessThan(1000)
    await expect(connectThroughStall(1000)).resolves.toBe('AggregateError ETIMEDOUT')
  })

  it('with the lengthened attempt the same connect goes through', async () => {
    lengthenConnectAttempts()
    expect(net.getDefaultAutoSelectFamilyAttemptTimeout()).toBe(CONNECT_ATTEMPT_TIMEOUT_MS)
    await expect(connectThroughStall(1000)).resolves.toBe('connected')
  })

  it("still leaves a second address room inside undici's 10 s connect timeout", () => {
    expect(CONNECT_ATTEMPT_TIMEOUT_MS * 2).toBeLessThanOrEqual(10_000)
  })
})

describe('worker route warm-up', () => {
  it('knows the worker from the service name Cloud Run injects', () => {
    expect(isWorkerService('antwork-worker-run-prd-01')).toBe(true)
    expect(isWorkerService('antwork-worker-run-dev-01')).toBe(true)
    expect(isWorkerService('antwork-app-run-prd-01')).toBe(false)
    expect(isWorkerService(undefined)).toBe(false)
  })

  it("picks the worker's routes, and no page or other API", () => {
    expect(
      workerRoutes({
        '/api/posts/publish/[platform]/route': 'app/api/posts/publish/[platform]/route.js',
        '/api/posts/delete/[platform]/route': 'app/api/posts/delete/[platform]/route.js',
        '/api/cron/refresh-metrics/route': 'app/api/cron/refresh-metrics/route.js',
        '/api/posts/create/route': 'app/api/posts/create/route.js',
        '/[locale]/(public)/page': 'app/[locale]/(public)/page.js',
      })
    ).toEqual([
      '/api/posts/publish/[platform]/route',
      '/api/posts/delete/[platform]/route',
      '/api/cron/refresh-metrics/route',
    ])
  })

  it('covers every worker route in src/app', () => {
    const routes = (dir: string): string[] =>
      fs.readdirSync(path.join(process.cwd(), 'src/app', dir), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? routes(`${dir}/${entry.name}`) : entry.name === 'route.ts' ? [`/${dir}/route`] : []
      )
    const all = [...routes('api/posts/publish'), ...routes('api/posts/delete'), ...routes('api/cron')]
    expect(workerRoutes(Object.fromEntries(all.map((r) => [r, `app${r}.js`])))).toEqual(all)
    expect(all).toContain('/api/posts/publish/[platform]/route')
  })

  it("uses Next's own loader, still at the path and name unstable_preloadEntries calls", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    expect(typeof require('next/dist/server/load-components').loadComponents).toBe('function')
    const nextServer = fs.readFileSync(require.resolve('next/dist/server/next-server.js'), 'utf8')
    const preload = nextServer.slice(nextServer.indexOf('async unstable_preloadEntries()'))
    expect(preload).toMatch(/loadComponents\)\(\{\s*distDir: this\.distDir,\s*page,\s*isAppPath: true,/)
    expect(preload).toContain('ComponentMod.patchFetch()')
  })

  it("loads a route's own code through the call its first request makes", () => {
    const appRoute = fs.readFileSync(
      require.resolve('next/dist/server/route-modules/app-route/module.js'),
      'utf8'
    )
    expect(appRoute).toMatch(/async ensureUserland\(\)\s*\{\s*await this\._lazyUserland\.waitUntilLoaded\(\)/)
    expect(appRoute).toContain('await this.ensureUserland();')
  })

  describe('loading', () => {
    let distDir: string
    let warn: jest.SpyInstance
    const patchFetch = jest.fn()
    const ensureUserland = jest.fn(async () => {})
    const loadComponents = jest.fn(async ({ page }: { page: string }) => {
      if (page.includes('broken')) throw new Error('boom')
      return { ComponentMod: { patchFetch, routeModule: { ensureUserland } } }
    })

    beforeEach(() => {
      distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'warmup-'))
      fs.mkdirSync(path.join(distDir, 'server'))
      fs.writeFileSync(
        path.join(distDir, 'server', 'app-paths-manifest.json'),
        JSON.stringify({
          '/api/posts/publish/[platform]/route': 'app/api/posts/publish/[platform]/route.js',
          '/api/cron/broken/route': 'app/api/cron/broken/route.js',
          '/api/posts/create/route': 'app/api/posts/create/route.js',
        })
      )
      warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
      loadComponents.mockClear()
      patchFetch.mockClear()
      ensureUserland.mockClear()
    })

    afterEach(() => {
      fs.rmSync(distDir, { recursive: true, force: true })
      warn.mockRestore()
    })

    it("on the worker, loads its routes as Next's preload did, and a route that throws doesn't stop the rest", async () => {
      await expect(
        warmWorkerRoutes({ service: 'antwork-worker-run-prd-01', distDir, loadComponents })
      ).resolves.toBeUndefined()
      expect(loadComponents.mock.calls.map(([options]) => options)).toEqual([
        expect.objectContaining({ distDir, page: '/api/posts/publish/[platform]/route', isAppPath: true, isDev: false }),
        expect.objectContaining({ distDir, page: '/api/cron/broken/route', isAppPath: true }),
      ])
      expect(patchFetch).toHaveBeenCalledTimes(1)
      expect(ensureUserland).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('/api/cron/broken/route'), expect.any(Error))
      // `warn`: production builds strip `console.log`.
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/preloaded 1\/2 worker routes/))
    })

    it('on the app, loads nothing: each route still loads on its first request (#3481)', async () => {
      await warmWorkerRoutes({ service: 'antwork-app-run-prd-01', distDir, loadComponents })
      await warmWorkerRoutes({ service: undefined, distDir, loadComponents })
      expect(loadComponents).not.toHaveBeenCalled()
    })

    it('without a manifest, logs and carries on', async () => {
      await expect(
        warmWorkerRoutes({ service: 'antwork-worker-run-prd-01', distDir: path.join(distDir, 'missing'), loadComponents })
      ).resolves.toBeUndefined()
      expect(loadComponents).not.toHaveBeenCalled()
      expect(warn).toHaveBeenCalled()
    })
  })
})
