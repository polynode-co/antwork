import Link from 'next/link'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'

const toc = [
  { id: 'prerequisites', label: 'prerequisites' },
  { id: 'installation', label: 'installation' },
  { id: 'verify', label: 'verify' },
]

export default function ClaudeCodePage() {
  return (
    <DocsPage toc={toc}>
    <div className="space-y-10">
      <div className="hidden md:flex items-center gap-1.5 font-jetbrains text-[11px]">
        <span className="text-[#4B5563]">mcp integrations</span>
        <span className="text-[#4B5563]">/</span>
        <span className="text-[#9CA3AF]">claude code</span>
      </div>

      <div className="space-y-4">
        <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">claude code</h1>
        <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed max-w-[700px]">
          add antwork as an mcp server in claude code. create, schedule, and manage
          social media posts directly from your terminal.
        </p>
      </div>

      {/* Prerequisites */}
      <div className="border border-[#2a2a2a] bg-[#0F0F0F] p-5 space-y-3" id="prerequisites">
        <h3 className="font-jetbrains text-sm font-semibold text-[#FAFAFA] lowercase">prerequisites</h3>
        <ul className="space-y-1.5 font-ibm-plex text-[13px] text-[#6B7280]">
          <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-palette-orange flex-shrink-0" /> an antwork account with at least one connected social account</li>
          <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-palette-orange flex-shrink-0" /> an api key (generate one in settings &gt; api keys)</li>
          <li className="flex items-center gap-2"><span className="w-1.5 h-1.5 rounded-full bg-palette-orange flex-shrink-0" /> claude code installed</li>
        </ul>
      </div>

      {/* Installation */}
      <div className="space-y-3" id="installation">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// installation'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          add antwork as a remote mcp server using the streamable http transport:
        </p>
        <CodeBlock title="terminal" code={`claude mcp add antwork \\
  --transport http \\
  --header "X-API-Key: ak_your_key_here" \\
  https://api.antwork.io/mcp`} />
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          alternatively, add it to your <code className="font-jetbrains text-palette-orange bg-[#0F0F0F] px-1.5 py-0.5 border border-[#2a2a2a]">.claude/settings.json</code>:
        </p>
        <CodeBlock title=".claude/settings.json" code={`{
  "mcpServers": {
    "antwork": {
      "type": "http",
      "url": "https://api.antwork.io/mcp",
      "headers": {
        "X-API-Key": "ak_your_key_here"
      }
    }
  }
}`} />
      </div>

      {/* Verify */}
      <div className="space-y-3" id="verify">
        <span className="font-jetbrains text-xs text-palette-orange tracking-wider">{'// verify'}</span>
        <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed max-w-[650px]">
          verify it works by asking claude to list your connected accounts:
        </p>
        <CodeBlock title="claude code" code={`> list my connected social accounts`}>
          <pre className="font-jetbrains text-[13px] leading-relaxed">
            <span className="text-[#FAFAFA]">&gt; list my connected social accounts</span>{'\n'}
            <span className="text-[#6B7280]">{'  using '}</span><span className="text-palette-orange">antwork.list_social_accounts</span>{'\n\n'}
            <span className="text-[#6B7280]">{'  ['}</span><span className="text-palette-orange">done</span><span className="text-[#6B7280]">{'] found 3 accounts:'}</span>{'\n'}
            <span className="text-[#6B7280]">{'  '}</span><span className="text-[#FAFAFA]">1. linkedin (iker gonzalez)</span>{'\n'}
            <span className="text-[#6B7280]">{'  '}</span><span className="text-[#FAFAFA]">2. x (@antwork_io)</span>{'\n'}
            <span className="text-[#6B7280]">{'  '}</span><span className="text-[#FAFAFA]">3. instagram (@antwork.io)</span>
          </pre>
        </CodeBlock>
      </div>

      <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
        <Link href="/docs/authentication" className="group">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">&lt;&lt; previous</span>
          <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">authentication</span>
        </Link>
        <Link href="/docs/mcp/claude-desktop" className="group text-right">
          <span className="font-jetbrains text-[11px] text-[#4B5563] block">next &gt;&gt;</span>
          <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">claude desktop</span>
        </Link>
      </div>
    </div>
    </DocsPage>
  )
}
