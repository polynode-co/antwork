import Link from 'next/link'
import { DocsPage } from '@/components/docs/docs-page'

const tools = [
  {
    name: 'get_optimal_posting_times',
    desc: 'get the workspace\'s configured posting schedule and connected platforms. returns the default schedule, connected platforms, and selected accounts.',
    example: { prompt: 'when should i post?', tool: 'antwork.get_optimal_posting_times', result: 'schedule retrieved', info: 'Mon-Fri: 9am, 12pm, 5pm UTC' },
    params: [
      { name: 'workspace_id', type: 'string', required: false, desc: 'workspace id or name. optional if user has only one workspace' },
    ],
  },
  {
    name: 'schedule_post',
    desc: 'schedule a post for publishing at a specific time. the post must exist as a draft first.',
    example: { prompt: 'schedule my latest draft for tomorrow at 9am', tool: 'antwork.schedule_post', result: 'post scheduled', info: 'scheduled for 2026-04-01T09:00:00Z' },
    params: [
      { name: 'post_id', type: 'string', required: true, desc: 'the post id to schedule' },
      { name: 'scheduled_for', type: 'iso 8601', required: true, desc: 'when to publish (e.g. "2026-04-01T10:00:00Z")' },
    ],
  },
]

export default function SchedulingApiPage() {
  return (
    <DocsPage toc={tools.map((t) => ({ id: t.name, label: t.name }))}>
      <div className="space-y-10">
        <div className="hidden md:flex items-center gap-1.5 font-jetbrains text-[11px]">
          <span className="text-[#4B5563]">api reference</span>
          <span className="text-[#4B5563]">/</span>
          <span className="text-[#9CA3AF]">scheduling</span>
        </div>

        <div className="space-y-4">
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">scheduling</h1>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
            view your workspace&apos;s posting schedule and schedule posts for future publication. combine with analytics data to find optimal posting windows.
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
          <Link href="/docs/api/analytics" className="group">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">&lt;&lt; previous</span>
            <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">analytics</span>
          </Link>
          <div />
        </div>
      </div>
    </DocsPage>
  )
}
