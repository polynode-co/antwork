"use client";

import React, { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { toast } from 'sonner';
import { Check, Loader2 } from 'lucide-react';

export function ContactForm() {
  const t = useTranslations('contact');
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subject: '',
    message: '',
    type: 'general'
  });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      await new Promise(resolve => setTimeout(resolve, 1000));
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

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const inputClass = "w-full px-4 py-3 bg-[#0A0A0A] border border-[#2a2a2a] text-[#FAFAFA] font-jetbrains text-[13px] focus:outline-none focus:border-palette-orange/50 transition-colors placeholder:text-[#4B5563]";

  return (
    <div className="bg-[#0A0A0A] min-h-screen">
      <div className="pt-[65px]">
        {/* Hero */}
        <section className="py-16 sm:py-20 px-4 sm:px-8 text-center">
          <div className="max-w-3xl mx-auto space-y-4">
            <span className="font-jetbrains text-[11px] font-semibold text-palette-orange bg-[#1A1A1A] border border-[#2a2a2a] px-4 py-1.5 inline-block">
              {'// contact'}
            </span>
            <h1 className="font-jetbrains text-3xl sm:text-4xl font-bold text-[#FAFAFA]">
              {t('hero.title').toLowerCase()}
            </h1>
            <p className="font-jetbrains text-sm text-[#6B7280]">
              {t('hero.description').toLowerCase()}
            </p>
          </div>
        </section>

        <div className="h-px bg-[#1a1a1a]" />

        {/* Body */}
        <section className="py-12 sm:py-16 px-4 sm:px-8">
          <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-5 gap-12">
            {/* Form */}
            <div className="lg:col-span-3 bg-[#0F0F0F] border border-[#1a1a1a] p-6 sm:p-8">
              {submitted ? (
                <div className="flex flex-col items-center justify-center py-16 text-center">
                  <div className="w-12 h-12 border border-palette-orange flex items-center justify-center mb-4">
                    <Check className="w-6 h-6 text-palette-orange" />
                  </div>
                  <h3 className="font-jetbrains text-lg font-bold text-[#FAFAFA] mb-2">
                    {t('form.successTitle').toLowerCase()}
                  </h3>
                  <p className="font-jetbrains text-xs text-[#6B7280]">
                    {t('form.successMessage').toLowerCase()}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-5">
                  <div className="flex items-center gap-2 mb-6">
                    <span className="font-jetbrains text-palette-orange text-sm font-bold">{'>'}</span>
                    <span className="font-jetbrains text-[15px] font-bold text-[#FAFAFA]">send us a message</span>
                  </div>

                  {/* Type */}
                  <div>
                    <label className="block font-jetbrains text-[11px] text-[#4B5563] mb-2 uppercase tracking-wider">
                      {t('form.type').toLowerCase()}
                    </label>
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
                      <label className="block font-jetbrains text-[11px] text-[#4B5563] mb-2 uppercase tracking-wider">
                        {t('form.name').toLowerCase()}
                      </label>
                      <input
                        type="text"
                        name="name"
                        value={formData.name}
                        onChange={handleChange}
                        placeholder={String(t('form.namePlaceholder')).toLowerCase()}
                        className={inputClass}
                        required
                      />
                    </div>
                    <div>
                      <label className="block font-jetbrains text-[11px] text-[#4B5563] mb-2 uppercase tracking-wider">
                        {t('form.email').toLowerCase()}
                      </label>
                      <input
                        type="email"
                        name="email"
                        value={formData.email}
                        onChange={handleChange}
                        placeholder={String(t('form.emailPlaceholder')).toLowerCase()}
                        className={inputClass}
                        required
                      />
                    </div>
                  </div>

                  {/* Subject */}
                  <div>
                    <label className="block font-jetbrains text-[11px] text-[#4B5563] mb-2 uppercase tracking-wider">
                      {t('form.subject').toLowerCase()}
                    </label>
                    <input
                      type="text"
                      name="subject"
                      value={formData.subject}
                      onChange={handleChange}
                      placeholder={String(t('form.subjectPlaceholder')).toLowerCase()}
                      className={inputClass}
                      required
                    />
                  </div>

                  {/* Message */}
                  <div>
                    <label className="block font-jetbrains text-[11px] text-[#4B5563] mb-2 uppercase tracking-wider">
                      {t('form.message').toLowerCase()}
                    </label>
                    <textarea
                      name="message"
                      value={formData.message}
                      onChange={handleChange}
                      placeholder={String(t('form.messagePlaceholder')).toLowerCase()}
                      rows={6}
                      className={`${inputClass} resize-none`}
                      required
                    />
                  </div>

                  {/* Submit */}
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full py-3 font-jetbrains text-[13px] font-semibold bg-palette-orange text-[#0A0A0A] hover:bg-palette-orange/90 transition-colors disabled:opacity-50"
                  >
                    {isSubmitting ? (
                      <span className="flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {t('form.sending').toLowerCase()}
                      </span>
                    ) : (
                      `$ ${t('form.send').toLowerCase()}`
                    )}
                  </button>
                </form>
              )}
            </div>

            {/* Sidebar info */}
            <div className="lg:col-span-2 space-y-6">
              {/* Direct contact */}
              <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-6">
                <div className="flex items-center gap-2 mb-5">
                  <span className="font-jetbrains text-palette-orange text-sm font-bold">{'>'}</span>
                  <span className="font-jetbrains text-[13px] font-bold text-[#FAFAFA]">{t('info.title').toLowerCase()}</span>
                </div>
                <div className="space-y-4">
                  <a
                    href="mailto:iker.gonzalez@antwork.io"
                    className="flex items-center gap-3 p-3 bg-[#0A0A0A] border border-[#2a2a2a] hover:border-palette-orange/30 transition-colors group"
                  >
                    <span className="font-jetbrains text-xs font-bold text-palette-orange">$</span>
                    <div>
                      <p className="font-jetbrains text-[10px] text-[#4B5563] uppercase tracking-wider">{t('info.email').toLowerCase()}</p>
                      <p className="font-jetbrains text-[13px] text-[#FAFAFA] group-hover:text-palette-orange transition-colors">iker.gonzalez@antwork.io</p>
                    </div>
                  </a>
                  <a
                    href="https://www.linkedin.com/in/ikgonzal/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 p-3 bg-[#0A0A0A] border border-[#2a2a2a] hover:border-palette-orange/30 transition-colors group"
                  >
                    <span className="font-jetbrains text-xs font-bold text-palette-orange">$</span>
                    <div>
                      <p className="font-jetbrains text-[10px] text-[#4B5563] uppercase tracking-wider">{t('info.linkedin').toLowerCase()}</p>
                      <p className="font-jetbrains text-[13px] text-[#FAFAFA] group-hover:text-palette-orange transition-colors">@ikgonzal</p>
                    </div>
                  </a>
                  <a
                    href="https://x.com/ikerbuilds"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-3 p-3 bg-[#0A0A0A] border border-[#2a2a2a] hover:border-palette-orange/30 transition-colors group"
                  >
                    <span className="font-jetbrains text-xs font-bold text-palette-orange">$</span>
                    <div>
                      <p className="font-jetbrains text-[10px] text-[#4B5563] uppercase tracking-wider">x / twitter</p>
                      <p className="font-jetbrains text-[13px] text-[#FAFAFA] group-hover:text-palette-orange transition-colors">@ikerbuilds</p>
                    </div>
                  </a>
                </div>
              </div>

              {/* Response times */}
              <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-6">
                <div className="flex items-center gap-2 mb-5">
                  <span className="font-jetbrains text-palette-orange text-sm font-bold">{'>'}</span>
                  <span className="font-jetbrains text-[13px] font-bold text-[#FAFAFA]">{t('response.title').toLowerCase()}</span>
                </div>
                <p className="font-jetbrains text-xs text-[#6B7280] mb-4 leading-relaxed">
                  {t('response.description').toLowerCase()}
                </p>
                <div className="space-y-2.5">
                  {[
                    t('response.general'),
                    t('response.sales'),
                    t('response.support'),
                  ].map((item) => (
                    <div key={item} className="flex items-center gap-2.5">
                      <span className="font-jetbrains text-xs text-palette-orange">›</span>
                      <span className="font-jetbrains text-xs text-[#9CA3AF]">{item.toLowerCase()}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Quick links */}
              <div className="bg-[#0F0F0F] border border-[#1a1a1a] p-6">
                <div className="flex items-center gap-2 mb-5">
                  <span className="font-jetbrains text-palette-orange text-sm font-bold">{'>'}</span>
                  <span className="font-jetbrains text-[13px] font-bold text-[#FAFAFA]">quick links</span>
                </div>
                <div className="space-y-2.5">
                  <Link href="/docs" className="flex items-center gap-2.5 group">
                    <span className="font-jetbrains text-xs text-palette-orange">›</span>
                    <span className="font-jetbrains text-xs text-[#6B7280] group-hover:text-[#FAFAFA] transition-colors">{'// documentation'}</span>
                  </Link>
                  <Link href="/pricing" className="flex items-center gap-2.5 group">
                    <span className="font-jetbrains text-xs text-palette-orange">›</span>
                    <span className="font-jetbrains text-xs text-[#6B7280] group-hover:text-[#FAFAFA] transition-colors">{'// pricing'}</span>
                  </Link>
                  <Link href="/privacy" className="flex items-center gap-2.5 group">
                    <span className="font-jetbrains text-xs text-palette-orange">›</span>
                    <span className="font-jetbrains text-xs text-[#6B7280] group-hover:text-[#FAFAFA] transition-colors">{'// privacy policy'}</span>
                  </Link>
                  <Link href="/terms" className="flex items-center gap-2.5 group">
                    <span className="font-jetbrains text-xs text-palette-orange">›</span>
                    <span className="font-jetbrains text-xs text-[#6B7280] group-hover:text-[#FAFAFA] transition-colors">{'// terms of service'}</span>
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
