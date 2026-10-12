import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from '@/i18n/routing';
import { getMessages, createTranslator } from '@/lib/translations';
import { PLATFORM_TEXT_LIMITS } from '@/lib/platforms/common/text-validations';

/**
 * Where the fonts go on Instagram, and where they should not.
 *
 * The page now targets "instagram fonts", so it has to answer the question
 * that query asks: how do I get these into my bio and captions. The caption
 * ceiling is read from the rules file the publisher enforces, not typed into
 * the copy. Instagram's bio limit is deliberately not stated: nothing in the
 * repo carries it, and a number on this page needs a source.
 */
export default function FontsOnInstagram({ locale }: { locale: string }) {
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'tools.fontGenerator.about.onInstagram');
  const steps = t.raw('steps') as { title: string }[];
  const rows = t.raw('rows') as { key: string }[];
  const captionLimit = PLATFORM_TEXT_LIMITS.instagram.toLocaleString(locale === 'es' ? 'es-ES' : 'en-US');

  return (
    <section className="py-16 px-4 bg-[#FAF7F1] border-y border-[#E5E2DC]">
      <div className="container mx-auto flex flex-col lg:flex-row gap-12 lg:gap-20">
        <div className="flex-1 min-w-0">
          <p className="font-mono text-[10px] font-semibold tracking-[1.4px] text-[#8C857D] uppercase mb-3">
            {t('eyebrow')}
          </p>
          <h2 className="font-ibm-plex text-[30px] font-semibold tracking-[-0.6px] text-[#1A1A1A] mb-4">
            {t('title')}
          </h2>
          <p className="text-[15px] leading-[25px] text-[#555555] mb-6">{t('intro')}</p>

          <ol>
            {steps.map((_, i) => (
              <li key={i} className="flex gap-3.5 py-3.5 border-t border-[#D8D3C9]">
                <span className="font-mono text-[10.5px] font-semibold tracking-[0.6px] text-[#FF6D1F] pt-1">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <div className="flex-1 min-w-0">
                  <h3 className="font-ibm-plex text-[16px] font-semibold text-[#1A1A1A] mb-1">
                    {t(`steps.${i}.title`)}
                  </h3>
                  <p className="text-[14px] leading-[22px] text-[#555555]">
                    {t(`steps.${i}.body`, { captionLimit })}
                  </p>
                </div>
              </li>
            ))}
          </ol>

          <Link
            href="/tools/character-counter"
            className="inline-flex items-center gap-2 mt-4 text-[#FF6D1F] font-semibold text-sm hover:gap-3 transition-all"
          >
            {t('counterLink')}
            <ArrowRight className="w-4 h-4" aria-hidden />
          </Link>
        </div>

        <div className="w-full lg:w-[520px] shrink-0 bg-[#FDFCF9] border border-[#D8D3C9] rounded overflow-hidden self-start">
          <p className="font-mono text-[9.5px] font-semibold tracking-[1.2px] text-[#8C857D] uppercase px-6 pt-4 pb-3.5 border-b border-[#D8D3C9]">
            {t('panelLabel')}
          </p>
          <dl>
            {rows.map((_, i) => (
              <div
                key={i}
                className="flex flex-col sm:flex-row gap-1.5 sm:gap-3.5 px-6 py-3.5 border-b border-[#E5E2DC] last:border-b-0"
              >
                <dt
                  className={`sm:w-28 shrink-0 font-mono text-[9.5px] font-semibold tracking-[1px] uppercase pt-0.5 ${
                    i === 0 ? 'text-[#2F7D4F]' : 'text-[#FF6D1F]'
                  }`}
                >
                  {t(`rows.${i}.key`)}
                </dt>
                <dd className="flex-1 text-[13.5px] leading-[21px] text-[#1A1A1A]">{t(`rows.${i}.body`)}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}
