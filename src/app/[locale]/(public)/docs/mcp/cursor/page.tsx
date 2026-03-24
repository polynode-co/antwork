import Link from 'next/link'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'

const toc = [
  { id: 'configuration', label: 'configuration' },
  { id: 'usage', label: 'usage' },
]

export default function CursorPage() {
  return (
    <DocsPage toc={toc}>
    <div className="space-y-10">
      <div className="hidden md:flex items-center gap-1.5 font-jetbrains text-[11px]">
        <span className="text-[#4B5563]">mcp integrations</span>
        <span className="text-[#4B5563]">/</span>
        <span className="text-[#9CA3AF]">cursor</span>
      </div>

      <div className="space-y-4">
        <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">cursor</h1>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
          use antwork tools inside cursor. manage your social media without leaving your editor.
        </p>
      </div>

      <div className="space-y-3" id="configuration">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// configuration'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          add antwork to your project&apos;s <code className="font-jetbrains text-palette-orange bg-[#0F0F0F] px-1.5 py-0.5 border border-[#2a2a2a]">.cursor/mcp.json</code> or
          your global cursor settings:
        </p>
        <CodeBlock title=".cursor/mcp.json" code={`{
  "mcpServers": {
    "antwork": {
      "url": "https://api.antwork.io/mcp",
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
          once configured, you can use antwork tools in cursor&apos;s ai chat. ask cursor to
          create posts, check analytics, or schedule content while you code.
        </p>
      </div>

      <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
        <Link href="/docs/mcp/claude-desktop" className="group">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">&lt;&lt; previous</span>
          <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">claude desktop</span>
        </Link>
        <Link href="/docs/mcp/windsurf" className="group text-right">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">next &gt;&gt;</span>
          <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">windsurf</span>
        </Link>
      </div>
    </div>
    </DocsPage>
  )
}
