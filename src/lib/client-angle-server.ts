import { getTranslations } from 'next-intl/server';
import { CLIENT_ANGLE, type AutomationLocale, type ClientAngle } from '@/lib/automation-pages';

/**
 * A client's angle with any message-backed setup resolved: the steps and
 * prerequisite of a client with `setupMessages` come from the same keys the
 * in-app install modal renders, so the public page and the modal cannot drift.
 */
export async function resolveClientAngle(client: string, locale: AutomationLocale): Promise<ClientAngle> {
  const angle = CLIENT_ANGLE[client][locale];
  if (!angle.setupMessages) return angle;
  const t = await getTranslations({ locale, namespace: angle.setupMessages });
  return {
    ...angle,
    prerequisite: `${t('prereqLabel')}. ${t('prereqDetail')}`,
    steps: [1, 2, 3].map((n) => ({ title: t(`step${n}Title`), body: t(`step${n}`) })),
  };
}
