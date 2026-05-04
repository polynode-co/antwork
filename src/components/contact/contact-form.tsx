"use client";

import React, { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { toast } from 'sonner';
import { Check, Loader2, Mail, ArrowRight } from 'lucide-react';

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="w-6 h-px bg-[#FF6D1F]" />
      <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
        {children}
      </span>
    </div>
  );
}

export function ContactForm() {
  const t = useTranslations('contact');
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subject: '',
    message: '',
    type: 'general',
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      console.log('Form submitted:', formData);
      setSubmitted(true);
      toast.success(t('form.success'));
      setTimeout(() => {
        setFormData({ name: '', email: '', subject: '', message: '', type: 'general' });
        setSubmitted(false);
      }, 3000);
    } catch {
      toast.error(t('form.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    setFormData((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const labelClass = 'block font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase mb-2';
  const inputClass =
    'w-full px-4 py-3 bg-[#FDFCF9] border border-[#E5E2DC] text-[#1A1A1A] font-sans text-[14px] focus:outline-none focus:border-[#FF6D1F] transition-colors placeholder:text-[#999999]';

  return (
    <div className="bg-[#FDFCF9]">
      {/* Hero */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-16 md:pt-24 pb-12 md:pb-16">
        <div className="max-w-4xl mx-auto flex flex-col gap-5 items-start">
          <Eyebrow>{t('hero.label') || 'Contact'}</Eyebrow>
          <h1 className="font-playfair text-[40px] sm:text-[52px] md:text-[64px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.05] max-w-3xl">
            {t('hero.title')}
          </h1>
          <p className="font-sans text-[16px] md:text-[17px] text-[#555555] leading-[1.65] max-w-2xl">
            {t('hero.description')}
          </p>
        </div>
      </section>

      {/* Body */}
      <section className="px-6 md:px-12 lg:px-[72px] pb-20 md:pb-24">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-10 lg:gap-14">
          {/* Form */}
          <div className="bg-[#FAF7F1] border border-[#E5E2DC] p-6 sm:p-10">
            {submitted ? (
              <div className="flex flex-col items-center justify-center py-20 text-center gap-3">
                <div className="w-12 h-12 bg-[#FF6D1F]/10 flex items-center justify-center">
                  <Check className="w-6 h-6 text-[#FF6D1F]" />
                </div>
                <h3 className="font-playfair text-[22px] font-semibold text-[#1A1A1A] tracking-[-0.015em]">
                  {t('form.successTitle')}
                </h3>
                <p className="font-sans text-[14px] text-[#555555] max-w-sm leading-[1.6]">
                  {t('form.successMessage')}
                </p>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="flex flex-col gap-5">
                <div className="flex flex-col gap-3 mb-2">
                  <Eyebrow>{t('form.label') || 'Send a message'}</Eyebrow>
                  <h2 className="font-playfair text-[24px] md:text-[28px] font-semibold text-[#1A1A1A] tracking-[-0.02em]">
                    {t('form.headline') || t('hero.title')}
                  </h2>
                </div>

                {/* Type */}
                <div>
                  <label className={labelClass}>{t('form.type')}</label>
                  <select
                    name="type"
                    value={formData.type}
                    onChange={handleChange}
                    className={inputClass}
                    required
                  >
                    <option value="general">{t('form.types.general')}</option>
                    <option value="sales">{t('form.types.sales')}</option>
                    <option value="support">{t('form.types.support')}</option>
                    <option value="partnership">{t('form.types.partnership')}</option>
                  </select>
                </div>

                {/* Name + Email row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                  <div>
                    <label className={labelClass}>{t('form.name')}</label>
                    <input
                      type="text"
                      name="name"
                      value={formData.name}
                      onChange={handleChange}
                      placeholder={String(t('form.namePlaceholder'))}
                      className={inputClass}
                      required
                    />
                  </div>
                  <div>
                    <label className={labelClass}>{t('form.email')}</label>
                    <input
                      type="email"
                      name="email"
                      value={formData.email}
                      onChange={handleChange}
                      placeholder={String(t('form.emailPlaceholder'))}
                      className={inputClass}
                      required
                    />
                  </div>
                </div>

                {/* Subject */}
                <div>
                  <label className={labelClass}>{t('form.subject')}</label>
                  <input
                    type="text"
                    name="subject"
                    value={formData.subject}
                    onChange={handleChange}
                    placeholder={String(t('form.subjectPlaceholder'))}
                    className={inputClass}
                    required
                  />
                </div>

                {/* Message */}
                <div>
                  <label className={labelClass}>{t('form.message')}</label>
                  <textarea
                    name="message"
                    value={formData.message}
                    onChange={handleChange}
                    placeholder={String(t('form.messagePlaceholder'))}
                    rows={6}
                    className={`${inputClass} resize-none`}
                    required
                  />
                </div>

                {/* Submit */}
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full py-3.5 px-5 inline-flex items-center justify-center gap-2 font-sans text-[14px] font-semibold bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {t('form.sending')}
                    </>
                  ) : (
                    <>
                      {t('form.send')}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          {/* Sidebar info */}
          <div className="flex flex-col gap-6">
            {/* Direct contact */}
            <div className="flex flex-col gap-4 p-6 bg-[#FDFCF9] border border-[#E5E2DC]">
              <Eyebrow>{t('info.title')}</Eyebrow>
              <a
                href="mailto:iker.gonzalez@antwork.io"
                className="group flex items-center gap-3 -mx-1 px-3 py-3 hover:bg-[#FAF7F1] transition-colors"
              >
                <Mail className="w-4 h-4 text-[#FF6D1F] shrink-0" />
                <div className="min-w-0">
                  <p className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
                    {t('info.email')}
                  </p>
                  <p className="font-sans text-[13px] text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors truncate">
                    iker.gonzalez@antwork.io
                  </p>
                </div>
              </a>
              <a
                href="https://www.linkedin.com/in/ikgonzal/"
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-center gap-3 -mx-1 px-3 py-3 hover:bg-[#FAF7F1] transition-colors"
              >
                <span className="font-sans text-[12px] font-bold tracking-tight text-[#FF6D1F] shrink-0">in</span>
                <div className="min-w-0">
                  <p className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
                    {t('info.linkedin')}
                  </p>
                  <p className="font-sans text-[13px] text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
                    @ikgonzal
                  </p>
                </div>
              </a>
              <a
                href="https://x.com/ikerbuilds"
                target="_blank"
                rel="noopener noreferrer"
                className="group flex items-center gap-3 -mx-1 px-3 py-3 hover:bg-[#FAF7F1] transition-colors"
              >
                <span className="font-sans text-[14px] font-bold text-[#FF6D1F] shrink-0">𝕏</span>
                <div className="min-w-0">
                  <p className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
                    X / Twitter
                  </p>
                  <p className="font-sans text-[13px] text-[#1A1A1A] group-hover:text-[#FF6D1F] transition-colors">
                    @ikerbuilds
                  </p>
                </div>
              </a>
            </div>

            {/* Response times */}
            <div className="flex flex-col gap-4 p-6 bg-[#FDFCF9] border border-[#E5E2DC]">
              <Eyebrow>{t('response.title')}</Eyebrow>
              <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">
                {t('response.description')}
              </p>
              <ul className="flex flex-col gap-2 mt-1">
                {[t('response.general'), t('response.sales'), t('response.support')].map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <span className="mt-1.5 w-3 h-px bg-[#FF6D1F] shrink-0" />
                    <span className="font-sans text-[13px] text-[#1A1A1A]">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Quick links */}
            <div className="flex flex-col gap-3 p-6 bg-[#FDFCF9] border border-[#E5E2DC]">
              <Eyebrow>{t('quickLinks.label')}</Eyebrow>
              {[
                { href: '/pricing', label: t('quickLinks.pricing') },
                { href: '/features', label: t('quickLinks.features') },
                { href: '/socials', label: t('quickLinks.platforms') },
                { href: '/privacy', label: t('quickLinks.privacy') },
                { href: '/terms', label: t('quickLinks.terms') },
              ].map((l) => (
                <Link
                  key={l.href}
                  href={l.href as never}
                  className="group flex items-center justify-between font-sans text-[13px] text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors"
                >
                  {l.label}
                  <ArrowRight className="w-3.5 h-3.5 text-[#777777] group-hover:text-[#FF6D1F] group-hover:translate-x-0.5 transition-all" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
