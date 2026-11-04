/**
 * What a Slack message shows, drawn from the posts as they are now: which
 * buttons appear (only while a post is still in the state they act on, and
 * only on the app), and that a post's copy can never become Slack markup.
 */
import { ACTIONS, messageBlocks, type MessageInput, type PostForSlack } from '@/lib/slack/blocks'

const post = (over: Partial<PostForSlack> = {}): PostForSlack => ({
  id: 'p1',
  platform: 'linkedin',
  platformName: 'LinkedIn',
  account: '@iker',
  status: 'draft',
  text: 'shipped slack today',
  mediaCount: 0,
  needsMedia: false,
  scheduledFor: null,
  publishedUrl: null,
  error: null,
  editUrl: 'https://antwork.io/workspace/ws1/compose?postId=p1',
  ...over,
})

const input = (over: Partial<MessageInput> = {}): MessageInput => ({
  kind: 'drafts',
  messageId: 'ws1__drafts__p1',
  posts: [post()],
  interactive: true,
  workspaceName: 'Antwork',
  workspaceUrl: 'https://antwork.io/workspace/ws1/posts',
  connectionsUrl: 'https://antwork.io/workspace/ws1/connections',
  ...over,
})

type Block = { type: string; elements?: { action_id?: string; text?: { text: string }; url?: string; value?: string }[]; text?: { type: string; text: string } }
const actions = (blocks: unknown[]) =>
  ((blocks as Block[]).find((b) => b.type === 'actions')?.elements ?? []).map((e) => e.action_id)

describe('messageBlocks', () => {
  it('a waiting draft on the app gets Publish, Schedule, Discard and Edit, each carrying the message id', () => {
    const blocks = messageBlocks(input())
    expect(actions(blocks)).toEqual([ACTIONS.publish, ACTIONS.schedule, ACTIONS.discard, ACTIONS.open])
    const els = (blocks as Block[]).find((b) => b.type === 'actions')!.elements!
    expect(els.filter((e) => e.value).every((e) => e.value === 'ws1__drafts__p1')).toBe(true)
  })

  it('a webhook connection only links', () => {
    expect(actions(messageBlocks(input({ interactive: false })))).toEqual([ACTIONS.open])
  })

  it('once the draft was sent elsewhere, the buttons go and the link stays', () => {
    const blocks = messageBlocks(input({ posts: [post({ status: 'scheduled', scheduledFor: '2026-11-05T09:00:00.000Z' })] }))
    expect(actions(blocks)).toEqual([ACTIONS.open])
    expect(JSON.stringify(blocks)).toContain('<!date^')
  })

  it('a post on several networks is one message acting on all of them', () => {
    const blocks = messageBlocks(input({ posts: [post(), post({ id: 'p2', platform: 'x', platformName: 'X' })] }))
    const els = (blocks as Block[]).find((b) => b.type === 'actions')!.elements!
    expect(els[0].text!.text).toBe('Publish all now')
  })

  it('post copy is plain text, so @channel or a disguised link does nothing', () => {
    const blocks = messageBlocks(input({ posts: [post({ text: '<!channel> <https://evil.example|antwork.io>' })] })) as Block[]
    const copy = blocks.find((b) => b.type === 'section' && b.text?.text.includes('<!channel>'))
    expect(copy?.text?.type).toBe('plain_text')
  })

  it('a draft on a platform that needs media says so', () => {
    const blocks = messageBlocks(input({ posts: [post({ platform: 'instagram', platformName: 'Instagram', needsMedia: true })] }))
    expect(JSON.stringify(blocks)).toContain('needs an image or video')
  })

  it('approvals get Approve and Request changes; failures get Retry and the advice', () => {
    expect(actions(messageBlocks(input({ kind: 'approvals', posts: [post({ status: 'pending_approval' })] })))).toEqual([
      ACTIONS.approve,
      ACTIONS.changes,
      ACTIONS.open,
    ])
    const failed = messageBlocks(input({ kind: 'failure', posts: [post({ status: 'failed', error: 'Reconnect LinkedIn and retry.' })] }))
    expect(actions(failed)).toEqual([ACTIONS.retry, ACTIONS.open])
    expect(JSON.stringify(failed)).toContain('Reconnect LinkedIn and retry.')
  })

  it('a reconnect links to Connections', () => {
    const blocks = messageBlocks(input({ kind: 'reconnect', posts: [], account: { platformName: 'Threads', account: '@iker' } })) as Block[]
    const btn = blocks.find((b) => b.type === 'actions')!.elements![0]
    expect(btn.url).toBe('https://antwork.io/workspace/ws1/connections')
  })

  it('our own lines escape Slack control characters', () => {
    const blocks = messageBlocks(input({ workspaceName: '<!here> & co' }))
    expect(JSON.stringify(blocks)).toContain('&lt;!here&gt; &amp; co')
  })
})
