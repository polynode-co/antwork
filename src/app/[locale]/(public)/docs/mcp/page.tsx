import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { getMessages, createTranslator } from '@/lib/translations'
import { Link } from '@/i18n/routing'
import { MCP_TOOL_COUNT } from '@/lib/mcp-tool-count'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Sub,
  List,
  Callout,
  Code,
  Pre,
} from '@/components/docs/docs-page-layout'
import { McpClientGrid } from '@/components/docs/mcp-client-grid'
import { SetupPromptCard } from '@/components/onboarding/setup-prompt-card'
import { automationClients } from '@/lib/automation-pages'
import { CHATGPT_APP_URL } from '@/lib/mcp-install'

// Cache for an hour — docs change slowly.
/**
 * What this page no longer publishes, and why it should not come back.
 *
 * §Limits & quotas listed five bullets. Two of them described enforcement that
 * does not exist: a "60 tool calls / minute / workspace" soft limit returning
 * HTTP 429 with `Retry-After` (there is no limiter, no 429 and no `Retry-After`
 * anywhere in agent-service), and a "1 year max horizon" on scheduled posts
 * (nothing validates an upper bound — `create_post` and `schedule_post` check
 * only that the time parses and is in the future). A third restated the upload
 * ceilings that `/docs/limits` derives from the constants, hand-typed here so
 * it could drift from them. The footer offered "Pro and Business plans" with
 * "higher monthly allowances" for image generation, voice-profile refresh and
 * brand extraction — four things that no longer exist, on two plans we do not
 * sell.
 *
 * That is the same failure #1049 deleted `PLATFORM_MEDIA_SPECIFICATIONS.md`
 * for: a page asserting rules the server does not apply. The section now points
 * at the two pages whose numbers are read from what is enforced, and keeps only
 * the token lifetimes, which are this surface's own.
 *
 * The changelog is gone too. One entry, dated May 2026, wrong in three of its
 * four bullets by August: 35 tools against 38 registered, "four MCP Apps"
 * against five, voice profiles as a tool category after the whole module was
 * deleted, and per-platform `accountResults` after the single-account
 * migration removed that shape. Nothing had updated it in four months, which is
 * the honest measure of whether it was going to be maintained.
 */

export const revalidate = 3600

const SERVER_URL = 'https://api.antwork.io/mcp'

// Exact snippets for headless clients. Hoisted so each copy button hands over
// the same string that is on screen.
const HEADLESS_CLAUDE_CODE = `claude mcp add --transport http antwork https://api.antwork.io/mcp \\
  --header "Authorization: Bearer $ANTWORK_API_KEY"`

const HEADLESS_CODEX = `[mcp_servers.antwork]
url = "https://api.antwork.io/mcp"
bearer_token_env_var = "ANTWORK_API_KEY"`

const HEADLESS_SDK_TS = `mcpServers: {
  antwork: {
    type: "http",
    url: "https://api.antwork.io/mcp",
    headers: { Authorization: \`Bearer \${process.env.ANTWORK_API_KEY}\` },
  },
},
allowedTools: ["mcp__antwork__*"],`

const HEADLESS_SDK_PY = `mcp_servers={
    "antwork": {
        "type": "http",
        "url": "https://api.antwork.io/mcp",
        "headers": {"Authorization": f"Bearer {os.environ['ANTWORK_API_KEY']}"},
    }
},
allowed_tools=["mcp__antwork__*"],`

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsMcp.meta')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('title'),
    description: t('description'),
    type: 'docs',
    path: '/docs/mcp',
    noIndex: isDev,
  })
}

// Splits a translated string on backticks so we can render `code`-marked
// fragments as <Code> while keeping plain prose around them. Translators
// can write "Run `tools/list` to see the schemas" in either locale and the
// inline rendering stays correct.
function renderInlineCode(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`)/g)
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith('`') && part.endsWith('`') && part.length > 1 ? (
          <Code key={i}>{part.slice(1, -1)}</Code>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        ),
      )}
    </>
  )
}

export default async function McpDocsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsMcp')
  const copy = { copyLabel: t('header.copyLabel'), copiedLabel: t('header.copiedLabel') }

  // The catalogue moved to `/docs/mcp/tools`; the chip still states its size,
  // from the same module that page counts with.
  const toolCount = String(MCP_TOOL_COUNT)

  const sections: DocsSection[] = [
    {
      id: 'overview',
      title: t('overview.title'),
      content: (
        <>
          <P>
            {t('overview.intro').split('Model Context Protocol').map((chunk, i, arr) => (
              <React.Fragment key={i}>
                {chunk}
                {i < arr.length - 1 && (
                  <Link
                    href="/automate"
                    className="text-flame underline hover:no-underline"
                  >
                    {t('overview.introLinkLabel')}
                  </Link>
                )}
              </React.Fragment>
            ))}
          </P>
          <Sub>{t('overview.whatYouCanDoTitle')}</Sub>
          <List marker="check" items={t.raw('overview.capabilities') as string[]} />
          <Pre
            label={t('overview.serverUrlTitle')}
            copyValue={SERVER_URL}
            copyLabel={t('header.copyLabel')}
            copiedLabel={t('header.copiedLabel')}
          >
            {SERVER_URL}
          </Pre>
          <P>
            {t('overview.serverUrlNote1')}
            <a href="#authentication" className="text-[#FF6D1F] underline hover:no-underline">
              {t('overview.serverUrlNoteLink')}
            </a>
            {t('overview.serverUrlNote2')}
          </P>
        </>
      ),
    },
    {
      id: 'quick-start',
      title: t('quickStart.title'),
      tocMeta: t('toc.clients', { count: String(automationClients().length) }),
      content: (
        <>
          <P>{t('quickStart.intro')}</P>

          {/* The install steps live on `/automate/<client>`, not here. This
              page used to render all eight blocks inline, which put the same
              content on nine URLs competing for the same queries and buried
              each client's steps two thirds of the way down a long reference.
              The grid pointed at `/docs/mcp/<client>` until those were retired
              into the automate hubs — same eight clients, same array, one page
              each instead of two. */}
          <P>{t('quickStart.perClientIntro')}</P>
          <McpClientGrid />
          <P>
            {t('quickStart.chatgptListingLead')}{' '}
            <a href={CHATGPT_APP_URL} target="_blank" rel="noopener noreferrer" className="text-[#FF6D1F] underline hover:no-underline">
              {t('quickStart.chatgptListingLink')}
            </a>{' '}
            {t('quickStart.chatgptListingTail')}
          </P>

          {/* The other eight-ninths of the MCP client list. Same card the
              in-app Connections page renders, and it carries its own copy, so
              the one prompt cannot drift between the two surfaces. */}
          <SetupPromptCard className="mt-4" />

          <Callout>
            <strong>{t('callouts.signupFirstStrong')}</strong>{' '}
            {t('callouts.signupFirst')
              .replace('antwork.io/login', '__SIGNUP_LINK__')
              .split('__SIGNUP_LINK__')
              .map((chunk, i, arr) => (
                <React.Fragment key={i}>
                  {chunk}
                  {i < arr.length - 1 && (
                    <Link
                      href="/login"
                      className="text-[#FF6D1F] underline hover:no-underline"
                    >
                      antwork.io/login
                    </Link>
                  )}
                </React.Fragment>
              ))}
          </Callout>

          {/* A self-hosted instance is added by its own URL, not through
              the listed connector; the steps live on the self-hosting page. */}
          <Callout>
            <strong>{t('callouts.selfHostedStrong')}</strong> {t('callouts.selfHosted')}{' '}
            <Link
              href="/docs/self-hosting#connect-your-instance"
              className="text-[#FF6D1F] underline hover:no-underline"
            >
              {t('callouts.selfHostedLink')}
            </Link>
          </Callout>
        </>
      ),
    },
    {
      // Headless clients (Agent SDK, CI, `codex exec`) cannot open the OAuth
      // consent screen, so they send a REST API key as the bearer token.
      // See agent-service/app/mcp/api_keys.py.
      id: 'headless',
      title: t('headless.title'),
      content: (
        <>
          <P>{renderInlineCode(t('headless.intro'))}</P>
          <P>
            {renderInlineCode(t('headless.keyStep'))}{' '}
            <Link href="/home?to=api-keys" className="text-[#FF6D1F] underline hover:no-underline">
              {t('headless.keyLink')}
            </Link>
          </P>
          <Sub>{t('headless.claudeCodeTitle')}</Sub>
          <Pre label="Claude Code" copyValue={HEADLESS_CLAUDE_CODE} {...copy}>
            {HEADLESS_CLAUDE_CODE}
          </Pre>
          <Sub>{t('headless.codexTitle')}</Sub>
          <P>{renderInlineCode(t('headless.codexBody'))}</P>
          <Pre label="~/.codex/config.toml" copyValue={HEADLESS_CODEX} {...copy}>
            {HEADLESS_CODEX}
          </Pre>
          <Sub>{t('headless.sdkTitle')}</Sub>
          <Pre label="TypeScript" copyValue={HEADLESS_SDK_TS} {...copy}>
            {HEADLESS_SDK_TS}
          </Pre>
          <Pre label="Python" copyValue={HEADLESS_SDK_PY} {...copy}>
            {HEADLESS_SDK_PY}
          </Pre>
          <Callout>{renderInlineCode(t('headless.scopesNote'))}</Callout>
        </>
      ),
    },
    {
      // Antwork renders nothing in the chat since #1843 (2026-10-16). Every
      // post result carries these links instead, built by `_post_edit_url` in
      // agent-service/app/mcp/server.py; the composer reads `?focus=`.
      id: 'links',
      title: t('links.title'),
      content: (
        <>
          <P>{t('links.intro')}</P>
          <List items={(t.raw('links.items') as string[]).map((item, i) => (
            <React.Fragment key={i}>{renderInlineCode(item)}</React.Fragment>
          ))} />
          <P>{renderInlineCode(t('links.outro'))}</P>
        </>
      ),
    },
    {
      // How a file gets from a conversation into Antwork, per client. The
      // sandbox path (Claude with code execution) only works once the user
      // allows api.antwork.io, which is a setting we cannot change for them;
      // add_media(upload=...) says the same when the upload is blocked.
      id: 'media',
      title: t('media.title'),
      content: (
        <>
          <P>{renderInlineCode(t('media.intro'))}</P>
          <List
            items={(['composer', 'sandbox', 'chatgpt', 'terminal', 'library'] as const).map((k) => (
              <React.Fragment key={k}>
                <strong>{t(`media.${k}Title`)}</strong> {renderInlineCode(t(`media.${k}Body`))}
              </React.Fragment>
            ))}
          />
          <Callout>{renderInlineCode(t('media.sandboxNote'))}</Callout>
        </>
      ),
    },
    {
      // Autopilot routines (src/lib/routines/): the plan lives in Antwork, the
      // writing in the user's AI. Who starts each run is the routine's trigger.
      id: 'autopilot',
      title: t('autopilot.title'),
      content: (
        <>
          <P>{renderInlineCode(t('autopilot.intro'))}</P>
          <Sub>{t('autopilot.runTitle')}</Sub>
          <List
            items={(['context', 'write', 'limits'] as const).map((k) => (
              <React.Fragment key={k}>
                <strong>{t(`autopilot.${k}Title`)}</strong> {renderInlineCode(t(`autopilot.${k}Body`))}
              </React.Fragment>
            ))}
          />
          <Sub>{t('autopilot.startTitle')}</Sub>
          <List
            items={(['claude', 'chatgpt', 'webhook', 'own'] as const).map((k) => (
              <React.Fragment key={k}>
                <strong>{t(`autopilot.${k}Title`)}</strong> {renderInlineCode(t(`autopilot.${k}Body`))}
              </React.Fragment>
            ))}
          />
          <Callout>{renderInlineCode(t('autopilot.missedNote'))}</Callout>
          <P>
            <Link href="/docs/autopilot" className="text-flame underline hover:no-underline">
              {t('autopilot.docsLink')}
            </Link>
          </P>
        </>
      ),
    },
    {
      id: 'limits',
      title: t('limits.title'),
      content: (
        <>
          <P>{t('limits.intro')}</P>
          <List
            marker="chevron"
            items={[
              <Link
                key="limits"
                href="/docs/limits"
                className="text-[#FF6D1F] underline hover:no-underline"
              >
                {t('limits.linkLimits')}
              </Link>,
              <Link
                key="platforms"
                href="/docs/platforms"
                className="text-[#FF6D1F] underline hover:no-underline"
              >
                {t('limits.linkPlatforms')}
              </Link>,
            ]}
          />
          <P>{renderInlineCode(t('limits.tokens'))}</P>
        </>
      ),
    },
  ]

  return (
    <DocsPageLayout
      href="/docs/mcp"
      locale={locale}
      title={t('header.title')}
      subtitle={t('header.subtitle')}
      metaChips={[
        { label: t('header.chips.versionLabel'), value: t('header.chips.versionValue') },
        { label: t('header.chips.toolsLabel'), value: toolCount },
        { label: t('header.chips.authLabel'), value: t('header.chips.authValue') },
        { label: t('header.chips.statusLabel'), value: t('header.chips.statusValue'), dot: true },
      ]}
      heroUrl={{
        value: SERVER_URL,
        copyLabel: t('header.copyLabel'),
        copiedLabel: t('header.copiedLabel'),
      }}
      heroCta={{ href: '#quick-start', label: t('header.quickStartCta') }}
      tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
      sections={sections}
      contactEmail="iker.gonzalez@antwork.io"
      contactFormLabel={t('contact.formCta')}
      contactTitle={t('contact.title')}
      contactSubtitle={t('contact.subtitle')}
      contactLocation={t('contact.location')}
      contactSectionLabel={t('contact.title')}
      crossLinks={[
        { href: '/automate', label: t('crossLinks.automate') },
        { href: '/socials', label: t('crossLinks.socials') },
        { href: '/privacy', label: t('crossLinks.privacy') },
        { href: '/terms', label: t('crossLinks.terms') },
      ]}
    />
  )
}
