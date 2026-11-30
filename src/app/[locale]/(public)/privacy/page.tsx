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
  const t = createTranslator(messages, 'privacy');
  const descriptions = {
    en: 'Learn how Antwork protects your data, handles social media integrations, and ensures GDPR compliance.',
    es: 'Aprende cómo Antwork protege tus datos, gestiona integraciones de redes sociales y garantiza el cumplimiento del RGPD.',
  };
  return generatePageMetadata({
    locale,
    title: `${t('title')} - Antwork`,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/privacy',
  });
}

/**
 * The day this policy last changed. It used to print today's month, so the
 * page claimed a fresh revision every month whether or not anything changed.
 * Bump it with any edit to the policy's substance.
 */
const LAST_UPDATED = new Date('2026-11-30T12:00:00Z');

/** Plain https URLs in a message, as links. */
function linkify(text: string): React.ReactNode[] {
  return text.split(/(https:\/\/[^\s)]+[^\s).,])/g).map((part, i) =>
    part.startsWith('https://') ? (
      <a key={i} href={part} className="text-palette-orange hover:underline" target="_blank" rel="noopener noreferrer">{part}</a>
    ) : (
      part
    ),
  );
}

export default async function PrivacyPolicyPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'privacy');
  const tSections = createTranslator(messages, 'privacy.sections');

  // Every processor that actually receives data, which is the only useful
  // version of this list. PostHog was missing while
  // "Google Cloud (Gemini API)" was still listed, and Antwork stopped running
  // Gemini/Vertex entirely — so the policy named a vendor it does not use and
  // omitted the one that sees the most.
  const serviceLabels = tSections.raw('thirdPartyServices.services') as Array<{ name: string; link: string }>;

  const thirdPartyServices = [
    { name: 'LinkedIn', url: 'https://www.linkedin.com/legal/privacy-policy' },
    { name: 'X (Twitter)', url: 'https://twitter.com/privacy' },
    { name: 'YouTube', url: 'https://policies.google.com/privacy' },
    { name: 'Facebook', url: 'https://www.facebook.com/privacy/' },
    { name: 'Instagram', url: 'https://privacycenter.instagram.com/policy' },
    { name: 'Pinterest', url: 'https://policy.pinterest.com/privacy-policy' },
    { name: 'Threads', url: 'https://www.threads.net/privacy' },
    { name: 'TikTok', url: 'https://www.tiktok.com/legal/privacy-policy' },
    { name: 'Bluesky', url: 'https://bsky.social/about/support/privacy-policy' },
    { name: 'Telegram', url: 'https://telegram.org/privacy' },
    { name: 'Slack', url: 'https://slack.com/trust/privacy/privacy-policy' },
    { name: 'Discord', url: 'https://discord.com/privacy' },
    { name: 'Google Business Profile', url: 'https://policies.google.com/privacy' },
    { name: 'Google Cloud (hosting, authentication and database)', url: 'https://policies.google.com/privacy' },
    { name: 'PostHog (product analytics, session recording and lifecycle emails)', url: 'https://posthog.com/privacy' },
    { name: 'Stripe', url: 'https://stripe.com/privacy' },
    { name: 'Resend (transactional emails)', url: 'https://resend.com/legal/privacy-policy' },
  ];

  const sections: LegalSection[] = [
    {
      id: 'introduction',
      title: tSections('introduction.title'),
      content: (
        <>
          <P>{tSections('introduction.content1')}</P>
          <P>{tSections('introduction.content2')}</P>
        </>
      ),
    },
    {
      id: 'information-we-collect',
      title: tSections('informationWeCollect.title'),
      content: (
        <>
          <Sub>{tSections('informationWeCollect.personalInfo.title')}</Sub>
          <List items={(tSections.raw('informationWeCollect.personalInfo.items') as string[])} />
          <Sub>{tSections('informationWeCollect.socialMediaInfo.title')}</Sub>
          <List items={(tSections.raw('informationWeCollect.socialMediaInfo.items') as string[])} />
          <Sub>{tSections('informationWeCollect.workspaceContent.title')}</Sub>
          <List items={(tSections.raw('informationWeCollect.workspaceContent.items') as string[])} />
          <Sub>{tSections('informationWeCollect.usageData.title')}</Sub>
          <List items={(tSections.raw('informationWeCollect.usageData.items') as string[])} />
        </>
      ),
    },
    {
      id: 'how-we-use',
      title: tSections('howWeUse.title'),
      content: (
        <>
          <P>{tSections('howWeUse.intro')}</P>
          <List items={(tSections.raw('howWeUse.items') as Array<{label: string, text: string}>).map(item => (
            <><strong className="text-[#9CA3AF]">{item.label}</strong> {item.text}</>
          ))} />
          <Callout>
            <strong>{tSections('howWeUse.socialMediaData.important')}</strong> {tSections('howWeUse.socialMediaData.content1')} <strong>{tSections('howWeUse.socialMediaData.exclusively')}</strong> {tSections('howWeUse.socialMediaData.content2')}
          </Callout>
          {/* The callout ends on a colon: these are the uses it introduces. They
              existed in the messages but were never rendered, so the page
              promised a list and stopped. Meta's data-access renewal reads this
              section against what the app actually does with Platform Data. */}
          <List items={(tSections.raw('howWeUse.socialMediaData.items') as string[])} />
          <P>
            {tSections('howWeUse.socialMediaData.neverUsed')} <strong>{tSections('howWeUse.socialMediaData.never')}</strong> {tSections('howWeUse.socialMediaData.content3')}
          </P>
        </>
      ),
    },
    // Google's OAuth verification asks the policy to detail Google user data: what each scope
    // reads, how it is used, shared, stored and deleted, and the Limited Use statement. This
    // is that section.
    {
      id: 'google-user-data',
      title: tSections('googleUserData.title'),
      content: (
        <>
          <P>{tSections('googleUserData.intro')}</P>
          <Sub>{tSections('googleUserData.accessed.title')}</Sub>
          <List items={(tSections.raw('googleUserData.accessed.items') as string[])} />
          {(['use', 'sharing', 'storage', 'retention', 'limitedUse', 'youtube'] as const).map((key) => (
            <React.Fragment key={key}>
              <Sub>{tSections(`googleUserData.${key}.title`)}</Sub>
              <P>{linkify(tSections(`googleUserData.${key}.content`))}</P>
            </React.Fragment>
          ))}
        </>
      ),
    },
    {
      id: 'information-sharing',
      title: tSections('informationSharing.title'),
      content: (
        <>
          <P>{tSections('informationSharing.intro')}</P>
          <Sub>{tSections('informationSharing.serviceProviders.title')}</Sub>
          <List items={(tSections.raw('informationSharing.serviceProviders.items') as string[])} />
          <P>{tSections('informationSharing.serviceProviders.note')}</P>
          <Sub>{tSections('informationSharing.legalRequirements.title')}</Sub>
          <List items={(tSections.raw('informationSharing.legalRequirements.items') as string[])} />
          <Sub>{tSections('informationSharing.businessTransfers.title')}</Sub>
          <P>{tSections('informationSharing.businessTransfers.content')}</P>
        </>
      ),
    },
    {
      id: 'data-security',
      title: tSections('dataSecurity.title'),
      content: (
        <>
          <P>{tSections('dataSecurity.intro')}</P>
          <List items={(tSections.raw('dataSecurity.items') as string[])} />
        </>
      ),
    },
    {
      id: 'your-rights',
      title: tSections('yourRights.title'),
      content: (
        <>
          <P>{tSections('yourRights.intro')}</P>
          <List items={(tSections.raw('yourRights.items') as Array<{label: string, text: string}>).map(item => (
            <><strong className="text-[#9CA3AF]">{item.label}</strong> {item.text}</>
          ))} />
          <Sub>{tSections('yourRights.dataDeletion.title')}</Sub>
          <P>
            {tSections('yourRights.dataDeletion.content1')}{' '}
            <Link href="/data-deletion-request" className="text-palette-orange hover:underline">{tSections('yourRights.dataDeletion.link')}</Link>
            {' '}{tSections('yourRights.dataDeletion.content2')}
          </P>
          <P>
            {tSections('yourRights.contact')} <a href="mailto:iker.gonzalez@antwork.io" className="text-palette-orange hover:underline">iker.gonzalez@antwork.io</a>.
            {' '}{tSections('yourRights.contactNote')}
          </P>
        </>
      ),
    },
    {
      id: 'data-retention',
      title: tSections('dataRetention.title'),
      content: (
        <>
          <P>{tSections('dataRetention.intro')}</P>
          <List items={(tSections.raw('dataRetention.items') as string[])} />
          <P>{tSections('dataRetention.content1')}</P>
        </>
      ),
    },
    {
      id: 'third-party-services',
      title: tSections('thirdPartyServices.title'),
      content: (
        <>
          <P>{tSections('thirdPartyServices.intro')}</P>
          <List items={thirdPartyServices.map((s, i) => {
            // Names and link text come from the message files so /es reads in
            // Spanish. The local array above owns the URLs and the order; the
            // two lists are index-matched and must stay the same length.
            const localized = serviceLabels[i];
            return (
              <><strong className="text-[#9CA3AF]">{localized?.name ?? `${s.name}:`}</strong>{' '}
                <a href={s.url} className="text-palette-orange hover:underline" target="_blank" rel="noopener noreferrer">{localized?.link ?? 'privacy policy'}</a>
              </>
            );
          })} />
          <P>{tSections('thirdPartyServices.note')}</P>
        </>
      ),
    },
    // Linked from the cookie banner (`cookie-banner.tsx`) as /privacy#cookies.
    // Item labels hold `<key>`, which ICU would read as a tag, so they are raw.
    {
      id: 'cookies',
      title: tSections('cookies.title'),
      content: (
        <>
          <P>{tSections('cookies.intro')}</P>
          <List items={(tSections.raw('cookies.items') as Array<{label: string, text: string}>).map(item => (
            <><strong className="font-jetbrains text-[#9CA3AF]">{item.label}</strong> {item.text}</>
          ))} />
          <P>{tSections('cookies.consent')}</P>
          <P>{tSections('cookies.refuse')}</P>
          <P>{tSections('cookies.change')}</P>
        </>
      ),
    },
    {
      id: 'ai-connectors',
      title: tSections('aiConnectors.title'),
      content: (
        <>
          <P>{tSections('aiConnectors.intro')}</P>
          <Sub>{tSections('aiConnectors.dataAccessed.title')}</Sub>
          <List items={(tSections.raw('aiConnectors.dataAccessed.items') as string[])} />
          <Sub>{tSections('aiConnectors.scopes.title')}</Sub>
          <P>{tSections('aiConnectors.scopes.intro')}</P>
          <List items={(tSections.raw('aiConnectors.scopes.items') as Array<{label: string, text: string}>).map(item => (
            <><strong className="text-[#9CA3AF]">{item.label}</strong> {item.text}</>
          ))} />
          <Sub>{tSections('aiConnectors.noConversationData.title')}</Sub>
          <P>{tSections('aiConnectors.noConversationData.content')}</P>
          <Sub>{tSections('aiConnectors.tokens.title')}</Sub>
          <List items={(tSections.raw('aiConnectors.tokens.items') as string[])} />
          <Sub>{tSections('aiConnectors.retention.title')}</Sub>
          <P>{tSections('aiConnectors.retention.content')}</P>
          <Sub>{tSections('aiConnectors.revoke.title')}</Sub>
          <P>{tSections('aiConnectors.revoke.intro')}</P>
          <List items={(tSections.raw('aiConnectors.revoke.items') as string[])} />
        </>
      ),
    },
    {
      id: 'international-transfers',
      title: tSections('internationalTransfers.title'),
      content: (
        <>
          <P>{tSections('internationalTransfers.intro')}</P>
          <List items={(tSections.raw('internationalTransfers.items') as string[])} />
        </>
      ),
    },
    {
      id: 'children-privacy',
      title: tSections('childrenPrivacy.title'),
      content: <P>{tSections('childrenPrivacy.content')}</P>,
    },
    {
      id: 'changes',
      title: tSections('changes.title'),
      content: (
        <>
          <P>{tSections('changes.intro')}</P>
          <List items={(tSections.raw('changes.items') as string[])} />
          <P>{tSections('changes.content')}</P>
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
      lastUpdated={LAST_UPDATED.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).toLowerCase()}
      sections={sections}
      contactEmail="iker.gonzalez@antwork.io"
    />
  );
}
