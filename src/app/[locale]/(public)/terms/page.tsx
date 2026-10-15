import React from 'react';
import { Link } from '@/i18n/routing';
import { setRequestLocale } from 'next-intl/server';
import { getMessages, createTranslator } from '@/lib/translations';
import { generatePageMetadata } from '@/lib/seo';
import { LegalPageLayout, P, List, Sub, Callout, type LegalSection } from '@/components/legal/legal-page-layout';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'terms');
  const descriptions = {
    en: 'Read our terms of service before using Antwork. Understand your rights, responsibilities, and our API policies.',
    es: 'Lee nuestros términos de servicio antes de usar Antwork. Conoce tus derechos, responsabilidades y nuestras políticas.',
  };
  return generatePageMetadata({
    locale,
    title: `${t('title')} - Antwork`,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/terms',
  });
}

export default async function TermsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'terms');
  const tSections = createTranslator(messages, 'terms.sections');
  const appName = process.env.NEXT_PUBLIC_APP_NAME || 'Antwork';

  const sections: LegalSection[] = [
    {
      id: 'acceptance',
      title: tSections('acceptance.title'),
      content: (
        <>
          <P>{tSections('acceptance.content1', { appName })}</P>
          <P>{tSections('acceptance.content2')}</P>
        </>
      ),
    },
    {
      id: 'use-license',
      title: tSections('useLicense.title'),
      content: (
        <>
          <P>{tSections('useLicense.content1')}</P>
          <List items={(tSections.raw('useLicense.items') as string[])} />
          <P>{tSections('useLicense.content2')}</P>
        </>
      ),
    },
    {
      id: 'account-responsibilities',
      title: tSections('accountResponsibilities.title'),
      content: (
        <>
          <P>{tSections('accountResponsibilities.content')}</P>
          <Sub>{tSections('accountResponsibilities.responsibleFor')}</Sub>
          <List items={(tSections.raw('accountResponsibilities.items') as string[])} />
          <Callout>
            api keys (ak_*) are shown only once at creation. store them securely. compromised keys should be revoked immediately from settings.
          </Callout>
        </>
      ),
    },
    {
      id: 'service-usage',
      title: tSections('serviceUsage.title'),
      content: (
        <>
          <Sub>{tSections('serviceUsage.acceptableUse.title')}</Sub>
          <P>{tSections('serviceUsage.acceptableUse.content')}</P>
          <List items={(tSections.raw('serviceUsage.acceptableUse.items') as string[])} />
          <Sub>{tSections('serviceUsage.usageLimits.title')}</Sub>
          <P>{tSections('serviceUsage.usageLimits.content1')}</P>
          <P>{tSections('serviceUsage.usageLimits.content2')}</P>
          <Sub>{tSections('serviceUsage.enforcement.title')}</Sub>
          <P>{tSections('serviceUsage.enforcement.content')}</P>
        </>
      ),
    },
    {
      id: 'intellectual-property',
      title: tSections('intellectualProperty.title'),
      content: (
        <>
          <Sub>{tSections('intellectualProperty.ourContent.title')}</Sub>
          <P>{tSections('intellectualProperty.ourContent.content', { appName })}</P>
          <Sub>{tSections('intellectualProperty.yourContent.title')}</Sub>
          <P>{tSections('intellectualProperty.yourContent.content1')}</P>
          <P>{tSections('intellectualProperty.yourContent.content2')}</P>
          <Sub>{tSections('intellectualProperty.aiGenerated.title')}</Sub>
          <P>{tSections('intellectualProperty.aiGenerated.content1')}</P>
          <P>{tSections('intellectualProperty.aiGenerated.content2')}</P>
        </>
      ),
    },
    {
      id: 'disclaimers',
      title: tSections('disclaimers.title'),
      content: (
        <>
          <Sub>{tSections('disclaimers.serviceAvailability.title')}</Sub>
          <P>{tSections('disclaimers.serviceAvailability.content', { appName })}</P>
          <Sub>{tSections('disclaimers.limitationOfLiability.title')}</Sub>
          <P>{tSections('disclaimers.limitationOfLiability.content', { appName })}</P>
        </>
      ),
    },
    {
      id: 'payments',
      title: tSections('payments.title'),
      content: (
        <>
          <Sub>{tSections('payments.billing.title')}</Sub>
          <P>{tSections('payments.billing.content1')}</P>
          <P>{tSections('payments.billing.content2')}</P>
          <Sub>{tSections('payments.cancellation.title')}</Sub>
          <P>{tSections('payments.cancellation.content')}</P>
        </>
      ),
    },
    {
      id: 'termination',
      title: tSections('termination.title'),
      content: (
        <>
          <P>{tSections('termination.content1')}</P>
          <P>{tSections('termination.content2')}</P>
        </>
      ),
    },
    {
      id: 'privacy-policy',
      title: tSections('privacyPolicy.title'),
      content: (
        <P>
          {tSections('privacyPolicy.content')}{' '}
          <Link href="/privacy" className="text-palette-orange hover:underline">{tSections('privacyPolicy.link')}</Link>,{' '}
          {tSections('privacyPolicy.content2')}
        </P>
      ),
    },
    {
      id: 'social-media-integration',
      title: tSections('socialMediaIntegration.title'),
      content: (
        <>
          <P>{tSections('socialMediaIntegration.content1')}</P>
          <List items={(tSections.raw('socialMediaIntegration.items') as string[])} />
          <P>{tSections('socialMediaIntegration.content2')}</P>
        </>
      ),
    },
    {
      id: 'changes',
      title: tSections('changes.title'),
      content: (
        <>
          <P>{tSections('changes.content1')}</P>
          <P>{tSections('changes.content2')}</P>
        </>
      ),
    },
    {
      id: 'legal-entity',
      title: tSections('legalEntity.title'),
      content: (
        <>
          <P>{tSections('legalEntity.content')}</P>
          <div className="bg-[#0F0F0F] border border-[#2a2a2a] p-5 space-y-3">
            <div>
              <span className="font-jetbrains text-[11px] text-[#4B5563]">{tSections('legalEntity.companyName')}</span>
              <p className="font-jetbrains text-xs text-[#9CA3AF]">{tSections('legalEntity.company')}</p>
            </div>
            <div>
              <span className="font-jetbrains text-[11px] text-[#4B5563]">{tSections('legalEntity.address')}</span>
              <p className="font-jetbrains text-xs text-[#9CA3AF]">{tSections('legalEntity.addressLine1')}</p>
              <p className="font-jetbrains text-xs text-[#9CA3AF]">{tSections('legalEntity.addressLine2')}</p>
            </div>
            <div>
              <span className="font-jetbrains text-[11px] text-[#4B5563]">{tSections('legalEntity.taxId')}</span>
              <p className="font-jetbrains text-xs text-[#9CA3AF]">{tSections('legalEntity.taxIdValue')}</p>
            </div>
          </div>
        </>
      ),
    },
  ];

  return (
    <LegalPageLayout
      title={t('title').toLowerCase()}
      subtitle={t('subtitle').toLowerCase()}
      lastUpdated={new Date().toLocaleDateString(locale, { month: 'long', year: 'numeric' }).toLowerCase()}
      sections={sections}
      contactEmail="iker.gonzalez@antwork.io"
    />
  );
}
