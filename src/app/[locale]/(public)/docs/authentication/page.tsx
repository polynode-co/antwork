import Link from 'next/link'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'

const toc = [
  { id: 'creating-an-api-key', label: 'creating an api key' },
  { id: 'using-your-key', label: 'using your key' },
  { id: 'key-format', label: 'key format' },
]

export default function AuthenticationPage() {
  return (
    <DocsPage toc={toc}>
      <div className="space-y-10">
        <div className="space-y-4">
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">authentication</h1>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            all requests to the antwork mcp server require an api key. keys are user-scoped
            and grant access to all your workspaces.
          </p>
        </div>

        <div className="space-y-3" id="creating-an-api-key">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">creating an api key</h2>
          <ol className="space-y-2 font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed list-none">
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">1.</span> go to your workspace settings</li>
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">2.</span> click the api keys tab</li>
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">3.</span> enter a label and click create key</li>
            <li className="flex gap-2"><span className="text-palette-orange font-jetbrains font-bold">4.</span> copy the key immediately. it is only shown once.</li>
          </ol>
        </div>

        <div className="space-y-3" id="using-your-key">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">using your key</h2>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            pass your api key via the <code className="font-jetbrains text-palette-orange bg-[#0F0F0F] px-1.5 py-0.5 border border-[#2a2a2a]">X-API-Key</code> header
            or as an environment variable when configuring your mcp client.
          </p>
          <CodeBlock title="http header" code={`X-API-Key: ak_your_key_here`} />
          <CodeBlock title="environment variable" code={`export ANTWORK_API_KEY=ak_your_key_here`} />
        </div>

        <div className="space-y-3" id="key-format">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">key format</h2>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            all api keys start with the prefix <code className="font-jetbrains text-[#06B6D4] bg-[#0F0F0F] px-1.5 py-0.5 border border-[#2a2a2a]">ak_</code> followed
            by a random token. keys are stored as sha-256 hashes and cannot be retrieved after creation.
          </p>
        </div>

        <div className="flex items-center justify-between pt-6 border-t border-[#1a1a1a]">
          <Link href="/docs" className="group">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">&lt;&lt; previous</span>
            <span className="font-jetbrains text-sm text-[#9CA3AF] group-hover:text-[#FAFAFA] transition-colors">quickstart</span>
          </Link>
          <Link href="/docs/mcp/claude-code" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">next &gt;&gt;</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">claude code</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
