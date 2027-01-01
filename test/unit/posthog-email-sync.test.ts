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

  it('writes the first copy into a switched-off workflow made from html alone, and leaves it off', async () => {
    // PostHog wraps an email saved with only html in a one-block design, with
    // no body background (`workflows-get` leaves the design out unless asked).
    const placeholder = flow({ status: 'draft' })
    Object.assign(placeholder.actions[0].config.inputs.email.value, {
      subject: 'PLACEHOLDER',
      preheader: '',
      text: 'Placeholder',
      design: {
        body: {
          id: 'html-wrap-body',
          rows: [
            {
              id: 'html-wrap-row',
              columns: [{ id: 'html-wrap-column', contents: [{ id: 'html-wrap-content', type: 'html', values: { html: '<p>Placeholder</p>' } }] }],
            },
          ],
          values: {},
        },
      },
    })
    const { api, calls } = fakeApi(placeholder)
    const [result] = await syncLifecycleEmails([email], api, { apply: true })
    expect(result.status).toBe('updated')
    // One write, to the email step only: no publish, and nothing that could carry a status.
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /hog_flows/flow-1/',
      'PATCH /hog_flows/flow-1/actions/email_user/email/',
      'GET /hog_flows/flow-1/',
    ])
    const body = calls[1].body as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['base_updated_at', 'email_patch', 'operations'])
    expect(body.operations).toEqual([
      { op: 'update_content', id: 'html-wrap-content', patch: { values: { html: email.html } } },
      { op: 'update_body', patch: { values: { backgroundColor: '#ffffff' } } },
    ])
    expect(body.email_patch).toMatchObject({ subject: email.subject, preheader: email.preheader, text: email.text })
  })

  describe('a workflow whose trigger and mask git owns', () => {
    const workflow = {
      trigger: {
        type: 'event',
        filters: {
          events: [{ id: 'digest', name: 'digest', type: 'events', properties: [{ key: 'is_internal', type: 'event', value: ['true'], operator: 'is_not' }] }],
          source: 'events',
          filter_test_accounts: true,
        },
      },
      trigger_masking: { hash: '{person.id}', ttl: 86_400, threshold: null },
    }
    const owned = { ...email, html: '<p>old</p>', workflow }
    const withTrigger = (events: string[], mask: object | null) => {
      const f = flow()
      const filters = {
        events: events.map((id, order) => ({ id, name: id, type: 'events', order, properties: workflow.trigger.filters.events[0].properties })),
        source: 'events',
        bytecode: ['_H'],
        filter_test_accounts: true,
      }
      return {
        ...f,
        trigger: { type: 'event', filters },
        trigger_masking: mask,
        actions: [{ id: 'trigger', type: 'trigger', config: { type: 'event', filters } }, ...f.actions],
      }
    }

    it('is in sync when the events and mask match, whatever PostHog adds on save', async () => {
      const { api } = fakeApi(withTrigger(['digest'], { ...workflow.trigger_masking, bytecode: ['_H'] }) as never)
      const [result] = await syncLifecycleEmails([owned], api, { apply: false })
      expect(result).toMatchObject({ status: 'in_sync', problems: [] })
    })

    it('reports a different trigger event and mask as drift', async () => {
      const { api } = fakeApi(withTrigger(['old_a', 'old_b'], { hash: '{person.id}-{event.properties.routine_id}', ttl: 72_000, threshold: null }) as never)
      const [result] = await syncLifecycleEmails([owned], api, { apply: false })
      expect(result).toMatchObject({ status: 'drifted', problems: ['trigger differs', 'trigger mask differs'] })
    })

    it('writes the trigger step and the mask, keeping every other step as it is', async () => {
      const live = withTrigger(['old_a'], null)
      const { api, calls } = fakeApi(live as never)
      const [result] = await syncLifecycleEmails([owned], api, { apply: true })
      expect(result.status).toBe('updated')
      // No email write: the copy already matches.
      expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /hog_flows/flow-1/', 'GET /hog_flows/flow-1/', 'PATCH /hog_flows/flow-1/', 'GET /hog_flows/flow-1/'])
      const body = calls[2].body as { trigger_masking: unknown; actions: Array<{ id: string; config: unknown }> }
      expect(body.trigger_masking).toEqual(workflow.trigger_masking)
      expect(body.actions.map((a) => a.id)).toEqual(['trigger', 'email_user'])
      expect(body.actions[0].config).toEqual(workflow.trigger)
      expect(body.actions[1]).toEqual(live.actions[1])
    })

    it('takes the steps from the draft the email write staged, then publishes once', async () => {
      const live = withTrigger(['old_a'], null)
      const staged = { ...live, draft: { actions: [{ id: 'trigger', type: 'trigger', config: {} }, { id: 'email_user', type: 'function_email', config: { new: true } }] } }
      const { api, calls } = fakeApi({ ...live, actions: live.actions } as never, {}, staged as never)
      const [result] = await syncLifecycleEmails([{ ...owned, html: '<p>new</p>' }], api, { apply: true })
      expect(result.status).toBe('updated')
      const patchFlow = calls.find((c) => c.method === 'PATCH' && c.path === '/hog_flows/flow-1/')!
      expect((patchFlow.body as { actions: Array<{ config: unknown }> }).actions[1].config).toEqual({ new: true })
      expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2)
    })
  })

  describe('a workflow whose graph git owns', () => {
    const wait = {
      id: 'wait_x',
      type: 'wait_until_condition',
      name: 'Wait for an X publish',
      description: '',
      config: {
        events: [
          {
            name: 'Published on X',
            filters: {
              events: [{ id: 'post_published', name: 'post_published', type: 'events', properties: [{ key: 'platform', type: 'event', value: ['x'], operator: 'exact' }] }],
              source: 'events',
            },
          },
        ],
        condition: { filters: null },
        max_wait_duration: '45m',
      },
    }
    const exit = { id: 'exit', type: 'exit', name: 'Exit', description: '', config: { reason: 'done' } }
    const graph = {
      steps: [wait, exit],
      edges: [
        { from: 'trigger', to: 'wait_x', type: 'continue' },
        { from: 'wait_x', to: 'exit', type: 'branch', index: 0 },
        { from: 'wait_x', to: 'email_user', type: 'continue' },
        { from: 'email_user', to: 'exit', type: 'continue' },
      ],
    }
    const owned: SyncEmail = { ...email, graph }
    // What PostHog serves back: bytecode on every filter, extra step fields, edges in its own order.
    const compiled = (step: typeof wait | typeof exit) =>
      step.type === 'wait_until_condition'
        ? {
            ...step,
            filters: null,
            on_error: null,
            config: {
              ...step.config,
              events: (step as typeof wait).config.events.map((e) => ({ ...e, filters: { ...e.filters, bytecode: ['_H'], bytecode_contract: 'c' } })),
            },
          }
        : { ...step, filters: null, on_error: null }
    const withGraph = (steps: object[], edges: object[]) => {
      const f = flow({ html: email.html })
      return { ...f, actions: [{ id: 'trigger', type: 'trigger', config: { kept: true } }, ...f.actions, ...steps], edges }
    }

    it('is in sync when the steps and edges match, whatever PostHog adds on save', async () => {
      const { api } = fakeApi(withGraph([compiled(exit), compiled(wait)], [...graph.edges].reverse()) as never)
      const [result] = await syncLifecycleEmails([owned], api, { apply: false })
      expect(result).toMatchObject({ status: 'in_sync', problems: [] })
    })

    it('reports a changed wait filter, a missing step, a step git does not know and different edges', async () => {
      const anyPublish = { ...wait, config: { ...wait.config, events: [{ name: 'Published', filters: { events: [{ id: 'post_published', name: 'post_published', type: 'events' }], source: 'events' } }] } }
      const { api } = fakeApi(
        withGraph([compiled(anyPublish as typeof wait), { id: 'old_wait', type: 'wait_until_condition', config: {} }], graph.edges.slice(1)) as never
      )
      const [result] = await syncLifecycleEmails([owned], api, { apply: false })
      expect(result.status).toBe('drifted')
      expect(result.problems).toEqual(['step "exit" missing', 'step "wait_x" differs', 'step "old_wait" is not in the repo', 'edges differ'])
    })

    it('writes the repo steps and edges, keeping the trigger and the email step as they are', async () => {
      const oldWait = { ...wait, config: { ...wait.config, max_wait_duration: '1h' } }
      const live = withGraph([oldWait, compiled(exit)], [{ from: 'trigger', to: 'wait_x', type: 'continue' }])
      const { api, calls } = fakeApi(live as never)
      const [result] = await syncLifecycleEmails([owned], api, { apply: true })
      expect(result.status).toBe('updated')
      expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(['GET /hog_flows/flow-1/', 'GET /hog_flows/flow-1/', 'PATCH /hog_flows/flow-1/', 'GET /hog_flows/flow-1/'])
      const body = calls[2].body as { trigger_masking?: unknown; actions: Array<{ id: string }>; edges: unknown }
      expect(body).not.toHaveProperty('trigger_masking')
      expect(body.actions.map((a) => a.id)).toEqual(['trigger', 'wait_x', 'exit', 'email_user'])
      expect(body.actions[0]).toEqual(live.actions[0])
      expect(body.actions[3]).toEqual(live.actions[1])
      expect(body.edges).toEqual(graph.edges)
    })

    it('writes nothing when the repo graph would remove a step people may be waiting on', async () => {
      const live = withGraph([{ id: 'old_wait', type: 'wait_until_condition', config: {} }, compiled(wait), compiled(exit)], graph.edges)
      const { api, calls } = fakeApi(live as never)
      const [result] = await syncLifecycleEmails([owned], api, { apply: true })
      expect(result.status).toBe('error')
      expect(result.problems).toContain('graph would remove old_wait; remove by hand, then sync')
      expect(calls.map((c) => c.method)).toEqual(['GET', 'GET'])
    })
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
