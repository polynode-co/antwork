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
  const steps = [1, 2, 3].map((n) => ({ title: t(`step${n}Title`), body: t(`step${n}`) }));
  // The walkthrough covers the whole path, so the guide beside it adds the
  // prerequisite in front and the first request after: same keys, one source.
  const guideSteps = angle.video?.chapters
    ? [
        // The short form: the full detail (plans, work accounts) is in the FAQ
        // below, and at full length step 1 alone was taller than the player.
        { title: t('prereqLabel'), body: t('prereqShort') },
        steps[0],
        { ...steps[1], copyUrl: true },
        steps[2],
        { title: t('step4Title'), body: t('step4') },
      ]
    : undefined;
  return {
    ...angle,
    prerequisite: `${t('prereqLabel')}. ${t('prereqDetail')}`,
    steps,
    ...(guideSteps && guideSteps.length === angle.video?.chapters?.length ? { guideSteps } : {}),
  };
}
