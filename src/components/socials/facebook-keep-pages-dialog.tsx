'use client';

import { useTranslations } from 'next-intl';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { pageNamesLine } from '@/lib/socials/facebook-callback-pages';

/**
 * Before a Facebook connect or reconnect in a workspace that already has other
 * Pages: Meta shows its Page picker again, and a Page left unticked there
 * loses access at once. Said here because nothing on Meta's screen says it.
 */
export function FacebookKeepPagesDialog({
  pages,
  onContinue,
  onCancel,
}: {
  /** Names of the connected Pages to keep ticked; null while closed. */
  pages: readonly string[] | null;
  onContinue: () => void;
  onCancel: () => void;
}) {
  const t = useTranslations('socials.facebookRecovery.keepPages');
  return (
    <AlertDialog
      open={pages !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t('title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('body', { count: pages?.length ?? 0, pages: pageNamesLine(pages ?? []) })}
          </AlertDialogDescription>
          <p className="font-sans text-[13px] leading-snug text-ink">{t('editSettings')}</p>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
          <AlertDialogAction onClick={onContinue}>{t('continue')}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
