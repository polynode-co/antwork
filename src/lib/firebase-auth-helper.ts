/**
 * Serves Firebase Auth's sign-in helper (`/__/auth/*`, rewritten to
 * `/api/firebase-auth/*` in next.config.mjs) from the project's own
 * `firebaseapp.com`, on the app's origin (#185).
 *
 * A plain rewrite did this before, and gave up on the first failure: on an
 * instance whose outbound network was not up yet, the Google popup showed a
 * bare "Internal Server Error", and the sign-in page's hidden helper iframe
 * failed with it (#437). So a fetch that fails is made again here, and if the
 * helper still cannot be reached, the popup and the iframe get a page that
 * keeps trying and then loads itself again. Its address is unchanged by that,
 * `#` part included, which is where the iframe keeps its link to the sign-in
 * page: once it loads, the sign-in that was waiting for it goes on.
 *
 * The files are static, the same for every request, so nothing of the request
 * is sent on: not the cookies, and not the query, which on the way back from
 * Google holds the sign-in code. The helper reads that in the browser.
 */
import { log } from '@/lib/log';

/**
 * With the limit below, a new instance gets about 13 s to get its network
 * before the popup, blank until then, says anything.
 */
const ATTEMPTS = 3;
/** Connecting and reading together. The largest file is ~300 KB and normally takes well under a second. */
const ATTEMPT_TIMEOUT_MS = 4000;
/** Between attempts, for failures that come back at once (no route yet). */
const RETRY_DELAY_MS = 500;

/** The two paths a browser opens as a page; the rest are their scripts. */
const PAGES = new Set(['handler', 'iframe']);

const PASSED_HEADERS = ['content-type', 'cache-control'];

const COPY = {
  en: {
    title: 'Google sign-in is taking longer than usual',
    body: 'We are trying again. If nothing changes in a moment, use the button.',
    retry: 'Try again',
  },
  es: {
    title: 'El acceso con Google está tardando más de lo normal',
    body: 'Lo estamos intentando de nuevo. Si no cambia nada en un momento, usa el botón.',
    retry: 'Reintentar',
  },
} as const;

/** Self-contained: it is shown when the network it would load from is down. */
export function helperUnavailablePage(locale: keyof typeof COPY): string {
  const t = COPY[locale];
  return `<!DOCTYPE html>
<html lang="${locale}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title}</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#FDFCF9;color:#1A1A1A;font-family:system-ui,sans-serif}
main{max-width:22rem;padding:1.5rem;text-align:center}
h1{font-size:1.25rem;margin:0 0 .75rem}
p{color:#555;line-height:1.5;margin:0 0 1.25rem}
button{font:inherit;font-weight:600;padding:.75rem 1.5rem;border:0;border-radius:.5rem;background:#1A1A1A;color:#fff;cursor:pointer}
</style>
</head>
<body>
<main>
<h1>${t.title}</h1>
<p>${t.body}</p>
<button type="button" onclick="location.reload()">${t.retry}</button>
</main>
<script>
(function () {
  var left = 5;
  function check() {
    if (left-- <= 0) return;
    fetch(location.href, { cache: 'no-store' }).then(
      function (r) { if (r.ok) location.reload(); else setTimeout(check, 2000); },
      function () { setTimeout(check, 2000); }
    );
  }
  setTimeout(check, 1000);
})();
</script>
</body>
</html>
`;
}

function pageLocale(request: Request): keyof typeof COPY {
  const chosen = /(?:^|;\s*)NEXT_LOCALE=(en|es)\b/.exec(request.headers.get('cookie') ?? '')?.[1];
  const preferred = chosen ?? request.headers.get('accept-language') ?? '';
  return /^es\b/i.test(preferred) ? 'es' : 'en';
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The answer for `/__/auth/<path>`. `retryDelayMs` is for tests. */
export async function serveFirebaseAuthHelper(
  request: Request,
  path: string[],
  { projectId, retryDelayMs = RETRY_DELAY_MS }: { projectId: string; retryDelayMs?: number },
): Promise<Response> {
  if (!path.every((segment) => /^[\w-][\w.-]*$/.test(segment))) {
    return new Response('Not found\n', { status: 404 });
  }
  const file = path.join('/');
  const url = `https://${projectId}.firebaseapp.com/__/auth/${file}`;

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await wait(retryDelayMs);
    try {
      const upstream = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(ATTEMPT_TIMEOUT_MS) });
      if (upstream.status >= 500) throw new Error(`upstream answered ${upstream.status}`);
      // Read whole, so a connection lost halfway is retried too.
      const body = await upstream.arrayBuffer();
      const headers = new Headers();
      for (const name of PASSED_HEADERS) {
        const value = upstream.headers.get(name);
        if (value) headers.set(name, value);
      }
      return new Response(body, { status: upstream.status, headers });
    } catch (error) {
      // error-reporting: log-only — a third-party fetch, retried here; past the last attempt the page below retries it
      log.warn('firebase auth helper fetch failed', {
        scope: 'firebase_auth_helper',
        file,
        attempt,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const headers = { 'Cache-Control': 'no-store', 'Retry-After': '2' };
  if (!PAGES.has(file)) return new Response('Unavailable\n', { status: 503, headers });
  return new Response(helperUnavailablePage(pageLocale(request)), {
    status: 503,
    headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
  });
}
