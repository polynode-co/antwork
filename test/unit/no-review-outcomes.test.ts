/**
 * Rule 1 of AGENTS.md, for two more kinds of private history: where the
 * product's own apps stand in a platform's or a directory's review, and
 * incidents on the service as a whole.
 *
 * A line may say what a permission allows and who is asked for it, by the
 * name of the constant that decides it. It does not say whether a review
 * approved, refused, is pending or is still to come, what a reviewer asked
 * for, or which listing is waiting; nor does it date an outage, a page, an
 * alert or a spend cap on the service. Both are operating history, not facts
 * about the code.
 *
 * Every line is read: comments, docstrings, strings and test titles. The rules
 * match shapes, never remembered statements, and every sample below is
 * invented. This file reads itself too, except for its marked pattern and
 * sample blocks.
 */
import fs from 'fs'
import path from 'path'

const ROOT = process.cwd()
const DIRS = ['src', 'test', 'scripts', 'packages', 'integrations', 'agent-service/app', 'agent-service/tests', 'agent-service/scripts']
const ROOT_FILES = ['next.config.mjs', 'next-sitemap.config.js', 'middleware.ts', 'firestore.rules', 'storage.rules', 'AGENTS.md', 'README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'jest.config.js', 'jest.setup.js', '.env.example', 'dev.sh']
const EXT = /\.(ts|tsx|js|mjs|cjs|py|sh)$/
const SKIP_DIR = new Set(['node_modules', '.next', 'dist', 'build', '__pycache__', '.venv', 'coverage'])

const PLATFORM = String.raw`(?:Meta|Facebook|Instagram|Threads|TikTok|Google|YouTube|OpenAI|ChatGPT|Claude|Pinterest|LinkedIn|Make(?!\s+(?:sure|it|the|a|this|that|one|them))|Zapier|Canva|Slack|Discord|Apple|Microsoft|Anthropic|n8n|Activepieces|Raycast|Smithery|PulseMCP|ClawHub|LobeHub|Pipedream|Composio|Glama|mcp\.so)`
const MONTH = String.raw`(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)`
const DATE = String.raw`(?:20\d\d-\d\d|${MONTH}\.?\s+20\d\d|\d{1,2}\s+${MONTH}\s+20\d\d)`
const REVIEW_WORD = String.raw`(?:approv(?:ed|es|ing)|App\s+Review|app\s+review|review(?:ed|s)?|audit(?:ed)?|resubmi\w*|verif(?:ied|ies|ication)|submitted|submission(?!\.json))`

// Every term, in any order, within a short stretch of one line.
function near(terms: string[], flags = ''): RegExp {
  const orders: string[][] = []
  const permute = (rest: string[], acc: string[]) => {
    if (!rest.length) orders.push(acc)
    rest.forEach((t, i) => permute([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, t]))
  }
  permute(terms, [])
  return new RegExp(orders.map((o) => o.map((t) => `(?:${t})`).join(String.raw`[^\n]{0,90}?`)).join('|'), flags)
}

// A file that lists the product's own directory or marketplace entries.
const LISTING_FILE = /\blandingPath\b[\s\S]*\bprofileUrl\b|\bprofileUrl\b[\s\S]*\blandingPath\b/

// guard-block:start
const RULES: { name: string; re: RegExp; listingsOnly?: boolean }[] = [
  // A platform, a review word and a date close together.
  { name: 'review outcome with a date', re: near([String.raw`\b${PLATFORM}\b`, String.raw`\b${REVIEW_WORD}\b`, DATE]) },
  // A review's state or outcome, with or without a date.
  {
    name: 'review outcome',
    re: new RegExp(
      [
        String.raw`\brefused\s+in\s+review\b`,
        String.raw`\bresubmi(?:ssion|tted|t)\b`,
        String.raw`\bstill\s+in\s+(?:\w+'s\s+)?(?:app\s+|App\s+)?(?:review|Review|verification|audit)\b`,
        String.raw`\b(?:awaiting|pending|waiting\s+(?:on|for))\s+${PLATFORM}(?:'s)?\s+(?:app\s+|App\s+|OAuth\s+)?(?:review|Review|verification|audit|approval)\b`,
        String.raw`\b(?:awaiting|pending|waiting\s+(?:on|for))\s+(?:the\s+)?(?:app|App)\s+(?:review|Review)\b`,
        String.raw`\bapproved\s+by\s+${PLATFORM}\b`,
        String.raw`\b${PLATFORM}\s+(?:has\s+)?(?:approved|verified)\b`,
        String.raw`\b${PLATFORM}\s+(?:has|have|had)\s+not\s+(?:yet\s+)?(?:approved|verified)\b`,
        String.raw`\b(?:until|once|before|after|when)\s+${PLATFORM}\s+(?:approves|verifies|reviews|approved|verified)\b`,
        String.raw`(?<!not\s)\bpassed\s+(?:${PLATFORM}(?:'s)?\s+)?(?:App\s+Review|app\s+review|audit|verification)\b`,
        String.raw`\b${PLATFORM}(?:'s)?\s+(?:app\s+|App\s+|directory\s+|OAuth\s+)?(?:review|Review|audit|verification)\b[^.]{0,40}?\b(?:approved|refused|rejected|found|held|reads|asked|is\s+stricter)\b`,
        String.raw`\b(?:behind|in|through|for)\s+(?:${PLATFORM}(?:'s)?\s+)?App\s+Review\b`,
        String.raw`\bthe\s+review\s+accounts\b`,
        String.raw`\b(?:the|our|its)\s+app\s+review\s+(?:approved|refused|accepted|rejected)\b`,
        String.raw`\b(?:permission|scope|app|access|integration)s?\s+(?:is\s+|are\s+)?(?:not\s+)?(?:yet\s+)?(?:approved|verified)\s+yet\b`,
        String.raw`\b(?:not|never)\s+(?:yet\s+)?(?:been\s+)?(?:approved|verified)\s+by\s+${PLATFORM}\b`,
        String.raw`\b(?:have|has)\s+not\s+(?:had|passed)\s+(?:App\s+Review|app\s+review|verification|an?\s+audit)\b`,
        String.raw`\bverified\s+sensitive\s+scopes?\b|\bsensitive\s+scopes?\s+(?:that\s+)?${PLATFORM}\s+has\s+not\s+verified\b`,
        String.raw`\bTODO\s+after\s+\w+\s+review\b`,
        String.raw`\b[a-z]+_[a-z_.]+\s+(?:is|are)\s+not\s+(?:yet\s+)?approved\b`,
        String.raw`\b(?:scopes?|permissions?|[a-z]+_[a-z_.]+)\s+(?:were|was)\s+(?:refused|rejected|denied)\b`,
        String.raw`\bpermissions?\s+(?:still\s+)?in\s+review\b`,
      ].join('|'),
      'i'
    ),
  },
  // A listing or submission's state as data, in a file of directory listings.
  {
    name: 'listing state',
    re: /\b(?:status|state|reviewStatus|listingStatus)\s*:\s*['"](?:pending|submitted|in_review|in-review|awaiting|rejected|approved)['"]/,
    listingsOnly: true,
  },
  // A date close to an incident on the service: a page, an alert, a failure
  // rate, an outage, a spend cap, a deploy, a security probe.
  {
    name: 'dated service incident',
    re: near([String.raw`(?:${DATE}|\b\d\d-\d\d\.\.\d\d-\d\d\b)`, String.raw`(?:\bpaged\s+(?:prd|production|on-?call)\b|\balert\s+fired\b|\bfired\s+(?:a|the)\s+[\w-]+\s?alert\b|\b100%\s+failure\b|\boutage\b|\bevery\s+(?:\w+\s+){0,2}(?:in|on)\s+(?:prd|production)\s+(?:failed|returned)\b|\bblocked\s+every\s+(?:prd\s+)?release\b|\bUTC\s+(?:prd\s+)?deploy\b|\bspend\s+cap\b|\bout\s+of\s+(?:money|credits)\b|\bprober\b|\bfailed\s+unseen\b|\bafter\s+the\s+(?:morning\s+)?deploy\b)`], 'i'),
  },
  // A service-wide narrative without a date.
  {
    name: 'service incident',
    re: /\bkept\s+billable\b|\baround\s+the\s+clock\b[^.]{0,60}\binstance|\bcould\s+no\s+longer\s+scale\s+to\s+zero\b|\b20\d\d-\d\d-\d\d\s+prober\b|\bpaged\s+prd\b|\bfailed\s+unseen\b/i,
  },
]
// guard-block:end

function walk(dir: string, out: string[]): void {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIR.has(entry.name)) continue
    const p = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(p, out)
    else if (EXT.test(entry.name)) out.push(p)
  }
}

function files(): string[] {
  const out: string[] = []
  for (const d of DIRS) walk(path.join(ROOT, d), out)
  for (const f of ROOT_FILES) if (fs.existsSync(path.join(ROOT, f))) out.push(path.join(ROOT, f))
  return out
}

const MARKER = /^\s*(?:\/\/+|\/\*+|\*+\/?|#+:?|"""|\{\/\*)?\s*/
// The patterns and the invented samples of the two guard tests sit between
// these markers; only those blocks are not read. Their text is checked against
// the private values by no-private-values.test.ts.
const BLOCK_START = 'guard-block:start'
const BLOCK_END = 'guard-block:end'

/** Every line, markers stripped, outside the marked sample block. */
function proseLines(text: string): { line: number; text: string }[] {
  const out: { line: number; text: string }[] = []
  let samples = false
  text.split('\n').forEach((raw, i) => {
    if (raw.includes(BLOCK_START)) samples = true
    if (raw.includes(BLOCK_END)) samples = false
    if (samples || !raw.trim()) return
    out.push({ line: i + 1, text: raw.replace(MARKER, '') })
  })
  return out
}

// `python` is kept for callers that pass it; every line is read either way.
function findingsIn(text: string, _python = false): { line: number; rule: string }[] {
  const hits: { line: number; rule: string }[] = []
  const lines = proseLines(text)
  const listings = LISTING_FILE.test(text)
  lines.forEach((c, i) => {
    const next = lines[i + 1]
    const joined = next && next.line === c.line + 1 ? `${c.text} ${next.text}` : c.text
    for (const { name, re, listingsOnly } of RULES) {
      if (listingsOnly && !listings) continue
      if (re.test(c.text) || re.test(joined)) {
        hits.push({ line: c.line, rule: name })
        break
      }
    }
  })
  return hits
}

describe('no review outcomes or service incidents in the public tree', () => {
  it('catches the shapes it is meant to catch', () => {
    // guard-block:start
    const samples = [
      " * Pinterest's review (2026-01-14) approved boards:write,",
      '// the official app, approved by Raycast on\n// 2026-02-02.',
      ' * Slack approved `chat:write` on 2026-03-03, so a workspace',
      ' * (refused in review, so it stays off)',
      ' * Discord refused it twice (resubmission #101).',
      ' * the scope is still in LinkedIn\'s review (#202)',
      ' * `user.read` (awaiting Microsoft review)',
      ' * It is asked of everyone once Apple verifies it',
      ' * this tool shape is how the app review approved it',
      ' * the comment scopes sit behind App Review',
      ' * asked only of the review accounts',
      ' * Zapier\'s directory review is stricter than the rest',
      "  { name: 'example-directory', landingPath: '/', profileUrl: null, status: 'pending' },",
      ' * (boards_write is not approved yet, #11)',
      ' * (pins_read and pins_write were refused, asked only of staff)',
      ' * naming the permission in review in `scopes`',
      '  // took sign-in to a 100% failure rate in production on 2026-01-18.',
      ' *    generic `catch`. On 2026-02-20 that paged prd for a retry',
      '# p95 rose and fired a latency alert on 2026-03-30.',
      ' * every X post failed after the spend cap (2026-04-01)',
      ' * a key used by the 2026-05-05 prober',
      ' * kept billable instance time running all day',
      '  "message": "Meta has not approved this permission yet"',
    ]
    // guard-block:end
    for (const s of samples) expect(`${s} -> ${findingsIn(s).length > 0}`).toBe(`${s} -> true`)
  })

  it('leaves technical statements alone', () => {
    // guard-block:start
    const samples = [
      ' * `pages_read_user_content` (asked of everyone), answering as the Page',
      ' * Pinterest refuses a board with a duplicate name or an expired token.',
      ' * YouTube answers a 400 at publish when the video is too long (#3614).',
      ' * an app without TikTok\'s Direct Post permission is only offered SELF_ONLY.',
      ' * In a workspace that requires approval, a send that is not approved is held.',
      '// A new routine without a mode leaves drafts for approval (decided 2026-11-10, #2639).',
      ' * A platform outage fails every post an account had queued.',
      "  { id: 'post_1', status: 'pending' },",
    ]
    // guard-block:end
    for (const s of samples) expect(`${s} -> ${findingsIn(s).length}`).toBe(`${s} -> 0`)
  })

  it('finds none in the source, tests, scripts and strings', () => {
    const found: string[] = []
    for (const f of files()) {
      const text = fs.readFileSync(f, 'utf8')
      for (const h of findingsIn(text, f.endsWith('.py'))) found.push(`${path.relative(ROOT, f)}:${h.line} (${h.rule})`)
    }
    expect(found).toEqual([])
  })
})

export { findingsIn }
