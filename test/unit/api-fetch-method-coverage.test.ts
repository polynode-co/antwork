import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

/**
 * Every client `fetch` to one of our own API routes must use a method that
 * route actually exports.
 *
 * `socials-tab.tsx` called `/api/socials/[accountId]/disconnect` with `DELETE`.
 * The route exports only `POST`, so the App Router answered 405 and Remove on a
 * parked account could never have worked — not once, for anyone. Nothing
 * caught it: the method is a string in a component and the handler is an
 * exported function name in a different file, so type-checking cannot relate
 * them, and the UI reported it as "Couldn't remove the account. Please try
 * again", which reads like a transient server problem rather than a route that
 * has no such verb.
 *
 * The same file's other caller of that endpoint used `POST` correctly, which is
 * what made the bug survive review: the working call and the broken one are
 * forty lines apart and look alike.
 */

const ROOT = process.cwd();
const API_ROOT = join(ROOT, 'src/app/api');
const CLIENT_DIRS = ['src/components', 'src/hooks', 'src/contexts', 'src/app'];

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'];

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === '.next') continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

/**
 * Which verbs a route file serves. Read off the exported function names, which
 * is exactly how Next decides — anything not exported is a 405.
 */
function exportedMethods(routeFile: string): string[] {
  const source = readFileSync(routeFile, 'utf8');
  return HTTP_METHODS.filter((method) =>
    new RegExp(`export\\s+(async\\s+)?function\\s+${method}\\b`).test(source) ||
    new RegExp(`export\\s+const\\s+${method}\\b`).test(source)
  );
}

/**
 * Resolve `/api/socials/${accountId}/disconnect` to its route file.
 *
 * An interpolated segment matches a `[param]` directory; a literal matches
 * itself, falling back to `[param]` so a hardcoded id still resolves. Returns
 * null when nothing matches, which covers rewrites and routes that are not
 * ours — those are skipped rather than failed, because a test that guesses is
 * worse than one with a stated blind spot.
 */
function resolveRoute(apiPath: string): string | null {
  const segments = apiPath.split('/').filter(Boolean).slice(1); // drop "api"
  let dir = API_ROOT;

  for (const segment of segments) {
    let entries: string[];
    try {
      entries = readdirSync(dir).filter((e) => statSync(join(dir, e)).isDirectory());
    } catch {
      return null;
    }
    const interpolated = segment.includes('${');
    const exact = interpolated ? undefined : entries.find((e) => e === segment);
    const dynamic = entries.find((e) => e.startsWith('[') && e.endsWith(']'));
    const next = exact ?? dynamic;
    if (!next) return null;
    dir = join(dir, next);
  }

  const routeFile = join(dir, 'route.ts');
  try {
    statSync(routeFile);
    return routeFile;
  } catch {
    return null;
  }
}

interface Call {
  file: string;
  path: string;
  method: string;
}

/**
 * Find `fetch('/api/…', { … method: 'X' … })` calls.
 *
 * Only calls with a literal method are checked. A computed one cannot be read
 * statically, and inventing a verdict for it would make the test lie.
 */
function findCalls(): Call[] {
  const calls: Call[] = [];
  for (const dirName of CLIENT_DIRS) {
    for (const file of walk(join(ROOT, dirName))) {
      // Skip the routes themselves — server code calling out is not this rule.
      if (file.includes(`${join('src', 'app', 'api')}`)) continue;
      const source = readFileSync(file, 'utf8');
      const pattern = /fetch\(\s*[`'"](\/api\/[^`'"]*)[`'"]\s*,\s*\{([\s\S]{0,600}?)\}\s*\)/g;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(source)) !== null) {
        const [, apiPath, options] = match;
        const methodMatch = options.match(/method:\s*['"`](\w+)['"`]/);
        if (!methodMatch) continue;
        calls.push({
          file: relative(ROOT, file),
          path: apiPath.split('?')[0],
          method: methodMatch[1].toUpperCase(),
        });
      }
    }
  }
  return calls;
}

describe('client fetches match the methods their API routes export', () => {
  const calls = findCalls();

  it('finds calls to check, so a broken matcher cannot pass silently', () => {
    expect(calls.length).toBeGreaterThan(10);
  });

  it('never calls a route with a verb it does not export', () => {
    const offenders: string[] = [];

    for (const call of calls) {
      const routeFile = resolveRoute(call.path);
      if (!routeFile) continue; // not one of ours, or a rewrite
      const methods = exportedMethods(routeFile);
      if (methods.length === 0) continue; // re-exported or generated handler
      if (!methods.includes(call.method)) {
        offenders.push(
          `${call.file}: ${call.method} ${call.path} — ${relative(ROOT, routeFile)} exports ${methods.join(', ')}`
        );
      }
    }

    expect(offenders).toEqual([]);
  });

  // The specific regression. Kept as its own case so the failure names the bug
  // rather than appearing as one line in a list.
  it('removes a parked account with POST, the verb disconnect exports', () => {
    const source = readFileSync(
      join(ROOT, 'src/components/workspace/socials-tab.tsx'),
      'utf8'
    );
    const disconnectCalls = [
      ...source.matchAll(
        /fetch\(\s*`\/api\/socials\/\$\{accountId\}\/disconnect`\s*,\s*\{([\s\S]{0,300}?)\}\s*\)/g
      ),
    ];
    expect(disconnectCalls.length).toBeGreaterThanOrEqual(2);
    for (const [, options] of disconnectCalls) {
      expect(options).toMatch(/method:\s*['"`]POST['"`]/);
    }
  });
});
