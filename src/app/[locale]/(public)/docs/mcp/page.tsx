import React from 'react';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';
import { Link } from '@/i18n/routing';
import { LandingHeader } from '@/components/landing/ai-native/landing-header';
import { LandingFooter } from '@/components/landing/ai-native/landing-footer';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const descriptions = {
    en: 'Connect Antwork to Claude, ChatGPT, or any MCP-compatible AI assistant. OAuth 2.0, scoped permissions, 35 tools for posts, brand DNA, analytics, and media.',
    es: 'Conecta Antwork con Claude, ChatGPT o cualquier asistente IA compatible con MCP. OAuth 2.0, permisos por alcance, 35 herramientas para posts, marca, analítica y medios.',
  };
  return generatePageMetadata({
    locale,
    title: 'Antwork MCP connector — docs',
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/docs/mcp',
  });
}

export default async function McpDocsPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <div className="min-h-screen bg-[#FDFCF9] text-[#1A1A1A]">
      <LandingHeader />

      <main className="max-w-3xl mx-auto px-6 md:px-12 py-12 md:py-20">
        <div className="space-y-2 mb-12">
          <div className="flex items-center gap-2">
            <span className="w-5 h-px bg-[#FF6D1F]" />
            <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
              Developer docs
            </span>
          </div>
          <h1 className="font-playfair text-[42px] md:text-[56px] font-bold leading-[1.05] tracking-tight">
            Antwork MCP connector
          </h1>
          <p className="font-sans text-[16px] md:text-[18px] text-[#555555] max-w-2xl pt-2">
            Connect Antwork to Claude, ChatGPT, Cursor, or any MCP-compatible AI assistant.
            Manage posts, brand DNA, analytics, and media from inside the chat — without
            switching tabs.
          </p>
        </div>

        <Section title="Overview">
          <P>
            Antwork exposes its full social media management surface as an{' '}
            <Code>MCP</Code> (Model Context Protocol) server. Once connected, your AI
            assistant can draft, schedule, and publish posts, read brand strategy, fetch
            engagement metrics, and manage media — all on behalf of the authenticated
            Antwork user.
          </P>
          <P>
            The connector follows the published{' '}
            <ExtLink href="https://modelcontextprotocol.io/extensions/apps/build">
              MCP Apps spec
            </ExtLink>
            : tool calls return both structured data and embedded UI widgets (calendar,
            posts table, analytics chart, media gallery, post preview) that render inline
            in supported hosts.
          </P>
        </Section>

        <Section title="Server endpoint">
          <KV k="URL" v="https://api.antwork.io/mcp" />
          <KV k="Transport" v="Streamable HTTP" />
          <KV k="Authentication" v="OAuth 2.0 (authorization code + PKCE)" />
          <KV k="Discovery" v="https://api.antwork.io/.well-known/oauth-authorization-server" />
        </Section>

        <Section title="Add to Claude.ai">
          <Ol>
            <li>
              Open <strong>Settings → Connectors</strong> in Claude.ai.
            </li>
            <li>
              Click <strong>Add custom connector</strong>.
            </li>
            <li>
              Paste <Code>https://api.antwork.io/mcp</Code> as the server URL.
            </li>
            <li>Sign in with your Antwork account when prompted and approve the requested scopes.</li>
            <li>The 35 Antwork tools become available in any new chat.</li>
          </Ol>
          <P className="mt-4 text-[14px] text-[#777777]">
            Don&apos;t have an Antwork account?{' '}
            <Link href="/" className="text-[#FF6D1F] hover:underline">
              Sign up free
            </Link>{' '}
            — no card required.
          </P>
        </Section>

        <Section title="OAuth scopes">
          <P>
            Tokens are granted per-scope. Each tool enforces the minimum scope it needs
            via JWT verification on every request.
          </P>
          <Table
            rows={[
              ['read', 'List posts, media, brand DNA, analytics, voice profiles. Implied by all higher scopes.'],
              ['write', 'Create and update drafts, brand guidelines, workspace settings, attach media.'],
              ['publish', 'Publish or schedule posts to connected social platforms; retry failures; delete posts.'],
              ['media', 'Upload and delete items in the workspace media library.'],
            ]}
          />
        </Section>

        <Section title="Tools">
          <P>
            35 tools across 6 categories. Each tool returns a structured JSON response;
            12 of them additionally surface an interactive UI widget via the{' '}
            <Code>_meta.ui.resourceUri</Code> field.
          </P>
          <SubSection title="Workspace discovery">
            <ToolList items={['whoami', 'list_workspaces', 'get_workspace_context', 'get_workspace_settings', 'get_voice_profiles', 'get_platform_limits']} />
          </SubSection>
          <SubSection title="Posts (read)">
            <ToolList items={['list_posts', 'search_posts', 'get_post', 'get_post_history', 'get_post_stats', 'get_calendar', 'fetch_platform_posts']} />
          </SubSection>
          <SubSection title="Posts (write)">
            <ToolList items={['create_post', 'update_post', 'duplicate_post', 'delete_post', 'schedule_post', 'publish_post', 'retry_failed_post', 'generate_post', 'create_campaign']} />
          </SubSection>
          <SubSection title="Social accounts">
            <ToolList items={['list_social_accounts', 'get_connection_urls', 'get_optimal_posting_times']} />
          </SubSection>
          <SubSection title="Analytics">
            <ToolList items={['get_performance', 'get_engagement_history']} />
          </SubSection>
          <SubSection title="Media">
            <ToolList items={['list_media', 'get_media', 'upload_media', 'attach_media', 'delete_media']} />
          </SubSection>
          <SubSection title="Brand and workspace settings">
            <ToolList items={['update_brand_guidelines', 'update_brand_identity', 'update_workspace_settings']} />
          </SubSection>
        </Section>

        <Section title="UI widgets">
          <P>
            Tools that return list-shaped or chart-shaped data attach an{' '}
            <Code>_meta.ui.resourceUri</Code> pointing to one of five embedded apps.
            Hosts that support MCP Apps render them inline; other hosts simply surface
            the structured data.
          </P>
          <List
            items={[
              ['Posts table', 'list_posts, search_posts'],
              ['Post preview', 'get_post, create_post, update_post, duplicate_post, generate_post'],
              ['Analytics chart', 'get_engagement_history, get_post_history'],
              ['Media gallery', 'list_media, get_media'],
              ['Calendar', 'get_calendar'],
            ]}
          />
        </Section>

        <Section title="Data and privacy">
          <P>
            The connector accesses only data the authenticated Antwork user already
            owns inside their workspace. No conversation content is collected; tool
            calls are logged for the user&apos;s own activity feed only and follow
            the standard Antwork retention policy.
          </P>
          <P>
            See the{' '}
            <Link href="/privacy" className="text-[#FF6D1F] hover:underline">
              privacy policy
            </Link>{' '}
            for the full data flow, retention windows, and revocation steps.
          </P>
        </Section>

        <Section title="Revoking access">
          <Ol>
            <li>
              In Claude.ai: <strong>Settings → Connectors → Antwork → Disconnect</strong>.
              Removes the OAuth tokens on the host side.
            </li>
            <li>
              In Antwork: <strong>Settings → Connected apps</strong>. Revokes server-side
              tokens and prevents future use of any cached refresh tokens.
            </li>
            <li>
              For full data removal, submit a request via{' '}
              <Link href="/data-deletion-request" className="text-[#FF6D1F] hover:underline">
                /data-deletion-request
              </Link>
              .
            </li>
          </Ol>
        </Section>

        <Section title="Support">
          <P>
            For integration questions, open an issue on{' '}
            <ExtLink href="https://github.com/antwork-io/antwork/issues">
              github.com/antwork-io/antwork/issues
            </ExtLink>{' '}
            or email{' '}
            <a href="mailto:iker.gonzalez@antwork.io" className="text-[#FF6D1F] hover:underline">
              iker.gonzalez@antwork.io
            </a>
            .
          </P>
        </Section>
      </main>

      <LandingFooter />
    </div>
  );
}

// ── Local presentational helpers ─────────────────────────────────────

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-12">
      <h2 className="font-playfair text-[26px] md:text-[30px] font-bold tracking-tight mb-4">
        {title}
      </h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function SubSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-5">
      <h3 className="font-sans text-[13px] font-semibold uppercase tracking-[0.12em] text-[#777777] mb-2">
        {title}
      </h3>
      {children}
    </div>
  );
}

function P({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={`font-sans text-[15px] leading-[1.7] text-[#1A1A1A] ${className || ''}`}>
      {children}
    </p>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="font-mono text-[13px] bg-[#FAF7F1] border border-[#E5E2DC] px-1.5 py-0.5 rounded-sm">
      {children}
    </code>
  );
}

function ExtLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-[#FF6D1F] hover:underline"
    >
      {children}
    </a>
  );
}

function KV({ k, v }: { k: string; v: string }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-3 py-2 border-b border-[#E5E2DC] last:border-b-0">
      <span className="font-sans text-[12px] font-semibold text-[#777777] uppercase tracking-wider pt-0.5">
        {k}
      </span>
      <code className="font-mono text-[14px] text-[#1A1A1A] break-all">{v}</code>
    </div>
  );
}

function Ol({ children }: { children: React.ReactNode }) {
  return (
    <ol className="list-decimal pl-5 space-y-2 font-sans text-[15px] leading-[1.7] text-[#1A1A1A] marker:text-[#777777]">
      {children}
    </ol>
  );
}

function Table({ rows }: { rows: [string, string][] }) {
  return (
    <div className="border border-[#E5E2DC] mt-2">
      {rows.map(([k, v], i) => (
        <div
          key={k}
          className={`grid grid-cols-[120px_1fr] gap-4 px-4 py-3 ${
            i < rows.length - 1 ? 'border-b border-[#E5E2DC]' : ''
          } ${i % 2 === 1 ? 'bg-[#FAF7F1]' : 'bg-[#FDFCF9]'}`}
        >
          <code className="font-mono text-[13px] text-[#FF6D1F] font-semibold">{k}</code>
          <span className="font-sans text-[14px] text-[#1A1A1A] leading-[1.5]">{v}</span>
        </div>
      ))}
    </div>
  );
}

function ToolList({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((t) => (
        <code
          key={t}
          className="font-mono text-[12.5px] bg-[#FAF7F1] border border-[#E5E2DC] px-2 py-1 rounded-sm text-[#1A1A1A]"
        >
          {t}
        </code>
      ))}
    </div>
  );
}

function List({ items }: { items: [string, string][] }) {
  return (
    <ul className="space-y-2 mt-2">
      {items.map(([label, value]) => (
        <li key={label} className="font-sans text-[14px] leading-[1.6] text-[#1A1A1A]">
          <strong className="text-[#1A1A1A]">{label}</strong>{' '}
          <span className="text-[#555555]">— {value}</span>
        </li>
      ))}
    </ul>
  );
}
