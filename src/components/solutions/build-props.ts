import { getMessages, createTranslator } from '@/lib/translations';
import { siteConfig, faqStructuredData, breadcrumbStructuredData } from '@/lib/seo';
import { getAudienceContent } from './solutions-data';

interface BuildSolutionPropsArgs {
  locale: string;
  /** Path slug, e.g. "agencies", "content-creators" */
  slug: string;
  /** Translation key (camelCase), e.g. "agencies", "contentCreators" */
  translationKey: string;
}

function pickLocale<T extends { en: string; es: string }>(obj: T, locale: string): string {
  return locale === 'es' ? obj.es : obj.en;
}

/**
 * Builds the props for SolutionPageTemplate from translations + the per-audience
 * content map in solutions-data.ts. Each /solutions/<x>/page.tsx is one call to
 * this — keeps page files thin and the shape consistent.
 */
export function buildSolutionProps({ locale, slug, translationKey }: BuildSolutionPropsArgs) {
  const messages = getMessages(locale);
  const t = createTranslator(messages, `solutions.${translationKey}`);
  const tpl = createTranslator(messages, 'solutions.template');
  const audience = String(t('audience'));
  const audienceLower = audience.toLowerCase();

  const content = getAudienceContent(slug);

  const challenges = [1, 2, 3, 4].map((i) => ({
    problem: String(t(`challenges.challenge${i}.problem`)),
    solution: String(t(`challenges.challenge${i}.solution`)),
  }));

  const features = [1, 2, 3, 4, 5, 6].map((i) => ({
    title: String(t(`features.feature${i}.title`)),
    description: String(t(`features.feature${i}.description`)),
  }));

  const benefits = [1, 2, 3, 4].map((i) => ({
    title: String(t(`benefits.benefit${i}.title`)),
    description: String(t(`benefits.benefit${i}.description`)),
  }));

  const useCases = (content?.useCases ?? []).map((uc) => ({
    tag: pickLocale(uc.tag, locale),
    prompt: pickLocale(uc.prompt, locale),
    outcome: pickLocale(uc.outcome, locale),
  }));

  const faqs = (content?.faqs ?? []).map((f) => ({
    question: pickLocale(f.question, locale),
    answer: pickLocale(f.answer, locale),
  }));

  const eyebrow = content ? pickLocale(content.eyebrow, locale) : audience;

  const labels = {
    challengesEyebrow: String(tpl('challengesEyebrow')),
    challengesHeadline: String(tpl('challengesHeadline', { audience: audienceLower })),
    theProblem: String(tpl('theProblem')),
    ourSolution: String(tpl('ourSolution')),
    useCasesEyebrow: String(tpl('useCasesEyebrow')),
    useCasesHeadline: String(tpl('useCasesHeadline', { audience: audienceLower })),
    useCasesIntro: String(tpl('useCasesIntro')),
    featuresEyebrow: String(tpl('featuresEyebrow')),
    featuresHeadline: String(tpl('featuresHeadline', { audience: audienceLower })),
    benefitsEyebrow: String(tpl('benefitsEyebrow', { audience: audienceLower })),
    benefitsHeadline: String(tpl('benefitsHeadline')),
    faqEyebrow: String(tpl('faqEyebrow')),
    faqHeadline: String(tpl('faqHeadline', { audience: audienceLower })),
    finalEyebrow: String(tpl('finalEyebrow')),
    finalHeadline: String(tpl('finalHeadline')),
    finalSubtitle: String(tpl('finalSubtitle')),
    pricingCta: String(tpl('pricingCta')),
  };

  const localePath = locale === 'es' ? '/es' : '';
  const pageUrl = `${siteConfig.url}${localePath}/solutions/${slug}`;
  const schema = [
    breadcrumbStructuredData([
      { name: locale === 'es' ? 'Inicio' : 'Home', url: `${siteConfig.url}${localePath}` },
      { name: locale === 'es' ? 'Soluciones' : 'Solutions', url: `${siteConfig.url}${localePath}/solutions` },
      { name: audience, url: pageUrl },
    ]),
    ...(faqs.length > 0 ? [faqStructuredData(faqs)] : []),
  ];

  return {
    audience,
    eyebrow,
    tagline: String(t('tagline')),
    description: String(t('description')),
    challenges,
    useCases,
    features,
    benefits,
    faqs,
    cta: String(t('cta')),
    labels,
    schema,
  };
}
