export function CompareFaq({
  faqs,
  locale = 'en',
}: {
  faqs: { question: string; answer: string }[];
  locale?: string;
}) {
  if (!faqs || faqs.length === 0) return null;

  const title = locale === 'es' ? 'Preguntas frecuentes' : 'Frequently asked questions';

  return (
    <section className="mt-16 md:mt-20 flex flex-col gap-8">
      <h2 className="font-semibold text-[28px] md:text-[32px] tracking-[-0.02em] text-[#1A1A1A]">
        {title}
      </h2>
      <div className="flex flex-col">
        {faqs.map((f, i) => (
          <details key={i} className="group border-b border-[#E5E2DC] last:border-b-0">
            <summary className="flex items-start justify-between gap-4 py-5 cursor-pointer list-none">
              <span className="text-[17px] md:text-[19px] font-semibold text-[#1A1A1A] tracking-[-0.015em]">
                {f.question}
              </span>
              <span
                aria-hidden="true"
                className="shrink-0 mt-1 font-sans text-[20px] leading-none text-[#FF6D1F] transition-transform group-open:rotate-45"
              >
                +
              </span>
            </summary>
            <p className="font-sans text-[15px] text-[#555555] leading-[1.65] pb-5 max-w-[60ch]">
              {f.answer}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
