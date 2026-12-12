/**
 * Webhook-only mode (`docker/webhook-only-server.cjs`): with `WEBHOOK_ONLY`
 * set, the image answers 404 to every path but `/api/stripe/webhook`, and that
 * route still verifies Stripe's signature. Here the gate runs in front of the
 * real route handler, so both halves are tested together.
 */
import { spawn, type ChildProcess } from 'child_process'
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import type { AddressInfo } from 'net'
import Stripe from 'stripe'
import { NextRequest } from 'next/server'

jest.mock('@/lib/webhook-processing', () => ({ processWebhookEvent: jest.fn().mockResolvedValue(undefined) }))
jest.mock('@/lib/server-error-reporting', () => ({ reportServerError: jest.fn().mockResolvedValue(undefined) }))

import { POST } from '@/app/api/stripe/webhook/route'
import { processWebhookEvent } from '@/lib/webhook-processing'

// eslint-disable-next-line @typescript-eslint/no-require-imports
const gate = require('../../docker/webhook-only-server.cjs') as {
  WEBHOOK_PATH: string
  isWebhookRequest: (url: string) => boolean
  isWebhookOnly: (env: Record<string, string | undefined>) => boolean
  createWebhookOnlyServer: (opts: { upstreamHost?: string; upstreamPort: number }) => http.Server
}

const ROOT = path.resolve(__dirname, '..', '..')
const WEBHOOK_SECRET = 'whsec_test_webhook_only_mode'
const stripe = new Stripe('sk_test_webhook_only_mode')

/** An upstream that serves the real webhook route for every request it gets. */
function routeServer(): http.Server {
  return http.createServer(async (req, res) => {
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers.set(name, value)
    }
    const request = new NextRequest(`http://${req.headers.host}${req.url}`, {
      method: req.method,
      headers,
      body: req.method === 'GET' || req.method === 'HEAD' ? undefined : Buffer.concat(chunks),
    })
    const response = await POST(request)
    res.writeHead(response.status, { 'content-type': 'application/json' })
    res.end(await response.text())
  })
}

function listen(server: http.Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)))
}

describe('webhook-only mode', () => {
  let upstream: http.Server
  let front: http.Server
  let base: string
  const saved = { ...process.env }

  beforeAll(async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test_webhook_only_mode'
    process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET
    delete process.env.ANTWORK_BILLING_OFF
    upstream = routeServer()
    const upstreamPort = await listen(upstream)
    front = gate.createWebhookOnlyServer({ upstreamPort })
    base = `http://127.0.0.1:${await listen(front)}`
  })

  afterAll(async () => {
    process.env = saved
    for (const server of [front, upstream]) {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
    }
  })

  beforeEach(() => jest.mocked(processWebhookEvent).mockClear())

  const event = JSON.stringify({ id: 'evt_test_webhook_only', object: 'event', type: 'customer.created', data: { object: {} } })

  it('passes a signed event to the route, which verifies it and processes it', async () => {
    const signature = stripe.webhooks.generateTestHeaderString({ payload: event, secret: WEBHOOK_SECRET })
    const res = await fetch(`${base}/api/stripe/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': signature },
      body: event,
    })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ received: true })
    expect(processWebhookEvent).toHaveBeenCalledTimes(1)
    expect(jest.mocked(processWebhookEvent).mock.calls[0][0].id).toBe('evt_test_webhook_only')
  })

  it('still refuses an event whose signature does not verify', async () => {
    const forged = stripe.webhooks.generateTestHeaderString({ payload: event, secret: 'whsec_someone_else' })
    const res = await fetch(`${base}/api/stripe/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'stripe-signature': forged },
      body: event,
    })
    expect(res.status).toBe(400)
    expect(processWebhookEvent).not.toHaveBeenCalled()
  })

  it('refuses an event with no signature', async () => {
    const res = await fetch(`${base}/api/stripe/webhook`, { method: 'POST', body: event })
    expect(res.status).toBe(400)
    expect(processWebhookEvent).not.toHaveBeenCalled()
  })

  it('keeps the query string on the webhook path', async () => {
    expect(gate.isWebhookRequest('/api/stripe/webhook?attempt=2')).toBe(true)
  })

  it.each([
    '/',
    '/en',
    '/dashboard',
    '/sign-in',
    '/api/health',
    '/api/billing/portal',
    '/api/stripe/create-checkout-session',
    '/api/cron/refresh-metrics',
    '/api/internal/posts',
    '/api/stripe/webhook/',
    '/api/stripe/webhook/extra',
    '/api/stripe/webhooks',
    '/api/stripe/../stripe/webhook',
    '/api/stripe/webhook%2F..',
    '/API/stripe/webhook',
    '//api/stripe/webhook',
    '/_next/static/chunks/main.js',
    '/favicon.ico',
  ])('answers 404 to %s without reaching the app', async (target) => {
    const status = await new Promise<number>((resolve, reject) => {
      // A raw request, so the client does not normalise the path first.
      const req = http.request(`${base}${target}`, { method: 'POST', path: target }, (res) => {
        res.resume()
        resolve(res.statusCode ?? 0)
      })
      req.on('error', reject)
      req.end(event)
    })
    expect(status).toBe(404)
    expect(processWebhookEvent).not.toHaveBeenCalled()
  })

  it('answers 404 to a GET of a page', async () => {
    const res = await fetch(`${base}/`)
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Not found' })
  })
})

/**
 * The script as the image runs it, next to a stand-in `server.js` that answers
 * every request with the port and host Next was given.
 */
describe('webhook-only-server.cjs as the container command', () => {
  let dir: string
  let child: ChildProcess | undefined

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'webhook-only-'))
    fs.copyFileSync(path.join(ROOT, 'docker/webhook-only-server.cjs'), path.join(dir, 'webhook-only-server.cjs'))
    fs.writeFileSync(
      path.join(dir, 'server.js'),
      `const http = require('http')
const port = process.env.PORT, host = process.env.HOSTNAME
http.createServer((req, res) => {
  console.log('app stdout ' + req.url)
  process.stderr.write('app stderr ' + req.url + '\\n')
  res.end(JSON.stringify({ next: true, port, host, url: req.url }))
})
  .listen(Number(port), host || '0.0.0.0', () => console.log('next listening'))
`
    )
  })

  afterEach(() => {
    child?.kill()
    child = undefined
  })

  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

  async function freePort(): Promise<number> {
    const server = http.createServer()
    const port = await listen(server)
    await new Promise((resolve) => server.close(resolve))
    return port
  }

  /** What the container wrote, as Cloud Run would collect it. */
  const output = { stdout: '', stderr: '' }

  async function start(env: Record<string, string>): Promise<void> {
    output.stdout = ''
    output.stderr = ''
    child = spawn(process.execPath, ['webhook-only-server.cjs'], {
      cwd: dir,
      env: { PATH: process.env.PATH ?? '', NODE_ENV: 'production', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    child.stderr!.on('data', (chunk) => {
      output.stderr += chunk
    })
    const ready = env.WEBHOOK_ONLY ? '[webhook-only] serving' : 'next listening'
    await new Promise<void>((resolve, reject) => {
      let out = ''
      child!.stdout!.on('data', (chunk) => {
        output.stdout += chunk
        out += chunk
        if (out.includes(ready)) resolve()
      })
      child!.once('exit', (code) => reject(new Error(`exited ${code}: ${out}`)))
    })
  }

  it('with WEBHOOK_ONLY, puts Next on loopback and serves only the webhook on PORT', async () => {
    const port = await freePort()
    const upstreamPort = await freePort()
    await start({ WEBHOOK_ONLY: '1', PORT: String(port), WEBHOOK_ONLY_UPSTREAM_PORT: String(upstreamPort) })

    const webhook = await fetch(`http://127.0.0.1:${port}/api/stripe/webhook`, { method: 'POST', body: '{}' })
    expect(await webhook.json()).toEqual({ next: true, port: String(upstreamPort), host: '127.0.0.1', url: '/api/stripe/webhook' })

    const page = await fetch(`http://127.0.0.1:${port}/dashboard`)
    expect(page.status).toBe(404)
  })

  // Cloud Logging reads the container's stdout and stderr, so what the app
  // writes while handling a delivery must come out of this process's own
  // streams (Next runs in it, not in a child whose streams could be dropped).
  it('with WEBHOOK_ONLY, the lines the app writes for a delivery reach the container output', async () => {
    const port = await freePort()
    const upstreamPort = await freePort()
    await start({ WEBHOOK_ONLY: '1', PORT: String(port), WEBHOOK_ONLY_UPSTREAM_PORT: String(upstreamPort) })

    const webhook = await fetch(`http://127.0.0.1:${port}/api/stripe/webhook`, { method: 'POST', body: '{}' })
    expect(webhook.status).toBe(200)
    await webhook.text()

    // The app writes the lines before it answers; give the pipes a moment to drain.
    for (let i = 0; i < 50 && !output.stderr.includes('app stderr /api/stripe/webhook'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    expect(output.stdout).toContain('app stdout /api/stripe/webhook')
    expect(output.stderr).toContain('app stderr /api/stripe/webhook')
  })

  it('without WEBHOOK_ONLY, only starts Next, on PORT, serving every path', async () => {
    const port = await freePort()
    await start({ PORT: String(port) })
    const page = await fetch(`http://127.0.0.1:${port}/dashboard`)
    expect(await page.json()).toEqual({ next: true, port: String(port), url: '/dashboard' })
  })
})

describe('WEBHOOK_ONLY', () => {
  it.each([
    [undefined, false],
    ['', false],
    ['0', false],
    ['false', false],
    ['FALSE', false],
    ['1', true],
    ['true', true],
  ])('%p turns webhook-only mode %p', (value, on) => {
    expect(gate.isWebhookOnly({ WEBHOOK_ONLY: value })).toBe(on)
  })

  it('ships next to the standalone server.js in the image', () => {
    const dockerfile = fs.readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8')
    expect(dockerfile).toMatch(/COPY --from=builder [^\n]*\/app\/docker\/webhook-only-server\.cjs \.\/webhook-only-server\.cjs/)
  })
})
