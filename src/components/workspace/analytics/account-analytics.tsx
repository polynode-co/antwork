'use client'

import * as React from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { ChevronRight, Clock3, Layers, type LucideIcon } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { cn } from '@/lib/utils'
import { getPlatformDisplayName } from '@/lib/platform-utils'
import type { AccountSeries, SeriesPair } from '@/lib/metrics/account-series'
import { accountStatus, keyMetricSeries } from '@/lib/metrics/analytics-overview'
import { buildSlotHeatmap, formatRate } from '@/lib/metrics/analytics-summary'
import { isRateMetric, rowMetricValue, type KeyMetric } from '@/lib/metrics/key-metric'
import type { PerformanceAccount, PerformanceRow, PlatformSummary } from '@/lib/metrics/performance-core'
import {
  accountKeyMetric,
  columnValue,
  externalLinkFor,
  groupAverage,
  groupFinding,
  groupRows,
  lastPublished,
  lastRead,
  platformConfigFor,
  rankingChips,
  rankRows,
  rowLastRead,
  rowsSum,
  tileDaily,
  tileValue,
  type TileDaily,
  type ColumnSpec,
  type PlatformConfig,
  type RowGroup,
  type TileSpec,
  type TileValue,
} from '@/lib/metrics/platform-analytics'
import { BOX, HeatmapGrid, SectionHead, StatusChip, useAccountKind } from './analytics-cards'
import { DASH, formatChange, formatSigned, keyMetricBasis, reuseHref, useCompact, useMetricLabel, useShortDate } from './analytics-ui'
import { CompareToggle, INK, PairedBars, PREVIOUS_FILL, RankBar, useComparePrevious } from './charts'
import { accountTabLabel } from './account-tabs'
import { PostThumb, postTitle } from './post-thumb'
import { usePostPreview } from './use-post-preview'
import {
  ChartHead,
  EmptyChart,
  ExternalButton,
  FindingBlock,
  HeroBlock,
  IdentityBar,
  LegendItem,
  NetworkBanner,
  NotReportedStrip,
  PostColumns,
  PostRows,
  ReconnectBanner,
  ReportsPanel,
  SEGMENT_COLORS,
  TableFrame,
  TableHead,
  Tile,
  TileGrid,
  type ChangeBadge,
  type PostBar,
  type TileModel,
} from './platform-sections'

/**
 * One account's analytics, in the layout its network was designed for
 * (antwork.pen, 2026-11-12; see `platform-analytics.ts` for the frames).
 * Every network shares these sections; `platformConfigFor` decides which
 * appear, which number leads and what each tile reads.
 *
 * Lifetime totals of the posts published in the window (the performance
 * read), with the per-day series for the charts and sparklines. A number
 * nothing measured is a dash. An account whose access lapsed shows the
 * reconnect view whatever its network: no stale number passes as current.
 */
export function AccountAnalytics({
  account,
  rows,
  series,
  previous,
  days,
  span,
  workspaceId,
}: {
  account: PerformanceAccount
  rows: PerformanceRow[]
  series: AccountSeries | undefined
  /** The same network's posts in the window before; null when not comparable. */
  previous: PlatformSummary | null
  days: string[]
  span: number
  workspaceId: string
}) {
  const config = platformConfigFor(account.platform, account.accountType)
  const view = useViewModel({ config, account, rows, series, previous, days, span, workspaceId })
  if (account.needsReconnect && config.layout !== 'delivery') return <ReconnectView view={view} />
  switch (config.layout) {
    case 'hero':
      return <HeroView view={view} />
    case 'bar':
      return <BarView view={view} />
    case 'engagement':
      return <EngagementView view={view} />
    case 'delivery':
      return <DeliveryView view={view} />
  }
}

/* -------------------------------------------------------------------------- */
/* View model                                                                  */
/* -------------------------------------------------------------------------- */

type ViewInput = {
  config: PlatformConfig
  account: PerformanceAccount
  rows: PerformanceRow[]
  series: AccountSeries | undefined
  previous: PlatformSummary | null
  days: string[]
  span: number
  workspaceId: string
}

type ViewModel = ReturnType<typeof useViewModel>

function useViewModel(input: ViewInput) {
  const { config, account, rows, series, previous, span } = input
  const t = useTranslations('analytics.v3.platform')
  const tc = useTranslations('analytics.v3.platform.common')
  const tv = useTranslations('analytics.v2.c')
  const locale = useLocale()
  const fmt = useCompact()
  const metricLabel = useMetricLabel()
  const shortDate = useShortDate()
  const preview = usePostPreview(input.workspaceId)
  const { copy, platform } = { copy: config.copy, platform: account.platform }

  const network = t(`${copy}.name`, { network: getPlatformDisplayName(platform) })
  /** A message of this network's copy. */
  const tp = React.useCallback(
    (key: string, values: Record<string, string | number> = {}) => t(`${copy}.${key}`, { network, ...values }),
    [t, copy, network],
  )
  /** A metric in this network's words: "Reactions", "Favourites", else the shared label. */
  const label = React.useCallback(
    (metric: KeyMetric | 'rate' | 'avgWatch'): string => {
      if (metric === 'rate') return tc('rate')
      if (metric === 'avgWatch') return tp('tiles.avgView.label')
      if (config.words.includes(metric)) return tp(`words.${metric}`)
      return metricLabel(metric, keyMetricBasis(platform, metric))
    },
    [tc, tp, config.words, metricLabel, platform],
  )
  const lower = React.useCallback((metric: KeyMetric | 'rate' | 'avgWatch') => label(metric).toLocaleLowerCase(locale), [label, locale])

  /** A value as this metric reads: a duration, a rate, a count. */
  const show = React.useCallback(
    (value: number | null, metric: KeyMetric | 'rate' | 'avgWatch'): string => {
      if (value === null) return DASH
      if (metric === 'rate') return formatRate(value)
      if (metric === 'avgWatch') return fmt(value, 'watchTimeSeconds')
      return fmt(value, metric)
    },
    [fmt],
  )

  const lastSentAt = lastPublished(rows)
  const watch = rowsSum(rows, 'watchTimeSeconds')
  /** Every value a caption may name. */
  const bag: Record<string, string | number> = {
    count: rows.length,
    days: span,
    likes: fmt(rowsSum(rows, 'likes')),
    comments: fmt(rowsSum(rows, 'comments')),
    shares: fmt(rowsSum(rows, 'shares')),
    engagement: fmt(rowsSum(rows, 'engagement')),
    follows: fmt(rowsSum(rows, 'follows')),
    links: fmt(rowsSum(rows, 'linkClicks')),
    minutes: watch === null ? DASH : fmt(Math.round(watch / 60)),
    time: lastSentAt ? new Date(lastSentAt).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }) : DASH,
  }

  const changeBadge = (v: TileValue): ChangeBadge | null => {
    if (v.change === null || v.change === 0) return null
    const text =
      v.changeKind === 'relative'
        ? formatChange(v.change)
        : v.changeKind === 'points'
          ? tc('points', { value: `${v.change > 0 ? '+' : '−'}${Math.abs(v.change)}` })
          : formatSigned(v.change, (n) => fmt(n))
    return text ? { text, up: v.change > 0 } : null
  }

  const followers = series?.followers ?? null
  const onDate =
    followers?.start != null && followers.startDate ? tc('onDate', { value: fmt(followers.start), date: shortDate(followers.startDate) }) : null
  const beforeShort = (prev: number | null, metric: KeyMetric | 'rate') =>
    prev === null ? tc('noBefore') : tc('beforeShort', { value: show(prev, metric) })

  /** One tile, as the layout draws it. */
  const tileModel = (spec: TileSpec): TileModel => {
    const v = tileValue(spec.source, { rows, series, previous })
    const caption = (extra?: string | null) =>
      [extra ?? null, tp(`tiles.${spec.id}.caption`, bag) || null].filter(Boolean).join(' · ')
    const base = { id: spec.id, label: tp(`tiles.${spec.id}.label`), change: changeBadge(v), spark: v.spark }
    switch (spec.source.kind) {
      case 'followers':
        return { ...base, value: fmt(v.value), muted: v.value === null, caption: caption(onDate) }
      case 'absent':
        return {
          ...base,
          value: spec.source.phrase ? tp(`tiles.${spec.id}.phrase`) : DASH,
          muted: true,
          change: null,
          caption: caption(),
        }
      case 'lastSent':
        return { ...base, value: lastSentAt ? shortDate(lastSentAt) : DASH, muted: !lastSentAt, caption: lastSentAt ? caption() : '' }
      case 'pair': {
        const [a, b] = spec.source.metrics
        const value = v.value === null && v.second == null ? DASH : `${show(v.value, a)} · ${show(v.second ?? null, b)}`
        return { ...base, value, muted: value === DASH, caption: caption() }
      }
      case 'rate':
        return { ...base, value: show(v.value, 'rate'), muted: v.value === null, caption: caption() }
      case 'avgWatch':
        return { ...base, value: show(v.value, 'avgWatch'), muted: v.value === null, caption: caption() }
      case 'posts':
      case 'delivered':
        return {
          ...base,
          value: fmt(v.value),
          muted: false,
          caption: spec.withBefore
            ? [v.previous === null ? tc('noBefore') : tc('before', { value: fmt(v.previous), days: span }), tp(`tiles.${spec.id}.caption`, bag)]
                .filter(Boolean)
                .join(' · ')
            : caption(),
        }
      case 'sum':
      case 'series': {
        const metric = spec.source.kind === 'sum' ? spec.source.metric : spec.source.field
        return {
          ...base,
          value: show(v.value, metric),
          muted: v.value === null,
          caption: spec.withBefore ? caption(beforeShort(v.previous, metric)) : caption(),
        }
      }
    }
  }

  // Click a tile to chart its number per day; null draws the network's own chart.
  const [selected, setSelected] = React.useState<string | null>(null)
  const dailies = new Map<string, TileDaily>()
  for (const spec of config.tiles) {
    const daily = tileDaily(spec.source, series)
    if (daily) dailies.set(spec.id, daily)
  }
  const select = (id: string) => (dailies.has(id) ? { onSelect: () => setSelected((s) => (s === id ? null : id)), selected: selected === id } : {})

  const tiles = config.tiles.map((spec) => ({ ...tileModel(spec), ...select(spec.id) }))

  // The key metric: the first of the network's ranking this account's posts
  // measured (null on a delivery network), its value, change, the period before.
  const key = accountKeyMetric(config, rows)
  const keyValue = key ? tileValue({ kind: 'sum', metric: key }, { rows, series, previous }) : null
  const keyModel = key && keyValue
    ? {
        label: label(key),
        value: show(keyValue.value, key),
        muted: keyValue.value === null,
        change: changeBadge(keyValue),
        before: keyValue.previous === null ? tc('noBefore') : tc('before', { value: show(keyValue.previous, key), days: span }),
        beforeSentence: keyValue.previous === null ? tc('noBefore') : tc('beforeSentence', { value: show(keyValue.previous, key), days: span }),
        beforeShort: beforeShort(keyValue.previous, key),
      }
    : null

  const keyDaily = key ? tileDaily({ kind: 'sum', metric: key }, series) : null
  if (keyDaily) dailies.set('key', keyDaily)
  const chosen = selected && dailies.has(selected) ? selected : null
  const selection = chosen
    ? {
        id: chosen,
        daily: dailies.get(chosen) as TileDaily,
        label: chosen === 'key' ? (keyModel?.label ?? '') : (tiles.find((x) => x.id === chosen)?.label ?? ''),
        value: chosen === 'key' ? (keyModel?.value ?? DASH) : (tiles.find((x) => x.id === chosen)?.value ?? DASH),
      }
    : null

  const groups = groupRows(config, rows)
  const finding = key && config.grouping ? groupFinding(groups, key) : null
  const groupLabel = (g: string) => (config.grouping === 'caption' ? tp(`groups.${g}`) : tp(`formats.${g}`))

  return {
    ...input,
    t,
    tc,
    tv,
    tp,
    fmt,
    show,
    label,
    lower,
    shortDate,
    preview,
    network,
    bag,
    tiles,
    key,
    keyModel,
    /** Props that make the key metric's tile select its chart. */
    keySelect: select('key'),
    selection,
    groups,
    finding,
    groupLabel,
    status: accountStatus(account, rows, followers),
    readAt: lastRead(rows),
    untitled: tc('untitled'),
    /** Whether this platform overrides a shared message. */
    own: (key: string) => OWN[config.copy]?.includes(key) ?? false,
  }
}

/** Shared messages a network words its own way, under `platform.<copy>.<key>`. */
const OWN: Record<string, readonly string[]> = {
  tiktok: ['topTitle', 'topPost', 'heatSub'],
  youtube: ['barsTitle', 'barsSub', 'topTitle', 'topSub', 'topPost', 'heatSub', 'footnote'],
  x: ['barsTitle', 'barsSub', 'topSub', 'footnote'],
  linkedin: ['barsTitle', 'barsSub', 'topSub', 'notReportedTitle', 'footnote'],
  pinterest: ['barsTitle', 'barsSub', 'topTitle', 'topSub', 'topPost', 'heatEmpty', 'footnote'],
  bluesky: ['footnote'],
  mastodon: ['footnote'],
  telegram: ['footnote'],
  discord: ['footnote'],
  googleBusiness: ['footnote'],
  slack: ['footnote'],
}

/* -------------------------------------------------------------------------- */
/* Layouts                                                                     */
/* -------------------------------------------------------------------------- */

/** Instagram, Facebook, Threads, TikTok: the key metric beside eight tiles. */
function HeroView({ view }: { view: ViewModel }) {
  const { config, keyModel, tc, network, account } = view
  const key = view.key
  return (
    <div className="flex w-full flex-col gap-8">
      <section className={cn(BOX, 'flex w-full flex-col overflow-hidden')}>
        <div className="grid w-full lg:grid-cols-[minmax(0,0.75fr)_minmax(0,2fr)]">
          {keyModel && (
            <HeroBlock
              platform={account.platform}
              kicker={tc('keyMetric')}
              label={keyModel.label}
              value={keyModel.value}
              muted={keyModel.muted}
              change={keyModel.change}
              before={keyModel.before}
              explain={view.tp('key.explain')}
              ranksTitle={tc('howRanks', { network })}
              chips={rankingChips(account.platform).map((m) => view.label(m))}
            />
          )}
          <TileGrid tiles={view.tiles} cols={4} spark className="-mb-px -mr-px" />
        </div>
        <ChartPanel view={view} />
      </section>

      <div className="grid w-full gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <GroupTable view={view} />
        <section className="flex flex-col gap-3">
          <div className={cn(BOX, 'p-5')}>
            <FindingOrEmpty view={view} kicker />
          </div>
        </section>
      </div>

      <div className="grid w-full gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px]">
        {key && <TopPosts view={view} metric={key} />}
        <Heatmap view={view} />
      </div>

      <NotReported view={view} boxed />
      <Footnote view={view} />
    </div>
  )
}

/** YouTube, X, LinkedIn, Pinterest: an identity bar, the key metric leading the tiles. */
function BarView({ view }: { view: ViewModel }) {
  const { config, keyModel, tc } = view
  const key = view.key
  return (
    <div className="flex w-full flex-col gap-8">
      <Identity view={view} />
      <section className={cn(BOX, 'flex w-full flex-col overflow-hidden')}>
        <div
          className={cn(
            'grid grid-cols-2 [&>*]:border-b [&>*]:border-r [&>*]:border-rule -mb-px -mr-px',
            view.tiles.length >= 5 ? 'lg:grid-cols-[1.7fr_repeat(5,minmax(0,1fr))]' : 'lg:grid-cols-[1.4fr_repeat(4,minmax(0,1fr))]',
          )}
        >
          {keyModel && (
            <Tile
              className="col-span-2 lg:col-span-1"
              keyBadge={tc('keyMetric')}
              big
              spark={false}
              tile={{
                id: 'key',
                label: keyModel.label,
                value: keyModel.value,
                muted: keyModel.muted,
                change: keyModel.change,
                spark: [],
                caption: [view.tp('key.caption', view.bag), keyModel.beforeSentence].join(' '),
                ...view.keySelect,
              }}
            />
          )}
          {view.tiles.map((tile) => (
            <Tile key={tile.id} tile={tile} spark={false} />
          ))}
        </div>
        <ChartPanel view={view} />
      </section>

      <div className="grid w-full gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <section className="flex min-w-0 flex-col gap-3">
          <SectionHead
            title={tc('doMore')}
            note={tc('doMoreSub', { count: view.rows.length, days: view.span })}
            actions={<span className="hidden font-sans text-[12.5px] text-ink-soft md:inline">{tc('agentReadsEvery', { network: view.network })}</span>}
          />
          <div className="border-y border-rule py-5">
            <FindingOrEmpty view={view} wide />
          </div>
        </section>
        <GroupBars view={view} />
      </div>

      <div className="grid w-full gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px]">
        {key && <TopPosts view={view} metric={key} />}
        <Heatmap view={view} />
      </div>

      <NotReported view={view} />
      <Footnote view={view} />
    </div>
  )
}

/** Bluesky, Mastodon: no views anywhere, so likes, replies and reposts are the whole story. */
function EngagementView({ view }: { view: ViewModel }) {
  const { config, keyModel, tc, account, tp } = view
  const link = config.link ? externalLinkFor(account.platform, account.handle) : null
  return (
    <div className="flex w-full flex-col gap-8">
      <section className={cn(BOX, 'flex w-full flex-col overflow-hidden')}>
        <NetworkBanner platform={account.platform} title={tp('banner.title')} body={tp('banner.body')} />
        <div className="grid grid-cols-2 [&>*]:border-b [&>*]:border-r [&>*]:border-rule -mb-px -mr-px lg:grid-cols-5">
          {keyModel && (
            <Tile
              className="col-span-2 bg-band/40 lg:col-span-1"
              keyBadge={tc('keyMetric')}
              spark={false}
              tile={{
                id: 'key',
                label: keyModel.label,
                value: keyModel.value,
                muted: keyModel.muted,
                change: keyModel.change,
                spark: [],
                caption: keyModel.beforeShort,
                ...view.keySelect,
              }}
            />
          )}
          {view.tiles.map((tile) => (
            <Tile key={tile.id} tile={tile} spark={false} />
          ))}
        </div>
        <ChartPanel view={view} />
      </section>

      <div className="grid w-full gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <TopPosts view={view} metric="engagement" />
        <ReportsPanel
          title={tc('whatReports', { network: view.network })}
          labels={{ readBy: tc('readByAntwork'), notRead: tc('notReported'), native: tc('nativeStats') }}
          readBy={config.readBy.map((id) => ({ id, title: tp(`readBy.${id}.title`), body: tp(`readBy.${id}.body`) }))}
          notRead={config.notRead.map((id) => ({ id, title: tp(`notRead.${id}.title`), body: tp(`notRead.${id}.body`) }))}
          native={tp('native')}
          link={link ? { href: link, label: tp('link'), platform: account.platform } : null}
        />
      </div>
      <Footnote view={view} />
    </div>
  )
}

/** Telegram, Discord, Business Profile, Slack: whether each post arrived, nothing more. */
function DeliveryView({ view }: { view: ViewModel }) {
  const { config, tc, account, tp, rows, shortDate } = view
  const link = config.link ? externalLinkFor(account.platform, account.handle) : null
  const newest = [...rows].sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''))
  const delivered = account.platform === 'google_business' ? tp('table.delivered') : tc('delivered')
  const template = '28px minmax(200px,1fr) 110px 150px 64px'
  return (
    <div className="flex w-full flex-col gap-8">
      <section className={cn(BOX, 'flex w-full flex-col overflow-hidden')}>
        <NetworkBanner
          platform={account.platform}
          title={tp('banner.title')}
          body={tp('banner.body')}
          action={link ? <ExternalButton href={link} label={tp('link')} platform={account.platform} /> : undefined}
        />
        <TileGrid tiles={view.tiles} cols={4} className="-mb-px -mr-px" />
        <ChartPanel view={view} />
      </section>

      <div className="grid w-full gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="flex min-w-0 flex-col gap-3">
          <SectionHead
            title={tp('table.title')}
            note={tc('deliverySub', { count: rows.length, days: view.span })}
            actions={<AllPosts view={view} />}
          />
          {rows.length === 0 ? (
            <p className="border-y border-rule py-5 font-sans text-[13px] text-ink-muted">{tc('noPosts')}</p>
          ) : (
            <TableFrame minWidth={560}>
              <TableHead template={template}>
                <span>#</span>
                <span>{tp('table.post')}</span>
                <span>{tc('sent')}</span>
                <span>{tc('status')}</span>
                <span />
              </TableHead>
              {newest.map((row, i) => (
                <div
                  key={row.postId}
                  className="grid items-center gap-3 border-b border-rule px-4 py-2.5 last:border-b-0"
                  style={{ gridTemplateColumns: template }}
                >
                  <span className="font-mono text-[11px] text-ink-faint">{i + 1}</span>
                  <PostCell view={view} row={row} />
                  <span className="font-mono text-[11.5px] text-ink-soft">{row.publishedAt ? shortDate(row.publishedAt) : DASH}</span>
                  <span className="flex items-center gap-1.5 font-sans text-[12.5px] text-ink">
                    <span className="h-1.5 w-1.5 rounded-full bg-ok" aria-hidden />
                    {delivered}
                  </span>
                  {row.url ? (
                    <a href={row.url} target="_blank" rel="noopener noreferrer" className="font-sans text-[12.5px] text-ink-soft hover:text-ink">
                      {tc('open')} ↗
                    </a>
                  ) : (
                    <span />
                  )}
                </div>
              ))}
            </TableFrame>
          )}
        </section>
        <ReportsPanel
          title={tc('whatReports', { network: view.network })}
          labels={{ readBy: tc('readByAntwork'), notRead: tc('notReported'), native: tc('nativeStats') }}
          readBy={config.readBy.map((id) => ({ id, title: tp(`readBy.${id}.title`), body: tp(`readBy.${id}.body`) }))}
          notRead={config.notRead.map((id) => ({ id, title: tp(`notRead.${id}.title`), body: tp(`notRead.${id}.body`) }))}
          native={tp('native')}
        />
      </div>
      <Footnote view={view} />
    </div>
  )
}

/**
 * Access lapsed (LinkedIn KsNid, for any network): the banner and reconnect,
 * the tiles as dashes since the last read, no chart, and each post with when
 * it was last read.
 */
function ReconnectView({ view }: { view: ViewModel }) {
  const { config, tc, keyModel, rows, shortDate, network, readAt } = view
  const notReadCaption = readAt ? tc('reconnect.notReadSince', { date: shortDate(readAt) }) : tc('reconnect.notRead')
  const dashed = (tile: TileModel): TileModel => ({ ...tile, value: DASH, muted: true, change: null, spark: [], caption: notReadCaption, onSelect: undefined, selected: false })
  const shownTiles = config.tiles.filter((s) => s.source.kind !== 'absent').slice(0, 4).map((s) => view.tiles.find((t) => t.id === s.id) as TileModel)
  const columns = config.topColumns.filter((c) => c.metric !== 'rate').slice(0, 4)
  const template = `28px minmax(200px,1fr) 100px repeat(${columns.length}, 90px) 130px`
  return (
    <div className="flex w-full flex-col gap-8">
      <Identity view={view} />
      <ReconnectBanner
        title={readAt ? tc('reconnect.titleSince', { network, date: shortDate(readAt) }) : tc('reconnect.title', { network })}
        body={tc('reconnect.body', { count: rows.length, network })}
        cta={tc('reconnect.cta', { network })}
        href={`/workspace/${view.workspaceId}/connections`}
      />
      <section className={cn(BOX, 'flex w-full flex-col overflow-hidden')}>
        <div className="grid grid-cols-2 [&>*]:border-b [&>*]:border-r [&>*]:border-rule -mb-px -mr-px lg:grid-cols-[1.4fr_repeat(4,minmax(0,1fr))]">
          {keyModel && (
            <Tile
              className="col-span-2 lg:col-span-1"
              keyBadge={tc('keyMetric')}
              spark={false}
              tile={{ id: 'key', label: keyModel.label, value: DASH, muted: true, change: null, spark: [], caption: notReadCaption }}
            />
          )}
          {shownTiles.map((tile) => (
            <Tile key={tile.id} tile={dashed(tile)} spark={false} />
          ))}
        </div>
        {config.chart && (
          <div className="flex flex-col gap-4 px-4 py-4 md:px-5">
            <ChartHead title={view.tp('chart.title')} note={view.tp('chart.note')} />
            <EmptyChart title={tc('reconnect.chartTitle', { network })} body={tc('reconnect.chartBody')} />
          </div>
        )}
      </section>

      <section className="flex min-w-0 flex-col gap-3">
        <SectionHead title={tc('reconnect.postsTitle', { days: view.span })} note={tc('reconnect.postsSub')} />
        {rows.length === 0 ? (
          <p className="border-y border-rule py-5 font-sans text-[13px] text-ink-muted">{tc('noPosts')}</p>
        ) : (
          <TableFrame minWidth={720}>
            <TableHead template={template}>
              <span>#</span>
              <span>{tc('post')}</span>
              <span>{tc('published')}</span>
              {columns.map((c) => (
                <span key={c.metric} className="text-right">
                  {view.label(c.metric)}
                </span>
              ))}
              <span>{tc('status')}</span>
            </TableHead>
            {rankRows(rows, 'engagement')
              .sort((a, b) => (b.publishedAt ?? '').localeCompare(a.publishedAt ?? ''))
              .map((row, i) => {
                const at = rowLastRead(row)
                return (
                  <div key={row.postId} className="grid items-center gap-3 border-b border-rule px-4 py-2.5 last:border-b-0" style={{ gridTemplateColumns: template }}>
                    <span className="font-mono text-[11px] text-ink-faint">{i + 1}</span>
                    <PostCell view={view} row={row} sub />
                    <span className="font-mono text-[11.5px] text-ink-soft">{row.publishedAt ? shortDate(row.publishedAt) : DASH}</span>
                    {columns.map((c) => (
                      <span key={c.metric} className="text-right font-mono text-[12px] text-ink-faint">
                        {DASH}
                      </span>
                    ))}
                    <span className="flex items-center gap-1.5 font-sans text-[12.5px] text-ink-soft">
                      <Clock3 className="h-3 w-3 text-ink-faint" aria-hidden />
                      {at ? tc('reconnect.lastRead', { date: shortDate(at) }) : tc('reconnect.neverRead')}
                    </span>
                  </div>
                )
              })}
          </TableFrame>
        )}
      </section>

      <NotReported view={view} boxed={config.layout === 'hero'} />
      <Footnote view={view} />
    </div>
  )
}

/* -------------------------------------------------------------------------- */
/* Sections                                                                    */
/* -------------------------------------------------------------------------- */

/** Name, kind, state and the facts that frame the numbers (bar layout, reconnect). */
function Identity({ view }: { view: ViewModel }) {
  const { account, config, tp, tc, fmt, series, rows, shortDate, readAt } = view
  const kind = useAccountKind()
  const hasIdentity = config.layout === 'bar'
  const kindText = hasIdentity
    ? tp(account.platform === 'linkedin' && account.accountType !== 'organization' ? 'identity.kindProfile' : 'identity.kind')
    : kind(account)
  const followers = series?.followers?.current ?? null
  const stats: Array<{ label: string; value: string }> = []
  stats.push({
    label: hasIdentity ? tp('identity.followers') : tp('tiles.followers.label'),
    value: account.platform === 'x' && followers !== null ? `${fmt(followers)} · ${tp('identity.followersNote')}` : fmt(followers),
  })
  if (hasIdentity) stats.push({ label: tp('identity.posts'), value: String(rows.length) })
  if (account.needsReconnect) stats.push({ label: tc('reconnect.lastReadStat'), value: readAt ? shortDate(readAt) : DASH })
  else if (config.identityStat === 'analytics') {
    const granted = rows.some((r) => r.metrics.watchTimeSeconds?.state === 'measured')
    const missing = rows.some((r) => r.metrics.watchTimeSeconds?.reason === 'requires_elevated_scope')
    stats.push({
      label: tp('identity.analytics.label'),
      value: granted ? tp('identity.analytics.granted') : missing ? tp('identity.analytics.missing') : DASH,
    })
  } else if (config.identityStat) {
    stats.push({ label: tp(`identity.${config.identityStat}.label`), value: tp(`identity.${config.identityStat}.value`) })
  }
  if (view.key) stats.push({ label: tc('judgedBy'), value: view.label(view.key) })
  const meta = [kindText, account.connectedAt ? tc('connected', { date: shortDate(account.connectedAt) }) : null].filter(Boolean).join(' · ')
  return (
    <IdentityBar
      platform={account.platform}
      name={account.name || accountTabLabel(account)}
      meta={meta}
      status={view.status === 'live' ? null : <StatusChip status={view.status} platform={account.platform} since={account.connectedAt} />}
      stats={stats}
    />
  )
}

/** The per-day or per-post chart under the tiles, as the network reports. */
function ChartPanel({ view }: { view: ViewModel }) {
  const { config, series, days, tv, tp, fmt, shortDate, rows, untitled } = view
  const [compare, setCompare] = useComparePrevious()
  if (view.selection) return <SelectedChart view={view} />
  const chart = config.chart
  if (!chart) return null

  if (chart.kind === 'daily') {
    const pair: SeriesPair | undefined =
      chart.field === 'followerGains'
        ? series?.followerGains
        : chart.field === 'engagement'
          ? series && keyMetricSeries(series, 'engagement')
          : series?.metrics[chart.field]
    const scale = (list: readonly (number | null)[]) => list.map((v) => (v === null ? null : chart.minutes ? Math.round(v / 60) : v))
    const current = scale(pair?.current ?? days.map(() => null))
    const previous = pair ? scale(pair.previous) : undefined
    const canCompare = !!previous && previous.some((v) => v !== null) && chart.field !== 'followerGains'
    const hasPrevious = canCompare && compare
    const total = (list: (number | null)[]) => (list.some((v) => v !== null) ? list.reduce<number>((s, v) => s + (v ?? 0), 0) : null)
    const signed = (v: number | null) => (chart.field === 'followerGains' ? (formatSigned(v, (n) => fmt(n)) ?? DASH) : fmt(v))
    return (
      <div className="flex flex-col gap-4 border-t border-rule px-4 pb-4 pt-4 md:px-5">
        <ChartHead
          title={tp('chart.title')}
          note={tp('chart.note')}
          legend={
            <>
              <LegendItem color={INK} label={tv('thisPeriod', { days: days.length })} value={signed(total(current))} />
              {hasPrevious && <LegendItem color={PREVIOUS_FILL} label={tv('previousPeriod', { days: days.length })} value={fmt(total(previous))} />}
              {canCompare && <CompareToggle on={compare} onChange={setCompare} label={tv('compare', { days: days.length })} />}
            </>
          }
        />
        <PairedBars
          current={current}
          previous={hasPrevious ? previous : undefined}
          days={days}
          format={(v) => fmt(v)}
          dateLabel={(d) => shortDate(d)}
          labels={{ current: tv('thisPeriodShort'), previous: tv('previousShort') }}
          emptyText={tv('chartEmpty')}
        />
      </div>
    )
  }

  // Per post: the network has no daily account figure.
  const segments = chart.segments
  const ordered =
    chart.orientation === 'rows' || segments.length === 1
      ? rankRows(rows, segments.length === 1 ? segments[0] : 'engagement')
      : [...rows].sort((a, b) => (a.publishedAt ?? '').localeCompare(b.publishedAt ?? ''))
  const shown = (chart.orientation === 'rows' ? ordered.slice(0, 8) : segments.length === 1 ? ordered.slice(0, 6) : ordered.slice(-10))
  const bars: PostBar[] = shown.map((r) => ({
    id: r.postId,
    title: postTitle(r, untitled),
    date: r.publishedAt ? shortDate(r.publishedAt) : DASH,
    values: segments.map((m) => rowMetricValue(r, m, rows)),
  }))
  const totalOf = (m: KeyMetric) => rowsSum(rows, m)
  const legend =
    segments.length === 1 ? (
      <LegendItem color={INK} label={view.tc('lifetimeTotal', { metric: view.lower(segments[0]) })} value={fmt(totalOf(segments[0]))} />
    ) : (
      segments.map((m, i) => <LegendItem key={m} color={SEGMENT_COLORS[i]} label={view.label(m)} value={chart.orientation === 'columns' ? fmt(totalOf(m)) : undefined} />)
    )
  return (
    <div className="flex flex-col gap-4 border-t border-rule px-4 pb-4 pt-4 md:px-5">
      <ChartHead title={tp('chart.title')} note={tp('chart.note')} legend={rows.length ? legend : undefined} />
      {rows.length === 0 ? (
        <p className="font-sans text-[13px] text-ink-soft">{tv('chartEmpty')}</p>
      ) : chart.orientation === 'rows' ? (
        <PostRows
          bars={shown.map((r, i) => ({ ...bars[i], extra: chart.extra ? (rowMetricValue(r, chart.extra, rows) === null ? null : fmt(rowMetricValue(r, chart.extra, rows))) : null }))}
          extra={chart.extra ? view.lower(chart.extra) : ''}
          format={(v) => fmt(v)}
          onOpen={(id) => view.preview.open(id, view.account.platform)}
        />
      ) : (
        <PostColumns
          bars={bars}
          segments={segments.map((m) => view.label(m))}
          format={(v) => fmt(v)}
          onOpen={(id) => view.preview.open(id, view.account.platform)}
        />
      )}
    </div>
  )
}

/** The clicked tile's number per day, this window against the one before (as on All accounts). */
function SelectedChart({ view }: { view: ViewModel }) {
  const t = useTranslations('analytics.v3')
  const { days, tv, fmt, shortDate } = view
  const [compare, setCompare] = useComparePrevious()
  const selection = view.selection
  if (!selection) return null
  const { daily, label } = selection
  const show = (v: number | null) =>
    v === null ? DASH : daily.format === 'duration' ? fmt(v, 'watchTimeSeconds') : daily.format === 'rate' ? formatRate(v) : fmt(v)
  const canCompare = !daily.followers && daily.pair.previous.some((v) => v !== null)
  const hasPrevious = canCompare && compare
  const total = (list: readonly (number | null)[]) => (list.some((v) => v !== null) ? list.reduce<number>((s, v) => s + (v ?? 0), 0) : null)
  // A ratio's window figure is the tile's own; a count's is the days added up.
  const current = daily.ratio ? selection.value : daily.followers ? (formatSigned(total(daily.pair.current), (n) => fmt(n)) ?? DASH) : show(total(daily.pair.current))
  return (
    <div className="flex flex-col gap-4 border-t border-rule px-4 pb-4 pt-4 md:px-5">
      <ChartHead
        title={daily.followers ? t('chart.followersPerDay') : t('chart.perDay', { metric: label })}
        note={t('chart.hint')}
        legend={
          <>
            <LegendItem color={INK} label={tv('thisPeriod', { days: days.length })} value={current} />
            {hasPrevious && !daily.ratio && (
              <LegendItem color={PREVIOUS_FILL} label={tv('previousPeriod', { days: days.length })} value={show(total(daily.pair.previous))} />
            )}
            {canCompare && <CompareToggle on={compare} onChange={setCompare} label={tv('compare', { days: days.length })} />}
          </>
        }
      />
      <PairedBars
        key={selection.id}
        current={daily.pair.current}
        previous={hasPrevious ? daily.pair.previous : undefined}
        days={days}
        format={show}
        dateLabel={(d) => shortDate(d)}
        labels={{ current: tv('thisPeriodShort'), previous: tv('previousShort') }}
        emptyText={tv('chartEmpty')}
      />
    </div>
  )
}

/** "By format" or "By caption length" as a table, ranked by the key metric (hero layout). */
function GroupTable({ view }: { view: ViewModel }) {
  const { config, groups, tc, tp, lower, show, label, untitled } = view
  const key = view.key
  if (!key) return null
  // The account's own key metric leads (and ranks) the table.
  const columns: Array<KeyMetric | 'rate'> = [key, ...config.formatColumns.filter((c) => c !== key)]
  const caption = config.grouping === 'caption'
  const averages = groups.map((g) => ({ group: g, avg: columns.map((c) => groupAverage(g.rows, c, view.rows).average) }))
  // Ranked by the key metric; groups with no posts last, in config order.
  const ranked = [...averages].sort((a, b) => (b.avg[0] ?? -1) - (a.avg[0] ?? -1))
  const max = Math.max(0, ...averages.map((a) => a.avg[0] ?? 0))
  const template = `minmax(120px,1.1fr) 52px minmax(150px,1.6fr) repeat(${columns.length - 1}, 76px) minmax(150px,1.5fr)`
  const title = caption ? tp('byGroup.title') : tc('byFormat')
  const note = caption ? tp('byGroup.sub') : tc('byFormatSub', { metric: lower(key) })
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionHead title={title} note={note} />
      <TableFrame minWidth={620}>
        <TableHead template={template}>
          <span>{caption ? tp('byGroup.group') : tc('format')}</span>
          <span className="text-right">{caption ? tp('byGroup.posts') : tc('posts')}</span>
          {columns.map((c) => (
            <span key={c} className={c === key ? '' : 'text-right'}>
              {tc('avg', { metric: label(c) })}
            </span>
          ))}
          <span>{caption ? tp('byGroup.note') : tc('whatReports', { network: view.network })}</span>
        </TableHead>
        {ranked.map(({ group, avg }) => (
          <div key={group.key} className="grid items-center gap-3 border-b border-rule px-4 py-3 last:border-b-0" style={{ gridTemplateColumns: template }}>
            <span className="flex items-baseline gap-2 font-sans text-[13px] text-ink">
              {caption ? tc(`caption.${group.key}`) : tp(`formats.${group.key}`)}
              {caption && <span className="font-mono text-[10.5px] text-ink-faint">{tc(`caption.${group.key}Range`)}</span>}
            </span>
            <span className="text-right font-mono text-[12px] tabular-nums text-ink">{group.rows.length}</span>
            {columns.map((c, i) =>
              i === 0 ? (
                <span key={c} className="flex items-center gap-2.5">
                  <RankBar value={avg[i]} max={max} highlight={avg[i] === max && max > 0} className="h-1.5" />
                  <span className="w-12 shrink-0 text-right font-mono text-[12px] tabular-nums text-ink">{avgText(avg[i], c, show)}</span>
                </span>
              ) : (
                <span key={c} className="text-right font-mono text-[12px] tabular-nums text-ink">
                  {avgText(avg[i], c, show)}
                </span>
              ),
            )}
            <span className="font-sans text-[12px] leading-[1.4] text-ink-muted">
              {group.rows.length === 0
                ? tc('noneThisPeriod')
                : caption
                  ? postTitle(rankRows(group.rows, key, view.rows)[0], untitled)
                  : tp(`formatNotes.${group.key}`)}
            </span>
          </div>
        ))}
        {caption && (
          <div className="grid items-center gap-3 px-4 py-3" style={{ gridTemplateColumns: template }}>
            <span className="font-sans text-[13px] text-ink">{tp('videoLength.label')}</span>
            <span className="text-right font-mono text-[12px] text-ink-faint">{DASH}</span>
            {columns.map((c) => (
              <span key={c} className={cn('font-mono text-[12px] text-ink-faint', c !== key && 'text-right')}>
                {DASH}
              </span>
            ))}
            <span className="font-sans text-[12px] leading-[1.4] text-ink-muted">{tp('videoLength.note')}</span>
          </div>
        )}
      </TableFrame>
    </section>
  )
}

/** An average with one decimal under ten, as the tables print it. */
function avgText(value: number | null, metric: KeyMetric | 'rate', show: ViewModel['show']): string {
  if (value === null) return DASH
  // A rate (shares per reach) reads as a percentage, as the key-metric block shows it.
  if (metric === 'rate' || metric === 'watchTimeSeconds' || isRateMetric(metric)) return show(value, metric)
  return value >= 100 ? show(Math.round(value), metric) : value.toFixed(1)
}

/** "By format" as bars, one per format posted (bar layout). */
function GroupBars({ view }: { view: ViewModel }) {
  const { config, groups, tc, tp, show, lower, own } = view
  const key = view.key
  if (!key) return null
  const posted = groups
    .filter((g) => g.rows.length > 0)
    .map((g) => ({ group: g, avg: groupAverage(g.rows, key, view.rows).average }))
    .sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1))
  const max = Math.max(0, ...posted.map((p) => p.avg ?? 0))
  const captionFor = (g: RowGroup) =>
    config.formatCaption
      .map((m) => {
        const total = rowsSum(g.rows, m)
        return total === null ? null : `${show(total, m)} ${lower(m)}`
      })
      .filter(Boolean)
      .join(' · ')
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionHead title={own('barsTitle') ? tp('barsTitle') : tc('byFormat')} note={own('barsSub') ? tp('barsSub') : tc('byFormatBarsSub', { metric: lower(key) })} />
      <div className={cn(BOX, 'flex flex-col')}>
        {posted.length === 0 ? (
          <p className="p-4 font-sans text-[13px] text-ink-muted">{tc('noPosts')}</p>
        ) : (
          posted.map(({ group, avg }, i) => (
            <div key={group.key} className="flex flex-col gap-2 border-b border-rule p-4 last:border-b-0">
              <span className="flex items-baseline justify-between gap-3">
                <span className="flex items-baseline gap-2 font-sans text-[13px] text-ink">
                  {tp(`formats.${group.key}`)}
                  <span className="font-mono text-[10.5px] text-ink-faint">{tc('postsCount', { count: group.rows.length })}</span>
                </span>
                <span className="font-mono text-[12px] font-medium tabular-nums text-ink">{avgText(avg, key, show)}</span>
              </span>
              <RankBar value={avg} max={max} highlight={i === 0} className="h-1.5" />
              {captionFor(group) && <span className="font-sans text-[12px] text-ink-muted">{captionFor(group)}</span>}
            </div>
          ))
        )}
      </div>
    </section>
  )
}

/** The best group against the rest, or why there is no finding yet. */
function FindingOrEmpty({ view, kicker, wide }: { view: ViewModel; kicker?: boolean; wide?: boolean }) {
  const { finding, groups, config, tc, lower, show, groupLabel, network, workspaceId } = view
  const key = view.key
  if (!finding || !key) return <p className="font-sans text-[13px] leading-[1.55] text-ink-muted">{tc('noFinding')}</p>
  const metric = lower(key)
  const bars = wide
    ? groups
        .filter((g) => g.rows.length > 0)
        .map((g) => ({ key: g.key, label: `${groupLabel(g.key)} · ${g.rows.length}`, raw: groupAverage(g.rows, key, view.rows).average ?? 0 }))
        .sort((a, b) => b.raw - a.raw)
        .map((b) => ({ label: b.label, raw: b.raw, value: avgText(b.raw, key, show) }))
    : [
        { label: groupLabel(finding.key), raw: finding.average, value: avgText(finding.average, key, show) },
        { label: tc('otherPosts'), raw: finding.otherAverage, value: avgText(finding.otherAverage, key, show) },
      ]
  const Icon: LucideIcon = Layers
  return (
    <FindingBlock
      icon={<Icon className="h-[14px] w-[14px]" aria-hidden />}
      kicker={kicker ? tc('doMoreLabel') : undefined}
      title={tc('findingTitle', { group: groupLabel(finding.key), multiple: finding.multiple.toFixed(1), metric })}
      body={tc('findingBody', {
        count: finding.posts,
        average: avgText(finding.average, key, show),
        metric,
        others: tc('postsCount', { count: finding.otherPosts }),
        other: avgText(finding.otherAverage, key, show),
        network,
      })}
      bars={bars}
      cta={tc('draftLikeIt')}
      href={reuseHref(workspaceId, finding.bestPostId)}
      primary={wide}
      aside={wide ? undefined : tc('agentReads')}
    />
  )
}

/** The post's thumbnail and first line, opening its details. */
function PostCell({ view, row, sub }: { view: ViewModel; row: PerformanceRow; sub?: boolean }) {
  const tf = useTranslations('analytics.v2.format')
  return (
    <button
      type="button"
      onClick={() => view.preview.open(row.postId, row.platform)}
      className="flex min-w-0 cursor-pointer items-center gap-2.5 text-left"
    >
      <PostThumb row={row} size={32} />
      <span className="flex min-w-0 flex-col">
        <span className="line-clamp-2 font-sans text-[13px] leading-[1.3] text-ink hover:underline">{postTitle(row, view.untitled)}</span>
        {sub && row.format && <span className="font-mono text-[9.5px] uppercase tracking-[0.1em] text-ink-faint">{tf(row.format)}</span>}
      </span>
    </button>
  )
}

function AllPosts({ view }: { view: ViewModel }) {
  return (
    <Link href={`/workspace/${view.workspaceId}/posts` as never} className="flex items-center gap-1 font-sans text-[12.5px] text-ink-soft hover:text-ink">
      {view.t('common.allPosts')}
      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
    </Link>
  )
}

/** "Top posts by <key metric>", with the network's own columns. */
function TopPosts({ view, metric }: { view: ViewModel; metric: KeyMetric }) {
  const { config, rows, tc, tp, own, show, label, lower, shortDate, network, span } = view
  const tf = useTranslations('analytics.v2.format')
  const columns: readonly ColumnSpec[] = config.topColumns
  const ranked = rankRows(rows, metric).slice(0, 5)
  const maxOf = (m: ColumnSpec['metric']) => Math.max(0, ...rows.map((r) => columnValue(r, m, rows) ?? 0))
  const width = (c: ColumnSpec) => (c.bar ? 'minmax(130px,1.2fr)' : '70px')
  const template = [
    '22px',
    'minmax(180px,2fr)',
    config.topFormat ? '80px' : null,
    config.topPublished ? '84px' : null,
    ...columns.map(width),
  ]
    .filter(Boolean)
    .join(' ')
  const title = own('topTitle') ? tp('topTitle') : tc('topBy', { metric: lower(metric) })
  const note = own('topSub') ? tp('topSub') : tc('topSub', { network, days: span })
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionHead title={title} note={note} actions={config.layout === 'engagement' ? <AllPosts view={view} /> : undefined} />
      {ranked.length === 0 ? (
        <p className="border-y border-rule py-5 font-sans text-[13px] text-ink-muted">{tc('noPosts')}</p>
      ) : (
        <TableFrame minWidth={640}>
          <TableHead template={template}>
            <span>#</span>
            <span>{own('topPost') ? tp('topPost') : tc('post')}</span>
            {config.topFormat && <span>{tc('format')}</span>}
            {config.topPublished && <span>{tc('published')}</span>}
            {columns.map((c) => (
              <span key={c.metric} className={c.bar ? '' : 'text-right'}>
                {label(c.metric)}
              </span>
            ))}
          </TableHead>
          {ranked.map((row, i) => (
            <div key={row.postId} className="grid items-center gap-3 border-b border-rule px-4 py-2.5 last:border-b-0" style={{ gridTemplateColumns: template }}>
              <span className="font-mono text-[11px] text-ink-faint">{i + 1}</span>
              <PostCell view={view} row={row} sub={!config.topFormat} />
              {config.topFormat && <span className="font-sans text-[12.5px] text-ink">{row.format ? tf(row.format) : DASH}</span>}
              {config.topPublished && (
                <span className="font-mono text-[11.5px] text-ink-soft">{row.publishedAt ? shortDate(row.publishedAt) : DASH}</span>
              )}
              {columns.map((c) => {
                const v = columnValue(row, c.metric, rows)
                const text = show(v, c.metric)
                return c.bar ? (
                  <span key={c.metric} className="flex items-center gap-2.5">
                    <RankBar value={v} max={maxOf(c.metric)} highlight={i === 0} className="h-1.5" />
                    <span className={cn('w-10 shrink-0 text-right font-mono text-[12px] tabular-nums', v === null ? 'text-ink-faint' : 'text-ink')}>{text}</span>
                  </span>
                ) : (
                  <span
                    key={c.metric}
                    className={cn('text-right font-mono text-[12px] tabular-nums', v === null ? 'text-ink-faint' : 'text-ink', c.strong && 'font-medium')}
                  >
                    {text}
                  </span>
                )
              })}
            </div>
          ))}
        </TableFrame>
      )}
    </section>
  )
}

/** When posts did best, this account only. */
function Heatmap({ view }: { view: ViewModel }) {
  const { rows, tc, tp, own, network } = view
  const t3 = useTranslations('analytics.v3.heatmap')
  const heatmap = React.useMemo(() => buildSlotHeatmap(rows), [rows])
  return (
    <section className="flex min-w-0 flex-col gap-3">
      <SectionHead title={t3('title')} note={own('heatSub') ? tp('heatSub') : tc('heatSub', { network })} />
      <div className={cn(BOX, 'p-5')}>
        <HeatmapGrid heatmap={heatmap} emptyNote={own('heatEmpty') && heatmap.peak === null ? tp('heatEmpty') : undefined} />
      </div>
    </section>
  )
}

function NotReported({ view, boxed }: { view: ViewModel; boxed?: boolean }) {
  const { config, tc, tp, own, network } = view
  return (
    <NotReportedStrip
      boxed={boxed}
      title={own('notReportedTitle') ? tp('notReportedTitle') : tc('notReportedBy', { network })}
      sub={tc('notReportedSub')}
      items={config.notReported.map((id) => ({ id, title: tp(`notReported.${id}.title`), body: tp(`notReported.${id}.body`) }))}
    />
  )
}

function Footnote({ view }: { view: ViewModel }) {
  const { tc, tp, own, network, span } = view
  return (
    <p className="border-t border-rule pt-4 font-sans text-[12px] leading-[1.5] text-ink-muted">
      {own('footnote') ? tp('footnote', { days: span }) : tc('footnote', { network, days: span })}
    </p>
  )
}
