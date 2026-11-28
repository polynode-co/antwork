import { getTranslations } from 'next-intl/server';
import { CLIENT_ANGLE, PERPLEXITY_CONNECTOR_ANGLE, type AutomationLocale, type ClientAngle } from '@/lib/automation-pages';
import { perplexityPluginEnabled } from '@/lib/perplexity-plugin';

/**
 * A client's angle with any message-backed setup resolved: the steps and
 * prerequisite of a client with `setupMessages` come from the same keys the
 * in-app install modal renders, so the public page and the modal cannot drift.
 */
export async function resolveClientAngle(client: string, locale: AutomationLocale): Promise<ClientAngle> {
  // Perplexity's plugin page waits on antwork-skills#36 (perplexity-plugin.ts).
  const angle =
    client === 'perplexity' && !perplexityPluginEnabled() ? PERPLEXITY_CONNECTOR_ANGLE[locale] : CLIENT_ANGLE[client][locale];
  if (!angle.setupMessages) return angle;
  const t = await getTranslations({ locale, namespace: angle.setupMessages });
  const steps = [1, 2, 3].map((n) => ({ title: t(`step${n}Title`), body: t(`step${n}`) }));
  // The guide beside a walkthrough shows exactly the steps the video narrates,
  // each chapter naming its setup message: same keys as the modal, one source.
  // The prerequisite uses its short form: the full detail (plans, work
  // accounts) is in the FAQ, and at full length it was taller than the player.
  const guideSteps = angle.video?.chapters?.map(({ step, copyUrl }) =>
    step === 'prereq'
      ? { title: t('prereqLabel'), body: t('prereqShort') }
      : { title: t(`step${step}Title`), body: t(`step${step}`), ...(copyUrl ? { copyUrl } : {}) }
  );
  // A client without a prerequisite (ChatGPT, through its app) has no `prereqLabel`.
  const prerequisite = t.has('prereqLabel') ? `${t('prereqLabel')}. ${t('prereqDetail')}` : undefined;
  return {
    ...angle,
    ...(prerequisite ? { prerequisite } : {}),
    steps,
    ...(guideSteps ? { guideSteps } : {}),
  };
}
