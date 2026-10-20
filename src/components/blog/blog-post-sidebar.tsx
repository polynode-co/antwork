import { Link } from '@/i18n/routing';
import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Anty } from '@/components/brand/anty';
import { raisedButtonClass } from '@/components/ui/raised-button';
import { PLAN_COPY_VARS } from '@/lib/billing/plan-copy-vars';

/**
 * The article CTA card (Pencil `CTA Card` in the right rail of `X7gD6` /
 * `cqnnu`, inline after the article on mobile). The one lifted surface in an
 * article, because it holds the one action; Anty carries the brief.
 */
export function CtaSidebar() {
  const t = useTranslations('blogPost');
  return (
    <div className="flex flex-col gap-3 border-[1.5px] border-ink rounded-[4px] bg-band px-5 py-[22px] shadow-[0_4px_0_0_theme(colors.lift)]">
      <Anty pose="carrying" height={96} />
      <h3 className="font-ibm-plex font-bold text-[19px] leading-[1.25] text-ink">{t('sidebarTitle')}</h3>
      <p className="font-sans text-[14px] leading-[1.5] text-ink-soft">{t('sidebarDescription')}</p>
      <Link href="/login" className={raisedButtonClass('primary', 'md', 'justify-center')}>
        {t('sidebarButton')}
        <ArrowRight className="w-3.5 h-3.5" aria-hidden />
      </Link>
      <p className="font-sans text-[12px] leading-[1.4] text-ink-muted text-center">{t('sidebarFine', PLAN_COPY_VARS)}</p>
    </div>
  );
}
