'use client'

import { useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { useTranslations } from 'next-intl'
import { ArrowLeft, FileUp } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useSocialAccounts } from '@/components/forms/shared/platform-selector'
import { PageHeader, PageShell } from '@/components/ui/app-page'
import { RaisedButton } from '@/components/ui/raised-button'
import { FIELD_LABEL, META_TEXT, SECTION_NOTE, SECTION_TITLE } from '@/components/ui/text-styles'
import { PLATFORM_BRAND, type SocialPlatform } from '@/components/socials/platform-brand'
import { trackEvent } from '@/lib/analytics'
import { EVENTS } from '@/lib/events'
import { apiResponseError, reportClientFailure } from '@/lib/client-failure'
import { cn } from '@/lib/utils'
import { parseCsv } from '@/lib/posts/import/csv'
import {
  extractRows,
  IMPORT_FIELDS,
  inferDateOrder,
  readFile,
  type ColumnMapping,
  type DateOrder,
  type ImportField,
  type ParsedFile,
  type PresetId,
} from '@/lib/posts/import/presets'
import {
  isImportable,
  MAX_IMPORT_ROWS,
  planImport,
  platformsNeedingChoice,
  type ImportAccount,
  type ImportMode,
  type PlannedRow,
} from '@/lib/posts/import/plan'
import type { ImportRowResult } from '@/lib/posts/import/run'
import type { Platform } from '@/lib/platforms/common/text-validations'

/** Rows per request: `IMPORT_BATCH_ROWS` on the server. Not imported, the server module reads Firestore. */
const BATCH = 10
/** Bigger than any real queue export; a guard against opening the wrong file. */
const MAX_FILE_BYTES = 2 * 1024 * 1024
const PRESETS: PresetId[] = ['metricool', 'buffer', 'hootsuite', 'pinterest', 'publer', 'generic']

const SELECT =
  'w-full px-3 py-2 bg-paper border border-rule rounded-[4px] font-sans text-[13px] text-ink outline-none focus:border-ink'

function timeZones(): string[] {
  try {
    return (Intl as unknown as { supportedValuesOf(key: string): string[] }).supportedValuesOf('timeZone')
  } catch {
    // error-reporting: log-only — an old browser without the list keeps the default zone only.
    return []
  }
}

/**
 * Import a queue exported from another scheduler (Metricool, Buffer,
 * Hootsuite, Pinterest bulk, Publer, any CSV): upload, check the preview, and
 * write the rows as drafts or scheduled posts. Parsing and planning run here
 * (`src/lib/posts/import/`); the server writes each batch through
 * `createPosts` and fetches media links into the library.
 */
export function QueueImport({ workspaceId }: { workspaceId: string }) {
  const t = useTranslations('posts.import')
  const { user } = useAuth()
  const { currentWorkspace } = useWorkspace()
  const { socialAccounts, loading: accountsLoading } = useSocialAccounts()
  const fileInput = useRef<HTMLInputElement | null>(null)

  const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const workspaceZone = currentWorkspace?.settings?.defaultPostingSchedule?.timezone

  const [fileName, setFileName] = useState<string | null>(null)
  const [table, setTable] = useState<string[][] | null>(null)
  const [preset, setPreset] = useState<PresetId>('generic')
  const [file, setFile] = useState<ParsedFile | null>(null)
  const [mapping, setMapping] = useState<ColumnMapping>({})
  const [dateOrder, setDateOrder] = useState<DateOrder>('dmy')
  const [timeZone, setTimeZone] = useState<string>(workspaceZone || browserZone)
  const [mode, setMode] = useState<ImportMode>('schedule')
  const [accountForPlatform, setAccountForPlatform] = useState<Partial<Record<Platform, string>>>({})
  const [defaultAccountIds, setDefaultAccountIds] = useState<string[]>([])
  const [fileError, setFileError] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [progress, setProgress] = useState(0)
  const [results, setResults] = useState<ImportRowResult[] | null>(null)

  const accounts: ImportAccount[] = useMemo(
    () =>
      socialAccounts.map((a) => ({
        id: a.id,
        platform: a.platform,
        accountName: a.accountName,
        accountHandle: a.accountHandle,
      })),
    [socialAccounts]
  )

  const loadTable = (rows: string[][], forced?: PresetId) => {
    const parsed = readFile(rows, forced)
    setPreset(parsed.preset)
    setFile(parsed)
    setMapping(parsed.mapping)
    const dateCol = parsed.mapping.date?.[0]
    const order = dateCol === undefined ? null : inferDateOrder(parsed.rows.map((r) => r.cells[dateCol] ?? ''))
    if (order) setDateOrder(order)
    setResults(null)
  }

  const onFile = async (picked: File | undefined) => {
    if (!picked) return
    setFileError(null)
    if (picked.size > MAX_FILE_BYTES) {
      setFileError(t('errors.tooBig'))
      return
    }
    const rows = parseCsv(await picked.text())
    if (rows.length === 0) {
      setFileError(t('errors.empty'))
      return
    }
    setFileName(picked.name)
    setTable(rows)
    loadTable(rows)
  }

  const importRows = useMemo(() => (file ? extractRows(file, mapping, dateOrder) : []), [file, mapping, dateOrder])
  const needsChoice = useMemo(() => platformsNeedingChoice(importRows, accounts), [importRows, accounts])
  const rowsWithoutNetwork = importRows.some((r) => !r.account && (!r.platforms || r.platforms.length === 0))
  const planned: PlannedRow[] = useMemo(
    () => planImport(importRows, accounts, { timeZone, mode, accountForPlatform, defaultAccountIds }),
    [importRows, accounts, timeZone, mode, accountForPlatform, defaultAccountIds]
  )
  const importable = planned.filter(isImportable)
  const tooMany = importRows.length > MAX_IMPORT_ROWS

  const runImport = async () => {
    if (!user || importable.length === 0) return
    setRunning(true)
    setProgress(0)
    const collected: ImportRowResult[] = []
    trackEvent(EVENTS.QUEUE_IMPORT_STARTED, {
      preset,
      rows: importRows.length,
      importable: importable.length,
      mode,
    })
    try {
      for (let i = 0; i < importable.length; i += BATCH) {
        const batch = importable.slice(i, i + BATCH).map((r) => ({
          line: r.line,
          text: r.text,
          mediaUrls: r.mediaUrls,
          scheduledFor: r.scheduledFor,
          asDraft: r.asDraft,
          targets: r.targets,
        }))
        const res = await fetch(`/api/workspace/${workspaceId}/import`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await user.getIdToken()}` },
          body: JSON.stringify({ rows: batch }),
        })
        if (!res.ok) throw await apiResponseError(res, t('errors.request'))
        const body = (await res.json()) as { results: ImportRowResult[] }
        collected.push(...body.results)
        setProgress(collected.length)
        setResults([...collected])
      }
    } catch (error) {
      reportClientFailure(error, 'posts.import', { preset, done: collected.length })
      setFileError(error instanceof Error ? error.message : t('errors.request'))
    } finally {
      setRunning(false)
      trackEvent(EVENTS.QUEUE_IMPORT_COMPLETED, {
        preset,
        rows: importRows.length,
        sent: collected.length,
        succeeded: collected.filter((r) => r.status === 'created').length,
        partial: collected.filter((r) => r.status === 'partial').length,
        failed: collected.filter((r) => r.status === 'failed').length + (importable.length - collected.length),
        skipped: planned.length - importable.length,
        mode,
      })
    }
  }

  const setField = (field: ImportField, value: string) => {
    setMapping((m) => ({ ...m, [field]: value === '' ? undefined : [Number(value)] }))
  }

  const formatWhen = (iso: string | null) =>
    iso ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso)) : t('preview.noDate')

  const zones = useMemo(() => timeZones(), [])
  const resultByLine = new Map((results ?? []).map((r) => [r.line, r]))
  const done = results !== null && !running

  return (
    <PageShell>
      <PageHeader
        look="landing"
        eyebrow={t('eyebrow')}
        title={t('title')}
        description={t('lede')}
        actions={
          <Link
            href={`/workspace/${workspaceId}/posts`}
            className="inline-flex items-center gap-1.5 font-sans text-[13px] font-semibold text-ink-soft hover:text-ink"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            {t('back')}
          </Link>
        }
      />

      {/* 1. The file */}
      <section className="flex flex-col gap-3">
        <h2 className={SECTION_TITLE}>{t('file.title')}</h2>
        <p className={SECTION_NOTE}>{t('file.hint')}</p>
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            void onFile(e.dataTransfer.files?.[0])
          }}
          className="flex flex-col sm:flex-row items-start sm:items-center gap-3 px-4 py-4 border border-dashed border-rule rounded-[4px] bg-band"
        >
          <RaisedButton variant="primary" onClick={() => fileInput.current?.click()} className="gap-2 px-4 py-2.5 font-sans text-[13px] font-semibold">
            <FileUp className="w-3.5 h-3.5" />
            {fileName ? t('file.replace') : t('file.choose')}
          </RaisedButton>
          <span className={META_TEXT}>{fileName ?? t('file.drop')}</span>
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
            className="sr-only"
            tabIndex={-1}
            aria-label={t('file.choose')}
            onChange={(e) => void onFile(e.target.files?.[0])}
          />
        </div>
        {fileError && <p className="font-sans text-[13px] text-[#B42318]">{fileError}</p>}
      </section>

      {file && table && (
        <>
          {/* 2. How to read it */}
          <section className="flex flex-col gap-4">
            <h2 className={SECTION_TITLE}>{t('settings.title')}</h2>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <label className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL}>{t('settings.source')}</span>
                <select
                  className={SELECT}
                  value={preset}
                  onChange={(e) => loadTable(table, e.target.value as PresetId)}
                >
                  {PRESETS.map((p) => (
                    <option key={p} value={p}>
                      {t(`presets.${p}`)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL}>{t('settings.mode')}</span>
                <select className={SELECT} value={mode} onChange={(e) => setMode(e.target.value as ImportMode)}>
                  <option value="schedule">{t('settings.modeSchedule')}</option>
                  <option value="draft">{t('settings.modeDraft')}</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL}>{t('settings.timeZone')}</span>
                <select className={SELECT} value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
                  {(zones.includes(timeZone) ? zones : [timeZone, ...zones]).map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className={FIELD_LABEL}>{t('settings.dateOrder')}</span>
                <select className={SELECT} value={dateOrder} onChange={(e) => setDateOrder(e.target.value as DateOrder)}>
                  <option value="dmy">{t('settings.dmy')}</option>
                  <option value="mdy">{t('settings.mdy')}</option>
                </select>
              </label>
            </div>

            {preset === 'generic' && (
              <div className="flex flex-col gap-2">
                <span className={FIELD_LABEL}>{t('mapping.title')}</span>
                <p className={META_TEXT}>{t('mapping.hint')}</p>
                <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
                  {IMPORT_FIELDS.map((field) => (
                    <label key={field} className="flex flex-col gap-1">
                      <span className={META_TEXT}>{t(`fields.${field}`)}</span>
                      <select
                        className={SELECT}
                        value={mapping[field]?.[0] ?? ''}
                        onChange={(e) => setField(field, e.target.value)}
                      >
                        <option value="">{t('mapping.none')}</option>
                        {file.header.map((h, i) => (
                          <option key={i} value={i}>
                            {h || t('mapping.column', { n: i + 1 })}
                          </option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {(rowsWithoutNetwork || needsChoice.length > 0) && (
              <div className="flex flex-col gap-3">
                <span className={FIELD_LABEL}>{t('accounts.title')}</span>
                {accountsLoading ? (
                  <p className={META_TEXT}>{t('accounts.loading')}</p>
                ) : accounts.length === 0 ? (
                  <p className={META_TEXT}>
                    {t('accounts.none')}{' '}
                    <Link href={`/workspace/${workspaceId}/connections`} className="font-semibold text-ink underline">
                      {t('accounts.connect')}
                    </Link>
                  </p>
                ) : (
                  <>
                    {rowsWithoutNetwork && (
                      <div className="flex flex-col gap-1.5">
                        <p className={META_TEXT}>{t('accounts.defaultHint')}</p>
                        <div className="flex flex-wrap gap-2">
                          {accounts.map((a) => {
                            const on = defaultAccountIds.includes(a.id)
                            const brand = PLATFORM_BRAND[a.platform as SocialPlatform]
                            return (
                              <button
                                key={a.id}
                                type="button"
                                aria-pressed={on}
                                onClick={() =>
                                  setDefaultAccountIds((ids) => (on ? ids.filter((id) => id !== a.id) : [...ids, a.id]))
                                }
                                className={cn(
                                  'inline-flex items-center gap-2 px-3 py-1.5 border rounded-[4px] font-sans text-[13px]',
                                  on ? 'border-ink bg-ink text-paper' : 'border-rule bg-paper text-ink hover:border-ink'
                                )}
                              >
                                {brand && <Image src={brand.logo} alt="" width={14} height={14} />}
                                {a.accountName || a.accountHandle || brand?.name}
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                    {needsChoice.map((platform) => (
                      <label key={platform} className="flex flex-col gap-1 max-w-sm">
                        <span className={META_TEXT}>
                          {t('accounts.choose', { platform: PLATFORM_BRAND[platform as SocialPlatform]?.name ?? platform })}
                        </span>
                        <select
                          className={SELECT}
                          value={accountForPlatform[platform] ?? ''}
                          onChange={(e) => setAccountForPlatform((m) => ({ ...m, [platform]: e.target.value || undefined }))}
                        >
                          <option value="">{t('mapping.none')}</option>
                          {accounts
                            .filter((a) => a.platform === platform)
                            .map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.accountName || a.accountHandle}
                              </option>
                            ))}
                        </select>
                      </label>
                    ))}
                  </>
                )}
              </div>
            )}
          </section>

          {/* 3. Preview */}
          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h2 className={SECTION_TITLE}>{t('preview.title')}</h2>
                <p className={SECTION_NOTE}>
                  {t('preview.summary', { ready: importable.length, total: planned.length })}
                  {tooMany && ` ${t('preview.tooMany', { max: MAX_IMPORT_ROWS })}`}
                </p>
              </div>
              <RaisedButton
                variant="primary"
                disabled={running || importable.length === 0 || done}
                onClick={() => void runImport()}
                className="px-4 py-2.5 font-sans text-[13px] font-semibold"
              >
                {running
                  ? t('run.running', { done: progress, total: importable.length })
                  : t('run.button', { count: importable.length })}
              </RaisedButton>
            </div>

            <div className="overflow-x-auto border border-rule rounded-[4px]">
              <table className="w-full font-sans text-[13px]">
                <thead className="bg-band text-left">
                  <tr>
                    <th className="px-3 py-2 font-semibold text-ink-soft">{t('preview.line')}</th>
                    <th className="px-3 py-2 font-semibold text-ink-soft">{t('preview.when')}</th>
                    <th className="px-3 py-2 font-semibold text-ink-soft">{t('preview.accounts')}</th>
                    <th className="px-3 py-2 font-semibold text-ink-soft">{t('preview.text')}</th>
                    <th className="px-3 py-2 font-semibold text-ink-soft">{t('preview.media')}</th>
                    <th className="px-3 py-2 font-semibold text-ink-soft">{t('preview.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {planned.map((row) => {
                    const result = resultByLine.get(row.line)
                    const ok = isImportable(row)
                    return (
                      <tr key={row.line} className="border-t border-rule align-top">
                        <td className="px-3 py-2 text-ink-muted">{row.line}</td>
                        <td className="px-3 py-2 whitespace-nowrap">{formatWhen(row.scheduledFor)}</td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            {row.targets.map((tg) => {
                              const brand = PLATFORM_BRAND[tg.platform as SocialPlatform]
                              return brand ? (
                                <Image key={tg.accountId} src={brand.logo} alt={brand.name} title={brand.name} width={16} height={16} />
                              ) : null
                            })}
                          </div>
                        </td>
                        <td className="px-3 py-2 max-w-[360px]">
                          <span className="line-clamp-2 text-ink">{row.text || '—'}</span>
                        </td>
                        <td className="px-3 py-2 text-ink-muted">{row.mediaUrls.length || '—'}</td>
                        <td className="px-3 py-2 min-w-[180px]">
                          {result ? (
                            <span
                              className={cn(
                                'font-semibold',
                                result.status === 'failed' ? 'text-[#B42318]' : result.status === 'partial' ? 'text-[#B54708]' : 'text-[#067647]'
                              )}
                            >
                              {t(`result.${result.status}`)}
                              {result.code && (
                                <span className="block font-normal text-ink-soft">
                                  {result.error || t(`result.codes.${result.code}`)}
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className={cn('font-semibold', ok ? 'text-ink' : 'text-[#B42318]')}>
                              {ok ? (row.asDraft ? t('status.draft') : t('status.scheduled')) : t('status.skipped')}
                            </span>
                          )}
                          {row.issues.map((issue, i) => (
                            <span key={i} className={cn('block', issue.level === 'error' ? 'text-[#B42318]' : 'text-ink-muted')}>
                              {t(`issues.${issue.code}`, {
                                platform: issue.platform ? (PLATFORM_BRAND[issue.platform as SocialPlatform]?.name ?? issue.platform) : '',
                              })}
                            </span>
                          ))}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {done && (
              <p className={SECTION_NOTE}>
                {t('run.done', {
                  created: (results ?? []).filter((r) => r.status !== 'failed').length,
                  failed: (results ?? []).filter((r) => r.status === 'failed').length,
                })}{' '}
                <Link href={`/workspace/${workspaceId}/posts`} className="font-semibold text-ink underline">
                  {t('run.openPosts')}
                </Link>
              </p>
            )}
          </section>
        </>
      )}
    </PageShell>
  )
}
