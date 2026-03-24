import Link from 'next/link'
import { DocsPage } from '@/components/docs/docs-page'

const tools = [
  {
    name: 'create_post',
    desc: 'create a new draft post in your workspace. supports multi-platform targeting and scheduling.',
    example: { prompt: 'create a linkedin post about our new api launch', tool: 'antwork.create_post', result: 'post created', info: 'postId: "V99wcx7vjNo..."' },
    params: [
      { name: 'text', type: 'string', required: true, desc: 'the post content' },
      { name: 'platforms', type: 'string[]', required: false, desc: 'target platforms (e.g. ["linkedin", "x"])' },
      { name: 'hashtags', type: 'string[]', required: false, desc: 'hashtags without the # prefix' },
      { name: 'goal', type: 'string', required: false, desc: 'post goal (e.g. "Educate", "Engage", "Promote")' },
      { name: 'scheduled_for', type: 'iso 8601', required: false, desc: 'schedule datetime (e.g. "2026-04-01T10:00:00Z")' },
    ],
  },
  {
    name: 'list_posts',
    desc: 'list all posts in your workspace with optional filtering by status.',
    example: { prompt: 'show me my draft posts', tool: 'antwork.list_posts', result: '5 draft posts found', info: 'filtered by status: draft' },
    params: [
      { name: 'status', type: 'string', required: false, desc: 'filter by status (draft, scheduled, published, failed)' },
      { name: 'limit', type: 'number', required: false, desc: 'max results to return (default: 20)' },
    ],
  },
  {
    name: 'get_post',
    desc: 'retrieve a single post by id with full details.',
    example: { prompt: 'get the details of post V99wcx7vjNo', tool: 'antwork.get_post', result: 'post retrieved', info: 'status: draft, platforms: linkedin, x' },
    params: [
      { name: 'post_id', type: 'string', required: true, desc: 'the post id' },
    ],
  },
  {
    name: 'update_post',
    desc: 'update an existing post.',
    example: { prompt: 'change that post to target twitter instead', tool: 'antwork.update_post', result: 'post updated', info: 'updatedFields: platforms' },
    params: [
      { name: 'post_id', type: 'string', required: true, desc: 'the post id to update' },
      { name: 'text', type: 'string', required: false, desc: 'new post text' },
      { name: 'platforms', type: 'string[]', required: false, desc: 'updated platform list' },
      { name: 'hashtags', type: 'string[]', required: false, desc: 'updated hashtags without # prefix' },
      { name: 'goal', type: 'string', required: false, desc: 'updated goal' },
      { name: 'status', type: 'string', required: false, desc: '"draft" or "scheduled"' },
      { name: 'scheduled_for', type: 'iso 8601', required: false, desc: 'schedule datetime' },
    ],
  },
  {
    name: 'delete_post',
    desc: 'permanently delete a draft post.',
    example: { prompt: 'delete that draft post', tool: 'antwork.delete_post', result: 'post deleted', info: 'postId: "V99wcx7vjNo..."' },
    params: [
      { name: 'post_id', type: 'string', required: true, desc: 'the post id to delete' },
    ],
  },
  {
    name: 'publish_post',
    desc: 'immediately publish a draft post to all targeted platforms.',
    example: { prompt: 'publish my latest post now', tool: 'antwork.publish_post', result: 'post published', info: 'published to: linkedin, x' },
    params: [
      { name: 'post_id', type: 'string', required: true, desc: 'the post id to publish' },
    ],
  },
  {
    name: 'schedule_post',
    desc: 'schedule a draft post for future publication.',
    example: { prompt: 'schedule that post for tomorrow at 9am', tool: 'antwork.schedule_post', result: 'post scheduled', info: 'scheduled for 2026-04-01T09:00:00Z' },
    params: [
      { name: 'post_id', type: 'string', required: true, desc: 'the post id to schedule' },
      { name: 'scheduled_for', type: 'iso 8601', required: true, desc: 'when to publish' },
    ],
  },
  {
    name: 'retry_failed_post',
    desc: 'retry a post that failed to publish.',
    example: { prompt: 'retry that failed linkedin post', tool: 'antwork.retry_failed_post', result: 'post retried', info: 'publishing to: linkedin' },
    params: [
      { name: 'post_id', type: 'string', required: true, desc: 'the failed post id to retry' },
    ],
  },
  {
    name: 'duplicate_post',
    desc: 'duplicate an existing post, optionally changing platforms or text.',
    example: { prompt: 'duplicate that post but target instagram instead', tool: 'antwork.duplicate_post', result: 'post duplicated', info: 'new postId: "Xa2bcd9eFg..."' },
    params: [
      { name: 'post_id', type: 'string', required: true, desc: 'the source post id to duplicate' },
      { name: 'platforms', type: 'string[]', required: false, desc: 'override platforms for the new post' },
      { name: 'text', type: 'string', required: false, desc: 'override text for the new post' },
    ],
  },
]

export default function PostsApiPage() {
  return (
    <DocsPage toc={tools.map((t) => ({ id: t.name, label: t.name }))}>
      <div className="space-y-10">
        <div className="hidden md:flex items-center gap-1.5 font-jetbrains text-[11px]">
          <span className="text-[#4B5563]">api reference</span>
          <span className="text-[#4B5563]">/</span>
          <span className="text-[#9CA3AF]">posts</span>
        </div>

        <div className="space-y-4">
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">posts</h1>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
            create, list, update, and manage social media posts across all connected platforms.
          </p>
        </div>

        {tools.map((tool) => (
          <div key={tool.name} id={tool.name} className="border border-[#2a2a2a] bg-[#0F0F0F] p-5 space-y-4">
            <div className="space-y-2">
              <h3 className="font-jetbrains text-base font-bold text-palette-orange lowercase">{tool.name}</h3>
              <p className="font-ibm-plex text-xs text-[#6B7280] leading-relaxed">{tool.desc}</p>
            </div>

            <div className="border border-[#1a1a1a] bg-[#0A0A0A] p-3 overflow-x-auto">
              <pre className="font-jetbrains text-[11px] leading-relaxed">
                <span className="text-[#FAFAFA]">&gt; {tool.example.prompt}</span>{'\n'}
                <span className="text-[#6B7280]">{'  using '}</span><span className="text-palette-orange">{tool.example.tool}</span>{'\n\n'}
                <span className="text-[#6B7280]">{'  ['}</span><span className="text-palette-orange">done</span><span className="text-[#6B7280]">{'] '}{tool.example.result}</span>{'\n'}
                <span className="text-[#6B7280]">{'  ['}</span><span className="text-[#06B6D4]">info</span><span className="text-[#6B7280]">{'] '}{tool.example.info}</span>
              </pre>
            </div>

            <div className="space-y-1">
              <span className="font-jetbrains text-[11px] font-semibold text-[#4B5563] tracking-wider uppercase">parameters</span>
              <div className="space-y-0">
                {tool.params.map((param) => (
                  <div key={param.name} className="py-2 border-b border-[#1a1a1a] last:border-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-jetbrains text-xs font-medium text-[#FAFAFA]">{param.name}</span>
                      <span className="font-jetbrains text-xs text-[#06B6D4]">{param.type}</span>
                      <span className={`font-jetbrains text-[10px] ${param.required ? 'text-palette-orange' : 'text-[#4B5563]'}`}>
                        {param.required ? 'required' : 'optional'}
                      </span>
                    </div>
                    <span className="font-ibm-plex text-xs text-[#6B7280] mt-1 block">{param.desc}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}

        <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
          <Link href="/docs/api/workspace" className="group">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">&lt;&lt; previous</span>
            <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">workspace</span>
          </Link>
          <Link href="/docs/api/social-accounts" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">next &gt;&gt;</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">social accounts</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
