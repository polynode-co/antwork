#!/usr/bin/env node
/**
 * Re-check the facts on antwork.io that go stale: competitor prices, the
 * vendor text the compare pages quote, the links they cite, GitHub star
 * counts, the official character limits behind platform-rules.json, and the
 * "checked on" dates the pages show, plus the prose facts listed in
 * `vendorFacts` (a competitor's license, plan quotas, platform list).
 *
 * Nothing is listed by hand that the content already says. A compare page
 * that links `https://buffer.com/pricing` and quotes "$5" on the same line is
 * a claim that buffer.com/pricing shows 5; the scan finds every such line, so
 * a new page is covered the day it ships. `facts.json` holds only what the
 * scan cannot know (numbers we derived, official limit sources, and the facts
 * no script can read, which an Orca bot checks instead).
 *
 * Usage:
 *   node scripts/content-facts/check.mjs --checks=daily     # prices, platform limits, checked-on dates
 *   node scripts/content-facts/check.mjs --checks=weekly    # everything, plus links, quotes, stars
 *   add --issues to open or update one GitHub issue per drifted fact (needs `gh` and GH_TOKEN)
 *   add --json=<file> to write the findings
 *
 * Exit code is 0 even when facts drifted: drift is reported as issues, not as
 * a failed run. It is 1 only when the checker itself breaks.
 *
 * Zero dependencies: it runs on a bare Node 20+ with no `npm ci`.
 */
import { readFileSync, readdirSync, statSync, writeFileSync, appendFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const config = JSON.parse(readFileSync(join(root, 'scripts/content-facts/facts.json'), 'utf8'))
const rules = JSON.parse(readFileSync(join(root, 'src/lib/platforms/common/platform-rules.json'), 'utf8'))

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=')
    return [k, v ?? true]
  }),
)
const mode = args.checks === 'weekly' ? 'weekly' : 'daily'
const today = new Date()
const REPO = process.env.GITHUB_REPOSITORY || 'polynode-co/antwork'
const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'

// ---------------------------------------------------------------- content scan

function walk(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...walk(p))
    else if (/\.mdx?$/.test(name)) out.push(p)
  }
  return out
}

const files = [
  ...config.scan.dirs.flatMap((d) => walk(join(root, d))),
  ...config.scan.files.map((f) => join(root, f)),
].map((abs) => {
  const text = readFileSync(abs, 'utf8')
  const lines = text.split('\n')
  // Frontmatter is YAML whose values are themselves quoted; the quote check skips it.
  let fmEnd = 0
  if (lines[0] === '---') fmEnd = lines.indexOf('---', 1) + 1
  return { path: relative(root, abs), lines, fmEnd, es: /\/es(\/|\.mdx$)/.test(abs) }
})

const URL_RE = /https?:\/\/[^\s)"'<>`\]]+/g
const cleanUrl = (u) => u.replace(/[.,;:]+$/, '')
const isOurs = (u) => /^https?:\/\/([a-z0-9-]+\.)?antwork\.io/i.test(u)
const isRawGitHub = (u) => new URL(u).hostname === 'raw.githubusercontent.com'
const isPricingUrl = (u) => /\/(pricing|plans|planes|precios)\/?$/i.test(u) && !config.pricing.notPricing.includes(u)

/** Prices quoted on a line: "$5", "$18.75", "€16", "29 $", "18,75 $", "1.250 $" (es thousands). */
function pricesIn(line, es) {
  const out = new Set()
  const num = (s) => {
    if (es) {
      if (/^\d{1,3}(\.\d{3})+$/.test(s)) return s.replace(/\./g, '')
      return s.replace(/\./g, '').replace(',', '.')
    }
    return s.replace(/,/g, '')
  }
  for (const m of line.matchAll(/[$€£]\s?(\d[\d,.]*\d|\d)/g)) out.add(num(m[1]))
  for (const m of line.matchAll(/(\d[\d,.]*\d|\d)\s?[$€£]/g)) out.add(num(m[1]))
  return [...out].map((n) => n.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1')).filter((n) => n !== '0')
}

// ---------------------------------------------------------------- fetching

const cache = new Map()
async function fetchPage(url) {
  if (cache.has(url)) return cache.get(url)
  const p = (async () => {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.9', accept: 'text/html,*/*' },
        redirect: 'follow',
        signal: AbortSignal.timeout(30_000),
      })
      const html = await res.text()
      const blocked =
        res.status === 403 || res.status === 429 || res.status >= 500 ||
        /cf-chl|challenge-platform|Just a moment\.\.\.|Access Denied|captcha/i.test(html.slice(0, 5000))
      return { status: res.status, html, text: blocked ? '' : toText(html), blocked, dead: res.status === 404 || res.status === 410 }
    } catch (error) {
      return { status: 0, html: '', text: '', blocked: true, dead: false, error: String(error) }
    }
  })()
  cache.set(url, p)
  return p
}

function toText(html) {
  return html
    .replace(/<script\b[\s\S]*?<\/script[^>]*>/gi, ' ')
    .replace(/<style\b[\s\S]*?<\/style[^>]*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&#36;|&dollar;/g, '$')
    .replace(/&euro;/g, '€')
    .replace(/&#x27;|&#39;|&rsquo;|&lsquo;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
}

/** Every number a pricing page shows, including split spans ("$ 25 30 .50") and data/JSON-LD prices. */
function numbersOn(page) {
  const out = new Set()
  const add = (s) => out.add(s.replace(/,/g, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''))
  for (const m of page.text.matchAll(/\d[\d,]*(?:\.\d+)?/g)) add(m[0])
  for (const m of page.text.matchAll(/(\d+) (\d+) ?\.(\d+)/g)) { add(`${m[1]}.${m[3]}`); add(`${m[2]}.${m[3]}`) }
  for (const m of page.html.matchAll(/data-[a-z-]+="(\d+(?:\.\d+)?)"/g)) add(m[1])
  for (const m of page.html.matchAll(/"(?:price|lowPrice|highPrice)"\s*:\s*"?(\d+(?:\.\d+)?)/g)) add(m[1])
  // We round cents away in prose ("$84 a month" for 84.15), so a whole price counts as shown.
  for (const n of [...out]) if (n.includes('.')) { out.add(String(Math.round(Number(n)))); out.add(String(Math.trunc(Number(n)))) }
  return out
}

async function pool(items, n, fn) {
  const out = []
  let i = 0
  await Promise.all(
    Array.from({ length: n }, async () => {
      while (i < items.length) {
        const j = i++
        out[j] = await fn(items[j])
      }
    }),
  )
  return out
}

// ---------------------------------------------------------------- checks

const findings = [] // { key, title, body }
const unreadable = new Map() // url -> { status, where: Set }

function noteUnreadable(url, page, where) {
  const u = unreadable.get(url) ?? { status: page.status || page.error, where: new Set() }
  where.forEach((w) => u.where.add(w))
  unreadable.set(url, u)
}

async function checkPrices() {
  const claims = new Map() // url -> [{ where, prices }]
  const add = (url, where, prices) => {
    if (!prices.length) return
    const list = claims.get(url) ?? []
    list.push({ where, prices })
    claims.set(url, list)
  }
  for (const f of files) {
    if (f.path.startsWith('content/blog/')) continue
    if (f.path.endsWith('.ts')) {
      // COMPETITOR_BILLING rows: the English billing string and its source.
      const text = f.lines.join('\n')
      for (const m of text.matchAll(/en: '([^']+)',[\s\S]*?source: '([^']+)'/g)) {
        const line = text.slice(0, m.index).split('\n').length
        add(m[2], `${f.path}:${line}`, pricesIn(m[1], false))
      }
      continue
    }
    f.lines.forEach((line, i) => {
      const urls = [...new Set((line.match(URL_RE) ?? []).map(cleanUrl))].filter(isPricingUrl)
      if (urls.length !== 1) return // a line citing two vendors' prices cannot say whose number is whose
      add(urls[0], `${f.path}:${i + 1}`, pricesIn(line, f.es))
    })
  }
  await pool([...claims.keys()], 6, async (url) => {
    const page = await fetchPage(url)
    const where = claims.get(url).map((c) => c.where)
    if (page.blocked || page.dead || !page.text) return noteUnreadable(url, page, where)
    const have = numbersOn(page)
    for (const d of config.pricing.derived[url] ?? []) have.add(d)
    const missing = new Map() // price -> where[]
    for (const c of claims.get(url)) for (const p of c.prices) if (!have.has(p)) missing.set(p, [...(missing.get(p) ?? []), c.where])
    if (!missing.size) return
    const host = new URL(url).hostname.replace(/^www\./, '')
    findings.push({
      key: `pricing:${url}`,
      title: `Content data drift: ${host} pricing`,
      body: [
        `[${url}](${url}) no longer shows these prices, which our pages quote while citing it:`,
        '',
        '| Price we quote | Where |',
        '|---|---|',
        ...[...missing].map(([p, w]) => `| ${p} | ${w.map((x) => `\`${x}\``).join('<br>')} |`),
        '',
        'Read the page, update every quoted figure (en and es), and move the page\'s "checked on" date. A number we compute from the page (seats × price) belongs in `pricing.derived` in `scripts/content-facts/facts.json`.',
      ].join('\n'),
    })
  })
}

async function checkPlatformLimits() {
  await pool(config.platformLimits, 4, async (p) => {
    const page = await fetchPage(p.source)
    const ours = p.rule.split('.').reduce((o, k) => o?.[k], rules)
    if (page.blocked || page.dead) return noteUnreadable(p.source, page, [`platform-rules.json ${p.rule}`])
    const raw = isRawGitHub(p.source) ? page.html : page.text
    const m = raw.match(new RegExp(p.pattern))
    if (m && Number(m[1].replace(/,/g, '')) === ours) return
    findings.push({
      key: `limit:${p.rule}`,
      title: `Content data drift: ${p.platform} limit (${p.rule})`,
      body: [
        `\`src/lib/platforms/common/platform-rules.json\` has \`${p.rule} = ${ours}\`.`,
        m
          ? `[The official source](${p.source}) now says **${m[1]}**.`
          : `[The official source](${p.source}) no longer matches \`${p.pattern}\`, so the limit could not be read: the page changed wording or moved.`,
        '',
        'If the limit changed: update platform-rules.json, run `node scripts/generate-platform-rules.mjs`, and search content/ and public/llms*.txt for the old number. If only the wording changed: update `pattern` in scripts/content-facts/facts.json.',
      ].join('\n'),
    })
  })
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

function checkDates() {
  const bySlug = new Map()
  for (const f of files) {
    if (!f.path.startsWith('content/compare/')) continue
    const body = f.lines.join('\n')
    const dates = []
    for (const m of body.matchAll(/(?:checked|Checked)(?: on)? \**(\d{1,2}) (\w+) (\d{4})/g)) {
      const mo = MONTHS.indexOf(m[2].toLowerCase())
      if (mo >= 0) dates.push(Date.UTC(+m[3], mo, +m[1]))
    }
    for (const m of body.matchAll(/(?:revisad|verificad|comprobad)[oa]s?(?: de nuevo| por última vez)? el \**(\d{1,2}) de (\w+) de (\d{4})/g)) {
      const mo = MESES.indexOf(m[2].toLowerCase())
      if (mo >= 0) dates.push(Date.UTC(+m[3], mo, +m[1]))
    }
    if (!dates.length) continue
    const slug = f.path.split('/').pop()
    const latest = Math.max(...dates)
    const prev = bySlug.get(slug)
    if (!prev || latest < prev.latest) bySlug.set(slug, { latest, path: f.path })
  }
  const billing = files.find((f) => f.path === 'src/lib/compare.ts')
  for (const m of billing.lines.join('\n').matchAll(/name: '([^']+)',[\s\S]*?checked: '(\d{4}-\d{2}-\d{2})'/g)) {
    bySlug.set(`compare.ts:${m[1]}`, { latest: Date.parse(`${m[2]}T00:00:00Z`), path: 'src/lib/compare.ts' })
  }
  for (const [slug, { latest, path }] of bySlug) {
    const days = Math.floor((today - latest) / 86_400_000)
    if (days <= config.staleAfterDays) continue
    const name = slug.replace(/\.mdx$/, '')
    findings.push({
      key: `stale:${name}`,
      title: `Content data drift: ${name} not re-checked in ${config.staleAfterDays} days`,
      body: [
        `\`${path}\` (and its other locale) says its facts were checked on ${new Date(latest).toISOString().slice(0, 10)}, ${days} days ago.`,
        '',
        'Re-read every cited vendor page, fix what moved, and update the "checked on" date in en and es. The price, quote and link checks run on their own, but only a person or the bot can confirm the prose still describes each product.',
      ].join('\n'),
    })
  }
}

async function checkLinks() {
  const where = new Map()
  for (const f of files) {
    f.lines.forEach((line, i) => {
      for (const raw of line.match(URL_RE) ?? []) {
        const u = cleanUrl(raw)
        if (isOurs(u) || config.links.ignore.some((re) => new RegExp(re).test(u))) continue
        where.set(u, [...(where.get(u) ?? []), `${f.path}:${i + 1}`])
      }
    })
  }
  const dead = []
  await pool([...where.keys()], 8, async (u) => {
    const page = await fetchPage(u)
    if (page.dead) dead.push(u)
  })
  if (!dead.length) return
  findings.push({
    key: 'links:dead',
    title: 'Content data drift: dead source links',
    body: [
      'These cited pages answer 404 or 410. Each is the source for a fact, so the fact needs a new source or a rewrite:',
      '',
      '| Link | Where |',
      '|---|---|',
      ...dead.sort().map((u) => `| ${u} | ${where.get(u).slice(0, 6).map((x) => `\`${x}\``).join('<br>')} |`),
    ].join('\n'),
  })
}

const norm = (s) =>
  s
    .toLowerCase()
    .replace(/[‘’`]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\\/g, '')
    .replace(/\s+/g, ' ')
    .trim()

async function checkQuotes() {
  const claims = new Map() // url -> Map(quote -> where[])
  for (const f of files) {
    // English pages only: the Spanish ones quote the same source words, or a translation of them.
    if (!f.path.endsWith('.mdx') || f.path.startsWith('content/blog/') || f.es) continue
    f.lines.forEach((line, i) => {
      // Table rows only: a row cites its vendor's page, so a quote in it is that page's words.
      // Prose often quotes one page and links another, which would read as drift.
      if (i < f.fmEnd || !line.startsWith('|')) return
      const urls = [...new Set((line.match(URL_RE) ?? []).map(cleanUrl))].filter((u) => !isOurs(u))
      if (urls.length !== 1 || config.quotes.skip.some((s) => urls[0].startsWith(s))) return
      for (const m of line.matchAll(/(?<!=)"([^"]{12,200})"|“([^”]{12,200})”/g)) {
        const q = m[1] ?? m[2]
        if (q.split(' ').length < 3 || /[{}<>[\]]|https?:/.test(q) || /[áéíóúñ¿¡]/i.test(q)) continue
        const map = claims.get(urls[0]) ?? new Map()
        map.set(q, [...(map.get(q) ?? []), `${f.path}:${i + 1}`])
        claims.set(urls[0], map)
      }
    })
  }
  const gone = [] // { url, quote, where }
  await pool([...claims.keys()], 8, async (url) => {
    const page = await fetchPage(url)
    if (page.blocked || page.dead) return
    let hay = norm(isRawGitHub(url) || /\.(md|json)$/.test(url) ? page.html : page.text)
    // A repository link is cited for its README; read the Markdown, which keeps the author's exact words.
    const repo = url.match(/^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/?$/)
    if (repo) hay += ' ' + norm((await fetchPage(`https://raw.githubusercontent.com/${repo[1]}/HEAD/README.md`)).html)
    // A JS-rendered page has almost no text; it cannot prove a quote gone.
    if (hay.length < 1500) return
    for (const [q, where] of claims.get(url)) if (!hay.includes(norm(q))) gone.push({ url, quote: q, where })
  })
  const byHost = new Map()
  for (const g of gone) {
    const host = new URL(g.url).hostname.replace(/^www\./, '')
    byHost.set(host, [...(byHost.get(host) ?? []), g])
  }
  for (const [host, list] of byHost) {
    findings.push({
      key: `quotes:${host}`,
      title: `Content data drift: quotes no longer on ${host}`,
      body: [
        `Our pages quote these words from ${host}, and the cited page no longer contains them. The vendor may have reworded the page (harmless) or changed the product (the claim is now wrong): read the page and either update the quote or rewrite the claim.`,
        '',
        '| Quote | Cited page | Where |',
        '|---|---|---|',
        ...list.map((g) => `| "${g.quote}" | ${g.url} | ${[...new Set(g.where)].slice(0, 4).map((x) => `\`${x}\``).join('<br>')} |`),
      ].join('\n'),
    })
  }
}

async function checkStars() {
  const claims = []
  for (const f of files) {
    f.lines.forEach((line, i) => {
      const repo = line.match(/github\.com\/([\w.-]+\/[\w.-]+)/)
      const star = line.match(/([\d.,]+)(k?) (?:GitHub )?(?:stars|estrellas)/i)
      if (!repo || !star) return
      const n = Number(star[1].replace(/[.,](?=\d{3}\b)/g, '').replace(',', '.')) * (star[2] ? 1000 : 1)
      claims.push({ repo: repo[1].replace(/\.git$/, ''), n, where: `${f.path}:${i + 1}` })
    })
  }
  for (const c of claims) {
    const res = await fetch(`https://api.github.com/repos/${c.repo}`, {
      headers: { accept: 'application/vnd.github+json', ...(process.env.GH_TOKEN ? { authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) },
    }).catch(() => null)
    if (!res?.ok) continue
    const { stargazers_count: now } = await res.json()
    if (Math.abs(now - c.n) / Math.max(c.n, 1) < 0.25) continue
    findings.push({
      key: `stars:${c.repo}`,
      title: `Content data drift: GitHub stars for ${c.repo}`,
      body: `\`${c.where}\` says ${c.n} stars; [${c.repo}](https://github.com/${c.repo}) has ${now} today. Update the count and the date it was read.`,
    })
  }
}

async function checkVendorFacts() {
  await pool(config.vendorFacts?.items ?? [], 4, async (v) => {
    const where = v.files ?? []
    // Issue keys are matched by `\S+` in syncIssues, so no spaces.
    const id = (v.repo ?? v.fact).toLowerCase().replace(/[^a-z0-9/.-]+/g, '-').replace(/^-|-$/g, '')
    if (v.repo) {
      const res = await fetch(`https://api.github.com/repos/${v.repo}`, {
        headers: { accept: 'application/vnd.github+json', ...(process.env.GH_TOKEN ? { authorization: `Bearer ${process.env.GH_TOKEN}` } : {}) },
      }).catch(() => null)
      if (!res?.ok) return
      const now = (await res.json()).license?.spdx_id ?? 'none'
      if (now === v.license) return
      findings.push({
        key: `vendor:${id}:license`,
        title: `Content data drift: ${v.fact}`,
        body: `Our pages say [${v.repo}](https://github.com/${v.repo}) is licensed ${v.license}; GitHub reports **${now}** today. Check the repository's LICENSE file and update ${where.map((w) => `\`${w}\``).join(', ')} (en and es).`,
      })
      return
    }
    const page = await fetchPage(v.source)
    if (page.blocked || page.dead) return noteUnreadable(v.source, page, where)
    const hay = page.text.toLowerCase()
    const gone = v.contains.filter((c) => !hay.includes(c.toLowerCase()))
    if (!gone.length) return
    findings.push({
      key: `vendor:${id}`,
      title: `Content data drift: ${v.fact}`,
      body: [
        `[${v.source}](${v.source}) no longer contains these phrases, which back a fact our pages state:`,
        '',
        ...gone.map((g) => `- "${g}"`),
        '',
        `Read the page, fix the fact in ${where.map((w) => `\`${w}\``).join(', ')} (en and es), and update \`vendorFacts\` in \`scripts/content-facts/facts.json\` to the page's new wording.`,
      ].join('\n'),
    })
  })
}

function reportUnreadable() {
  const listed = config.botCheck
    .map((b) => `| ${b.fact} | ${b.source} | ${b.why} |`)
  const dynamic = [...unreadable].map(([u, v]) => `| ${u} | ${v.status} | ${[...v.where].slice(0, 4).map((x) => `\`${x}\``).join('<br>')} |`)
  findings.push({
    key: 'unreadable',
    title: 'Content data drift: sources the checker cannot read',
    quiet: true,
    body: [
      'The scheduled check cannot read these sources from GitHub Actions, so a person or the Orca bot (with a browser) has to check them. Close nothing here by hand: the next run rewrites this list.',
      '',
      '### Facts that always need a browser',
      '',
      '| Fact | Source | Why |',
      '|---|---|---|',
      ...listed,
      '',
      '### Pages the last run could not read',
      '',
      dynamic.length ? '| Page | Answer | Facts citing it |\n|---|---|---|\n' + dynamic.join('\n') : 'None.',
    ].join('\n'),
  })
}

// ---------------------------------------------------------------- issues

function gh(argv, input) {
  return execFileSync('gh', argv, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'] })
}

function syncIssues() {
  const open = JSON.parse(
    gh(['issue', 'list', '-R', REPO, '--state', 'open', '--label', 'task', '--search', 'Content data drift in:title', '--limit', '200', '--json', 'number,title,body']),
  )
  const stamp = `\n\n<sub>Found by \`scripts/content-facts/check.mjs\` (${mode} run, ${today.toISOString().slice(0, 10)}).</sub>`
  for (const f of findings) {
    const marker = `<!-- content-facts:${f.key} -->`
    const body = `${marker}\n${f.body}${stamp}`
    const existing = open.find((i) => i.body?.includes(marker))
    if (existing) {
      const strip = (b) => b.replace(/\n\n<sub>Found by[\s\S]*$/, '')
      if (strip(existing.body) !== strip(body)) gh(['issue', 'edit', String(existing.number), '-R', REPO, '--body-file', '-'], body)
      console.log(`updated #${existing.number} ${f.title}`)
    } else {
      gh(['issue', 'create', '-R', REPO, '--title', f.title, '--label', 'task', '--body-file', '-'], body)
      console.log(`opened ${f.title}`)
    }
  }
  // A drift issue whose fact is back in line closes itself, so the list of open ones stays true.
  const keys = new Set(findings.map((f) => f.key))
  const ran = new Set(['pricing', 'limit', 'stale', 'unreadable', ...(mode === 'weekly' ? ['links', 'quotes', 'stars', 'vendor'] : [])])
  for (const i of open) {
    const key = i.body?.match(/<!-- content-facts:(\S+) -->/)?.[1]
    if (!key || keys.has(key) || !ran.has(key.split(':')[0])) continue
    if (key === 'unreadable' && mode !== 'weekly') continue
    gh(['issue', 'close', String(i.number), '-R', REPO, '--comment', `The ${mode} content check on ${today.toISOString().slice(0, 10)} found this fact back in line with its source.`])
    console.log(`closed #${i.number} ${i.title}`)
  }
}

// ---------------------------------------------------------------- main

await checkPrices()
await checkPlatformLimits()
checkDates()
if (mode === 'weekly') {
  await checkLinks()
  await checkQuotes()
  await checkStars()
  await checkVendorFacts()
  reportUnreadable()
}

const loud = findings.filter((f) => !f.quiet)
const summary = [
  `## Content facts (${mode})`,
  '',
  loud.length ? loud.map((f) => `- ${f.title}`).join('\n') : 'Every checked fact matches its source.',
  '',
  unreadable.size ? `${unreadable.size} source(s) could not be read from this runner: ${[...unreadable.keys()].join(', ')}` : '',
].join('\n')
console.log(summary)
for (const f of findings) console.log(`\n### ${f.title}\n${f.body}`)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n')
if (args.json) writeFileSync(args.json, JSON.stringify({ mode, findings, unreadable: [...unreadable.keys()] }, null, 2))
if (args.issues) syncIssues()
