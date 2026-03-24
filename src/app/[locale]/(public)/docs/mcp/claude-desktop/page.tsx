import Link from 'next/link'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'

const toc = [
  { id: 'configuration', label: 'configuration' },
  { id: 'usage', label: 'usage' },
]

export default function ClaudeDesktopPage() {
  return (
    <DocsPage toc={toc}>
    <div className="space-y-10">
      <div className="hidden md:flex items-center gap-1.5 font-jetbrains text-[11px]">
        <span className="text-[#4B5563]">mcp integrations</span>
        <span className="text-[#4B5563]">/</span>
        <span className="text-[#9CA3AF]">claude desktop</span>
      </div>

      <div className="space-y-4">
        <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">claude desktop</h1>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
          connect antwork to claude desktop via mcp. draft, review, and publish
          social media posts conversationally.
        </p>
      </div>

      <div className="space-y-3" id="configuration">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// configuration'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          open your claude desktop config file and add the antwork server:
        </p>
        <ul className="space-y-1 font-ibm-plex text-[13px] text-[#6B7280]">
          <li><span className="text-[#9CA3AF]">macos:</span> ~/Library/Application Support/Claude/claude_desktop_config.json</li>
          <li><span className="text-[#9CA3AF]">windows:</span> %APPDATA%\Claude\claude_desktop_config.json</li>
        </ul>
        <CodeBlock title="claude_desktop_config.json" code={`{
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
          restart claude desktop after saving. you can now ask claude to manage your social media:
        </p>
        <div className="border border-[#2a2a2a] bg-[#0F0F0F] p-5 space-y-2 font-ibm-plex text-[13px] text-[#6B7280]">
          <p className="text-[#9CA3AF]">example prompts:</p>
          <ul className="space-y-1.5">
            <li className="flex items-center gap-2"><span className="text-palette-orange">&gt;</span> <span className="text-[#FAFAFA]">create a linkedin post about our product launch</span></li>
            <li className="flex items-center gap-2"><span className="text-palette-orange">&gt;</span> <span className="text-[#FAFAFA]">show me my best performing posts this week</span></li>
            <li className="flex items-center gap-2"><span className="text-palette-orange">&gt;</span> <span className="text-[#FAFAFA]">schedule a post for tomorrow at the optimal time</span></li>
          </ul>
        </div>
      </div>

      <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
        <Link href="/docs/mcp/claude-code" className="group">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">&lt;&lt; previous</span>
          <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">claude code</span>
        </Link>
        <Link href="/docs/mcp/cursor" className="group text-right">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">next &gt;&gt;</span>
          <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">cursor</span>
        </Link>
      </div>
    </div>
    </DocsPage>
  )
}
