"use client";

import React, { useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/routing';
import { toast } from 'sonner';
import { trackEvent } from '@/lib/analytics';
import { EVENTS } from '@/lib/events';
import { CONTACT_LIMITS } from '@/lib/contact-limits';
import { ArrowRight, ArrowUpRight, Check, ChevronDown, Loader2, Mail } from 'lucide-react';

/**
 * LinkedIn and X marks, inline.
 *
 * lucide-react dropped its brand glyphs, and the `/linkedin-logo.svg` and
 * `/x-logo.svg` assets the footer uses carry their own fixed colours — these
 * rows want the flame tint the rest of the channel list uses, so the paths
 * are inlined with `currentColor` and inherit it.
 */
type BrandIconProps = { className?: string };

const LinkedInMark = ({ className }: BrandIconProps) => (
  <svg viewBox="0 0 14 14" className={className} fill="currentColor" aria-hidden focusable="false">
    <path d="M2.15674 0.60156q-0.51953 0.04102-0.93311 0.38623-0.41016 0.3418-0.56396 0.86133-0.18457 0.64258 0.10937 1.25781 0.15381 0.32471 0.44092 0.56397 0.28711 0.23584 0.65283 0.34863 0.11279 0.02734 0.18116 0.03418 0.06836 0.00684 0.28027 0.02051 0.25293 0 0.3623-0.02051 0.11279-0.02051 0.32471-0.10596 0.30762-0.12646 0.55713-0.37597 0.25293-0.25293 0.37939-0.56055 0.08545-0.21191 0.10596-0.32129 0.02051-0.11279 0.02051-0.36572-0.01367-0.2085-0.02051-0.27686-0.00684-0.07178-0.03418-0.18457-0.11279-0.36572-0.35205-0.64599-0.23584-0.28027-0.56055-0.44776-0.29395-0.14014-0.56054-0.16748l-0.18116-0.01367q-0.05469 0-0.20849 0.01367z m0.42041 1.20313q0.33496 0.15381 0.33496 0.5332 0 0.2666-0.21191 0.44092-0.2085 0.17432-0.46143 0.11963-0.18115-0.02734-0.30762-0.15381-0.16748-0.15381-0.17431-0.38281-0.00684-0.23242 0.14697-0.417 0.11279-0.14014 0.30762-0.17431 0.19824-0.03418 0.36572 0.03418z m6.49414 2.29687q-0.57422 0.02734-1.1416 0.23926-0.56738 0.2085-1.05615 0.56055-0.15381 0.12305-0.37256 0.33496-0.21533 0.2085-0.3418 0.34863-0.56055 0.70068-0.78272 1.55518l-0.01367 0.05468q-0.05811 0.23926-0.07177 0.3794-0.02734 0.19482-0.02735 0.67334l0 4.15625 0.04102 0.09912q0.11279 0.2085 0.3247 0.29395 0.06836 0.02734 0.24952 0.02734l1.12109 0 1.12109 0q0.18115 0 0.24952-0.02734 0.21191-0.08545 0.3247-0.29395l0.04102-0.09912 0.02734-4.38184 0.02735-0.08545q0.07178-0.15381 0.21191-0.24951 0.14014-0.09912 0.34863-0.09912 0.16748 0 0.30078 0.09229 0.1333 0.08887 0.21875 0.25634l0.04102 0.09912 0.01367 4.38184 0.04102 0.08545q0.04443 0.06836 0.12646 0.15381 0.08545 0.08203 0.15381 0.12646l0.08545 0.04102 2.46435 0q0.18115 0 0.25635-0.03418 0.07861-0.0376 0.16748-0.11963 0.09229-0.08545 0.15039-0.18115l0.04102-0.1128 0-4.10156q-0.01367-0.47852-0.02734-0.67334-0.01367-0.14014-0.08545-0.37597l-0.01367-0.05811q-0.19482-0.81006-0.70753-1.47656-0.50928-0.6665-1.23046-1.07666-0.72119-0.41357-1.54834-0.49903-0.33496-0.04102-0.72803-0.01367z m-8.09033 0.60156q-0.23926 0.08545-0.35205 0.33838l-0.04102 0.08204 0 7.25292 0.04102 0.1128q0.05811 0.0957 0.14697 0.18115 0.09229 0.08203 0.16748 0.11963 0.07861 0.03418 0.25977 0.03418l2.46435 0 0.08545-0.04102q0.06836-0.04443 0.15039-0.12646 0.08545-0.08545 0.12988-0.15381l0.04102-0.08545 0-7.33496-0.04102-0.08545q-0.09912-0.16748-0.28027-0.2666l-0.08545-0.05469-1.31592 0q-1.31592 0-1.3706 0.02735z m8.79101 0.5879q0.46143 0.05811 0.875 0.27685 0.41357 0.21533 0.74854 0.53662 0.62891 0.64258 0.81347 1.58252 0.02734 0.15381 0.04102 2.07129l0 1.91748-1.17578 0-0.01367-3.59912q0-0.26318-0.02735-0.34863-0.25293-0.81348-0.96728-1.14844-0.16748-0.08203-0.31446-0.10938-0.14697-0.03076-0.37255-0.03759-0.22217-0.00684-0.37598 0.02051-0.57422 0.11279-0.95361 0.5332-0.37598 0.42041-0.44776 0.99463-0.02734 0.15381-0.02734 1.91748l0 1.77734-1.14844 0 0-1.86279q0-1.49707 0.01367-1.81836 0.01367-0.32129 0.08545-0.58789 0.18115-0.67334 0.65625-1.19629 0.47852-0.52637 1.13477-0.7793 0.34863-0.12646 0.81347-0.16748 0.08203-0.01367 0.31104 0 0.23242 0.01367 0.33154 0.02735z m-6.84619 3.45898l0 2.92578-1.17578 0 0-5.85156 1.17578 0 0 2.92578z" />
  </svg>
);

const XMark = ({ className }: BrandIconProps) => (
  // The design's channel row carried lucide's old Twitter bird under an "X"
  // label. The footer on this same site already ships the current mark, so a
  // bird here would be the one place the brand is a rename behind.
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden focusable="false">
    <path d="M13.4193 10.6974 21.0317 2h-1.8038l-6.6106 7.5533L7.34 2H1.25l7.9825 11.5148L1.25 22h1.8038l6.9797-7.9773L15.66 22h6.09l-8.3307-11.3026zm-2.4713 2.8241-.8088-1.1497L3.7033 3.3H6.474l5.1953 7.3856.8087 1.1497 6.7513 9.5977h-2.7708l-5.5093-7.8315z" />
  </svg>
);

/** Mono eyebrow, the design language's signature label. */
const EYEBROW = 'font-mono text-[10px] font-semibold tracking-[0.12em] text-[#8C857D] uppercase';

/**
 * Inputs carry the resting rule; focus swaps it for ink plus the hard offset
 * shadow, which is how every other pressable surface in this language reads.
 */
const FIELD =
  'w-full bg-paper border-[1.5px] border-[#D8D3C9] rounded-[4px] px-[13px] py-[11px] ' +
  'font-sans text-[14px] text-ink placeholder:text-ink-muted transition-[border-color,box-shadow] ' +
  'focus:outline-none focus:border-ink focus:shadow-[0px_2px_0px_0px_theme(colors.lift)]';

/**
 * Per-field rejection copy, keyed by the `field` the route names.
 *
 * `type` is deliberately absent: the page offers a fixed select, so a bad topic
 * is not something a visitor can do or fix, and it falls back to the generic
 * message.
 */
const FIELD_ERRORS = {
  name: { key: 'form.errors.name', values: { max: CONTACT_LIMITS.name.max } },
  email: { key: 'form.errors.email', values: {} },
  subject: { key: 'form.errors.subject', values: { max: CONTACT_LIMITS.subject.max } },
  // The limits come from the shared module, so the number the visitor is told
  // is by construction the number the route enforces.
  message: { key: 'form.errors.message', values: { min: CONTACT_LIMITS.message.min } },
} as const;

type FieldKey = keyof typeof FIELD_ERRORS;

const CHANNELS = [
  { key: 'email', value: 'iker.gonzalez@antwork.io', href: 'mailto:iker.gonzalez@antwork.io', Icon: Mail, external: false },
  { key: 'linkedin', value: '@ikgonzal', href: 'https://www.linkedin.com/in/ikgonzal/', Icon: LinkedInMark, external: true },
  { key: 'x', value: '@ikerbuilds', href: 'https://x.com/ikerbuilds', Icon: XMark, external: true },
] as const;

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

  /**
   * When this form mounted. The route rejects a submit that arrives too soon
   * after it, which costs a script something and a person nothing.
   */
  const mountedAt = React.useRef(Date.now());
  /** Honeypot. Rendered off-screen; a human never fills it, a bot does. */
  const [company, setCompany] = useState('');

  /**
   * A link can open the form pre-filled (`?topic=sales&subject=...`), as the
   * Agency card on /pricing does; `from` names the link in the sent event.
   * Read after mount, so the page stays static.
   */
  const [from, setFrom] = useState<string | null>(null);
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const topic = params.get('topic');
    const subject = params.get('subject');
    setFrom(params.get('from'));
    setFormData((current) => ({
      ...current,
      ...(topic && ['general', 'sales', 'support', 'partnership'].includes(topic) ? { type: topic } : {}),
      ...(subject ? { subject: subject.slice(0, CONTACT_LIMITS.subject.max) } : {}),
    }));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/contact', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...formData,
          company,
          elapsedMs: Date.now() - mountedAt.current,
        }),
      });

      if (!res.ok) {
        // Rate limiting and validation are outcomes, not defects: they get
        // their own message and no exception. The route already filed one for
        // anything that was actually our fault.
        //
        // A rejected field is named rather than generic. The browser normally
        // catches these first from the `minLength`/`maxLength` below, so
        // landing here means the two disagreed — and "Failed to send message,
        // please try again" would then invite a retry of input that fails
        // identically, which is how a 10-character minimum reads as a broken
        // form.
        if (res.status === 429) {
          toast.error(t('form.rateLimited'));
          return;
        }
        const field = await res
          .json()
          .then((b: { field?: string }) => b?.field)
          // error-reporting: log-only — the 400 body is ours and is always
          // JSON, but a proxy or an interstitial can return something else.
          // Falling back to the generic message is the whole recovery; there
          // is no line of our code anyone would change on the strength of it.
          .catch(() => undefined);
        const known = field && field in FIELD_ERRORS ? FIELD_ERRORS[field as FieldKey] : null;
        toast.error(known ? t(known.key, known.values) : t('form.error'));
        return;
      }

      setSubmitted(true);
      toast.success(t('form.success'));
      // After the send is confirmed, not on submit: an attempt that failed is
      // not a lead.
      trackEvent(EVENTS.CONTACT_MESSAGE_SENT, { topic: formData.type, ...(from ? { from } : {}) });
      setTimeout(() => {
        setFormData({ name: '', email: '', subject: '', message: '', type: 'general' });
        mountedAt.current = Date.now();
        setSubmitted(false);
      }, 3000);
    } catch {
      // error-reporting: log-only — this catch is a dropped connection or an
      // offline tab, which is the visitor's network and not a defect here. A
      // send that reached the route and failed there is reported by the route,
      // with frames.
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

  // One promise for every kind of message (Iker, 2026-11-11, #2732), in place
  // of the three per-topic times the page showed before.
  const chips = (['reply'] as const).map((k) => ({
    key: k,
    label: t(`chips.${k}.label`),
    value: t(`chips.${k}.value`),
  }));

  const quickLinks = [
    { href: '/pricing', label: t('quickLinks.pricing') },
    { href: '/automate', label: t('quickLinks.features') },
    { href: '/socials', label: t('quickLinks.platforms') },
    { href: '/docs/mcp', label: t('quickLinks.mcp') },
    { href: '/docs/troubleshooting', label: t('quickLinks.troubleshooting') },
    { href: '/privacy', label: t('quickLinks.privacy') },
    { href: '/terms', label: t('quickLinks.terms') },
  ];

  return (
    <div className="bg-paper">
      {/* Context bar. Says where you are and, more usefully, who answers —
          the one thing a visitor weighing "is it worth writing" wants to know. */}
      <div className="bg-band border-b border-[#D8D3C9] px-[18px] md:px-10 py-3">
        <div className="mx-auto w-full max-w-[1280px] flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <div className="flex items-center gap-[9px] font-mono text-[10px] tracking-[0.12em]">
          <span className="text-[#8C857D]">{t('breadcrumb.root')}</span>
          <span className="text-[#8C857D]" aria-hidden>/</span>
          <span className="font-semibold text-ink">{t('breadcrumb.current')}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="w-1.5 h-1.5 rounded-full bg-flame shrink-0" aria-hidden />
          <span className="font-mono text-[10px] tracking-[0.09em] text-ink-muted uppercase">
            {t('status')}
          </span>
        </div>
        </div>
      </div>

      {/* Hero */}
      <section className="border-b border-rule px-[18px] md:px-10 pt-12 md:pt-16 pb-10 md:pb-[52px]">
        <div className="mx-auto w-full max-w-[1280px] flex flex-col gap-6">
        <div className="flex flex-col gap-3.5">
          <span className="font-mono text-[11px] font-semibold tracking-[0.14em] text-[#8C857D] uppercase">
            {t('hero.label')}
          </span>
          <h1 className="font-ibm-plex text-[40px] sm:text-[48px] md:text-[56px] font-bold text-ink leading-[1.02]">
            {t('hero.title')}
          </h1>
          <p className="font-sans text-[16px] md:text-[17px] text-ink-soft leading-[27px] max-w-[600px]">
            {t('hero.description')}
          </p>
        </div>
        {/* The response time as a chip: it answers the question the page raises. */}
        <ul className="flex flex-wrap items-center gap-[9px] list-none p-0 m-0">
          {chips.map((c) => (
            <li
              key={c.key}
              className="flex items-center gap-2 bg-paper border border-[#D8D3C9] rounded-[3px] px-[11px] py-[7px]"
            >
              <span className="font-mono text-[9px] tracking-[0.1em] text-[#8C857D] uppercase">
                {c.label}
              </span>
              <span className="font-mono text-[11px] font-semibold text-ink">{c.value}</span>
            </li>
          ))}
        </ul>
        </div>
      </section>

      {/* Body */}
      <section className="mx-auto w-full max-w-[calc(1280px+5rem)] px-[18px] md:px-10 pt-10 md:pt-14 pb-16 md:pb-[76px] flex flex-col lg:flex-row gap-10 lg:gap-14 items-start">
        {/* Form */}
        <div className="w-full lg:flex-1 min-w-0 bg-band border-[1.5px] border-[#D8D3C9] rounded-[4px] p-6 sm:p-[34px]">
          {submitted ? (
            <div className="flex flex-col items-center justify-center py-20 text-center gap-3">
              <div className="w-12 h-12 bg-flame-tint flex items-center justify-center rounded-[4px]">
                <Check className="w-6 h-6 text-flame" />
              </div>
              <h2 className="font-ibm-plex text-[22px] font-bold text-ink">
                {t('form.successTitle')}
              </h2>
              <p className="font-sans text-[14px] text-ink-soft max-w-sm leading-[1.6]">
                {t('form.successMessage')}
              </p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-[22px]">
              <div className="flex flex-col gap-[7px]">
                <span className={EYEBROW}>{t('form.label')}</span>
                <h2 className="font-ibm-plex text-[24px] md:text-[26px] font-bold text-ink leading-[30px]">
                  {t('form.headline')}
                </h2>
              </div>

              {/* Honeypot. Off-screen rather than `display:none`, which some
                  bots check for, and taken out of the tab order and the
                  accessibility tree so a real visitor never meets it. */}
              <div aria-hidden className="absolute w-px h-px -left-[9999px] overflow-hidden">
                <label htmlFor="contact-company">Company</label>
                <input
                  id="contact-company"
                  type="text"
                  name="company"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  tabIndex={-1}
                  autoComplete="off"
                />
              </div>

              <div className="flex flex-col gap-[7px]">
                <label htmlFor="contact-type" className={EYEBROW}>{t('form.type')}</label>
                {/* `appearance-none` plus our own chevron, so the control matches
                    the other fields; still a native select, so it stays keyboard
                    and screen-reader operable. */}
                <div className="relative">
                  <select
                    id="contact-type"
                    name="type"
                    value={formData.type}
                    onChange={handleChange}
                    className={`${FIELD} appearance-none pr-10 cursor-pointer`}
                    required
                  >
                    <option value="general">{t('form.types.general')}</option>
                    <option value="sales">{t('form.types.sales')}</option>
                    <option value="support">{t('form.types.support')}</option>
                    <option value="partnership">{t('form.types.partnership')}</option>
                  </select>
                  <ChevronDown
                    className="w-3.5 h-3.5 text-[#8C857D] absolute right-[13px] top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-[7px]">
                  <label htmlFor="contact-name" className={EYEBROW}>{t('form.name')}</label>
                  <input
                    id="contact-name"
                    type="text"
                    name="name"
                    value={formData.name}
                    onChange={handleChange}
                    placeholder={String(t('form.namePlaceholder'))}
                    className={FIELD}
                    maxLength={CONTACT_LIMITS.name.max}
                    required
                  />
                </div>
                <div className="flex flex-col gap-[7px]">
                  <label htmlFor="contact-email" className={EYEBROW}>{t('form.email')}</label>
                  <input
                    id="contact-email"
                    type="email"
                    name="email"
                    value={formData.email}
                    onChange={handleChange}
                    placeholder={String(t('form.emailPlaceholder'))}
                    className={FIELD}
                    maxLength={CONTACT_LIMITS.email.max}
                    required
                  />
                </div>
              </div>

              <div className="flex flex-col gap-[7px]">
                <label htmlFor="contact-subject" className={EYEBROW}>{t('form.subject')}</label>
                <input
                  id="contact-subject"
                  type="text"
                  name="subject"
                  value={formData.subject}
                  onChange={handleChange}
                  placeholder={String(t('form.subjectPlaceholder'))}
                  className={FIELD}
                  maxLength={CONTACT_LIMITS.subject.max}
                  required
                />
              </div>

              <div className="flex flex-col gap-[7px]">
                <label htmlFor="contact-message" className={EYEBROW}>{t('form.message')}</label>
                <textarea
                  id="contact-message"
                  name="message"
                  value={formData.message}
                  onChange={handleChange}
                  placeholder={String(t('form.messagePlaceholder'))}
                  className={`${FIELD} h-[148px] resize-none leading-[22px]`}
                  minLength={CONTACT_LIMITS.message.min}
                  maxLength={CONTACT_LIMITS.message.max}
                  required
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="font-sans text-[12.5px] text-ink-muted">{t('form.privacyNote')}</p>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="inline-flex items-center gap-2 bg-flame text-white border-[1.5px] border-ink rounded-[4px] px-5 py-3 shadow-[0px_3px_0px_0px_theme(colors.lift)] font-sans text-[14px] font-semibold transition-[transform,box-shadow] hover:translate-y-[1px] hover:shadow-[0px_2px_0px_0px_theme(colors.lift)] disabled:opacity-60 disabled:cursor-not-allowed disabled:translate-y-0"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {t('form.sending')}
                    </>
                  ) : (
                    <>
                      {t('form.send')}
                      <ArrowRight className="w-[15px] h-[15px]" />
                    </>
                  )}
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Rail */}
        <aside className="w-full lg:w-[340px] shrink-0 flex flex-col gap-[34px]">
          {/* Who answers, with a face, above the channels rather than below
              them. The page's copy was already first-person, but "one founder
              on the other end" is a claim; a name and a photo is the same
              claim with something behind it, and it is the thing that decides
              whether a hesitant visitor writes at all. */}
          <div className="flex items-center gap-3.5">
            {/* `object-top`: tall source portrait, centring crops the face off
                the top. Same framing as the footer chip and /about. */}
            <Image
              src="/profile-croped.jpg"
              alt=""
              width={104}
              height={104}
              className="w-[52px] h-[52px] shrink-0 rounded-full border border-rule object-cover object-top"
            />
            <div className="min-w-0 flex flex-col gap-[3px]">
              <span className="font-ibm-plex text-[15px] font-bold text-ink leading-[19px]">
                {t('founder.name')}
              </span>
              <span className="font-sans text-[13px] text-ink-soft leading-[19px]">
                {t('founder.role')}
              </span>
              <Link
                href={'/about' as never}
                className="font-sans text-[12.5px] font-semibold text-ink-muted hover:text-flame transition-colors w-fit"
              >
                {t('founder.link')}
              </Link>
            </div>
          </div>

          <div>
            <span className={EYEBROW}>{t('info.label')}</span>
            <ul className="list-none p-0 m-0 pt-3.5">
              {CHANNELS.map(({ key, value, href, Icon, external }, i) => (
                <li
                  key={key}
                  className={`border-t border-rule ${i === CHANNELS.length - 1 ? 'border-b' : ''}`}
                >
                  <a
                    href={href}
                    {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
                    className="group flex items-center gap-3 py-[13px]"
                  >
                    <Icon className="w-[15px] h-[15px] text-flame shrink-0" aria-hidden />
                    <span className="flex-1 min-w-0 flex flex-col gap-[3px]">
                      <span className="font-mono text-[9px] tracking-[0.1em] text-[#8C857D] uppercase">
                        {t(`info.${key}`)}
                      </span>
                      <span className="font-sans text-[13.5px] text-ink truncate group-hover:text-flame transition-colors">
                        {value}
                      </span>
                    </span>
                    <ArrowUpRight
                      className="w-3.5 h-3.5 text-[#D8D3C9] shrink-0 group-hover:text-flame transition-colors"
                      aria-hidden
                    />
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* The one tinted card on the page: it is the only thing here asking
              the visitor NOT to write, so it has to outrank its neighbours. */}
          <div className="bg-flame-tint border-[1.5px] border-flame rounded-[4px] p-5 flex flex-col gap-2.5">
            <span className="font-mono text-[9px] font-semibold tracking-[0.12em] text-flame uppercase">
              {t('faq.label')}
            </span>
            <p className="font-sans text-[13px] text-ink leading-5">{t('faq.description')}</p>
            <Link
              href={'/#faq' as never}
              className="group inline-flex items-center gap-[7px] font-sans text-[13px] font-semibold text-ink w-fit"
            >
              {t('faq.link')}
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
            </Link>
          </div>

          <div>
            <span className={EYEBROW}>{t('quickLinks.label')}</span>
            <ul className="list-none p-0 m-0 pt-3">
              {quickLinks.map((l) => (
                <li key={l.href} className="border-b border-rule">
                  <Link
                    href={l.href as never}
                    className="group flex items-center justify-between py-2.5 font-sans text-[13px] text-ink hover:text-flame transition-colors"
                  >
                    {l.label}
                    <ArrowRight className="w-[13px] h-[13px] text-[#D8D3C9] group-hover:text-flame group-hover:translate-x-0.5 transition-all" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </section>
    </div>
  );
}
