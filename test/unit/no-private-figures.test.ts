/**
 * Rule 1 of AGENTS.md, enforced: no usage, traffic, cost or cohort figures in
 * code, comments, strings or test titles.
 *
 * The repository is public. A line that explains a change by how many people
 * it touched, how a page ranks, what a funnel lost or what a bill came to
 * publishes the product's scale. Say what the code does and why; the numbers
 * belong in the private analytics.
 *
 * The rules match shapes, never remembered values: a count next to a word for
 * people or traffic, a share, a rate, a ranking, a measurement window, a usage
 * claim in words. Every sample below is invented. A line that trips a rule by
 * accident (a limit, a fixture, a public price) is reworded, so there is no
 * allow list. This file reads itself too, except for its marked pattern and
 * sample blocks.
 */
import fs from 'fs'
import path from 'path'

const ROOT = process.cwd()

const DIRS = [
  'src',
  'test',
  'scripts',
  'packages',
  'integrations',
  'agent-service/app',
  'agent-service/tests',
  'agent-service/scripts',
]
const ROOT_FILES = ['next.config.mjs', 'next-sitemap.config.js', 'middleware.ts', 'firestore.rules', 'storage.rules', 'AGENTS.md', 'README.md', 'CONTRIBUTING.md', 'SECURITY.md', 'jest.config.js', 'jest.setup.js', '.env.example', 'dev.sh']
const EXT = /\.(ts|tsx|js|mjs|cjs|py|sh)$/
const SKIP_DIR = new Set(['node_modules', '.next', 'dist', 'build', '__pycache__', '.venv', 'coverage'])

// Words for who a figure counts, and for what a usage or traffic figure counts.
const WHO = String.raw`(?:sign-?ups?|sign\s+ups|signups|signed[- ]up\s+users|users|people|persons|visitors|customers|payers|paying\s+(?:users|customers|people)|subscribers|readers|members|founders|agencies)`
const WHAT = String.raw`(?:${WHO}|paying|conversations|calls|sessions|events|refusals|rejections|failures|responses|requests|connects|drafts|emails|clicks|impressions|activity|installs)`
const USAGE = String.raw`(?:${WHO}|accounts|workspaces|installs|URLs|urls|indexed|queries|clicks|impressions|visits|pageviews|cohort)`
// A number: digits that do not end on the comma or period after them.
const N = String.raw`\d(?:[\d,.]*\d)?\+?`
// A count worth hiding starts at 2: one of anything is an anecdote, not a figure.
const N2 = String.raw`(?:[2-9]|[1-9][\d,.]*\d)\+?`
const WORDNUM = String.raw`(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|forty|fifty|a\s+hundred|hundreds|thousands|dozens)`
const MONTH = String.raw`(?:January|February|March|April|May|June|July|August|September|October|November|December)`
const DATE = String.raw`(?:20\d\d-\d\d(?:-\d\d)?|${MONTH}\s+20\d\d)`
// The product's own prd or production, which turns a count into a usage figure.
const PRD = String.raw`(?:prd|production)`

// guard-block:start
const FIGURES: { name: string; re: RegExp }[] = [
  // A count of people: digits, then up to two words, then a word for people.
  { name: 'count of people', re: new RegExp(String.raw`(?:^|[^\w.$#/-])~?${N2}\s+(?!(?:MB|KB|GB|TB|ms|px|chars?|characters|seconds|minutes|hours|days|weeks|months)\b)(?:(?!of\b|in\b|per\b)[a-z][\w'-]*\s+){0,2}?(?:of\s+)?${WHO}\b`, 'i') },
  // An approximate count of something the product measures: a tilde before the number.
  { name: 'approximate count', re: new RegExp(String.raw`(?:^|[\s(])~\s?${N}\s+(?:[a-z][\w'-]*\s+){0,2}?${USAGE}\b|\(~\s?${N}\s+on\b`, 'i') },
  // N of M, N in M, N out of M, with what the figure counts.
  { name: 'ratio', re: new RegExp(String.raw`(?:^|[^\w.$#/-])${N}\s+(?:times\s+)?(?:of|in|out\s+of)\s+(?:the\s+)?${N}\s+(?:(?:\S+\s+){0,3}?${WHAT}\b|who\b)`, 'i') },
  // A percentage of people, traffic or activity, a percentage drop, a click-through rate.
  { name: 'share', re: new RegExp(String.raw`\d+(?:\.\d+)?\s?%\s+of\s+(?:all\s+|the\s+)?(?:\S+\s+){0,2}?(?:${WHAT}|traffic|everything|visitors|the\s+bill)\b|~?\d+(?:\.\d+)?\s?%\s+(?:drop|decline|fall|loss|lift|increase|conversion|CTR|click-through)\b|\b\d+(?:\.\d+)?%\s+CTR\b`, 'i') },
  // A fraction in words of people, of a bill or of traffic.
  { name: 'fraction', re: new RegExp(String.raw`\b(?:a\s+third|a\s+quarter|a\s+fifth|a\s+sixth|an?\s+eighth|a\s+tenth|two\s+thirds|three\s+quarters|half)\s+of\s+(?:the\s+|all\s+|our\s+)?(?:[\w-]+\s+){0,3}?(?:${WHO}|bill|spend|traffic|impressions|clicks|calls)\b|\b(?:\d+(?:st|nd|rd|th)|sixth|fifth|tenth)\s+of\s+the\s+bill\b`, 'i') },
  // A rate: N things a day, week or month, or N a week on its own.
  { name: 'rate', re: new RegExp(String.raw`${N}(?:\s*-\s*${N})?\s+(?:[a-z]+\s+)?(?:${WHO}|visits|sessions|pageviews|sign-?ups|installs|connects)\s+(?:a|per|each)\s+(?:day|week|month)\b|(?:^|[\s(~])${N2}\s+(?:a|per)\s+week\b|visits\s*\/\s*month|\b[1-9](?:[\d,]*\d)?\s+impressions\s+(?:at|in|over)\b`, 'i') },
  // The size of the product's database or of one workspace.
  { name: 'database size', re: new RegExp(String.raw`${N}\s*[kKM]?-doc\b|database\b[^.\n]{0,40}?\b${N}\s*[kKM]?\s+(?:docs|documents)\b|\b(?:median|largest|biggest)\s+(?:active\s+)?workspace\b`, 'i') },
  // Volumes of events, calls, requests, sends, log entries, refusals or rejections.
  { name: 'event volume', re: new RegExp(String.raw`(?:^|[^\w.$#/-])\d{1,3}(?:,\d{3})+\s+(?:\w+\s+)?(?:pageviews|page\s+views|events|sends|calls|requests)\b|(?:^|[^\w.$#/-])\d{3,}\s+(?:\w+\s+)?(?:pageviews|page\s+views|sends)\b|(?:^|[^\w.$#/-])~?\d[\d,]*\s+(?:\w+\s+){0,2}?(?:refusals|rejections)\b|(?:^|[^\w.$#/-])~?\d[\d,]*\s+(?:calls\s+(?:to|in|on|per)\b|log\s+entries\b|(?:\w+\s+)?entries\s+in\s+${PRD}\b)|\bat\s+(?:${MONTH}|last\s+month's|this\s+month's)\s+(?:volume|traffic|rate)\b`, 'i') },
  // Post volumes in production, or posts per window.
  { name: 'post volume', re: new RegExp(String.raw`(?<![\d-])${N}\s+(?:${PRD}|committed)\s+(?:posts|workspaces|accounts|users|documents|rows)\b|\b${N}\s+(?:\w+\s+)?posts\s+in\s+(?:a|one|two|three|\d+)\s+(?:hour|hours|day|days|week|weeks)\b|\b${PRD}\s+(?:logged|held|showed|carried|had|saw)\s+${N}\b`, 'i') },
  // Billed compute, instance ceilings and time.
  { name: 'billing', re: /\b\d[\d.,]*\s*instance-hours\b|\bbillable\s+instance\s+time\b|\bceiling\s+of\s+(?:\w+|\d+)\s+instances\b/i },
  // A count written as a word: "<number word> of the <people>", "<number word> <qualified> accounts".
  { name: 'count in words', re: new RegExp(String.raw`\b${WORDNUM}\s+(?:of\s+(?:the|our|those)\s+)(?:\w+\s+)?${WHO}\b|\b${WORDNUM}\s+(?:of\s+)?(?:(?:${PRD}|external|real|identified|paying)\s+)+(?:${WHO}|accounts|workspaces|posts|signups)\b|\b(?:hundreds|thousands|dozens)\s+of\s+(?:\w+\s+)?(?:calls|${WHO}|signups|sign-ups|accounts|workspaces)\b`, 'i') },
  // A share in words of people or of production things.
  { name: 'share in words', re: new RegExp(String.raw`(?<!\bthe\s)\b(?:half|most|the\s+majority|a\s+minority|a\s+(?:large|small|visible|big)\s+share|nearly\s+(?:all|every|half)|almost\s+(?:all|every|nobody|none|everyone|no\s+one)|nobody|no\s+one|everyone)\s+(?:of\s+(?:the|our|those|these|all|them)\s+)?(?!(?:loyal|engaged|active|important|relevant|recent|valuable|likely|loved)\b)(?:(?!of\b|who\b)[\w'-]+\s+){0,2}?(?:${WHO}|sign-?ups?|signups|${PRD}\s+\w+|external\s+\w+)\b`, 'i') },
  // "N of them" or "half of those" in a sentence about people or production.
  { name: 'N of them', re: new RegExp(String.raw`^(?=.*\b(?:${PRD}|sign-?ups?|signups|users|people|customers|visitors|persons)\b).*\b(?:half|a\s+third|a\s+quarter|most|more\s+than\s+half|${N2}|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+of\s+(?:them|those)\b`, 'i') },
  // A cohort's behaviour in words.
  { name: 'share of a cohort', re: new RegExp(String.raw`^(?=.*\b(?:${PRD}|sign-?ups?|signups|users|people|customers|visitors|persons|cohort)\b).*\b(?:half|most|the\s+majority|nearly\s+all|almost\s+all|almost\s+none|almost\s+nobody|nobody|none)\s+(?:of\s+(?:them|those)\s+)?(?:never|did|didn't|had|were|was|got|came|stopped|connected|signed|published|clicked|left|opened|reached|carried|ended|scheduled|used|returned)\b`, 'i') },
  // A count of accounts or people in production.
  { name: 'count in production', re: new RegExp(String.raw`^(?=.*\b${PRD}\b).*(?<![\w.$#/:-])(?:three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fifteen|twenty|thirty|dozens|hundreds|thousands|[3-9]|[1-9]\d+)\s+(?:[a-z]+\s+){0,2}?(?:${WHO}|accounts|workspaces|signups|rows|documents)\b`, 'i') },
  // Calls per conversation.
  { name: 'per conversation', re: /\b(?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:\w+\s+)?calls\s+(?:a|per)\s+conversation\b/i },
  // A measurement window: N days to a date, a date range, N days of production data.
  { name: 'measured window', re: new RegExp(String.raw`\b(?:\d+|a|one|two|three|four|six|twelve)\s+(?:days?|weeks?|months?)\s+to\s+20\d\d-\d\d|\bweeks?\s+to\s+20\d\d-\d\d|\b\d+\s+days\s+of\s+${PRD}\b|\b(?:\d+|three|four|five|seven|fourteen|thirty|sixty|ninety)\s+days\s+of\s+(?:measured|external|real)\b|\bmeasured\s+(?:\S+\s+){0,3}?over\s+\d+\s+days\b|^(?!.*\boffer\b)(?=.*\b(?:every|all|most|nobody|none|users|people|sign-?ups|signups|intents|cohort|visitors|sessions)\b).*\b20\d\d-\d\d-\d\d\s*(?:\.\.|–|—|to)\s*(?:20\d\d-)?\d\d-\d\d\b|\b(?:from|between)\s+${DATE}\s+(?:to|and|until)\s+${DATE}\b`, 'i') },
  // A share word opening a sentence about people or usage.
  { name: 'share opening a sentence', re: new RegExp(String.raw`(?:^|[.;:]\s+|^\s*(?:\/\/+|\*|#)\s*)(?:Half|Most|Many|Few|Nearly\s+all|Almost\s+all|Almost\s+no(?:body|one)?|A\s+third|A\s+quarter|Two\s+thirds)\s+(?:of\s+)?(?:the\s+)?(?:(?!of\b)[\w'-]+\s+){0,2}?(?:${WHO}|sign-?ups?|signups|accounts|workspaces|connects|connections|traffic|clicks|impressions|calls|requests|sessions|opens|who|in\s+this\s+group)\b`, 'i') },
  // Usage, ranking or reach in words.
  { name: 'usage in words', re: new RegExp(String.raw`\b(?:most|least)\s+(?:connected|used|popular|common|frequent|requested|visited|installed|clicked)\s+(?:\w+\s+)?(?:network|platform|client|AI|failure|cause|error|reason|refusal|path|way|page|tool|feature|integration|connector|source|plan|query|search)s?\b|\bsingle\s+most\s+(?:common|frequent|used|connected|popular)\b|\bby\s+a\s+distance\b|\bby\s+far\s+the\b|\bno\s+(?:user|one|customer|account|workspace)\s+has\b|\bnobody\s+(?:has\s+|had\s+)?(?:ever\s+)?(?:uses|used|connected|searche[sd])\b|\bnobody\s+has\s+ever\b|\bno\s+one\s+(?:has\s+)?ever\b|\bno\s+(?:user|customer|account|workspace|one)\s+has\s+(?:ever\s+)?(?:connected|used|signed|published|paid|opened)\b|\bso\s+far\b[^.\n]{0,40}\b(?:users|customers|sign-?ups|signups)\b|\balmost\s+(?:nobody|no\s+one)\b|\bnearly\s+every(?:one|body)?\s+(?:workspace|account|user|sign-?up|person|visitor|notice|post)s?\b|\b(?:most|all|essentially\s+all|almost\s+all)\s+of\s+the\s+(?:traffic|impressions|clicks|visits|sign-?ups|signups)\b|\bfar\s+ahead\s+(?:of|then)\b|\b(?:rarely|seldom)\s+(?:opened|clicked|used|visited)\b|\bdrew\s+(?:few|little|no)\s+(?:clicks|visitors|traffic)\b|\b(?:best|worst)[- ]converting\b|\bconverts?\s+(?:best|well|poorly|better)\b|\btop\s+loss\b|\bwho\s+actually\s+(?:signs?\s+up|connects?|pays?)\b|\bsized\s+(?:and\s+ordered\s+)?by\s+who\b|\bsign-?ups?\s+(?:now\s+)?come\s+from\b|\bhandful\s+of\s+(?:comps|deals|customers|users|partners|paying)\b|\bmany\s+(?:times\s+)?a\s+day\b|\bhardly\s+any(?:one|body)?\b|\bbarely\s+any\b|\ba\s+(?:large|small|visible|big|tiny|growing)\s+share\s+of\b`, 'i') },
  // Production quantities in words.
  { name: 'quantity of production things', re: new RegExp(String.raw`\b(?:many|most|few|nobody|almost\s+nobody|half)\s+(?:of\s+(?:the|our|those)\s+)?${PRD}\s+(?:calls|users|accounts|workspaces|posts|connections|sessions|events|entries|requests|documents)\b|^(?=.*\b${PRD}\b).*\b(?:many|most|few)\s+(?:expired\s+)?(?:${WHO}|accounts|tokens|connections|calls|entries|connects)\b(?!\s+(?:a|per)\s+(?:day|call))`, 'i') },
  // The site's own search standing: positions, indexed counts, Search Console state.
  { name: 'search standing', re: /\branked\s+in\s+the\s+\w+ies\b|\b(?:average|avg\.?)\s+position\s+~?\d|\bat\s+position\s+~?\d+\.\d|\bposition\s+~\d|\bsat\s+at\s+~?\d+\s*[-–]\s*\d+\b|\bfirst-page\s+position\b|\bpage\s+(?:two|three|four)\s+or\s+later\b|\b(?:Search\s+Console|GSC)\b[^.\n]{0,80}\b(?:indexed|crawled|position|impressions?|clicks?|quer(?:y|ies)|rank\w*|reported|listed|flagged|showed|shows|drew)\b|\bcrawled[\s,-]+(?:currently\s+)?not\s+indexed\b|\b~?\d[\d,]*\s+indexed\s+(?:\w+\s+)?(?:URLs|pages)\b/i },
  // A series of counts or a before-and-after of a count.
  { name: 'series of counts', re: /\bwere\s+\d+,\s*\d+,\s*\d+|\bread\s+\d+\s*(?:→|->)\s*\d+\b|\b(?:two|three|four|five|six|seven|eight|nine|ten|eleven|\d+)\s+(?:zero-weeks|zero\s+weeks)\b/i },
  // People who often never do something.
  { name: 'rarity in words', re: new RegExp(String.raw`\b(?:${WHO}|sign-?ups?|signups)\b[^.]{0,80}?\b(?:often|usually|mostly|rarely)\s+never\b`, 'i') },
  // Revenue, a share of a bill, a third party's bill running out.
  { name: 'revenue and spend', re: new RegExp(String.raw`\b(?:MRR|ARR|revenue)\b[^.\n]{0,24}?[$€£]\s?\d|[$€£]\s?${N}\s*[kKM]?\s+(?:MRR|ARR|in\s+revenue|of\s+revenue)\b|[$€£]\s?${N}\s+of\s+(?:a|the)\s+[$€£]|\bout\s+of\s+(?:money|credits?|funds)\s+for\s+the\s+month\b|\bquota\s+increase\s+(?:is\s+)?pending\b|\b(?:no|first|only|our|few|many|several|\d+)\s+paying\s+customers\b`, 'i') },
  // Latency percentiles and error baselines measured in production.
  { name: 'production latency', re: /\bp(?:50|90|95|99)\b[^.\n]{0,40}?~?\d[\d.,]*\s?(?:ms|s|seconds|milliseconds)\b|\b(?:5xx|error)\s+baseline\b|\bworst\s+hour\b/i },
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

// Comment markers and indentation, so a figure wrapped across two comment
// lines reads as the sentence it is.
const COMMENT = /^\s*(?:\/\/|\/\*|\*|#)/
const CODE = /[=;{}()[\]]/
const MARKER = /^\s*(?:\/\/+|\/\*+|\*+\/?|#+:?|"""|\{\/\*)?\s*/
// The patterns and the invented samples of the two guard tests sit between
// these markers; only those blocks are not read. Their text is checked against
// the private values by no-private-values.test.ts.
const BLOCK_START = 'guard-block:start'
const BLOCK_END = 'guard-block:end'

function figuresIn(text: string): { line: number; rule: string }[] {
  const hits: { line: number; rule: string }[] = []
  const lines = text.split('\n')
  let samples = false
  lines.forEach((line, i) => {
    if (line.includes(BLOCK_START)) samples = true
    if (line.includes(BLOCK_END)) samples = false
    if (samples) return
    const next = lines[i + 1] ?? ''
    // Join only prose: the next line is a comment, or neither line is code.
    const prose = COMMENT.test(next) || (!CODE.test(line) && !CODE.test(next))
    const joined = prose ? `${line} ${next.replace(MARKER, '')}` : line
    for (const { name, re } of FIGURES) {
      if (re.test(line) || re.test(joined)) {
        hits.push({ line: i + 1, rule: name })
        break
      }
    }
  })
  return hits
}

describe('no private figures in the public tree', () => {
  it('catches the shapes it is meant to catch', () => {
    // guard-block:start
    const samples = [
      '// In prd, 4 of the 19 sign-ups linked a client',
      '# 23 people in the 10 days to the end of the quarter',
      ' * converts (~13% of visitors registered)',
      ' * and about a third of trial users have no avatar',
      ' * Normal traffic is 2-9 people a day',
      ' * against a ~7,000-doc database',
      '// MRR of $3,400 at the end of the quarter',
      '// 11 of 60 who left had a trial',
      '// the reads were ~$5 of a $40 cycle',
      ' * Nine of the sign-ups in one week came from these pages',
      ' * 25 production posts carry no field',
      ' * One account published 18 X posts in two days',
      ' * went from 0.02 instance-hours/day to more',
      '    // prd logged 6 in a month',
      '// 70 impressions in 9 days at position 4.4',
      ' * Of the sign-ups who linked a client, half never made a call',
      ' * nearly every visitor that hit the timeout retried',
      ' * people who joined that week, and half of them never returned',
      ' * so production reached seven expired Pinterest accounts',
      ' * people sent hundreds of list_posts calls in a week',
      ' * agents averaged 3.2 calls a conversation',
      ' * every new account went quiet (four in the 10 days to 2026-01-05)',
      ' * Set from 45 days of prd data',
      ' * Half of sign-ups only ever use the web app',
      ' * a weekly count (1 call to `list_posts` per day, 333 calls to `get_post` on a day)',
      ' * there were ~12 refusals that month',
      ' * staff made up a big share of the tracked traffic',
      ' * Almost nobody opens it, which is why a hook works',
      ' * the old title ranked in the forties',
      ' * report counts, 14 days to 2026-02-03',
      ' * counts over the 8 weeks to 2026-03-04 were 4, 2, 2, 0',
      ' * and hardly anyone pressed it',
      ' * users who asked for a link often never opened it',
      ' * on the old cohort (~300 on the import)',
      ' * Sign-ups that never made a call: 15 a week.',
      ' * posts due per run at March volume',
      ' * where the page sat at 41-55 for the query',
      ' * a 9 rejections in 3 days pattern on one network',
      ' * an ~60% drop between two pages',
      ' * the median workspace publishes a few posts',
      ' * reads are about a fifth of the bill',
      ' * Hourly p95 is ~300ms; the worst hour was slower',
      ' * Every upload failed from 2026-01-02 to 2026-01-20',
      ' * Ordered from the most connected network to the least',
      ' * Instagram leads, by a distance',
      ' * no user has connected through it so far',
      ' * Search Console listed the page as crawled, not indexed',
      ' * Consolidate the ~90 indexed archive URLs',
      ' * our API account ran out of money for the month',
      ' * the best-converting page of the cluster',
      ' * the content pages are sized by who actually signs up',
      ' * a handful of comps exist',
      ' * the server turned it into a 500, many times a day',
      ' * window 2026-02-01..02-14 of agent intents',
    ]
    // guard-block:end
    for (const s of samples) expect(`${s} -> ${figuresIn(s).length > 0}`).toBe(`${s} -> true`)
  })

  it('leaves ordinary numbers alone', () => {
    // guard-block:start
    const samples = [
      'const limit = 25 // posts per call',
      '// 2 of 4 retries, 300ms apart',
      "it('waits 5 seconds when the visitor does nothing', () => {",
      ' * Free covers 2 social accounts; Pro covers 5.',
      ' * Most posts one account may publish in a day.',
      ' * Every one of these dialogs asks to confirm a deletion.',
      ' * Two of these check ORDER rather than presence.',
      ' * half the settings the caller asked for',
      ' * Many networks refuse a link in the first comment.',
      ' * the 54 `logger.warning` calls were worse off still',
      ' * Few platforms let an app edit a published post.',
      ' * one read at three days, when an X post has had nearly all the engagement',
      ' * Measured 85 -> 64 at 1512px; 24 is the ceiling',
      ' * scheduling 30 days ahead, up to 2026-12-31',
      ' * Retries 3 times, then gives up.',
    ]
    // guard-block:end
    for (const s of samples) expect(`${s} -> ${figuresIn(s).length}`).toBe(`${s} -> 0`)
  })

  it('finds none in the source, tests, scripts and strings', () => {
    const found: string[] = []
    for (const f of files()) {
      const text = fs.readFileSync(f, 'utf8')
      for (const h of figuresIn(text)) found.push(`${path.relative(ROOT, f)}:${h.line} (${h.rule})`)
    }
    expect(found).toEqual([])
  })
})

export { figuresIn }
