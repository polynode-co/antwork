/**
 * Lists your connected Antwork accounts and saves one draft post through the
 * REST API. No dependencies: Node 22.18 or later runs this file as is.
 *
 *   export ANTWORK_API_KEY=ak_...        # Settings → Developer → API keys
 *   node draft-post.ts                   # list accounts, draft on the first active one
 *   node draft-post.ts <accountId> "Your post text"
 *
 * It only saves a draft (`draft: true`): nothing is published. Open the
 * printed `editUrl` to review, schedule or publish it in Antwork.
 */

export {}

const API_URL = process.env.ANTWORK_API_URL ?? 'https://antwork.io/api/v1'
const API_KEY = process.env.ANTWORK_API_KEY

interface Account {
  id: string
  platform: string
  name: string
  handle?: string | null
  active: boolean
  tokenHealth: string
}

interface PostResult {
  id: string | null
  accountId: string | null
  platform: string | null
  status: 'accepted' | 'rejected' | 'failed'
  reason: string | null
  message: string | null
  editUrl: string | null
}

interface ApiError {
  error?: { code?: string; message?: string }
}

async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok) {
    const error = (body as ApiError | null)?.error
    throw new Error(`${res.status} ${error?.code ?? res.statusText}: ${error?.message ?? 'request failed'}`)
  }
  return body as T
}

async function main(): Promise<void> {
  if (!API_KEY) {
    console.error('Set ANTWORK_API_KEY (Antwork: Settings → Developer → API keys).')
    process.exit(1)
  }
  const [accountArg, ...textWords] = process.argv.slice(2)

  const { accounts } = await api<{ accounts: Account[] }>('/accounts')
  console.log('Connected accounts:')
  for (const a of accounts) {
    console.log(`  ${a.id}  ${a.platform.padEnd(16)} ${a.handle ?? a.name}${a.active ? '' : ' (inactive)'}`)
  }

  const account = accountArg ? accounts.find((a) => a.id === accountArg) : accounts.find((a) => a.active)
  if (!account) {
    console.error(accountArg ? `No account ${accountArg}.` : 'No active account: connect one in Antwork first.')
    process.exit(1)
  }

  const text = textWords.join(' ') || 'Testing the Antwork REST API: this draft was saved by a script.'
  const { posts } = await api<{ posts: PostResult[] }>('/posts', {
    method: 'POST',
    body: { accounts: [account.id], text, draft: true },
  })

  for (const p of posts) {
    if (p.status === 'accepted') {
      console.log(`\nDraft saved for ${p.platform}: ${p.editUrl}`)
    } else {
      console.error(`\n${p.platform ?? account.platform}: ${p.status} (${p.reason}) ${p.message ?? ''}`)
      process.exitCode = 1
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
