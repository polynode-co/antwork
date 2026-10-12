'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Globe, ChevronDown, ArrowUpRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { trackToolView, trackToolUsage } from '@/lib/tool-analytics';
import { ResultCta } from '@/components/tools/result-cta';
import {
  PLATFORM_DATA,
  PLATFORM_ORDER,
  PLATFORM_SLUG,
  busiestHour,
  dailyHourCounts,
  formatHour,
  formatHourTick,
  hourlyDayCounts,
  peakHour,
  platformsActiveAt,
  toPosterClock,
  weekendPlatforms,
  type Platform,
} from './platform-data';

const TIMEZONES = [
  'America/Los_Angeles', 'America/Denver', 'America/Chicago', 'America/New_York',
  'America/Mexico_City', 'America/Sao_Paulo', 'Europe/London', 'Europe/Madrid',
  'Europe/Berlin', 'Africa/Lagos', 'Asia/Dubai', 'Asia/Kolkata', 'Asia/Singapore',
  'Asia/Tokyo', 'Australia/Sydney',
];

/** Six-step ramp, quiet to peak. Index 0 means "the study names no window here". */
const HEAT = ['bg-[#F0EDE6]', 'bg-[#FFF1E8]', 'bg-[#FFDCC6]', 'bg-[#FFB98F]', 'bg-[#FF8F4D]', 'bg-[#FF6D1F]'];

/** Map a 0..max count onto the ramp. 0 always lands on the empty swatch. */
function heat(count: number, max: number): string {
  if (count <= 0) return HEAT[0];
  const step = Math.ceil((count / Math.max(max, 1)) * (HEAT.length - 1));
  return HEAT[Math.min(step, HEAT.length - 1)];
}

export default function BestTimeHub({
  locale,
  breadcrumb,
}: {
  locale: string;
  /** Server-rendered trail, passed in so it stays in the initial HTML. */
  breadcrumb?: React.ReactNode;
}) {
  const t = useTranslations('tools.bestTimeToPost.hub');
  const th = useTranslations('tools.bestTimeToPost.hero');
  const tc = useTranslations('tools.bestTimeToPost.component');
  const weekdays = tc.raw('weekdays') as string[];

  // The published hours are already the audience's local time, so the page is
  // correct before any of this resolves. `posterTz` only ever adds a second
  // line telling a poster in another zone when to actually press publish.
  const [audienceTz, setAudienceTz] = useState<string | null>(null);
  const [posterTz, setPosterTz] = useState<string | null>(null);

  useEffect(() => {
    trackToolView('best-time-to-post');
    try {
      const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (detected) {
        setPosterTz(detected);
        setAudienceTz(detected);
      }
    } catch {
      // error-reporting: log-only — without a detected zone the page still
      // shows the published audience-local hours, which is the whole answer.
    }
  }, []);

  const shifted = Boolean(audienceTz && posterTz && audienceTz !== posterTz);

  const rows = useMemo(
    () =>
      PLATFORM_ORDER.map((p) => {
        const counts = hourlyDayCounts(p);
        return {
          platform: p,
          counts,
          max: Math.max(...counts),
          peak: peakHour(p),
          daily: dailyHourCounts(p),
        };
      }),
    [],
  );

  const busiest = useMemo(() => busiestHour(), []);
  const weekend = useMemo(() => weekendPlatforms(), []);
  const morning = useMemo(() => platformsActiveAt(9), []);

  const posterTime = (hour: number) =>
    audienceTz && posterTz ? formatHour(toPosterClock(hour, audienceTz, posterTz), locale) : '';

  return (
    <>
      {/* ------------------------------------------------- hero + audience zone */}
      <section className="pt-32 md:pt-36 pb-12 px-4">
        <div className="container mx-auto flex flex-col lg:flex-row gap-10 lg:gap-16 lg:items-end">
          <div className="flex-1 min-w-0">
            {breadcrumb}
            <div className="flex items-center gap-2 mb-5">
              <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase">
                {th('badge')}
              </span>
              <span className="w-[3px] h-[3px] rounded-full bg-[#D8D3C9]" aria-hidden />
              <span className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                {th('noSignup')}
              </span>
            </div>
            <h1 className="font-ibm-plex text-4xl sm:text-5xl xl:text-[56px] font-semibold text-[#1A1A1A] tracking-[-1.2px] leading-[1.06] mb-5">
              {th('title')}
            </h1>
            <p className="text-base leading-[26px] text-[#555555] max-w-2xl">
              {th('description')}
            </p>
          </div>

          <div className="w-full lg:w-[396px] shrink-0 bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden">
            <div className="flex items-center gap-2 px-4 pt-3 pb-2.5 border-b-[1.5px] border-[#1A1A1A]">
              <Globe className="w-3.5 h-3.5 text-[#FF6D1F] shrink-0" aria-hidden />
              <span className="font-mono text-[10px] font-semibold tracking-[1.1px] text-[#8C857D] uppercase">
                {t('timezone.label')}
              </span>
            </div>
            <div className="relative flex items-center gap-3 px-4 py-3.5 bg-[#FAF7F1]">
              <div className="flex-1 min-w-0">
                <p className="font-ibm-plex text-[19px] font-semibold tracking-[-0.3px] text-[#1A1A1A] truncate">
                  {(audienceTz ?? 'UTC').replace(/_/g, ' ')}
                </p>
                <p className="text-xs text-[#777777] mt-0.5">
                  {shifted ? t('timezone.differs') : t('timezone.detected')}
                </p>
              </div>
              <ChevronDown className="w-4 h-4 text-[#1A1A1A] shrink-0" aria-hidden />
              <label className="sr-only" htmlFor="audience-tz">{t('timezone.label')}</label>
              <select
                id="audience-tz"
                value={audienceTz ?? ''}
                onChange={(e) => {
                  setAudienceTz(e.target.value);
                  trackToolUsage('best-time-to-post', { surface: 'hub', timezone: e.target.value });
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
      </section>

      {/* ------------------------------------------------------- peak windows */}
      <section className="py-14 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
        <div className="container mx-auto">
          <div className="flex flex-wrap gap-6 items-end justify-between mb-6">
            <div>
              <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
                {t('peak.eyebrow')}
              </p>
              <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A]">
                {t('peak.title')}
              </h2>
            </div>
            <p className="text-[12.5px] text-[#777777]">{t('peak.legend')}</p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {rows.map(({ platform, daily }) => {
              const entry = PLATFORM_DATA[platform];
              const dayMax = Math.max(...daily);
              return (
                <Link
                  key={platform}
                  href={`/tools/best-time-to-post/${PLATFORM_SLUG[platform]}`}
                  className="group bg-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] flex flex-col hover:bg-[#FFF9F4] transition-colors"
                >
                  <div className="p-4 flex flex-col gap-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-ibm-plex text-base font-semibold tracking-[-0.2px] text-[#1A1A1A]">
                        <span
                          aria-hidden
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: entry.accent }}
                        />
                        {tc(`platforms.${platform}`)}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-[#8C857D] group-hover:text-[#FF6D1F] transition-colors" aria-hidden />
                    </div>
                    <div>
                      <p className="font-mono text-[9px] font-semibold tracking-[1.1px] text-[#777777] uppercase mb-1.5">
                        {t('peak.windowLabel')}
                      </p>
                      <p className="font-ibm-plex text-[25px] font-semibold tracking-[-0.7px] text-[#1A1A1A]">
                        {entry.headline.hours}
                      </p>
                      <p className="font-mono text-[11px] font-semibold text-[#FF6D1F] mt-1">
                        {t('peak.onDay', { day: weekdays[entry.bestDay] })}
                      </p>
                      {shifted && (
                        <p className="text-[11px] text-[#777777] mt-1.5">
                          {t('peak.yourClock', { time: posterTime(peakHour(platform)) })}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="px-4 pt-3 pb-3.5 border-t border-[#E5E2DC]">
                    <div className="flex items-end gap-[3px] h-[26px]" aria-hidden>
                      {daily.map((hours, i) => (
                        <div
                          key={i}
                          className={`flex-1 rounded-sm ${
                            hours === 0
                              ? 'bg-[#F0EDE6]'
                              : i === entry.bestDay
                                ? 'bg-[#FF6D1F]'
                                : 'bg-[#FFB98F]'
                          }`}
                          style={{ height: `${Math.max((hours / Math.max(dayMax, 1)) * 100, 8)}%` }}
                        />
                      ))}
                    </div>
                    <div className="flex gap-[3px] mt-1.5">
                      {daily.map((hours, i) => (
                        <span
                          key={i}
                          className={`flex-1 text-center font-mono text-[9px] font-semibold ${
                            i === entry.bestDay ? 'text-[#1A1A1A]' : 'text-[#8C857D]'
                          }`}
                        >
                          {weekdays[i].charAt(0)}
                        </span>
                      ))}
                    </div>
                    <p className="sr-only">
                      {daily.map((h, i) => `${weekdays[i]}: ${h}h`).join(', ')}
                    </p>
                  </div>
                </Link>
              );
            })}
          </div>

          <p className="text-[12.5px] leading-[19px] text-[#777777] mt-6 max-w-3xl">
            {t('peak.note')}
          </p>

          <ResultCta
            tool="best-time-to-post"
            className="mt-8"
            title={t('resultCta.title')}
            prompt={t('resultCta.prompt')}
            buttonLabel={t('resultCta.button')}
          />
        </div>
      </section>

      {/* ---------------------------------------------------------- hour grid */}
      <section className="py-16 px-4 bg-[#FDFCF9]">
        <div className="container mx-auto">
          <div className="flex flex-wrap gap-8 items-end justify-between mb-8">
            <div>
              <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
                {t('grid.eyebrow')}
              </p>
              <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A]">
                {t('grid.title')}
              </h2>
            </div>
            <p className="text-[13.5px] leading-[21px] text-[#555555] max-w-[420px]">
              {t('grid.description')}
            </p>
          </div>

          {/* Wide content scrolls inside its own container, never the page. */}
          <div className="overflow-x-auto">
            <div className="min-w-[44rem]">
              <div className="flex items-center gap-3 pl-[112px] pr-[96px]">
                <div className="flex-1 flex gap-[2px]">
                  {Array.from({ length: 24 }, (_, h) => (
                    <span
                      key={h}
                      className="flex-1 text-center font-mono text-[9px] font-semibold tracking-[0.3px] text-[#777777]"
                    >
                      {h % 3 === 0 ? formatHourTick(h, locale) : ''}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1 pt-2">
                {rows.map(({ platform, counts, max, peak }) => (
                  <div key={platform} className="flex items-center gap-3">
                    <span className="w-[112px] shrink-0 text-[13px] font-medium text-[#1A1A1A]">
                      {tc(`platforms.${platform}`)}
                    </span>
                    <div className="flex-1 flex gap-[2px]">
                      {counts.map((count, h) => (
                        <div
                          key={h}
                          className={`flex-1 h-6 rounded-sm ${heat(count, max)}`}
                          title={`${tc(`platforms.${platform}`)} — ${formatHour(h, locale)}: ${
                            count === 0 ? t('grid.noWindow') : t('grid.dayCount', { count })
                          }`}
                        />
                      ))}
                    </div>
                    <span className="w-[96px] shrink-0 text-right font-mono text-[10.5px] tracking-[0.2px] text-[#777777]">
                      {t('grid.peaksAt', { time: formatHour(peak, locale) })}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-3 pt-4 pl-[112px]">
                <div className="flex items-center gap-[7px]">
                  <span className="font-mono text-[9px] font-semibold tracking-[1px] text-[#777777] uppercase">
                    {t('grid.scaleLow')}
                  </span>
                  {HEAT.map((cls) => (
                    <span key={cls} className={`w-[22px] h-2 rounded-sm ${cls}`} aria-hidden />
                  ))}
                  <span className="font-mono text-[9px] font-semibold tracking-[1px] text-[#777777] uppercase">
                    {t('grid.scaleHigh')}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Every claim below is computed from the windows above, so the copy
              cannot drift away from the data the way hand-written takes do. */}
          <div className="mt-8 bg-[#FFF1E8] border border-l-[3px] border-[#FF6D1F] rounded">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-9 px-6 py-5">
              <div>
                <p className="font-mono text-[10px] font-semibold tracking-[1.1px] text-[#FF6D1F] uppercase mb-1.5">
                  {t('insights.busy.key', {
                    from: formatHour(busiest.hour, locale),
                    to: formatHour(busiest.hour + 3, locale),
                  })}
                </p>
                <p className="text-[13.5px] leading-[21px] text-[#1A1A1A]">
                  {t('insights.busy.body', { count: busiest.platforms, total: PLATFORM_ORDER.length })}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] font-semibold tracking-[1.1px] text-[#FF6D1F] uppercase mb-1.5">
                  {t('insights.morning.key')}
                </p>
                <p className="text-[13.5px] leading-[21px] text-[#1A1A1A]">
                  {t('insights.morning.body', {
                    count: morning.length,
                    names: morning.map((p) => tc(`platforms.${p}`)).join(', '),
                  })}
                </p>
              </div>
              <div>
                <p className="font-mono text-[10px] font-semibold tracking-[1.1px] text-[#FF6D1F] uppercase mb-1.5">
                  {t('insights.weekend.key')}
                </p>
                <p className="text-[13.5px] leading-[21px] text-[#1A1A1A]">
                  {t('insights.weekend.body', {
                    names: weekend.map((p) => tc(`platforms.${p}`)).join(' & '),
                  })}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
