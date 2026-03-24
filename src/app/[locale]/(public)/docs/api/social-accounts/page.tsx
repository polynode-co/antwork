import Link from 'next/link'
import { DocsPage } from '@/components/docs/docs-page'

const tools = [
  {
    name: 'list_social_accounts',
    desc: 'retrieve active social media accounts connected to a workspace. returns platform, account name, and handle for each connection.',
    example: { prompt: 'what social accounts do i have connected?', tool: 'antwork.list_social_accounts', result: '3 connected accounts', info: 'linkedin: @johndoe, x: @johndoe, instagram: @johndoe' },
    params: [
      { name: 'workspace_id', type: 'string', required: false, desc: 'workspace id or name. optional if user has only one workspace' },
    ],
  },
]

export default function SocialAccountsApiPage() {
  return (
    <DocsPage toc={[
      ...tools.map((t) => ({ id: t.name, label: t.name })),
      { id: 'platforms', label: 'supported platforms' },
    ]}>
      <div className="space-y-10">
        <div className="hidden md:flex items-center gap-1.5 font-jetbrains text-[11px]">
          <span className="text-[#4B5563]">api reference</span>
          <span className="text-[#4B5563]">/</span>
          <span className="text-[#9CA3AF]">social accounts</span>
        </div>

        <div className="space-y-4">
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">social accounts</h1>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
            view connected social media accounts for a workspace. accounts are connected through the antwork dashboard via oauth.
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

        <div className="space-y-3 pt-4" id="platforms">
          <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// supported_platforms'}</span>
          <div className="border border-[#2a2a2a] bg-[#0F0F0F] p-5">
            <p className="font-ibm-plex text-xs text-[#6B7280] leading-relaxed mb-3">
              antwork supports connecting accounts from the following platforms:
            </p>
            <div className="flex flex-wrap gap-2">
              {['linkedin', 'x', 'facebook', 'instagram', 'threads', 'youtube', 'tiktok', 'pinterest'].map((p) => (
                <span key={p} className="font-jetbrains text-[11px] text-[#FAFAFA] bg-[#1a1a1a] px-2.5 py-1">{p}</span>
              ))}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
          <Link href="/docs/api/posts" className="group">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">&lt;&lt; previous</span>
            <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">posts</span>
          </Link>
          <Link href="/docs/api/media" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">next &gt;&gt;</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">media</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
