import React from 'react'
import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata, siteConfig, breadcrumbStructuredData } from '@/lib/seo'
import { StructuredData } from '@/components/seo/structured-data'
import { getMessages, createTranslator } from '@/lib/translations'
import { DocsPageLayout, P, renderInlineCode, type DocsMetaChip, type DocsSection } from '@/components/docs/docs-page-layout'
import { Link } from '@/i18n/routing'
import type { CodeSample } from '@/components/docs/code-tabs'
import { isPublicApiPlatform } from '@/lib/platforms/common/platform-options'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import type { DocsMethod } from '@/lib/docs-surfaces'
import { PUBLIC_PLATFORMS } from '@/lib/platforms/gated';

/**
 * What the REST API pages share.
 *
 * The API used to be one page; it is one page per topic now, and these are the
 * parts every one of them would otherwise copy: the base URL, the metadata and
 * breadcrumb JSON-LD, the platform list built from the platforms the create
 * route accepts, and the request samples.
 *
 * Every number on these pages is still imported from the constant the server
 * enforces, in the page that shows it. Request and response bodies are literal
 * code, never translated strings: a translated `curl` is a broken one.
 */
export const API_BASE_URL = `${siteConfig.url}/api/v1`

function isDevEnv() {
  return (
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  )
}

/** Metadata for a docs page from its surface name and a description key. */
export async function docsPageMetadata(
  params: Promise<{ locale: string }>,
  { surfaceKey, description, path }: { surfaceKey: string; description: (locale: string) => string; path: string },
): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const surfaces = createTranslator(getMessages(locale), 'docsIndex.surfaces')
  const section = createTranslator(getMessages(locale), 'docsIndex.sections')
  return generatePageMetadata({
    locale,
    title: `${surfaces(`${surfaceKey}.name`)} · ${section('rest')}`,
    description: description(locale),
    type: 'docs',
    path,
    noIndex: isDevEnv(),
  })
}

/** "X, LinkedIn, … and Bluesky", from the platforms the create route accepts. */
export function apiPlatformList(locale: string): string {
  const t = createTranslator(getMessages(locale), 'docsApi')
  const names = PUBLIC_PLATFORMS.filter(isPublicApiPlatform).map(getPlatformDisplayName)
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} ${t('platformsAnd')} ${names.at(-1)}` : names.join('')
}

/** One REST API page: the layout, titled from the sidebar, plus its breadcrumb JSON-LD. */
export function ApiDocsFrame({
  locale,
  href,
  surfaceKey,
  title,
  subtitle,
  endpoint,
  heroUrl,
  metaChips,
  sections,
}: {
  locale: string
  href: string
  surfaceKey: string
  /** Defaults to the page's sidebar name. */
  title?: string
  subtitle: string
  endpoint?: { method: DocsMethod; path: string; scopes?: string }
  heroUrl?: string
  metaChips?: DocsMetaChip[]
  sections: DocsSection[]
}) {
  const messages = getMessages(locale)
  const name = createTranslator(messages, 'docsIndex.surfaces')(`${surfaceKey}.name`)
  const section = createTranslator(messages, 'docsIndex.sections')('rest')
  const localePath = locale === 'es' ? '/es' : ''
  const pageTitle = title ?? name
  return (
    <>
      <DocsPageLayout
        href={href}
        locale={locale}
        title={pageTitle}
        subtitle={subtitle}
        endpoint={endpoint ? { method: endpoint.method, url: `${API_BASE_URL}${endpoint.path}`, scopes: endpoint.scopes } : undefined}
        heroUrl={heroUrl ? { value: heroUrl } : undefined}
        metaChips={metaChips}
        breadcrumb={href === '/docs/api' ? [{ label: 'Docs', href: '/docs' }, pageTitle] : undefined}
        sections={sections}
        contactEmail="iker.gonzalez@antwork.io"
      />
      <StructuredData
        data={breadcrumbStructuredData([
          { name: 'Antwork', url: `${siteConfig.url}${localePath}` },
          { name: 'Docs', url: `${siteConfig.url}${localePath}/docs` },
          { name: section, url: `${siteConfig.url}${localePath}/docs/api` },
          ...(href === '/docs/api' ? [] : [{ name: pageTitle, url: `${siteConfig.url}${localePath}${href}` }]),
        ])}
      />
    </>
  )
}

/* ------------------------------------------------------------------ */
/* Request samples. The same request, three ways.                       */
/* ------------------------------------------------------------------ */

const B = API_BASE_URL

export function createPostSamples(body: {
  accounts: string[]
  text: string
  scheduledFor?: string
  draft?: boolean
}): CodeSample[] {
  // Arrays of plain values stay on one line, the way a person writes a request.
  const json = JSON.stringify(body, null, 2).replace(/\[\s*([^[\]{}]*?)\s*\]/g, (_, inner: string) =>
    `[${inner.split(/,\s*/).join(', ')}]`,
  )
  const indent = (s: string, n: number) => s.split('\n').map((l, i) => (i === 0 ? l : ' '.repeat(n) + l)).join('\n')
  const pyBody = json
    .replace(/: true/g, ': True')
    .replace(/: false/g, ': False')
  return [
    {
      label: 'cURL',
      code: `curl ${B}/posts \\
  -H "Authorization: Bearer $ANTWORK_API_KEY" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: $(uuidgen)" \\
  -d '${indent(json, 2)}'`,
    },
    {
      label: 'Node.js',
      code: `const res = await fetch("${B}/posts", {
  method: "POST",
  headers: {
    Authorization: \`Bearer \${process.env.ANTWORK_API_KEY}\`,
    "Content-Type": "application/json",
    "Idempotency-Key": crypto.randomUUID(),
  },
  body: JSON.stringify(${indent(json, 2)}),
});
const batch = await res.json(); // 202 Accepted`,
    },
    {
      label: 'Python',
      code: `import os, uuid, requests

res = requests.post(
    "${B}/posts",
    headers={
        "Authorization": f"Bearer {os.environ['ANTWORK_API_KEY']}",
        "Idempotency-Key": str(uuid.uuid4()),
    },
    json=${indent(pyBody, 4)},
)
batch = res.json()  # 202 Accepted`,
    },
  ]
}

/** A body-less request: GET or DELETE on a path with an optional query string. */
export function simpleSamples(method: 'GET' | 'DELETE', path: string, resultName: string): CodeSample[] {
  const url = `${B}${path}`
  const curlMethod = method === 'DELETE' ? ' -X DELETE' : ''
  const curlUrl = url.includes('?') ? `"${url}"` : url
  return [
    {
      label: 'cURL',
      code: `curl${curlMethod} ${curlUrl} \\
  -H "Authorization: Bearer $ANTWORK_API_KEY"`,
    },
    {
      label: 'Node.js',
      code: `const res = await fetch("${url}", {${method === 'DELETE' ? '\n  method: "DELETE",' : ''}
  headers: { Authorization: \`Bearer \${process.env.ANTWORK_API_KEY}\` },
});
const ${resultName} = await res.json();`,
    },
    {
      label: 'Python',
      code: `import os, requests

res = requests.${method.toLowerCase()}(
    "${url}",
    headers={"Authorization": f"Bearer {os.environ['ANTWORK_API_KEY']}"},
)
${resultName} = res.json()`,
    },
  ]
}

/** A request with a JSON body, for endpoints other than create-post. */
export function bodySamples(
  method: 'POST' | 'PATCH' | 'PUT',
  path: string,
  body: Record<string, unknown>,
  resultName: string,
  options: { idempotent?: boolean } = {},
): CodeSample[] {
  const url = `${B}${path}`
  const json = JSON.stringify(body, null, 2)
  const indent = (s: string, n: number) => s.split('\n').map((l, i) => (i === 0 ? l : ' '.repeat(n) + l)).join('\n')
  const pyBody = json.replace(/: true/g, ': True').replace(/: false/g, ': False').replace(/: null/g, ': None')
  const idem = options.idempotent
  return [
    {
      label: 'cURL',
      code: `curl -X ${method} ${url} \\
  -H "Authorization: Bearer $ANTWORK_API_KEY" \\
  -H "Content-Type: application/json" \\${idem ? `\n  -H "Idempotency-Key: $(uuidgen)" \\` : ''}
  -d '${indent(json, 2)}'`,
    },
    {
      label: 'Node.js',
      code: `const res = await fetch("${url}", {
  method: "${method}",
  headers: {
    Authorization: \`Bearer \${process.env.ANTWORK_API_KEY}\`,
    "Content-Type": "application/json",${idem ? '\n    "Idempotency-Key": crypto.randomUUID(),' : ''}
  },
  body: JSON.stringify(${indent(json, 2)}),
});
const ${resultName} = await res.json();`,
    },
    {
      label: 'Python',
      code: `import os${idem ? ', uuid' : ''}, requests

res = requests.${method.toLowerCase()}(
    "${url}",
    headers={
        "Authorization": f"Bearer {os.environ['ANTWORK_API_KEY']}",${idem ? '\n        "Idempotency-Key": str(uuid.uuid4()),' : ''}
    },
    json=${indent(pyBody, 4)},
)
${resultName} = res.json()`,
    },
  ]
}

/** Which one-post page is pointing at the batch form of its endpoint. */
export type BatchPointerKind = 'send' | 'get' | 'list' | 'update' | 'delete'

/**
 * The closing section of a one-post page: the batch form of the same
 * endpoint, and the link to `/docs/api/batch` (#3096). A caller who loops over
 * a one-post endpoint reads this page, not that one.
 */
export function batchPointerSection(t: (key: string) => string, kind: BatchPointerKind): DocsSection {
  return {
    id: 'batch',
    title: t('pages.batch.pointerTitle'),
    content: (
      <P>
        {renderInlineCode(t(`pages.batch.pointers.${kind}`))}{' '}
        <Link href="/docs/api/batch" className="font-semibold text-ink underline underline-offset-2 hover:text-flame">
          {t('pages.batch.pointerLink')} →
        </Link>
      </P>
    ),
  }
}
