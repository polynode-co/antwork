#!/usr/bin/env node
/**
 * Fill a LOCAL EMULATOR workspace with a believable brand, so every workspace
 * page can be looked at with data in it: Home, Compose, Calendar, Posts,
 * Media, Analytics, Connections and the account pages.
 *
 * The brand is "Nighthawk Pizza", the same one the Pencil frames and the
 * landing use, so a page and its design can be compared side by side:
 *
 *   - seven connected accounts, LinkedIn among them needing a reconnect;
 *   - six months of published posts with metrics (link clicks, profile visits,
 *     follows, saves and watch time where the platform reports them), plus the
 *     daily readings the analytics charts are drawn from (`post_metric_snapshots`);
 *   - a daily follower count per account (`account_metric_snapshots`);
 *   - the next two weeks scheduled, with two empty days left this week, a
 *     launch campaign across four accounts and a drafted campaign after it;
 *   - one failed post, a mix of posts made by an agent, the web app and the API;
 *   - a media library, and Claude and ChatGPT connected as AI clients.
 *
 * Emulator only. It talks to the Firestore and Auth emulators over REST with
 * the emulator's `owner` token, and refuses to run without them, so it cannot
 * write to a real project. Every document carries `seededAt`; `--clean`
 * removes exactly those.
 *
 * The user has to exist first: start `npm run dev:emu`, sign in once with the
 * email you want, then:
 *
 *   npm run dev:emu:seed -- --email=demo@nighthawk.test
 *   npm run dev:emu:seed -- --email=demo@nighthawk.test --clean
 */

import { createRequire } from 'node:module'

const { PROJECT } = createRequire(import.meta.url)('./lib/emulators.js')
const FIRESTORE = 'http://127.0.0.1:8637'
const AUTH = 'http://127.0.0.1:9099'
const BASE = `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents`
const HEADERS = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }

const args = process.argv.slice(2)
const value = (name) => args.find((a) => a.startsWith(`--${name}=`))?.split('=').slice(1).join('=') ?? null
const EMAIL = value('email')
const CLEAN = args.includes('--clean')

if (!EMAIL) {
  console.error('Missing --email=<the address you signed in with>')
  process.exit(1)
}

async function api(path, init = {}, base = BASE) {
  const res = await fetch(`${base}${path}`, { ...init, headers: HEADERS })
  if (!res.ok) throw new Error(`${res.status} ${path}: ${(await res.text()).slice(0, 300)}`)
  return res.json()
}

/* --------------------------------------------------------------------------
 * Firestore REST values
 * ------------------------------------------------------------------------ */

const S = (v) => ({ stringValue: String(v) })
const I = (v) => ({ integerValue: String(Math.round(v)) })
const B = (v) => ({ booleanValue: Boolean(v) })
const T = (d) => ({ timestampValue: d.toISOString() })
const N = () => ({ nullValue: null })
const M = (fields) => ({ mapValue: { fields } })
const A = (values) => ({ arrayValue: { values } })

/** Upsert: a PATCH with no mask replaces the document, or creates it. */
const put = (collection, id, fields) =>
  api(`/${collection}/${id}`, { method: 'PATCH', body: JSON.stringify({ fields }) })

/* --------------------------------------------------------------------------
 * Deterministic randomness, so a re-run writes the same brand
 * ------------------------------------------------------------------------ */

function rng(seed) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const rand = rng(20261020)
const between = (lo, hi) => lo + rand() * (hi - lo)
const pick = (xs) => xs[Math.floor(rand() * xs.length)]

/* --------------------------------------------------------------------------
 * The brand
 * ------------------------------------------------------------------------ */

const ACCOUNTS = [
  { platform: 'instagram', name: 'Nighthawk Pizza', handle: 'nighthawkpizza', type: 'organization' },
  { platform: 'tiktok', name: 'Nighthawk Pizza', handle: 'nighthawk.pizza', type: 'organization' },
  { platform: 'facebook', name: 'Nighthawk Pizza', handle: 'nighthawkpizza', type: 'page' },
  { platform: 'x', name: 'Nighthawk Pizza', handle: 'nighthawkpz', type: 'organization' },
  { platform: 'threads', name: 'Nighthawk Pizza', handle: 'nighthawkpizza', type: 'organization' },
  { platform: 'linkedin', name: 'Nighthawk Pizza', handle: 'nighthawk-pizza', type: 'organization', health: 'needs_reconnection' },
  { platform: 'youtube', name: 'Nighthawk Pizza', handle: 'nighthawkpizza', type: 'organization' },
]
const accountId = (platform) => `seed-${platform}`

/** Photos and the brand's own launch visual. Remote photos are Unsplash. */
const unsplash = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=1080&q=80`
const MEDIA = [
  { name: 'bites-launch.png', url: '/branded-visual-bold.png', size: 1_184_000 },
  { name: 'hot-honey-slice.jpg', url: unsplash('1710102349455-9f672a905d62'), size: 412_000 },
  { name: 'dough-4am.jpg', url: unsplash('1684513197561-2351b2e56e08'), size: 388_000 },
  { name: 'oven-900.jpg', url: unsplash('1558540319-ed1fad505fbf'), size: 455_000 },
  { name: 'box-fold.jpg', url: unsplash('1586464635366-fdb34f7c14ac'), size: 301_000 },
  { name: 'shop-front-night.jpg', url: unsplash('1675624965647-eabd4a1e2cd2'), size: 520_000 },
  { name: 'pepperoni-overhead.jpg', url: unsplash('1589148753554-b4bd9db83fa2'), size: 366_000 },
  { name: 'night-shift.jpg', url: unsplash('1771574206309-eda78f8afd03'), size: 298_000 },
]
const mediaPool = MEDIA.slice(1).map((m) => m.url)

const COPY = {
  instagram: [
    'Hot honey, from jar to slice. Friday this is on the menu.',
    'Dough day. 48 hours, no shortcuts.',
    'Oven at 900°. Ninety seconds a pizza.',
    '4am. The first dough of the day.',
    'Which sauce should we pour next? Vote in the comments.',
    'Nduja, mozzarella, a crack of pepper. That is the whole recipe.',
    'Late night at the Eastside shop. Open till 1am, Friday and Saturday.',
  ],
  tiktok: [
    'Box fold, three seconds. We have done it 40,000 times.',
    'The honey pour, slowed down',
    'POV: you ordered the last slice before close',
    'Stretching a 14 inch base in one go',
    'Rating our own pizzas, honestly',
  ],
  facebook: [
    'Both shops open late this weekend. See you after the game.',
    'New on the menu: the Nighthawk, with hot honey and nduja.',
    'Thank you for 10 years on Mill Street. Free garlic knots all Saturday.',
    'Catering for your office? We do boxes of 10 and up, delivered warm.',
  ],
  x: [
    'Friday bites are back, 5pm.',
    'Oven is hot. Doors open at 5.',
    'Unpopular opinion: the crust is the best part.',
    'We are hiring for the night shift. DM us.',
    'Sold out of the Nighthawk by 9pm again. Making more dough tomorrow.',
  ],
  threads: [
    'What topping should we drop next?',
    'Started this shop with one oven and a borrowed mixer. Ten years later, still the same mixer.',
    'Tell us your go-to order and we will tell you what it says about you.',
  ],
  linkedin: [
    'Hiring: night shift pizzaiolo at our Eastside shop. Full time, paid training.',
    'What ten years of running two pizzerias taught us about scheduling staff.',
    'We cut food waste by a third this year. Here is what changed in the kitchen.',
  ],
  youtube: [
    'How we make our 48 hour dough, start to finish',
    'A night on the oven: 400 pizzas in five hours',
  ],
}

/** Posts a day, per network. Weekends lean on Instagram and TikTok. */
const CADENCE = { instagram: 0.4, tiktok: 0.25, facebook: 0.22, x: 0.32, threads: 0.16, linkedin: 0.08, youtube: 0.05 }
const HOURS = { instagram: [12, 18, 19], tiktok: [18, 20], facebook: [10, 19], x: [12, 13, 17], threads: [10, 11], linkedin: [9], youtube: [17] }
const NEEDS_MEDIA = new Set(['instagram', 'tiktok', 'youtube'])

/** A source mix that makes the "Made by" column and filter worth looking at. */
const createdVia = () => {
  const r = rand()
  return r < 0.68 ? 'mcp' : r < 0.94 ? 'web' : 'api'
}

/** Lifetime numbers, growing over the six months and best on Fridays. */
function metricsFor(platform, at, daysAgo) {
  const growth = 0.6 + (180 - daysAgo) / 180
  const friday = at.getDay() === 5 ? 1.6 : 1
  const base = { instagram: 1900, tiktok: 2600, facebook: 700, x: 380, threads: 260, linkedin: 520, youtube: 1300 }[platform]
  const impressions = base * growth * friday * between(0.55, 1.5)
  const rate = { instagram: 0.085, tiktok: 0.08, facebook: 0.05, x: 0.025, threads: 0.04, linkedin: 0.03, youtube: 0.06 }[platform] * between(0.7, 1.3)
  const engagement = impressions * rate
  const m = {
    impressions,
    likes: engagement * 0.78,
    comments: engagement * 0.12,
    shares: engagement * 0.1,
  }
  // The action counters each platform actually reports (see
  // `lib/metrics/capabilities.ts`); a field a platform cannot read is left off,
  // so the page shows its "not reported" state rather than a made-up zero.
  if (platform === 'instagram') {
    Object.assign(m, {
      saves: engagement * 0.15,
      reach: impressions * 0.8,
      follows: impressions * 0.004,
      profileVisits: impressions * 0.03,
      watchTimeSeconds: impressions * between(4, 9),
    })
  }
  if (platform === 'facebook') Object.assign(m, { reach: impressions * 0.85, linkClicks: impressions * 0.012 })
  if (platform === 'x') Object.assign(m, { bookmarks: engagement * 0.05, linkClicks: impressions * 0.01, profileVisits: impressions * 0.008, quotes: engagement * 0.03 })
  if (platform === 'linkedin') Object.assign(m, { clicks: impressions * 0.02, linkClicks: impressions * 0.011 })
  if (platform === 'youtube') Object.assign(m, { watchTimeSeconds: impressions * between(40, 90), follows: impressions * 0.003 })
  return Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Math.round(v)]))
}

/* --------------------------------------------------------------------------
 * Who and where
 * ------------------------------------------------------------------------ */

async function findUser() {
  const res = await api(`/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:query`, { method: 'POST', body: '{}' }, AUTH)
  const user = (res.userInfo ?? []).find((u) => u.email?.toLowerCase() === EMAIL.toLowerCase())
  if (!user) {
    console.error(`No emulator user ${EMAIL}. Run \`npm run dev:emu\`, sign in with it once, then re-run.`)
    process.exit(1)
  }
  return user.localId
}

async function query(collection, field, value, extra = {}) {
  const rows = await api(':runQuery', {
    method: 'POST',
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: S(value) } },
        limit: 5000,
        ...extra,
      },
    }),
  })
  return rows.filter((r) => r.document).map((r) => r.document)
}

async function clean(uid, workspaceId) {
  const seeded = (docs) => docs.filter((d) => d.fields?.seededAt)
  let n = 0
  for (const collection of ['posts', 'social_accounts', 'media', 'post_metric_snapshots', 'account_metric_snapshots']) {
    for (const doc of seeded(await query(collection, 'workspaceId', workspaceId))) {
      await fetch(`${FIRESTORE}/v1/${doc.name}`, { method: 'DELETE', headers: HEADERS })
      n++
    }
  }
  for (const doc of seeded(await query('oauth_refresh_tokens', 'user_id', uid))) {
    await fetch(`${FIRESTORE}/v1/${doc.name}`, { method: 'DELETE', headers: HEADERS })
    n++
  }
  for (const doc of seeded(await query('oauth_clients', 'last_active_user_id', uid))) {
    await fetch(`${FIRESTORE}/v1/${doc.name}`, { method: 'DELETE', headers: HEADERS })
    n++
  }
  return n
}

/* --------------------------------------------------------------------------
 * Writing
 * ------------------------------------------------------------------------ */

const DAY = 864e5
const atHour = (base, days, hour, minute = 0) => {
  const d = new Date(base)
  d.setDate(d.getDate() + days)
  d.setHours(hour, minute, 0, 0)
  return d
}

async function main() {
  try {
    await fetch(`${FIRESTORE}/`, { headers: HEADERS })
  } catch {
    console.error('No Firestore emulator on 127.0.0.1:8637. Start `npm run dev:emu` first.')
    process.exit(1)
  }

  const uid = await findUser()
  const [workspace] = await query('workspaces', 'ownerId', uid)
  if (!workspace) {
    console.error(`${EMAIL} has no workspace yet. Sign in once and let the app create it.`)
    process.exit(1)
  }
  const workspaceId = workspace.name.split('/').pop()
  console.log(`user ${EMAIL} (${uid}), workspace ${workspaceId}`)

  const removed = await clean(uid, workspaceId)
  if (removed) console.log(`removed ${removed} seeded documents`)
  if (CLEAN) return

  const now = new Date()
  const seededAt = T(now)
  const today = atHour(now, 0, 0)

  await api(
    `/workspaces/${workspaceId}?updateMask.fieldPaths=name&updateMask.fieldPaths=website&updateMask.fieldPaths=updatedAt`,
    { method: 'PATCH', body: JSON.stringify({ fields: { name: S('Nighthawk Pizza'), website: S('https://nighthawk.pizza'), updatedAt: T(now) } }) },
  )

  for (const a of ACCOUNTS) {
    await put('social_accounts', accountId(a.platform), {
      workspaceId: S(workspaceId),
      ownerId: S(uid),
      platform: S(a.platform),
      accountId: S(`seed-platform-${a.platform}`),
      accountName: S(a.name),
      accountHandle: S(a.handle),
      accountType: S(a.type),
      isActive: B(true),
      tokenHealthStatus: S(a.health ?? 'healthy'),
      connectedAt: T(new Date(now.getTime() - 120 * DAY)),
      firstConnectedAt: T(new Date(now.getTime() - 120 * DAY)),
      seededAt,
    })
  }
  console.log(`wrote ${ACCOUNTS.length} accounts`)

  for (const [i, m] of MEDIA.entries()) {
    await put('media', `seed-media-${i}`, {
      workspaceId: S(workspaceId),
      url: S(m.url),
      name: S(m.name),
      type: S('image'),
      size: I(m.size),
      uploadedAt: T(new Date(now.getTime() - i * 3 * DAY)),
      uploadedBy: S(uid),
      seededAt,
    })
  }
  console.log(`wrote ${MEDIA.length} media files`)

  const posts = []
  const post = (p) => posts.push(p)

  // Six months of history, so a 90-day window has one before it to compare.
  for (let daysAgo = 180; daysAgo >= 1; daysAgo--) {
    for (const platform of Object.keys(CADENCE)) {
      if (platform === 'linkedin' && [0, 6].includes(atHour(today, -daysAgo, 0).getDay())) continue
      if (rand() > CADENCE[platform]) continue
      const at = atHour(today, -daysAgo, pick(HOURS[platform]), pick([0, 0, 15, 30]))
      post({
        platform,
        text: pick(COPY[platform]),
        at,
        status: 'published',
        via: createdVia(),
        media: NEEDS_MEDIA.has(platform) || rand() < 0.3 ? [pick(mediaPool)] : [],
        metrics: metricsFor(platform, at, daysAgo),
      })
    }
  }

  // One failure, yesterday.
  post({
    platform: 'x',
    text: 'Friday bites are back, 5pm.',
    at: atHour(today, -1, 13),
    status: 'failed',
    via: 'mcp',
    media: [],
    error: {
      errorMessage: 'X rejected this post as a duplicate of one published recently.',
      actionableAdvice: 'Change the text a little and publish again.',
    },
  })

  // The coming two weeks. Two days this week stay empty, for the "empty day"
  // states on Home and the calendar.
  const dow = today.getDay()
  const toSunday = (7 - dow) % 7
  const friday = ((5 - dow + 7) % 7) || 7

  const launch = 'seed-campaign-bites'
  const launchPosts = [
    [friday - 1, 12, 'instagram', 'Bites drop Friday. Here is the first look.', [MEDIA[0].url]],
    [friday - 1, 13, 'x', 'Bites are back. Friday, 5pm, both shops.', []],
    [friday, 18, 'tiktok', 'The honey pour, slowed down', [mediaPool[0]]],
    [friday, 19, 'facebook', 'Bites launch tonight at both shops. First 50 boxes come with a dip on us.', [MEDIA[0].url]],
  ].map(([days, ...rest]) => [days < 1 ? days + 7 : days, ...rest])
  const launchDays = new Set(launchPosts.map(([days]) => days))
  for (const [days, hour, platform, text, media] of launchPosts) {
    post({ platform, text, at: atHour(today, days, hour), status: 'scheduled', via: 'mcp', media, campaignId: launch })
  }
  // The last two free days left this week, so the gaps are still ahead.
  const empty = new Set(
    Array.from({ length: toSunday }, (_, i) => toSunday - i).filter((d) => !launchDays.has(d)).slice(0, 2),
  )

  for (let days = 1; days <= 14; days++) {
    if (empty.has(days)) continue
    for (const platform of ['instagram', 'x', 'threads', 'facebook', 'linkedin']) {
      if (rand() > 0.33) continue
      post({
        platform,
        text: pick(COPY[platform]),
        at: atHour(today, days, pick(HOURS[platform])),
        status: 'scheduled',
        via: createdVia(),
        media: NEEDS_MEDIA.has(platform) ? [pick(mediaPool)] : [],
      })
    }
  }

  // A drafted campaign after the launch, and a loose draft from the web app.
  const halloween = 'seed-campaign-halloween'
  post({ platform: 'x', text: 'Halloween box: four slices, one of them is a trick.', at: atHour(today, friday + 6, 12), status: 'draft', via: 'mcp', media: [], campaignId: halloween })
  post({ platform: 'instagram', text: 'Spooky slice drop. Black dough, orange honey.', at: atHour(today, friday + 7, 19), status: 'draft', via: 'mcp', media: [], campaignId: halloween })
  post({ platform: 'facebook', text: 'Pizza party packs for the school holidays. Order by Thursday.', at: atHour(today, 9, 10), status: 'draft', via: 'web', media: [mediaPool[3]] })

  posts.sort((a, b) => a.at - b.at)

  let snapshots = 0
  for (const [i, p] of posts.entries()) {
    const id = `seed-post-${String(i).padStart(4, '0')}`
    const fields = {
      workspaceId: S(workspaceId),
      ownerId: S(uid),
      createdBy: S(uid),
      updatedBy: S(uid),
      accountId: S(accountId(p.platform)),
      platform: S(p.platform),
      content: M({ text: S(p.text), mediaUrls: A(p.media.map(S)) }),
      status: S(p.status),
      scheduledFor: T(p.at),
      createdVia: S(p.via),
      publishTrigger: S('scheduled'),
      createdAt: T(new Date(Math.min(p.at.getTime(), now.getTime()) - 2 * DAY)),
      updatedAt: T(new Date(Math.min(p.at.getTime(), now.getTime()))),
      seededAt,
    }
    if (p.campaignId) fields.campaignId = S(p.campaignId)
    if (p.status === 'published') {
      fields.publishedAt = T(p.at)
      fields.platformStatus = M({
        [p.platform]: M({
          status: S('success'),
          postId: S(`seed-${p.platform}-${i}`),
          publishedUrl: S(`https://example.com/${p.platform}/${i}`),
        }),
      })
    }
    if (p.status === 'failed') {
      fields.errorMessage = S(p.error.errorMessage)
      fields.platformStatus = M({
        [p.platform]: M({ status: S('failed'), errorMessage: S(p.error.errorMessage), actionableAdvice: S(p.error.actionableAdvice) }),
      })
    }
    if (p.metrics) {
      fields.platformMetrics = M({
        [p.platform]: M({
          metrics: M(Object.fromEntries(Object.entries(p.metrics).map(([k, v]) => [k, I(v)]))),
          fetchedAt: T(now),
          platformPostId: S(`seed-${p.platform}-${i}`),
          // X and TikTok read impressions only with the elevated scope; the
          // declared basis is how the page tells a read number from no access.
          ...(['x', 'tiktok'].includes(p.platform) ? { basis: M({ impressions: S('impressions') }) } : {}),
        }),
      })
      fields.metricsUpdatedAt = T(now)
    }
    await put('posts', id, fields)

    // The daily readings the analytics charts difference: cumulative totals
    // that climb fast for two days and flatten out.
    if (p.metrics) {
      for (const age of [0, 1, 2, 3, 5, 7, 10, 14]) {
        const day = new Date(p.at.getTime() + age * DAY)
        if (day > now) break
        const share = 1 - Math.exp(-(age + 0.6) / 2.2)
        const date = day.toISOString().slice(0, 10)
        const reading = Object.fromEntries(
          ['likes', 'comments', 'shares', 'impressions', 'saves', 'clicks', 'reach', 'bookmarks', 'linkClicks', 'profileVisits', 'follows', 'watchTimeSeconds'].filter((k) => p.metrics[k] !== undefined).map((k) => [k, I(p.metrics[k] * share)]),
        )
        await put('post_metric_snapshots', `${id}_${p.platform}_${date}`, {
          postId: S(id),
          workspaceId: S(workspaceId),
          ownerId: S(uid),
          accountId: S(accountId(p.platform)),
          platform: S(p.platform),
          boundPlatform: S(p.platform),
          isBoundPlatform: B(true),
          date: S(date),
          ageDays: I(age),
          degradedFields: N(),
          rebasedFields: N(),
          ...reading,
          seededAt,
        })
        snapshots++
      }
    }
  }
  const count = (s) => posts.filter((p) => p.status === s).length
  console.log(
    `wrote ${posts.length} posts: ${count('published')} published, ${count('scheduled')} scheduled, ${count('draft')} drafts, ${count('failed')} failed`,
  )
  console.log(`wrote ${snapshots} metric readings`)

  // A follower count per account per day, the way the daily rollup writes
  // them, growing a little faster in the weeks with the most posts.
  const FOLLOWERS = { instagram: 4210, tiktok: 6830, facebook: 2950, x: 1180, threads: 940, linkedin: 610, youtube: 1420 }
  let followerDays = 0
  for (const a of ACCOUNTS) {
    const target = FOLLOWERS[a.platform]
    for (let daysAgo = 180; daysAgo >= 0; daysAgo--) {
      const day = atHour(today, -daysAgo, 6)
      // From 78% of today's count six months ago, with a little daily wobble.
      const trend = target * (0.78 + 0.22 * ((180 - daysAgo) / 180))
      const count = daysAgo === 0 ? target : Math.round(trend + between(-0.004, 0.004) * target)
      const date = day.toISOString().slice(0, 10)
      await put('account_metric_snapshots', `${accountId(a.platform)}_${date}`, {
        workspaceId: S(workspaceId),
        accountId: S(accountId(a.platform)),
        platform: S(a.platform),
        date: S(date),
        followers: I(count),
        state: S('measured'),
        reason: N(),
        fetchedAt: T(day),
        seededAt,
      })
      followerDays++
    }
  }
  console.log(`wrote ${followerDays} follower counts`)

  // Claude and ChatGPT, connected. The sidebar, Home and Connections read these.
  for (const [key, name, surface, minutesAgo] of [
    ['claude', 'Claude', 'claude.ai', 2],
    ['chatgpt', 'ChatGPT', 'chatgpt', 60 * 26],
  ]) {
    const clientId = `seed-client-${key}`
    await put('oauth_clients', clientId, {
      client_name: S(name),
      last_active_user_id: S(uid),
      last_active_at: T(new Date(now.getTime() - minutesAgo * 60_000)),
      last_client_surface: S(surface),
      created_at: T(new Date(now.getTime() - 40 * DAY)),
      seededAt,
    })
    await put('oauth_refresh_tokens', `seed-token-${key}`, {
      user_id: S(uid),
      client_id: S(clientId),
      expires_at: S(new Date(now.getTime() + 30 * DAY).toISOString()),
      seededAt,
    })
  }
  console.log('connected Claude and ChatGPT')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
