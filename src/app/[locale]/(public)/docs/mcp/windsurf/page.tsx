import Link from 'next/link'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'

const toc = [
  { id: 'configuration', label: 'configuration' },
  { id: 'usage', label: 'usage' },
]

export default function WindsurfPage() {
  return (
    <DocsPage toc={toc}>
    <div className="space-y-10">
      <div className="hidden md:flex items-center gap-1.5 font-jetbrains text-[11px]">
        <span className="text-[#4B5563]">mcp integrations</span>
        <span className="text-[#4B5563]">/</span>
        <span className="text-[#9CA3AF]">windsurf</span>
      </div>

      <div className="space-y-4">
        <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">windsurf</h1>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
          integrate antwork into your windsurf workflow. post, schedule, and analyze
          social media from your ide.
        </p>
      </div>

      <div className="space-y-3" id="configuration">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// configuration'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          open windsurf settings and add antwork as an mcp server. windsurf supports
          the streamable http transport:
        </p>
        <CodeBlock title="windsurf mcp config" code={`{
  "mcpServers": {
    "antwork": {
      "serverUrl": "https://api.antwork.io/mcp",
      "headers": {
        "X-API-Key": "ak_your_key_here"
      }
    }
  }
}`} />
      </div>

      <div className="space-y-3" id="usage">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// usage'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          after adding the server, windsurf&apos;s ai assistant (cascade) can use all antwork
          tools. ask it to create posts, pull analytics, or manage your social accounts.
        </p>
      </div>

      <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
        <Link href="/docs/mcp/cursor" className="group">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">&lt;&lt; previous</span>
          <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">cursor</span>
        </Link>
        <Link href="/docs/api/posts" className="group text-right">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">next &gt;&gt;</span>
          <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">api: posts</span>
        </Link>
      </div>
    </div>
    </DocsPage>
  )
}
