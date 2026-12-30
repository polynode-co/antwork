/**
 * Rule 1 of AGENTS.md, for fixtures: no real account in a test.
 *
 * A test that needs a handle, a page or a post link uses an invented one
 * (`@acme`, `example.bsky.social`, `x.com/acme/status/x1`). A real customer's
 * handle in a fixture publishes that they use Antwork; a real third party's
 * reads as the same thing to a stranger. This test reads every test file and
 * fails on an @handle or a social profile or post link whose account is not on
 * the list of invented ones below, and on a long post id that is not an
 * obvious placeholder.
 *
 * A new fixture picks a name from the list, or adds an obviously invented one
 * to it (example, acme, a role word). Never add a name because it is "probably
 * fine": that is how real ones got in.
 */
import fs from 'fs'
import path from 'path'

const ROOT = process.cwd()
const DIRS = ['test', 'agent-service/tests', 'packages/cli', 'integrations']
const EXT = /\.(ts|tsx|js|mjs|cjs|py|json)$/
const SKIP_DIR = new Set(['node_modules', '.next', 'dist', 'build', '__pycache__', '.venv', 'coverage'])
const SELF = path.join('test', 'unit', 'no-real-handles-in-fixtures.test.ts')

/** Invented accounts, lower-cased, without the @. */
const INVENTED = new Set([
  // roles and placeholders
  'a', 'b', 'c', 'i', 'me', 'mine', 'you', 'someone', 'someone_else', 'nobody', 'other', 'else', 'old', 'nope',
  'last', 'plain', 'brand', 'brand.ig', 'brandchan', 'friend', 'friend.one', 'shop', 'shop_a', 'shop_b',
  'pizza', 'pz', 'two', 'three', 'dx', 'd', 'chan', 'kitchen', 'cafe', 'page1', 'c1', 'p1', 'u20', 'x.test',
  'username', 'user.name', 'some.user', 'sample.friend', 'yourbrand', 'yourchannel', 'tucanal', 'usuario',
  'nombre', 'multitube', 'ana', 'bob', 'alice', 'jane', 'bob.smith', 'ana.makes', 'ana.smith_1', 'josé_luis',
  'bo_studio', 'ana-example', 'example_f', 'example_founder', 'example_user', 'example_hours',
  'example.clips', 'example_app', 'example_brand', 'example_geo', 'exampleco', 'exampleclub',
  // invented brands
  'acme', 'acmehq', 'acme-corp', 'acme-labs', 'acmecorp', 'acmenews', 'acme_news', 'acmepins', 'acmex',
  'exsa', 'exsahack', 'nighthawk', 'nighthawkpizza', 'northbeam', 'northbeamhq', 'northbeam.studio',
  'maya.ortega', 'samplebusiness', 'microsoftie',
  // bluesky and mastodon placeholders
  'example.bsky.social', 'me.bsky.social', 'ana.bsky.social', 'bob.bsky.social', 'friend.bsky.social',
  'exsa.bsky.social', 'name.bsky.social', 'nobody.bsky.social', 'nobody.example.com', 'ana@mastodon.social',
  'someone@hachyderm.io', 'someone@mastodon.social', 'ana@other.social',
  // Antwork's own accounts
  'antwork', 'antwork2', 'antwork_bot', 'antwork_io', 'antwork.io', 'antwork.bsky.social',
  // the founder's public author profiles, linked from the product's emails and pages, and his
  // first name
  'ikgonzal', 'ikerbuilds', 'iker',
  // placeholders typed inline
  'x', 'u', 'abc', 'example', 'examplecoie', 'kênh', 'me@m.example',
])
for (let i = 0; i <= 30; i++) INVENTED.add(`user${i}`)
for (const u of ['user111', 'user222', 'user333', 'user444', 'user999', 'user1234567890123']) INVENTED.add(u)

/** Words written as @word in prose and code that are not accounts. */
const NOT_HANDLES = new Set([
  'mentions', 'mention', 'handle', 'handles', 'name', 'names', 'word', 'vanity', 'day', 'context', 'here',
  'everyone', 'channel', 'file.json', 'clip.mp4', 'demo.mp4', 'media.json', 'archivo.json', 'example.com',
  'acme.com', 'polynode.co', 'evil.example', 'b.c', 'mail.antwork.io', 'menciones', 'creators', 'jest-environment',
  'typescript-eslint', 'u1', 'u123', 'type', 'graph', 'id', 'literal', 'firestore.transactional', 'servidor.social', 'server.social', 'other.social', 'mastodon.social',
])

const HANDLE = /(?<![\p{L}\p{N}_.@/+-])@([\p{L}\p{N}_][\p{L}\p{N}_.@-]{0,60})/gu
const SOCIAL = /(?<![\w.-])(?:https?:\/\/)?(?:www\.|m\.)?(instagram\.com|x\.com|twitter\.com|linkedin\.com|facebook\.com|tiktok\.com|youtube\.com|youtu\.be|pinterest\.com|threads\.net|threads\.com|bsky\.app|t\.me|mastodon\.social)\/([^\s'"`)<>\]\\,]*)/g
/** Path heads that are the network's own pages, not an account. */
const SITE_PATHS = /^(?:oauth|dialog|v\d|docs?|legal|help|pages\/create|create_channel|verify|i\/|home|share|rest|xrpc|2\/|scl\/|sh\/|s\/abc|x-api|video-upload|boards|joinchat|c\/\d|\+|\$\{|\{|watch\?v=abc123|channel\/\$|privacy|reel\/(?:VID\d|abc|m\d|DAbCdEf12gh|\d{1,3}(?!\d))|watch\/\?v=\d{1,3}(?!\d)|permalink\.php\?story_fbid=\$\{|p\/(?:abc|m\d|x|ig)|feed\/|li\d|p\/r\d|s\/acmenews|api\/v1|showcase\/Acme|company\/\d+|next|[a-z]\.(?:png|jpe?g|webp)|a\/b|a\/status|1$|ig\d|ig\$)/

function walk(dir: string, out: string[]): void {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR.has(entry.name)) continue
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(p, out)
    else if (EXT.test(entry.name) && !entry.name.endsWith('package-lock.json')) out.push(p)
  }
}

/** A long id an author typed as a placeholder: a run of one digit, or 0000. */
function placeholderId(id: string): boolean {
  if (id.length < 9) return true
  if (/^\d+$/.test(id)) return /(\d)\1{4,}/.test(id) || /0000/.test(id)
  return /^(?:AbCdEf|Ex4mple|DAbCdEf12gh|AbCdEfGhIjK)/.test(id)
}

function accountOf(host: string, rest: string): { account: string | null; id: string | null } {
  const segs = rest.split(/[/?#]/).filter(Boolean)
  if (host === 'youtu.be') return { account: null, id: segs[0] ?? null }
  if (host === 't.me') return { account: segs[0] ?? null, id: null }
  if (host === 'bsky.app') return { account: segs[1] ?? null, id: segs[3] ?? null }
  if (host === 'linkedin.com') return { account: ['in', 'company'].includes(segs[0]) ? segs[1] ?? null : null, id: null }
  if (host === 'youtube.com') return { account: segs[0]?.startsWith('@') ? segs[0].slice(1) : null, id: segs[0] === 'video' ? segs[1] ?? null : null }
  const first = segs[0] ?? ''
  const account = first.startsWith('@') ? first.slice(1) : first
  const id = segs.find((s, i) => i > 0 && /^[\w-]{9,}$/.test(s)) ?? null
  return { account: account || null, id }
}

export function findReal(text: string): string[] {
  const found: string[] = []
  for (const line of text.split('\n')) {
    if (/^\s*@\w/.test(line)) continue // a decorator
    for (const m of line.matchAll(HANDLE)) {
      const raw = m[1].replace(/[.-]+$/, '')
      const after = line[(m.index ?? 0) + m[0].length]
      if (after === '/' || after === '(' ) continue // an npm scope or a decorator call
      const h = raw.toLowerCase()
      if (h.startsWith('pytest') || ['classmethod', 'staticmethod', 'property', 'asynccontextmanager', 'dataclass'].includes(h)) continue
      if (NOT_HANDLES.has(h) || INVENTED.has(h)) continue
      if (/^(?:a|d)\$\{/.test(h)) continue
      found.push(`@${raw}`)
    }
    for (const m of line.matchAll(SOCIAL)) {
      const host = m[1], rest = m[2]
      if (!rest || SITE_PATHS.test(rest)) continue
      const { account, id } = accountOf(host, rest)
      if (account && !account.startsWith('$') && !INVENTED.has(account.toLowerCase().replace(/\/$/, ''))) found.push(`${host}/${rest}`)
      else if (id && !placeholderId(id)) found.push(`${host}/${rest}`)
    }
  }
  return found
}

describe('no real accounts in test fixtures', () => {
  it('catches a real-looking handle or post link', () => {
    expect(findReal(`accountHandle: '@somerealbrand'`)).toEqual(['@somerealbrand'])
    expect(findReal(`url: 'https://www.instagram.com/somerealbrand/'`)).toEqual(['instagram.com/somerealbrand/'])
    expect(findReal(`url: 'https://x.com/acme/status/1849123456789012345'`)).toEqual(['x.com/acme/status/1849123456789012345'])
    expect(findReal(`url: 'https://youtu.be/Zq9vB2mPx7Q'`)).toEqual(['youtu.be/Zq9vB2mPx7Q'])
  })

  it('leaves invented ones, emails, decorators and scopes alone', () => {
    expect(findReal(`text: 'Thanks @acme and @example_founder!' // mail me@antwork.io`)).toEqual([])
    expect(findReal(`@pytest.mark.parametrize("x", [1])`)).toEqual([])
    expect(findReal(`import x from '@typescript-eslint/parser'`)).toEqual([])
    expect(findReal(`url: 'https://www.tiktok.com/@/video/7611111111111111123'`)).toEqual([])
  })

  it('finds none in the test files', () => {
    const files: string[] = []
    for (const d of DIRS) walk(path.join(ROOT, d), files)
    const found: string[] = []
    for (const f of files) {
      if (f.endsWith(SELF)) continue
      for (const hit of findReal(fs.readFileSync(f, 'utf8'))) found.push(`${path.relative(ROOT, f)}: ${hit}`)
    }
    expect(found).toEqual([])
  })
})
