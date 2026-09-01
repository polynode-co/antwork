"use client";

import React, { useState } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { toast } from 'sonner';
import { Loader2, Star } from 'lucide-react';
import { TESTIMONIAL_LIMITS } from '@/lib/testimonial-limits';

/** Mono eyebrow, the design language's signature label. */
const EYEBROW = 'font-mono text-[10px] font-semibold tracking-[0.12em] text-[#8C857D] uppercase';

/** Matches the contact form's field treatment exactly. */
const FIELD =
  'w-full bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] px-[13px] py-[11px] ' +
  'font-sans text-[14px] text-ink placeholder:text-ink-muted transition-[border-color,box-shadow] ' +
  'focus:outline-none focus:border-ink focus:shadow-[0px_2px_0px_0px_theme(colors.lift)]';

const LABEL = 'block font-sans text-[13px] font-semibold text-[#1A1A1A] mb-[6px]';

/**
 * Per-field rejection copy, keyed by the `field` the route names.
 *
 * The limits come from the shared module, so the number the visitor is told is
 * by construction the number the route enforces.
 */
const FIELD_ERRORS = {
  name: { key: 'errors.name', values: { max: TESTIMONIAL_LIMITS.name.max } },
  email: { key: 'errors.email', values: {} },
  role: { key: 'errors.role', values: { max: TESTIMONIAL_LIMITS.role.max } },
  company: { key: 'errors.company', values: { max: TESTIMONIAL_LIMITS.company.max } },
  linkUrl: { key: 'errors.linkUrl', values: { max: TESTIMONIAL_LIMITS.linkUrl.max } },
  text: { key: 'errors.text', values: { min: TESTIMONIAL_LIMITS.text.min } },
  rating: { key: 'errors.rating', values: {} },
} as const;

type FieldKey = keyof typeof FIELD_ERRORS;

export function TestimonialForm() {
  const t = useTranslations('testimonialForm');
  const locale = useLocale();

  const [formData, setFormData] = useState({
    name: '',
    email: '',
    role: '',
    company: '',
    text: '',
  });
  const [rating, setRating] = useState<number>(5);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  /**
   * When this form mounted. The route rejects a submit that arrives too soon
   * after it, which costs a script something and a person nothing.
   */
  const mountedAt = React.useRef(Date.now());
  /** Honeypot. Rendered off-screen; a human never fills it, a bot does. */
  const [website, setWebsite] = useState('');

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/testimonials', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          rating,
          locale,
          website,
          elapsedMs: Date.now() - mountedAt.current,
        }),
      });

      if (!res.ok) {
        // Rate limiting and validation are outcomes, not defects. The route
        // already filed an exception for anything that was actually our fault.
        if (res.status === 429) {
          toast.error(t('rateLimited'));
          return;
        }
        const field = await res
          .json()
          .then((b: { field?: string }) => b?.field)
          // error-reporting: log-only — the 400 body is ours and is always
          // JSON, but a proxy or an interstitial can return something else.
          .catch(() => undefined);
        const known = field && field in FIELD_ERRORS ? FIELD_ERRORS[field as FieldKey] : null;
        toast.error(known ? t(known.key, known.values) : t('error'));
        return;
      }

      setSubmitted(true);
      toast.success(t('success'));
    } catch {
      // error-reporting: log-only — a dropped connection or an offline tab,
      // which is the visitor's network and not a defect here.
      toast.error(t('error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  if (submitted) {
    return (
      <section className="px-[18px] md:px-10 py-24 md:py-32">
        <div className="mx-auto w-full max-w-[560px] text-center flex flex-col gap-4">
          <span className={EYEBROW}>{t('eyebrow')}</span>
          <h1 className="font-semibold text-[#1A1A1A] text-[28px] md:text-[36px] leading-[1.15] tracking-[-0.015em]">
            {t('thanksTitle')}
          </h1>
          <p className="font-sans text-[15px] text-[#555] leading-[1.65]">{t('thanksBody')}</p>
        </div>
      </section>
    );
  }

  return (
    <section className="px-[18px] md:px-10 py-20 md:py-28">
      <div className="mx-auto w-full max-w-[560px]">
        <div className="flex flex-col gap-4 mb-10">
          <span className={EYEBROW}>{t('eyebrow')}</span>
          <h1 className="font-semibold text-[#1A1A1A] text-[30px] md:text-[42px] leading-[1.1] tracking-[-0.015em]">
            {t('title')}
          </h1>
          <p className="font-sans text-[15px] text-[#555] leading-[1.65]">{t('intro')}</p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5" noValidate={false}>
          {/* Honeypot. Off-screen rather than display:none, which some bots skip. */}
          <div aria-hidden className="absolute left-[-9999px] top-auto w-px h-px overflow-hidden">
            <label htmlFor="website">Website</label>
            <input
              id="website"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
          </div>

          <div>
            <label className={LABEL} htmlFor="text">
              {t('fields.text')}
            </label>
            <textarea
              id="text"
              name="text"
              required
              rows={5}
              minLength={TESTIMONIAL_LIMITS.text.min}
              maxLength={TESTIMONIAL_LIMITS.text.max}
              value={formData.text}
              onChange={handleChange}
              placeholder={t('placeholders.text')}
              className={`${FIELD} resize-y`}
            />
            <p className="mt-[6px] font-sans text-[12px] text-[#8C857D]">
              {t('hints.text', { min: TESTIMONIAL_LIMITS.text.min, max: TESTIMONIAL_LIMITS.text.max })}
            </p>
          </div>

          <div>
            <span className={LABEL}>{t('fields.rating')}</span>
            <div className="flex gap-1" role="radiogroup" aria-label={t('fields.rating')}>
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={rating === value}
                  aria-label={t('ratingOf', { value })}
                  onClick={() => setRating(value)}
                  className="p-1 -m-1 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF6D1F] rounded"
                >
                  <Star
                    className={
                      value <= rating
                        ? 'w-6 h-6 text-[#FF6D1F] fill-[#FF6D1F]'
                        : 'w-6 h-6 text-[#D6D2CA]'
                    }
                    strokeWidth={2}
                  />
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <label className={LABEL} htmlFor="name">
                {t('fields.name')}
              </label>
              <input
                id="name"
                name="name"
                type="text"
                required
                maxLength={TESTIMONIAL_LIMITS.name.max}
                value={formData.name}
                onChange={handleChange}
                className={FIELD}
              />
            </div>
            <div>
              <label className={LABEL} htmlFor="email">
                {t('fields.email')}{' '}
                <span className="font-normal text-[#8C857D]">{t('optional')}</span>
              </label>
              <input
                id="email"
                name="email"
                type="email"
                maxLength={TESTIMONIAL_LIMITS.email.max}
                value={formData.email}
                onChange={handleChange}
                className={FIELD}
              />
            </div>
            <div>
              <label className={LABEL} htmlFor="role">
                {t('fields.role')}{' '}
                <span className="font-normal text-[#8C857D]">{t('optional')}</span>
              </label>
              <input
                id="role"
                name="role"
                type="text"
                maxLength={TESTIMONIAL_LIMITS.role.max}
                value={formData.role}
                onChange={handleChange}
                placeholder={t('placeholders.role')}
                className={FIELD}
              />
            </div>
            <div>
              <label className={LABEL} htmlFor="company">
                {t('fields.company')}{' '}
                <span className="font-normal text-[#8C857D]">{t('optional')}</span>
              </label>
              <input
                id="company"
                name="company"
                type="text"
                maxLength={TESTIMONIAL_LIMITS.company.max}
                value={formData.company}
                onChange={handleChange}
                className={FIELD}
              />
            </div>
          </div>

          <p className="font-sans text-[13px] text-[#777] leading-[1.6]">{t('consent')}</p>

          <button
            type="submit"
            disabled={isSubmitting}
            className="inline-flex items-center justify-center gap-2 self-start bg-[#1A1A1A] text-[#FDFCF9] border-[1.5px] border-[#1A1A1A] rounded-[4px] px-6 py-[13px] font-sans text-[14px] font-semibold transition-shadow hover:shadow-[0px_2px_0px_0px_theme(colors.lift)] disabled:opacity-60"
          >
            {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
            {t('submit')}
          </button>
        </form>
      </div>
    </section>
  );
}
