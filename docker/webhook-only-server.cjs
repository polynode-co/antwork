/**
 * Webhook-only mode: the image's entry point for a deployment that must answer
 * Stripe's webhook and nothing else.
 *
 * An environment whose app sits behind a sign-in gate (Google IAP) refuses
 * Stripe's deliveries, which carry no Google identity. Such an environment runs
 * a second, public copy of the image with `WEBHOOK_ONLY=1` and this file as its
 * command (`node webhook-only-server.cjs`, copied next to the standalone
 * `server.js` by the Dockerfile).
 *
 * With `WEBHOOK_ONLY` set, this process listens on `PORT` and answers 404 to
 * every request except `/api/stripe/webhook`, which it passes byte for byte to
 * Next, started on a loopback port. The route itself still verifies Stripe's
 * signature, so a forged event is a 400 as before.
 *
 * The gate sits in front of Next rather than in `src/proxy.ts` because the
 * proxy's matcher skips `/api/`, and matching `/api/` there would make the
 * proxy buffer every API request body, uploads included, in every deployment.
 *
 * Without `WEBHOOK_ONLY` it only starts `server.js`, as the default command does.
 */
const http = require('http')
const net = require('net')
const path = require('path')

const WEBHOOK_PATH = '/api/stripe/webhook'

/** Whether a request target may reach Next. The path must match exactly. */
function isWebhookRequest(url) {
  if (typeof url !== 'string') return false
  const queryAt = url.indexOf('?')
  const pathname = queryAt === -1 ? url : url.slice(0, queryAt)
  return pathname === WEBHOOK_PATH
}

function isWebhookOnly(env = process.env) {
  const value = (env.WEBHOOK_ONLY || '').trim().toLowerCase()
  return value !== '' && value !== '0' && value !== 'false'
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ error: 'Not found' }))
}

/**
 * The public server: a 404 for everything but the webhook, which goes to
 * `upstreamHost:upstreamPort` with its method, headers and raw body untouched
 * (Stripe signs the exact bytes).
 */
function createWebhookOnlyServer({ upstreamHost = '127.0.0.1', upstreamPort }) {
  return http.createServer((req, res) => {
    if (!isWebhookRequest(req.url)) {
      // Drain whatever was sent so the connection can be reused.
      req.resume()
      notFound(res)
      return
    }

    const upstream = http.request(
      { host: upstreamHost, port: upstreamPort, method: req.method, path: req.url, headers: req.headers },
      (upstreamRes) => {
        res.writeHead(upstreamRes.statusCode || 502, upstreamRes.headers)
        upstreamRes.pipe(res)
      }
    )
    upstream.on('error', (error) => {
      // error-reporting: log-only — the app is not up or dropped the request;
      // Stripe retries a failed delivery.
      console.error('[webhook-only] upstream request failed:', error.message)
      if (!res.headersSent) {
        res.writeHead(502, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'Upstream unavailable' }))
      } else {
        res.destroy()
      }
    })
    req.pipe(upstream)
  })
}

/** Resolves once something accepts connections on host:port. */
function waitForPort(host, port, { timeoutMs = 120000, intervalMs = 100 } = {}) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect({ host, port })
      socket.once('connect', () => {
        socket.destroy()
        resolve()
      })
      socket.once('error', () => {
        socket.destroy()
        if (Date.now() > deadline) reject(new Error(`nothing listening on ${host}:${port}`))
        else setTimeout(attempt, intervalMs)
      })
    }
    attempt()
  })
}

async function main() {
  const nextServer = path.join(__dirname, 'server.js')
  if (!isWebhookOnly()) {
    require(nextServer)
    return
  }

  const publicPort = parseInt(process.env.PORT || '', 10) || 3000
  const upstreamPort = parseInt(process.env.WEBHOOK_ONLY_UPSTREAM_PORT || '', 10) || 3001
  const upstreamHost = '127.0.0.1'

  // Next's standalone server reads these when it starts: loopback only, so
  // nothing reaches it except through the gate.
  process.env.PORT = String(upstreamPort)
  process.env.HOSTNAME = upstreamHost
  require(nextServer)

  // Open the public port only once Next answers, so a cold start's first
  // request waits for the app instead of meeting a 502.
  await waitForPort(upstreamHost, upstreamPort)
  createWebhookOnlyServer({ upstreamHost, upstreamPort }).listen(publicPort, '0.0.0.0', () => {
    console.log(`[webhook-only] serving ${WEBHOOK_PATH} on :${publicPort}; every other path is a 404`)
  })
}

if (require.main === module) {
  main().catch((error) => {
    console.error('[webhook-only] failed to start:', error)
    process.exit(1)
  })
}

module.exports = { WEBHOOK_PATH, isWebhookRequest, isWebhookOnly, createWebhookOnlyServer, waitForPort }
