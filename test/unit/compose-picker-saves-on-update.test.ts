/**
 * #3682: on a scheduled post open in the composer, picking a day or pressing
 * Apply in the time picker wrote the new time to that one document at once
 * (`PUT /api/posts/update` with only `scheduledFor`), before Save or Update.
 * Leaving without Update still moved it, and its other versions stayed put.
 *
 * Pinned here: the pickers only change the composer's state, and the time
 * travels with the text in Save / Update, one request per version.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { CampaignEdit } from '@/components/workspace/compose/campaign-targets'
import { saveScheduledEdit } from '@/components/workspace/compose/scheduled-edit'

const read = (path: string) => readFileSync(join(__dirname, '../..', path), 'utf8')

describe('the composer date and time pickers write nothing', () => {
  const files = [
    'src/components/workspace/compose-canvas.tsx',
    'src/components/workspace/compose/compose-sidebar.tsx',
    'src/components/workspace/compose/compose-actions.tsx',
    'src/components/workspace/compose/date-time-picker.tsx',
  ]

  it.each(files)('%s has no direct reschedule', (path) => {
    const source = read(path)
    expect(source).not.toMatch(/onDateTimeUpdate/)
    expect(source).not.toContain("'/api/posts/update'")
  })

  it('hands a picked day and time only to the owner', () => {
    const picker = read('src/components/workspace/compose/date-time-picker.tsx')
    expect(picker).toContain('<TimeField value={time} onChange={onTimeChange} />')
    expect(picker).toMatch(/onDateChange\(`\$\{year\}-\$\{month\}-\$\{day\}`\)/)
  })
})

describe('Update sends the new time with the text, to every version', () => {
  const campaign: CampaignEdit = { campaignId: 'c1', postIdByAccount: { th1: 'p1', th2: 'p2' } }
  // The stored time is still the old one: nothing moved the post while the
  // day and time were being picked.
  const stored = new Date('2026-12-01T08:41:00Z')
  const picked = new Date('2026-12-02T09:30:00Z')

  it('one request per version carries both, and nothing else is written', async () => {
    const calls: { url: string; method: string; body: Record<string, unknown> }[] = []
    const fetchMock = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), method: String(init?.method), body: JSON.parse(String(init?.body ?? '{}')) })
      return { ok: true, status: 200, json: async () => ({ success: true }) } as unknown as Response
    })
    await saveScheduledEdit({
      edit: campaign,
      accountIds: ['th1', 'th2'],
      text: 'Edited copy',
      texts: {},
      mediaUrls: [],
      platformMetadata: {},
      userTags: [],
      socialAccounts: [{ id: 'th1', platform: 'threads' }, { id: 'th2', platform: 'threads' }],
      stored: { p1: { status: 'scheduled', scheduledFor: stored }, p2: { status: 'scheduled', scheduledFor: stored } },
      wanted: picked,
      fallback: stored,
      userId: 'u1',
      workspaceId: 'ws1',
      token: 't',
      fetch: fetchMock as unknown as typeof fetch,
      mintCampaignId: () => 'minted',
    })
    expect(calls.map(c => `${c.method} ${c.url} ${c.body.postId}`)).toEqual([
      'PUT /api/posts/update p1',
      'PUT /api/posts/update p2',
    ])
    for (const call of calls) {
      expect(call.body).toMatchObject({ scheduledFor: picked.toISOString(), content: { text: 'Edited copy' } })
      // Still scheduled: a moved time on a scheduled post, not a status change.
      expect(call.body.status).toBeUndefined()
    }
  })
})
