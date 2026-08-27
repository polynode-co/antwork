import { FaqSection } from '@/components/marketing/faq-section';

/**
 * Compare-page FAQ.
 *
 * Localised by prop rather than by `useTranslations`: this renders inside a
 * server page that already has the locale in hand, and the two strings here
 * never justified a namespace of their own.
 */
export function CompareFaq({
  faqs,
  locale = 'en',
}: {
  faqs: { question: string; answer: string }[];
  locale?: string;
}) {
  if (!faqs || faqs.length === 0) return null;

  const es = locale === 'es';

  return (
    <div className="mt-16 md:mt-20">
      <FaqSection
        title={es ? 'Preguntas frecuentes' : 'Frequently asked questions'}
        items={faqs}
        link={{
          label: es ? '¿Sigues con dudas? Habla con nosotros' : 'Still stuck? Talk to us',
          href: '/contact',
        }}
      />
    </div>
  );
}
