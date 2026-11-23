'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ChevronDown, Globe } from 'lucide-react';
import { trackToolView, trackToolUsage } from '@/lib/tool-analytics';
import { ResultCta } from '@/components/tools/result-cta';
import {
  PLATFORM_DATA,
  dailyHoursOf,
  dayRanking,
  formatDayWindows,
  formatHour,
  formatHourTick,
  isRecommended,
  peakHour,
  rankedDays,
  toPosterClock,
  type Platform,
  type WeekWindows,
} from './platform-data';

const TIMEZONES = [
  'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York',
  'America/Mexico_City', 'America/Sao_Paulo', 'Europe/London', 'Europe/Madrid',
  'Europe/Berlin', 'Africa/Lagos', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore',
  'Asia/Tokyo', 'Australia/Sydney',
];

/**
 * The single-platform page: the answer, then the whole week behind it.
 *
 * The heat scale is three states, not a gradient, because that is the
 * resolution the sources actually publish. They name hour ranges per day; they
 * do not publish an engagement value per hour. A six-step ramp would look more
 * precise than the data is, which is the failure this page was rebuilt to
 * escape.
 */
export default function PlatformView({
  locale,
  platform,
  title,
  intro,
  breadcrumb,
}: {
  locale: string;
  platform: Platform;
  /** The leaf page's own H1 and standfirst, passed in rather than duplicated. */
  title: string;
  intro: string;
  /** Server-rendered trail. Replaces the old single "back to all" link: it goes
   *  to the same place and also names where the page sits. */
  breadcrumb?: React.ReactNode;
}) {
  const t = useTranslations('tools.bestTimeToPost.platformPage');
  const tc = useTranslations('tools.bestTimeToPost.component');
  const weekdays = tc.raw('weekdays') as string[];
  const entry = PLATFORM_DATA[platform];

  const [audienceTz, setAudienceTz] = useState<string | null>(null);
  const [posterTz, setPosterTz] = useState<string | null>(null);
  const [variantId, setVariantId] = useState<string>(entry.variants?.[0].id ?? 'default');

  useEffect(() => {
    trackToolView('best-time-to-post');
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) {
        setPosterTz(detected);
        setAudienceTz(detected);
      }
    } catch {
      // error-reporting: log-only — the published hours are the answer with or
      // without a detected zone.
    }
  }, []);

  const variant = entry.variants?.find((v) => v.id === variantId);
  const windows: WeekWindows = variant?.windows ?? entry.windows;
  const headline = variant?.headline ?? entry.headline;
  const bestDay = variant?.bestDay ?? entry.bestDay;

  const shifted = Boolean(audienceTz && posterTz && audienceTz !== posterTz);

  const daily = useMemo(() => dailyHoursOf(windows), [windows]);
  const ranked = useMemo(
    () => rankedDays(windows).filter((d) => d !== bestDay),
    [windows, bestDay],
  );
  const emptyDays = useMemo(
    () => daily.map((n, d) => ({ n, d })).filter((x) => x.n === 0).map((x) => x.d),
    [daily],
  );
  const quietest = emptyDays.length > 0 ? emptyDays : [ranked[ranked.length - 1]];

  // "Peak" cells are hours the study names on the most days of the week. It is
  // the only intensity the source data can justify.
  //
  // Computed from the ACTIVE window set, not the platform default: reading the
  // default here left YouTube's Shorts view highlighting long-form's afternoon
  // peak, on a series whose whole point is that it runs the other way.
  const peakHours = useMemo(() => {
    const counts = Array.from({ length: 24 }, (_, h) =>
      windows.reduce((n, _day, d) => n + (isRecommended(windows, d, h) ? 1 : 0), 0),
    );
    const max = Math.max(...counts);
    return new Set(counts.map((n, h) => (n === max && n > 0 ? h : -1)).filter((h) => h >= 0));
  }, [windows]);

  const byWidth = entry.widthRanksDays !== false;
  const ranking = useMemo(
    () => (byWidth ? dayRanking(windows, bestDay) : [0, 1, 2, 3, 4, 5, 6]),
    [byWidth, windows, bestDay],
  );
  const maxDaily = Math.max(...daily, 1);

  const runners = [
    { key: 'second', day: ranked[0] },
    { key: 'third', day: ranked[1] },
  ].filter((r) => r.day !== undefined);

  return (
    <>
      {/* ------------------------------------------------------------- hero */}
      <section className="pt-28 md:pt-32 pb-10 px-4">
        <div className="container mx-auto">
          <div className="mb-7">{breadcrumb}</div>

          <div className="flex flex-col lg:flex-row gap-10 lg:gap-16 lg:items-start">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-4">
                <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase">
                  {tc(`platforms.${platform}`)}
                </span>
                <span className="w-[3px] h-[3px] rounded-full bg-[#D8D3C9]" aria-hidden />
                <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                  {t('freeTool')}
                </span>
              </div>
              <h1 className="font-ibm-plex text-4xl sm:text-5xl xl:text-[56px] font-semibold text-[#1A1A1A] tracking-[-1.2px] leading-[1.06] mb-4">
                {title}
              </h1>
              <p className="text-base leading-[26px] text-[#555555] max-w-2xl">
                {intro}
              </p>
            </div>

            <div className="w-full lg:w-[396px] shrink-0 bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden">
              <div className="flex items-center gap-2 px-4 pt-3 pb-2.5 border-b-[1.5px] border-[#1A1A1A]">
                <Globe className="w-3.5 h-3.5 text-[#FF6D1F] shrink-0" aria-hidden />
                <span className="font-mono text-[10px] font-semibold tracking-[1.1px] text-[#8C857D] uppercase">
                  {t('timezoneLabel')}
                </span>
              </div>
              <div className="relative flex items-center gap-3 px-4 py-3.5 bg-[#FAF7F1]">
                <div className="flex-1 min-w-0">
                  <p className="font-ibm-plex text-[19px] font-semibold tracking-[-0.3px] text-[#1A1A1A] truncate">
                    {(audienceTz ?? 'UTC').replace(/_/g, ' ')}
                  </p>
                  <p className="text-xs text-[#777777] mt-0.5">
                    {shifted ? t('timezoneDiffers') : t('timezoneDetected')}
                  </p>
                </div>
                <ChevronDown className="w-4 h-4 text-[#1A1A1A] shrink-0" aria-hidden />
                <label className="sr-only" htmlFor="pv-tz">{t('timezoneLabel')}</label>
                <select
                  id="pv-tz"
                  value={audienceTz ?? ''}
                  onChange={(e) => {
                    setAudienceTz(e.target.value);
                    trackToolUsage('best-time-to-post', { platform, timezone: e.target.value });
                  }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                >
                  {audienceTz && !TIMEZONES.includes(audienceTz) && (
                    <option value={audienceTz}>{audienceTz.replace(/_/g, ' ')}</option>
                  )}
                  {TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>{tz.replace(/_/g, ' ')}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ----------------------------------------------------- the answer */}
      <section className="px-4 pb-14">
        <div className="container mx-auto">
          <div className="border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden flex flex-col lg:flex-row">
            <div className="lg:w-[46%] shrink-0 bg-[#FFF1E8] px-8 py-8 border-b-[1.5px] lg:border-b-0 lg:border-r-[1.5px] border-[#1A1A1A]">
              <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase mb-3.5">
                {t('peakWindow')}
              </p>
              <p className="font-ibm-plex text-4xl md:text-[56px] leading-none font-semibold tracking-[-1.6px] text-[#1A1A1A]">
                {headline.hours}
              </p>
              <p className="font-ibm-plex text-[21px] font-semibold tracking-[-0.3px] text-[#1A1A1A] mt-2.5">
                {t('onDay', { day: weekdays[bestDay] })}
              </p>
              <p className="text-[13px] leading-5 text-[#555555] mt-4">
                {shifted && audienceTz && posterTz
                  ? t('noteShifted', {
                      zone: audienceTz.replace(/_/g, ' '),
                      time: formatHour(toPosterClock(peakHour(platform), audienceTz, posterTz), locale),
                    })
                  : t('note', { zone: (audienceTz ?? 'UTC').replace(/_/g, ' ') })}
              </p>
            </div>

            <div className="flex-1 bg-[#FDFCF9]">
              {runners.map((r) => (
                <div
                  key={r.key}
                  className="flex items-center gap-5 px-7 py-4 border-b border-[#E5E2DC]"
                >
                  <div className="flex-1 min-w-0">
                    <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase mb-1">
                      {t(`runner.${r.key}`)}
                    </p>
                    <p className="text-[13px] text-[#555555]">
                      {t('runnerDetail', {
                        day: weekdays[r.day],
                        hours: String(daily[r.day]),
                      })}
                    </p>
                  </div>
                  <p className="font-ibm-plex text-[22px] font-semibold tracking-[-0.5px] text-[#1A1A1A] whitespace-nowrap">
                    {formatDayWindows(windows, r.day, locale)}
                  </p>
                </div>
              ))}
              <div className="flex items-center gap-5 px-7 py-4">
                <div className="flex-1 min-w-0">
                  <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase mb-1">
                    {t('runner.quietest')}
                  </p>
                  <p className="text-[13px] text-[#555555]">
                    {quietest.map((d) => weekdays[d]).join(', ')}
                  </p>
                </div>
                <p className="font-ibm-plex text-[22px] font-semibold tracking-[-0.5px] text-[#777777] whitespace-nowrap">
                  {emptyDays.length > 0
                    ? t('noWindowNamed')
                    : formatDayWindows(windows, quietest[0], locale)}
                </p>
              </div>
            </div>
          </div>

          <ResultCta
            tool="best-time-to-post"
            className="mt-4"
            title={t('resultCta.title', {
              platform: tc(`platforms.${platform}`),
              day: weekdays[bestDay],
              time: formatHour(peakHour(platform), locale),
            })}
            prompt={t('resultCta.prompt', {
              platform: tc(`platforms.${platform}`),
              day: weekdays[bestDay],
              time: formatHour(peakHour(platform), locale),
              zone: (audienceTz ?? 'UTC').replace(/_/g, ' '),
            })}
            buttonLabel={t('resultCta.button')}
          />
        </div>
      </section>

      {/* -------------------------------------------------------- heatmap */}
      <section className="py-14 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="container mx-auto">
          <div className="flex flex-wrap gap-6 items-end justify-between mb-7">
            <div>
              <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
                {t('week.eyebrow')}
              </p>
              <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A]">
                {t('week.title')}
              </h2>
            </div>

            {/* Only rendered where the source publishes a second series. */}
            {entry.variants && (
              <div
                className="flex border-[1.5px] border-[#1A1A1A] rounded overflow-hidden"
                role="group"
                aria-label={t('week.formatLabel')}
              >
                {entry.variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      setVariantId(v.id);
                      trackToolUsage('best-time-to-post', { platform, variant: v.id });
                    }}
                    aria-pressed={v.id === variantId}
                    className={`px-4 py-2.5 font-mono text-[10px] font-semibold tracking-[1px] uppercase transition-colors ${
                      v.id === variantId
                        ? 'bg-[#1A1A1A] text-[#FDFCF9]'
                        : 'bg-[#FDFCF9] text-[#555555] hover:bg-[#FAF7F1]'
                    }`}
                  >
                    {t(`variants.${v.id}`)}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Wide content scrolls inside its own container, never the page. */}
          <div className="overflow-x-auto">
            <div className="min-w-[46rem]">
              <div className="flex gap-3 pl-[52px] pr-[96px]">
                {Array.from({ length: 24 }, (_, h) => (
                  <span
                    key={h}
                    className="flex-1 text-center font-mono text-[9px] font-semibold tracking-[0.3px] text-[#777777]"
                  >
                    {h % 3 === 0 ? formatHourTick(h, locale) : ''}
                  </span>
                ))}
              </div>

              <div className="flex flex-col gap-1 pt-2.5">
                {weekdays.map((day, d) => (
                  <div key={day} className="flex items-center gap-3">
                    <span
                      className={`w-[52px] shrink-0 font-mono text-[10.5px] font-semibold tracking-[0.8px] uppercase ${
                        d === bestDay ? 'text-[#1A1A1A]' : 'text-[#555555]'
                      }`}
                    >
                      {day.slice(0, 3)}
                    </span>
                    <div className="flex-1 flex gap-[3px]">
                      {Array.from({ length: 24 }, (_, h) => {
                        const on = isRecommended(windows, d, h);
                        const tone = !on
                          ? 'bg-[#F0EDE6]'
                          : peakHours.has(h)
                            ? 'bg-[#FF6D1F]'
                            : 'bg-[#FFB98F]';
                        return (
                          <div
                            key={h}
                            className={`flex-1 h-[30px] rounded-sm ${tone}`}
                            title={`${day} ${formatHour(h, locale)} — ${
                              on ? t('cell.recommended') : t('cell.none')
                            }`}
                          />
                        );
                      })}
                    </div>
                    <span
                      className={`w-[96px] shrink-0 text-right font-mono text-[10px] tracking-[0.6px] ${
                        d === bestDay
                          ? 'text-[#FF6D1F] font-semibold uppercase'
                          : daily[d] === 0
                            ? 'text-[#8C857D]'
                            : 'text-[#555555]'
                      }`}
                    >
                      {d === bestDay
                        ? t('bestDayTag')
                        : daily[d] === 0
                          ? t('noWindowShort')
                          : t('hoursTag', { count: daily[d] })}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-4 items-center justify-between pt-5 pl-[52px] pr-[96px]">
                <div className="flex items-center gap-5">
                  {[
                    { cls: 'bg-[#F0EDE6]', label: t('legend.none') },
                    { cls: 'bg-[#FFB98F]', label: t('legend.recommended') },
                    { cls: 'bg-[#FF6D1F]', label: t('legend.peak') },
                  ].map((item) => (
                    <span key={item.label} className="flex items-center gap-2">
                      <span className={`w-6 h-2 rounded-sm ${item.cls}`} aria-hidden />
                      <span className="font-mono text-[9px] font-semibold tracking-[1px] text-[#777777] uppercase">
                        {item.label}
                      </span>
                    </span>
                  ))}
                </div>
                <p className="text-xs text-[#777777]">
                  {t('sourceLine', { publisher: entry.source.publisher })}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------- days, ranked */}
      {/* Follows the format toggle above, so YouTube's Shorts get their own
          order rather than long-form's. */}
      <section className="py-14 px-4 bg-[#FDFCF9] border-b border-[#E5E2DC]">
        <div className="container mx-auto">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
            {t(byWidth ? 'ranked.eyebrow' : 'ranked.eyebrowCalendar')}
          </p>
          <h2 className="font-ibm-plex text-[26px] sm:text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-3">
            {t(byWidth ? 'ranked.title' : 'ranked.titleCalendar', { platform: tc(`platforms.${platform}`) })}
          </h2>
          <p className="text-[14.5px] leading-[23px] text-[#555555] max-w-3xl mb-7">
            {t(byWidth ? 'ranked.sub' : 'ranked.subCalendar', { publisher: entry.source.publisher })}
          </p>

          <div className="flex flex-col lg:flex-row gap-6 lg:gap-8 lg:items-start">
            <ol className="flex-1 min-w-0 bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden">
              {ranking.map((d, i) => {
                const best = d === bestDay;
                const hours = daily[d];
                return (
                  <li
                    key={d}
                    className={`flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-2 px-4 sm:px-6 py-3 border-b border-[#E5E2DC] last:border-b-0 ${
                      best ? 'bg-[#FFF1E8]' : ''
                    }`}
                  >
                    {byWidth && (
                      <span
                        className={`font-mono text-[10.5px] font-semibold tracking-[0.6px] w-5 shrink-0 ${
                          best ? 'text-[#FF6D1F]' : 'text-[#8C857D]'
                        }`}
                      >
                        {String(i + 1).padStart(2, '0')}
                      </span>
                    )}
                    <span
                      className={`font-ibm-plex text-[16px] font-semibold flex-1 sm:flex-none sm:w-[120px] ${
                        hours ? 'text-[#1A1A1A]' : 'text-[#8C857D]'
                      }`}
                    >
                      {weekdays[d]}
                    </span>
                    <span
                      className={`sm:order-last font-mono text-[10px] font-semibold tracking-[0.8px] uppercase whitespace-nowrap sm:w-[88px] sm:text-right ${
                        best ? 'text-[#FF6D1F]' : 'text-[#8C857D]'
                      }`}
                    >
                      {best ? t('bestDayTag') : hours ? t('hoursTag', { count: hours }) : '—'}
                    </span>
                    <span
                      className={`basis-full sm:basis-auto flex items-center gap-3 sm:flex-1 min-w-0 sm:pl-0 ${byWidth ? 'pl-9' : ''}`}
                    >
                      <span className="w-[90px] sm:w-[180px] h-2 rounded-sm bg-[#F0EDE6] shrink-0 overflow-hidden" aria-hidden>
                        {hours > 0 && (
                          <span
                            className={`block h-full rounded-sm ${best ? 'bg-[#FF6D1F]' : 'bg-[#FFB98F]'}`}
                            style={{ width: `${(hours / maxDaily) * 100}%` }}
                          />
                        )}
                      </span>
                      <span className={`text-[13.5px] min-w-0 ${hours ? 'text-[#1A1A1A]' : 'text-[#8C857D]'}`}>
                        {hours ? formatDayWindows(windows, d, locale) : t('ranked.noWindow')}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ol>

            <div className="w-full lg:w-[360px] shrink-0 bg-[#FDFCF9] border border-[#D8D3C9] rounded px-5 py-5 flex flex-col gap-2.5">
              <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase">
                {t('ranked.sourceLabel')}
              </p>
              <p className="font-ibm-plex text-[20px] font-semibold text-[#1A1A1A]">
                {entry.source.publisher}
              </p>
              <p className="text-[14px] text-[#555555]">&ldquo;{entry.source.title}&rdquo;</p>
              <p className="text-[13px] leading-[20px] text-[#555555]">{t(`datasets.${entry.source.datasetKey}`)}.</p>
              <p className="font-mono text-[9px] font-semibold tracking-[1px] text-[#8C857D] uppercase">
                {t('ranked.published', { date: entry.source.published })}
              </p>
              <a
                href={entry.source.url}
                target="_blank"
                rel="noopener nofollow"
                className="text-[13.5px] font-semibold text-[#1A1A1A] underline decoration-[#D8D3C9] underline-offset-2 hover:decoration-[#FF6D1F]"
              >
                {t('ranked.readStudy')} ↗
              </a>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
