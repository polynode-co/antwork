'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { ResultCta } from '@/components/tools/result-cta';
import { trackToolView, trackToolUsage } from '@/lib/tool-analytics';
import {
  DENOMINATORS,
  PLATFORM_ORDER,
  benchmarkFor,
  engagementRate,
  platformsWithBenchmark,
  standingFor,
  type Denominator,
  type Platform,
} from './benchmarks';

const STANDING_TONE: Record<string, string> = {
  below: 'bg-[#EDE9E1] text-[#555555]',
  around: 'bg-[#FFDCC6] text-[#555555]',
  above: 'bg-[#FFB98F] text-[#1A1A1A]',
  wellAbove: 'bg-[#FF6D1F] text-[#FDFCF9]',
};

function parseNumber(raw: string): number {
  return Number(raw.replace(/[\s,]/g, ''));
}

/**
 * The calculator, and the comparison that gives the number meaning.
 *
 * The result is deliberately not scored against invented tiers. Each study
 * publishes a single median; this shows where a rate sits relative to it, for
 * the denominator it was actually measured with. See `benchmarks.ts`.
 */
export default function EngagementCalculator({
  initialPlatform = 'instagram',
  initialDenominator = 'followers',
}: {
  /** The platform a per-platform page opens on. Still switchable. */
  initialPlatform?: Platform;
  /** Must have a benchmark for `initialPlatform`; LinkedIn has none by followers. */
  initialDenominator?: Denominator;
} = {}) {
  const t = useTranslations('tools.engagementCalculator.component');
  const tp = useTranslations('tools.bestTimeToPost.component');

  const [platform, setPlatform] = useState<Platform>(initialPlatform);
  const [denominator, setDenominator] = useState<Denominator>(initialDenominator);
  const [engagements, setEngagements] = useState('1250');
  const [audience, setAudience] = useState('50000');

  useEffect(() => {
    trackToolView('engagement-calculator');
  }, []);

  const rate = useMemo(
    () => engagementRate(parseNumber(engagements), parseNumber(audience)),
    [engagements, audience],
  );

  const available = useMemo(() => platformsWithBenchmark(denominator), [denominator]);
  const benchmark = benchmarkFor(platform, denominator);

  const standing = rate !== null && benchmark ? standingFor(rate, benchmark.rate) : null;
  const ratio = rate !== null && benchmark ? rate / benchmark.rate : null;

  /** Position on a 0..1 axis that runs to three times the benchmark. */
  const axis = (value: number, ref: number) => Math.min(value / (ref * 3), 1);

  /**
   * Keep a marker's label inside the track.
   *
   * A rate well above the median pins the marker at 1, and a centred label
   * there hangs half its width off the right edge — which is exactly where a
   * good result lands, so the best answers were the ones getting clipped.
   */
  const labelAnchor = (position: number) =>
    position > 0.88 ? 'translate-x-[-100%]' : position < 0.12 ? '' : '-translate-x-1/2';

  const handle = (change: () => void, detail: Record<string, string | number>) => {
    change();
    trackToolUsage('engagement-calculator', detail);
  };

  return (
    <section className="px-4 pb-14">
      <div className="container mx-auto">
        <div className="border-[1.5px] border-[#1A1A1A] rounded shadow-[0px_3px_0px_0px_#525252] overflow-hidden flex flex-col lg:flex-row">
          {/* ------------------------------------------------------- inputs */}
          <div className="lg:w-[58%] shrink-0 bg-[#FDFCF9] border-b-[1.5px] lg:border-b-0 lg:border-r-[1.5px] border-[#1A1A1A]">
            <div className="px-6 py-6 border-b border-[#E5E2DC]">
              <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-3.5">
                {t('step1')}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {PLATFORM_ORDER.map((p) => {
                  const supported = available.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      disabled={!supported}
                      aria-pressed={platform === p}
                      title={supported ? undefined : t('noBenchmarkShort')}
                      onClick={() => handle(() => setPlatform(p), { platform: p, denominator })}
                      className={`px-2 py-2.5 rounded text-[13px] border transition-colors ${
                        platform === p
                          ? 'bg-[#1A1A1A] border-[#1A1A1A] text-[#FDFCF9] font-semibold'
                          : supported
                            ? 'bg-[#FDFCF9] border-[#D8D3C9] text-[#555555] hover:border-[#FF6D1F]'
                            : 'bg-[#FAF7F1] border-[#E5E2DC] text-[#B9B2A8] cursor-not-allowed line-through'
                      }`}
                    >
                      {tp(`platforms.${p}`)}
                    </button>
                  );
                })}
              </div>
              {available.length < PLATFORM_ORDER.length && (
                <p className="text-xs text-[#777777] mt-3">
                  {t('unavailable', {
                    names: PLATFORM_ORDER.filter((p) => !available.includes(p))
                      .map((p) => tp(`platforms.${p}`))
                      .join(', '),
                  })}
                </p>
              )}
            </div>

            <div className="px-6 py-6 flex flex-col gap-5">
              <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                {t('step2')}
              </p>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <label htmlFor="ec-engagements" className="text-sm font-semibold text-[#1A1A1A]">
                    {t('engagements')}
                  </label>
                  <span className="font-mono text-[10px] font-semibold tracking-[0.6px] text-[#8C857D] uppercase">
                    {t('engagementsHelp')}
                  </span>
                </div>
                <input
                  id="ec-engagements"
                  inputMode="numeric"
                  value={engagements}
                  onChange={(e) => setEngagements(e.target.value)}
                  className="w-full px-4 py-3 bg-[#FAF7F1] border border-[#D8D3C9] rounded font-mono text-[22px] text-[#1A1A1A] focus:outline-none focus:border-[#FF6D1F]"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <span className="text-sm font-semibold text-[#1A1A1A]">{t('dividedBy')}</span>
                  <div
                    className="flex border border-[#D8D3C9] rounded overflow-hidden"
                    role="group"
                    aria-label={t('dividedBy')}
                  >
                    {DENOMINATORS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={denominator === d}
                        onClick={() =>
                          handle(() => {
                            setDenominator(d);
                            // Keep the selection valid: a platform with no
                            // benchmark for the new denominator must not stay
                            // selected and get scored against nothing.
                            const next = platformsWithBenchmark(d);
                            if (!next.includes(platform)) setPlatform(next[0]);
                          }, { platform, denominator: d })
                        }
                        className={`px-3 py-1.5 font-mono text-[10px] font-semibold tracking-[0.8px] uppercase transition-colors ${
                          denominator === d
                            ? 'bg-[#FFF1E8] text-[#FF6D1F]'
                            : 'bg-[#FDFCF9] text-[#777777] hover:bg-[#FAF7F1]'
                        }`}
                      >
                        {t(`denominators.${d}`)}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  id="ec-audience"
                  inputMode="numeric"
                  aria-label={t(`denominators.${denominator}`)}
                  value={audience}
                  onChange={(e) => setAudience(e.target.value)}
                  className="w-full px-4 py-3 bg-[#FAF7F1] border border-[#D8D3C9] rounded font-mono text-[22px] text-[#1A1A1A] focus:outline-none focus:border-[#FF6D1F]"
                />
              </div>

              <p className="text-[13px] leading-5 text-[#777777]">{t('denominatorNote')}</p>
            </div>
          </div>

          {/* ------------------------------------------------------- result */}
          <div className="flex-1 bg-[#FFF1E8] flex flex-col justify-between">
            <div className="px-8 py-7">
              <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#FF6D1F] uppercase">
                {t('yourRate')}
              </p>
              <p className="font-ibm-plex text-5xl md:text-[76px] leading-none font-semibold tracking-[-2.6px] text-[#1A1A1A] mt-3">
                {rate === null ? '—' : `${rate.toFixed(2)}%`}
              </p>

              {rate !== null && benchmark && standing && (
                <>
                  <div className="flex flex-wrap items-center gap-2.5 mt-4">
                    <span
                      className={`font-mono text-[10px] font-semibold tracking-[1.2px] uppercase px-2.5 py-1.5 rounded ${STANDING_TONE[standing]}`}
                    >
                      {t(`standing.${standing}`)}
                    </span>
                    <span className="text-[13px] leading-5 text-[#555555]">
                      {t('comparedTo', {
                        platform: tp(`platforms.${platform}`),
                        denominator: t(`denominatorWord.${denominator}`),
                      })}
                    </span>
                  </div>

                  {/* Axis runs to three times the published median, which is the
                      only measured point on it. */}
                  <div className="mt-7">
                    <div className="relative h-11">
                      <span
                        className={`absolute flex flex-col ${
                          axis(rate, benchmark.rate) > 0.88 ? 'items-end' : 'items-center'
                        } ${labelAnchor(axis(rate, benchmark.rate))}`}
                        style={{ left: `${axis(rate, benchmark.rate) * 100}%` }}
                      >
                        <span className="font-mono text-[10px] font-semibold tracking-[0.8px] text-[#FF6D1F] whitespace-nowrap">
                          {t('you')} {rate.toFixed(2)}%
                          {rate / benchmark.rate > 3 ? ' ▸' : ''}
                        </span>
                        <span className="w-0.5 h-2.5 bg-[#FF6D1F] mt-1" />
                      </span>
                    </div>
                    <div className="relative h-3 bg-[#EDE9E1] rounded-sm overflow-hidden">
                      <span
                        className="absolute inset-y-0 left-0 bg-[#FFDCC6]"
                        style={{ width: `${axis(benchmark.rate, benchmark.rate) * 100}%` }}
                      />
                    </div>
                    <div className="relative h-9 mt-1">
                      <span
                        className="absolute -translate-x-1/2 flex flex-col items-center"
                        style={{ left: `${axis(benchmark.rate, benchmark.rate) * 100}%` }}
                      >
                        <span className="w-px h-2.5 bg-[#8C857D]" />
                        <span className="font-mono text-[10px] tracking-[0.6px] text-[#555555] whitespace-nowrap mt-1">
                          {t('median')} {benchmark.rate}%
                        </span>
                      </span>
                    </div>
                  </div>
                </>
              )}

              {rate !== null && !benchmark && (
                <p className="text-[13px] leading-5 text-[#555555] mt-4">
                  {t('noBenchmark', { platform: tp(`platforms.${platform}`) })}
                </p>
              )}
            </div>

            {rate !== null && benchmark && ratio !== null && (
              <div className="px-8 py-5 border-t-[1.5px] border-[#FF6D1F]">
                <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#1A1A1A] uppercase mb-1.5">
                  {t('readIt')}
                </p>
                <p className="text-[13px] leading-5 text-[#555555]">
                  {t('ratioLine', {
                    times: ratio.toFixed(1),
                    rate: `${benchmark.rate}%`,
                    publisher: benchmark.source.publisher,
                    definition: benchmark.definition,
                  })}
                </p>
              </div>
            )}
          </div>
        </div>

        {rate !== null && (
          <ResultCta
            tool="engagement-calculator"
            className="mt-4"
            title={t('resultCta.title')}
            prompt={t('resultCta.prompt', { platform: tp(`platforms.${platform}`) })}
            buttonLabel={t('resultCta.button')}
          />
        )}

        {/* ----------------------------------- the same rate, every platform */}
        {rate !== null && (
          <div className="mt-12">
            <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-2">
              {t('table.eyebrow')}
            </p>
            <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-1">
              {t('table.title', { rate: `${rate.toFixed(2)}%` })}
            </h2>
            <p className="text-[15px] leading-[23px] text-[#555555] max-w-2xl mb-6">
              {t('table.intro', { denominator: t(`denominatorWord.${denominator}`) })}
            </p>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[40rem] text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#D8D3C9]">
                    <th className="pb-2.5 pr-4 font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                      {t('table.platform')}
                    </th>
                    <th className="pb-2.5 pr-4 font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase">
                      {t('table.median')}
                    </th>
                    <th className="pb-2.5 pr-4 font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase w-1/2">
                      {t('table.against')}
                    </th>
                    <th className="pb-2.5 font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase text-right">
                      {t('table.verdict')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {available.map((p) => {
                    const b = benchmarkFor(p, denominator)!;
                    const s = standingFor(rate, b.rate);
                    return (
                      <tr key={p} className="border-b border-[#E5E2DC] last:border-0">
                        <td className="py-3 pr-4 text-sm font-medium text-[#1A1A1A]">
                          {tp(`platforms.${p}`)}
                        </td>
                        <td className="py-3 pr-4 font-mono text-[13px] text-[#555555] whitespace-nowrap">
                          {b.rate}%
                        </td>
                        <td className="py-3 pr-4">
                          <span className="relative block h-3 bg-[#EDE9E1] rounded-sm">
                            <span
                              className="absolute inset-y-0 left-0 bg-[#FFDCC6] rounded-sm"
                              style={{ width: `${axis(b.rate, b.rate) * 100}%` }}
                            />
                            <span
                              className="absolute -top-1 w-0.5 h-5 bg-[#1A1A1A]"
                              style={{ left: `calc(${axis(rate, b.rate) * 100}% - 1px)` }}
                              aria-hidden
                            />
                          </span>
                        </td>
                        <td className="py-3 text-right">
                          <span
                            className={`inline-block font-mono text-[10px] font-semibold tracking-[1px] uppercase px-2 py-1 rounded ${STANDING_TONE[s]}`}
                          >
                            {t(`standing.${s}`)}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <p className="text-xs text-[#777777] mt-4">{t('table.note')}</p>
          </div>
        )}
      </div>
    </section>
  );
}
