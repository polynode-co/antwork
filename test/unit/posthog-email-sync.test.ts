import { syncLifecycleEmails, type PostHogApi, type SyncEmail } from '@/lib/emails/posthog-sync'

const email: SyncEmail = {
  key: 'first-post-published',
  target: { kind: 'hog_flow_action', id: 'flow-1', actionId: 'email_user' },
  subject: 'Your first post is live',
  preheader: 'See it live',
  html: '<p>new</p>',
  text: 'new',
  fromName: 'Iker @ antwork 🐜',
}

function flow(overrides: { html?: string; blocks?: number; draft?: unknown; status?: string; background?: string; fromName?: string } = {}) {
  const contents = Array.from({ length: overrides.blocks ?? 1 }, (_, i) => ({
    id: `block-${i}`,
    type: 'html',
    values: { html: overrides.html ?? '<p>old</p>' },
  }))
  return {
    status: overrides.status ?? 'active',
    draft: overrides.draft ?? null,
    updated_at: '2026-10-09T10:00:00Z',
    actions: [
      {
        id: 'email_user',
        config: {
          inputs: {
            email: {
              value: {
                from: { name: overrides.fromName ?? 'Iker @ antwork 🐜', email: 'iker.gonzalez@antwork.io' },
                subject: email.subject,
                preheader: email.preheader,
                text: email.text,
                design: {
                  body: {
                    rows: [{ id: 'row-1', columns: [{ contents }] }],
                    values: { backgroundColor: overrides.background ?? '#ffffff' },
                  },
                },
              },
            },
          },
        },
      },
    ],
  }
}

// `afterPatch` is what the re-read after the PATCH returns: by default the
// edit landed on the live workflow (no draft), which is what prd does.
function fakeApi(
  current: ReturnType<typeof flow>,
  impact: object = {},
  afterPatch: ReturnType<typeof flow> = { ...current, draft: null }
) {
  const calls: Array<{ method: string; path: string; body?: unknown }> = []
  const api: PostHogApi = {
    get: async (path) => {
      calls.push({ method: 'GET', path })
      return calls.some((c) => c.method === 'PATCH') ? afterPatch : current
    },
    patch: async (path, body) => {
      calls.push({ method: 'PATCH', path, body })
      return {}
    },
    post: async (path, body) => {
      calls.push({ method: 'POST', path, body })
      return { confirm_token: 'tok', impact: { deleted_steps: [], empty_variables: [], schedule_conflicts: [], ...impact } }
    },
  }
  return { api, calls }
}

describe('lifecycle email sync', () => {
  it('reports an email that matches as in sync and writes nothing', async () => {
    const { api, calls } = fakeApi(flow({ html: email.html }))
    const [result] = await syncLifecycleEmails([email], api, { apply: true })
    expect(result.status).toBe('in_sync')
    expect(calls.map((c) => c.method)).toEqual(['GET'])
  })

  it('treats a cream or grey editor background as drift, so the sync paints it white', async () => {
    // 2026-10-14: every workflow email sat on the editor's own #F0ECE3 or
    // #F7F8F9 body, as a band around the white message.
    const { api } = fakeApi(flow({ html: email.html, background: '#F0ECE3' }))
    const [result] = await syncLifecycleEmails([email], api, { apply: false })
    expect(result).toMatchObject({ status: 'drifted', problems: ['body background differs'] })
  })

  it('owns the sender name, patching only the name', async () => {
    const { api, calls } = fakeApi(flow({ html: email.html, fromName: 'Iker from Antwork' }))
    const [result] = await syncLifecycleEmails([email], api, { apply: true })
    expect(result.problems).toEqual(['sender name differs'])
    expect((calls[1].body as { email_patch: { from: unknown } }).email_patch.from).toEqual({ name: 'Iker @ antwork 🐜' })
  })

  it('only reports drift when not applying', async () => {
    const { api, calls } = fakeApi(flow())
    const [result] = await syncLifecycleEmails([email], api, { apply: false })
    expect(result).toMatchObject({ status: 'drifted', problems: ['html differs'] })
    expect(calls).toHaveLength(1)
  })

  it('writes the one html block and the email fields, then publishes the staged draft', async () => {
    const { api, calls } = fakeApi(flow(), {}, flow({ draft: { actions: [] } }))
    const [result] = await syncLifecycleEmails([email], api, { apply: true })
    expect(result.status).toBe('updated')
    expect(calls[1]).toEqual({
      method: 'PATCH',
      path: '/hog_flows/flow-1/actions/email_user/email/',
      body: {
        base_updated_at: '2026-10-09T10:00:00Z',
        operations: [
          { op: 'update_content', id: 'block-0', patch: { values: { html: '<p>new</p>' } } },
          { op: 'update_body', patch: { values: { backgroundColor: '#ffffff' } } },
        ],
        email_patch: { subject: email.subject, preheader: email.preheader, text: email.text, from: { name: 'Iker @ antwork 🐜' } },
      },
    })
    expect(calls[2]).toEqual({ method: 'GET', path: '/hog_flows/flow-1/' })
    expect(calls[3]).toEqual({ method: 'POST', path: '/hog_flows/flow-1/publish/', body: {} })
    expect(calls[4]).toEqual({
      method: 'POST',
      path: '/hog_flows/flow-1/publish/',
      body: { confirm: true, confirm_token: 'tok' },
    })
  })

  it('replaces a design rebuilt in the visual editor with the repo block', async () => {
    const { api, calls } = fakeApi(flow({ blocks: 2 }))
    await syncLifecycleEmails([email], api, { apply: true })
    const ops = (calls[1].body as { operations: Array<{ op: string }> }).operations
    expect(ops.map((o) => o.op)).toEqual(['remove_row', 'add_row', 'update_body'])
  })

  it('leaves a workflow with someone else’s unpublished draft alone', async () => {
    const { api, calls } = fakeApi(flow({ draft: { actions: [] } }))
    const [result] = await syncLifecycleEmails([email], api, { apply: true })
    expect(result.status).toBe('error')
    expect(calls.map((c) => c.method)).toEqual(['GET'])
  })

  // The first prd run: every active workflow took the edit in place, and a
  // publish with nothing staged is a 400 that reported all 8 emails as failed.
  it('does not publish when the edit landed on the live workflow', async () => {
    const { api, calls } = fakeApi(flow())
    const [result] = await syncLifecycleEmails([email], api, { apply: true })
    expect(result.status).toBe('updated')
    expect(calls.map((c) => c.method)).toEqual(['GET', 'PATCH', 'GET'])
  })

  it('does not confirm a publish that would change more than content', async () => {
    const { api, calls } = fakeApi(flow(), { deleted_steps: [{ action_id: 'wait' }] }, flow({ draft: { actions: [] } }))
    const [result] = await syncLifecycleEmails([email], api, { apply: true })
    expect(result.status).toBe('error')
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1)
  })

  it('does not publish an inactive workflow, where the edit is already live', async () => {
    const { api, calls } = fakeApi(flow({ status: 'draft' }))
    await syncLifecycleEmails([email], api, { apply: true })
    expect(calls.map((c) => c.method)).toEqual(['GET', 'PATCH', 'GET'])
  })

  it('keeps going after one email fails', async () => {
    const api: PostHogApi = {
      get: async () => {
        throw new Error('GET → 500')
      },
      patch: async () => ({}),
      post: async () => ({}),
    }
    const results = await syncLifecycleEmails([email, { ...email, key: 'other' }], api, { apply: true })
    expect(results.map((r) => r.status)).toEqual(['error', 'error'])
  })
})
