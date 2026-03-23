import Link from 'next/link'
import { CodeBlock } from '@/components/docs/code-block'
import { DocsPage } from '@/components/docs/docs-page'

const toc = [
  { id: 'create-an-account', label: 'create an account' },
  { id: 'generate-an-api-key', label: 'generate an api key' },
  { id: 'connect-your-mcp-client', label: 'connect your mcp client' },
  { id: 'create-your-first-post', label: 'create your first post' },
]

export default function DocsHome() {
  return (
    <DocsPage toc={toc}>
      <div className="space-y-10">
        <div className="space-y-4">
          <h1 className="font-jetbrains text-[32px] font-bold text-[#FAFAFA] lowercase">quickstart</h1>
          <p className="font-ibm-plex text-[15px] text-[#6B7280] leading-relaxed">
            get your api key and start managing social media posts in under 2 minutes.
          </p>
        </div>

        <div className="space-y-3" id="create-an-account">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">create an account</h2>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            sign up at antwork.io and connect at least one social media account. antwork will
            analyze your existing content to learn your brand voice.
          </p>
        </div>

        <div className="space-y-3" id="generate-an-api-key">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">generate an api key</h2>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            go to settings &gt; api keys and create a new key. copy it somewhere safe.
            you will need it to authenticate all requests.
          </p>
          <div className="flex gap-2.5 p-3.5 border border-[#2a2a2a] bg-[#0F0F0F]">
            <span className="font-jetbrains text-xs font-bold text-[#F59E0B]">[!]</span>
            <span className="font-ibm-plex text-xs text-[#6B7280] leading-relaxed">
              key format: ak_ prefix + random token. keys are stored as sha-256 hashes and shown only once at creation.
            </span>
          </div>
        </div>

        <div className="space-y-3" id="connect-your-mcp-client">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">connect your mcp client</h2>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            add antwork to your preferred mcp client. here is the setup for claude code:
          </p>
          <CodeBlock title="terminal" code={`claude mcp add antwork \\
  --transport http \\
  --header "X-API-Key: ak_your_key_here" \\
  https://api.antwork.io/mcp`} />
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            for other clients, see the <Link href="/docs/mcp/claude-desktop" className="text-palette-orange hover:underline">mcp integrations</Link> section.
          </p>
        </div>

        <div className="space-y-3" id="create-your-first-post">
          <h2 className="font-jetbrains text-lg font-semibold text-[#FAFAFA] lowercase">create your first post</h2>
          <p className="font-ibm-plex text-[13px] text-[#6B7280] leading-relaxed">
            once connected, ask your ai to create a post. it will use your brand voice,
            pick the best time, and target the right platforms.
          </p>
          <CodeBlock title="claude code" code={`> create a linkedin post about our new api launch`}>
            <pre className="font-jetbrains text-[13px] leading-relaxed">
              <span className="text-[#FAFAFA]">&gt; create a linkedin post about our new api launch</span>{'\n'}
              <span className="text-[#6B7280]">{'  using '}</span><span className="text-palette-orange">antwork.create_post</span><span className="text-[#6B7280]"> ...</span>{'\n\n'}
              <span className="text-[#6B7280]">{'  ['}</span><span className="text-palette-orange">done</span><span className="text-[#6B7280]">{'] post created \u2192 scheduled for 9:00am'}</span>{'\n'}
              <span className="text-[#6B7280]">{'  ['}</span><span className="text-[#06B6D4]">info</span><span className="text-[#6B7280]">{'] platforms: linkedin'}</span>
            </pre>
          </CodeBlock>
        </div>

        <div className="flex items-center justify-end pt-6 border-t border-[#1a1a1a]">
          <Link href="/docs/authentication" className="group text-right">
            <span className="font-jetbrains text-[11px] text-[#4B5563] block">next &gt;&gt;</span>
            <span className="font-jetbrains text-sm text-palette-orange group-hover:text-palette-orange/80 transition-colors">authentication</span>
          </Link>
        </div>
      </div>
    </DocsPage>
  )
}
