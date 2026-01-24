"use client";

import React, { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Linkedin, Mail, Send, Check } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from '@/i18n/routing';

const Container = ({ children, className }: { children: React.ReactNode, className?: string }) => (
  <div className={`container mx-auto px-4 ${className || ''}`}>{children}</div>
);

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
      // Simulate form submission - replace with actual API call
      await new Promise(resolve => setTimeout(resolve, 1000));
      
      // Here you would typically send the form data to your backend
      console.log('Form submitted:', formData);
      
      setSubmitted(true);
      toast.success(t('form.success'));
      
      // Reset form after 3 seconds
      setTimeout(() => {
        setFormData({
          name: '',
          email: '',
          subject: '',
          message: '',
          type: 'general'
        });
        setSubmitted(false);
      }, 3000);
    } catch {
      toast.error(t('form.error'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    setFormData(prev => ({
      ...prev,
      [e.target.name]: e.target.value
    }));
  };

  return (
    <>
      {/* Hero Section */}
      <section className="min-h-[50vh] flex flex-col items-center justify-center text-center pt-32 md:pt-40 pb-20 bg-palette-dark relative overflow-hidden">
        {/* Background decoration */}
        <div className="absolute inset-0 pointer-events-none">
          <div className="absolute top-20 left-10 w-72 h-72 bg-palette-blue/10 rounded-full blur-3xl animate-pulse"></div>
          <div className="absolute bottom-20 right-10 w-96 h-96 bg-palette-blue/10 rounded-full blur-3xl animate-pulse delay-1000"></div>
        </div>

        <Container className="relative z-10">
          <div className="flex flex-col items-center gap-6 max-w-4xl mx-auto">
            <h1 className="text-4xl sm:text-5xl md:text-6xl font-black text-palette-cream leading-tight">
              {t('hero.title')}
            </h1>
            
            <p className="text-lg md:text-xl text-palette-cream/70 max-w-2xl">
              {t('hero.description')}
            </p>
          </div>
        </Container>
      </section>

      {/* Contact Form & Info Section */}
      <section className="py-24 bg-palette-dark-lighter">
        <Container>
          <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-12">
            {/* Contact Form */}
            <div className="bg-palette-dark border border-palette-cream/10 rounded-2xl p-8">
              <h2 className="text-2xl font-bold text-palette-cream mb-6">
                {t('form.title')}
              </h2>

              {submitted ? (
                <div className="flex flex-col items-center justify-center py-12 text-center">
                  <div className="w-16 h-16 bg-green-500/20 rounded-full flex items-center justify-center mb-4">
                    <Check className="w-8 h-8 text-green-500" />
                  </div>
                  <h3 className="text-xl font-bold text-palette-cream mb-2">
                    {t('form.successTitle')}
                  </h3>
                  <p className="text-palette-cream/70">
                    {t('form.successMessage')}
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-6">
                  {/* Contact Type */}
                  <div>
                    <label className="block text-sm font-medium text-palette-cream mb-2">
                      {t('form.type')}
                    </label>
                    <select
                      name="type"
                      value={formData.type}
                      onChange={handleChange}
                      className="w-full px-4 py-3 bg-palette-dark-lighter border border-palette-cream/10 rounded-lg text-palette-cream focus:outline-none focus:border-palette-orange/50 transition-colors"
                      required
                    >
                      <option value="general">{t('form.types.general')}</option>
                      <option value="sales">{t('form.types.sales')}</option>
                      <option value="support">{t('form.types.support')}</option>
                      <option value="partnership">{t('form.types.partnership')}</option>
                    </select>
                  </div>

                  {/* Name */}
                  <div>
                    <label className="block text-sm font-medium text-palette-cream mb-2">
                      {t('form.name')}
                    </label>
                    <Input
                      type="text"
                      name="name"
                      value={formData.name}
                      onChange={handleChange}
                      placeholder={String(t('form.namePlaceholder'))}
                      className="w-full px-4 py-3 bg-palette-dark-lighter border border-palette-cream/10 rounded-lg text-palette-cream focus:outline-none focus:border-palette-orange/50 transition-colors"
                      required
                    />
                  </div>

                  {/* Email */}
                  <div>
                    <label className="block text-sm font-medium text-palette-cream mb-2">
                      {t('form.email')}
                    </label>
                    <Input
                      type="email"
                      name="email"
                      value={formData.email}
                      onChange={handleChange}
                      placeholder={String(t('form.emailPlaceholder'))}
                      className="w-full px-4 py-3 bg-palette-dark-lighter border border-palette-cream/10 rounded-lg text-palette-cream focus:outline-none focus:border-palette-orange/50 transition-colors"
                      required
                    />
                  </div>

                  {/* Subject */}
                  <div>
                    <label className="block text-sm font-medium text-palette-cream mb-2">
                      {t('form.subject')}
                    </label>
                    <Input
                      type="text"
                      name="subject"
                      value={formData.subject}
                      onChange={handleChange}
                      placeholder={String(t('form.subjectPlaceholder'))}
                      className="w-full px-4 py-3 bg-palette-dark-lighter border border-palette-cream/10 rounded-lg text-palette-cream focus:outline-none focus:border-palette-orange/50 transition-colors"
                      required
                    />
                  </div>

                  {/* Message */}
                  <div>
                    <label className="block text-sm font-medium text-palette-cream mb-2">
                      {t('form.message')}
                    </label>
                    <Textarea
                      name="message"
                      value={formData.message}
                      onChange={handleChange}
                      placeholder={String(t('form.messagePlaceholder'))}
                      rows={6}
                      className="w-full px-4 py-3 bg-palette-dark-lighter border border-palette-cream/10 rounded-lg text-palette-cream focus:outline-none focus:border-palette-orange/50 transition-colors resize-none"
                      required
                    />
                  </div>

                  {/* Submit Button */}
                  <Button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full bg-gradient-to-r from-palette-orange to-palette-orange/80 hover:from-palette-orange/90 hover:to-palette-orange/70 text-white font-bold py-3 rounded-lg transition-all duration-300"
                  >
                    {isSubmitting ? (
                      <span className="flex items-center justify-center gap-2">
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
                        {t('form.sending')}
                      </span>
                    ) : (
                      <span className="flex items-center justify-center gap-2">
                        <Send className="w-4 h-4" />
                        {t('form.send')}
                      </span>
                    )}
                  </Button>
                </form>
              )}
            </div>

            {/* Contact Information */}
            <div className="space-y-8">
              {/* Direct Contact */}
              <div className="bg-palette-dark border border-palette-cream/10 rounded-2xl p-8">
                <h3 className="text-xl font-bold text-palette-cream mb-6">
                  {t('info.title')}
                </h3>

                <div className="space-y-4">
                  <a 
                    href="mailto:hello@antwork.io"
                    className="flex items-start gap-4 p-4 bg-palette-dark-lighter rounded-lg hover:bg-palette-dark-lighter/70 transition-colors group"
                  >
                    <div className="w-10 h-10 bg-palette-orange/10 rounded-lg flex items-center justify-center flex-shrink-0 group-hover:bg-palette-orange/20 transition-colors">
                      <Mail className="w-5 h-5 text-palette-orange" />
                    </div>
                    <div>
                      <p className="text-sm text-palette-cream/60 mb-1">{t('info.email')}</p>
                      <p className="text-palette-cream font-medium">hello@antwork.io</p>
                    </div>
                  </a>

                  <a 
                    href="https://www.linkedin.com/company/antworkx/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-start gap-4 p-4 bg-palette-dark-lighter rounded-lg hover:bg-palette-dark-lighter/70 transition-colors group"
                  >
                    <div className="w-10 h-10 bg-palette-orange/10 rounded-lg flex items-center justify-center flex-shrink-0 group-hover:bg-palette-orange/20 transition-colors">
                      <Linkedin className="w-5 h-5 text-palette-orange" />
                    </div>
                    <div>
                      <p className="text-sm text-palette-cream/60 mb-1">{t('info.linkedin')}</p>
                      <p className="text-palette-cream font-medium">@antworkx</p>
                    </div>
                  </a>
                </div>
              </div>

              {/* Response Time */}
              <div className="bg-palette-dark border border-palette-cream/10 rounded-2xl p-8">
                <h3 className="text-xl font-bold text-palette-cream mb-4">
                  {t('response.title')}
                </h3>
                <p className="text-palette-cream/70 mb-4">
                  {t('response.description')}
                </p>
                <ul className="space-y-2">
                  <li className="flex items-center gap-2 text-palette-cream/70">
                    <div className="w-1.5 h-1.5 bg-palette-orange rounded-full"></div>
                    {t('response.general')}
                  </li>
                  <li className="flex items-center gap-2 text-palette-cream/70">
                    <div className="w-1.5 h-1.5 bg-palette-orange rounded-full"></div>
                    {t('response.sales')}
                  </li>
                  <li className="flex items-center gap-2 text-palette-cream/70">
                    <div className="w-1.5 h-1.5 bg-palette-orange rounded-full"></div>
                    {t('response.support')}
                  </li>
                </ul>
              </div>

              {/* FAQ Link */}
              <div className="bg-palette-dark border border-palette-cream/10 rounded-2xl p-8">
                <h3 className="text-xl font-bold text-palette-cream mb-4">
                  {t('faq.title')}
                </h3>
                <p className="text-palette-cream/70 mb-4">
                  {t('faq.description')}
                </p>
                <Link 
                  href="/#faq"
                  className="text-palette-orange hover:text-palette-orange/80 font-medium inline-flex items-center gap-2"
                >
                  {t('faq.link')}
                  <span>→</span>
                </Link>
              </div>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
