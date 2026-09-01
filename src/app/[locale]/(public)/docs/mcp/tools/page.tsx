import type { Metadata } from 'next'
import { setRequestLocale } from 'next-intl/server'
import { generatePageMetadata } from '@/lib/seo'
import { getMessages, createTranslator } from '@/lib/translations'
import { docsNeighbours } from '@/lib/docs-surfaces'
import { MCP_TOOL_COUNT } from '@/lib/mcp-tool-count'
import {
  DocsPageLayout,
  type DocsSection,
  P,
  Callout,
  renderInlineCode,
} from '@/components/docs/docs-page-layout'
import { ToolCatalog, type ToolCategory } from '@/components/docs/tool-catalog'

/**
 * The catalogue, on a URL of its own.
 *
 * It was a section two thirds of the way down `/docs/mcp` — 37 rows and a
 * filter, the single densest thing in the section, reachable only by scrolling
 * past everything else and impossible to link to.
 */

export const revalidate = 3600

interface ToolRow {
  name: string
  kind?: 'read' | 'write' | 'destructive'
  desc: string
}

const CATEGORY_IDS = [
  'identity',
  'social',
  'postsRead',
  'postsWrite',
  'publishing',
  'analytics',
  'media',
] as const

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}): Promise<Metadata> {
  const { locale } = await params
  setRequestLocale(locale)
  const t = createTranslator(getMessages(locale), 'docsMcp.pages.tools')
  const isDev =
    process.env.NEXT_PUBLIC_ENV === 'dev' ||
    process.env.NEXT_PUBLIC_ENV === 'stg' ||
    process.env.NODE_ENV === 'development'
  return generatePageMetadata({
    locale,
    title: t('metaTitle'),
    description: t('metaDescription'),
    type: 'docs',
    path: '/docs/mcp/tools',
    noIndex: isDev,
  })
}

export default async function McpToolsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params
  setRequestLocale(locale)
  const messages = getMessages(locale)
  const t = createTranslator(messages, 'docsMcp')
  const p = createTranslator(messages, 'docsMcp.pages.tools')

  const toolCategories: ToolCategory[] = CATEGORY_IDS.map((id) => ({
    id,
    title: t(`tools.categories.${id}.title`),
    tab: t(`tools.categories.${id}.tab`),
    rows: t.raw(`tools.categories.${id}.rows`) as ToolRow[],
  }))
  const toolCount = String(MCP_TOOL_COUNT)

  const sections: DocsSection[] = [
    {
      id: 'catalogue',
      title: p('sectionTitle'),
      headMeta: t('tools.headMeta', {
        tools: toolCount,
        categories: String(toolCategories.length),
      }),
      content: (
        <>
          <P>{renderInlineCode(t('tools.intro'))}</P>
          <ToolCatalog
            categories={toolCategories}
            allLabel={t('tools.allLabel')}
            filterPlaceholder={t('tools.filterPlaceholder')}
            emptyLabel={t('tools.noMatches')}
            headers={{
              name: t('tools.tableHeaders.name'),
              kind: t('tools.tableHeaders.kind'),
              desc: t('tools.tableHeaders.desc'),
            }}
          />
          <Callout>{renderInlineCode(t('callouts.toolSchemas'))}</Callout>
        </>
      ),
    },
  ]

  return (
    <DocsPageLayout
      eyebrow={t('header.eyebrow')}
      title={p('title')}
      subtitle={p('subtitle')}
      breadcrumb={[
        { label: t('header.breadcrumbRoot'), href: '/docs' },
        { label: t('header.breadcrumbCurrent'), href: '/docs/mcp' },
        p('breadcrumbCurrent'),
      ]}
      metaChips={[{ label: t('header.chips.toolsLabel'), value: toolCount }]}
      tocHeaderLabel={locale === 'es' ? 'En esta página' : 'On this page'}
      sections={sections}
      neighbours={docsNeighbours(locale, '/docs/mcp/tools')}
      neighbourLabels={{ prev: locale === 'es' ? 'Anterior' : 'Previous', next: locale === 'es' ? 'Siguiente' : 'Next' }}
      contactEmail="iker.gonzalez@antwork.io"
    />
  )
}
