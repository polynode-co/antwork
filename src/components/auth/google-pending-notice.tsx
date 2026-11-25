'use client'

import { useTranslations } from 'next-intl';

/**
 * Shown on the sign-in form while a Google popup is pending. The window can be
 * behind the page, or gone without Firebase noticing (a closed iPhone Safari
 * tab often reads as still open), and people used to reload the page to get
 * out (#3357). It offers both ways on: a fresh popup, which supersedes the
 * pending one, or the email link.
 */
export function GooglePendingNotice({
  onReopen,
  onUseEmail,
}: {
  onReopen: () => void;
  onUseEmail: () => void;
}) {
  const tMagic = useTranslations('login.magicLink');
  const link =
    'font-sans text-[12.5px] font-semibold text-[#1A1A1A] underline underline-offset-2 decoration-[#FF6D1F] hover:text-[#FF6D1F]';
  return (
    <div role="status" className="border border-[#E5E2DC] bg-[#FDFCF9] p-3 space-y-1">
      <p className="font-sans text-[13px] font-semibold text-[#1A1A1A] leading-[1.45]">{tMagic('googlePendingTitle')}</p>
      <p className="font-sans text-[12.5px] text-[#555555] leading-[1.5]">{tMagic('googlePendingBody')}</p>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" onClick={onReopen} className={link}>
          {tMagic('googlePendingReopen')}
        </button>
        <span aria-hidden className="text-[#999999]">·</span>
        <button type="button" onClick={onUseEmail} className={link}>
          {tMagic('googlePendingEmail')}
        </button>
      </p>
    </div>
  );
}
