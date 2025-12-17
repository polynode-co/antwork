import React from 'react';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { Shield, Lock, FileText, Globe, Users, Clock, Mail } from 'lucide-react';
import { setRequestLocale } from 'next-intl/server';
import { getMessages, createTranslator } from '@/lib/translations';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'privacy');
  
  return {
    title: `${t('title')} - Antwork`,
    description: t('subtitle'),
  };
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

  const thirdPartyServices = [
    { name: 'LinkedIn:', url: 'https://www.linkedin.com/legal/privacy-policy', linkText: tSections('thirdPartyServices.services.0.link') },
    { name: 'X (Twitter):', url: 'https://twitter.com/privacy', linkText: tSections('thirdPartyServices.services.1.link') },
    { name: 'YouTube:', url: 'https://policies.google.com/privacy', linkText: tSections('thirdPartyServices.services.2.link') },
    { name: 'Facebook:', url: 'https://www.facebook.com/privacy/', linkText: tSections('thirdPartyServices.services.3.link') },
    { name: 'Instagram:', url: 'https://privacycenter.instagram.com/policy', linkText: tSections('thirdPartyServices.services.4.link') },
    { name: 'Pinterest:', url: 'https://policy.pinterest.com/privacy-policy', linkText: tSections('thirdPartyServices.services.5.link') },
    { name: 'Reddit:', url: 'https://www.reddit.com/policies/privacy-policy', linkText: tSections('thirdPartyServices.services.6.link') },
    { name: 'Threads:', url: 'https://www.threads.net/privacy', linkText: tSections('thirdPartyServices.services.7.link') },
    { name: 'TikTok:', url: 'https://www.tiktok.com/legal/privacy-policy', linkText: tSections('thirdPartyServices.services.8.link') },
    { name: 'Google Cloud (Gemini API):', url: 'https://policies.google.com/privacy', linkText: tSections('thirdPartyServices.services.9.link') },
    { name: 'Stripe:', url: 'https://stripe.com/privacy', linkText: tSections('thirdPartyServices.services.10.link') },
  ];

  return (
    <div className="min-h-screen bg-palette-cream flex flex-col">
      <Header />
      
        <main className="flex-1">
          {/* Hero Section */}
          <div className="bg-palette-cream text-palette-navy py-20 relative overflow-hidden flex items-center min-h-[400px]">
            {/* Ant decorations */}
            <div className="absolute top-10 left-10 opacity-20">
              <div className="text-6xl">🐜</div>
            </div>
            <div className="absolute top-20 right-20 opacity-15">
              <div className="text-4xl">🐜</div>
            </div>
            <div className="absolute bottom-20 left-20 opacity-10">
              <div className="text-5xl">🐜</div>
            </div>
            <div className="absolute bottom-10 right-10 opacity-20">
              <div className="text-3xl">🐜</div>
            </div>
            <div className="absolute top-1/2 left-5 opacity-10">
              <div className="text-2xl">🐜</div>
            </div>
            <div className="absolute top-1/3 right-5 opacity-15">
              <div className="text-3xl">🐜</div>
            </div>
            
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10 w-full">
              <div className="inline-flex items-center justify-center w-20 h-20 bg-palette-gold/20 rounded-full mb-6">
                <Shield className="w-10 h-10 text-palette-gold" />
              </div>
              <h1 className="text-4xl md:text-5xl font-bold mb-4 text-palette-navy">{t('title')}</h1>
              <p className="text-xl text-gray-700 mb-4">
                {t('subtitle')}
              </p>
              <div className="flex items-center justify-center gap-4 text-sm text-gray-600">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  <span>{t('lastUpdated')}: {new Date().toLocaleDateString(locale)}</span>
                </div>
                <Badge variant="outline" className="bg-palette-gold/20 text-palette-navy border-palette-gold">
                  Antwork
                </Badge>
              </div>
            </div>
          </div>

        {/* Content */}
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">

          <div className="space-y-6">
            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <FileText className="w-6 h-6 text-palette-gold" />
                  {tSections('introduction.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  {tSections('introduction.content1')}
                </p>
                <p className="text-gray-700 leading-relaxed">
                  {tSections('introduction.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Globe className="w-6 h-6 text-palette-gold" />
                  {tSections('informationWeCollect.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <div>
                <h3 className="text-lg font-semibold mb-2">{tSections('informationWeCollect.personalInfo.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  {(tSections.raw('informationWeCollect.personalInfo.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              
              <div>
                <h3 className="text-lg font-semibold mb-2">{tSections('informationWeCollect.socialMediaInfo.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  {(tSections.raw('informationWeCollect.socialMediaInfo.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">{tSections('informationWeCollect.brandProfile.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  {(tSections.raw('informationWeCollect.brandProfile.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">{tSections('informationWeCollect.aiGenerated.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  {(tSections.raw('informationWeCollect.aiGenerated.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">{tSections('informationWeCollect.usageData.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  {(tSections.raw('informationWeCollect.usageData.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Lock className="w-6 h-6 text-palette-gold" />
                  {tSections('howWeUse.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground mb-4">
                {tSections('howWeUse.intro')}
              </p>

              <ul className="list-disc pl-6 space-y-2 text-sidebar-foreground mb-6">
                {(tSections.raw('howWeUse.items') as Array<{label: string, text: string}>).map((item, idx) => (
                  <li key={idx}><strong>{item.label}</strong> {item.text}</li>
                ))}
              </ul>

              <div className="bg-gray-50 border-2 border-gray-300 rounded-lg p-5 mb-6">
                <div className="flex items-start gap-3 mb-3">
                  <Lock className="w-6 h-6 text-palette-gold flex-shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-lg font-bold text-palette-navy mb-2">{tSections('howWeUse.socialMediaData.title')}</h3>
                    <p className="text-sidebar-foreground mb-3">
                      <strong>{tSections('howWeUse.socialMediaData.important')}</strong> {tSections('howWeUse.socialMediaData.content1')} <strong>{tSections('howWeUse.socialMediaData.exclusively')}</strong> {tSections('howWeUse.socialMediaData.content2')}
                    </p>
                    <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground mb-3">
                      {(tSections.raw('howWeUse.socialMediaData.items') as string[]).map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                    <p className="text-sidebar-foreground font-semibold">
                      {tSections('howWeUse.socialMediaData.neverUsed')} <strong>{tSections('howWeUse.socialMediaData.never')}</strong> {tSections('howWeUse.socialMediaData.content3')}
                    </p>
                  </div>
                </div>
              </div>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Users className="w-6 h-6 text-palette-gold" />
                  {tSections('informationSharing.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                {tSections('informationSharing.intro')}
              </p>
              
              <div>
                <h3 className="text-lg font-semibold mb-2">{tSections('informationSharing.serviceProviders.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  {(tSections.raw('informationSharing.serviceProviders.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
                <p className="text-sidebar-foreground mt-2">
                  {tSections('informationSharing.serviceProviders.note')}
                </p>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">{tSections('informationSharing.legalRequirements.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  {(tSections.raw('informationSharing.legalRequirements.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">{tSections('informationSharing.businessTransfers.title')}</h3>
                <p className="text-sidebar-foreground">
                  {tSections('informationSharing.businessTransfers.content')}
                </p>
              </div>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  {tSections('dataSecurity.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                {tSections('dataSecurity.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                {(tSections.raw('dataSecurity.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  {tSections('yourRights.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                {tSections('yourRights.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                {(tSections.raw('yourRights.items') as Array<{label: string, text: string}>).map((item, idx) => (
                  <li key={idx}><strong>{item.label}</strong> {item.text}</li>
                ))}
              </ul>

              <div className="mt-4">
                <h3 className="text-lg font-semibold mb-2">{tSections('yourRights.dataDeletion.title')}</h3>
                <p className="text-sidebar-foreground mb-3">
                  {tSections('yourRights.dataDeletion.content1')}{' '}
                  <Link href={`/${locale}/data-deletion-request`} className="text-blue-600 hover:underline font-medium">{tSections('yourRights.dataDeletion.link')}</Link>
                  {' '}{tSections('yourRights.dataDeletion.content2')}
                </p>
                
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-3">
                  <h4 className="font-semibold text-blue-900 mb-2">{tSections('yourRights.dataDeletion.howToTitle')}</h4>
                  <ol className="list-decimal pl-6 space-y-2 text-blue-800 text-sm">
                    {(tSections.raw('yourRights.dataDeletion.steps') as string[]).map((step, idx) => (
                      <li key={idx}>
                        {idx === 0 ? (
                          <>
                            {step.split('Data Deletion Request page')[0]}
                            <Link href={`/${locale}/data-deletion-request`} className="text-blue-600 hover:underline font-medium">{tSections('yourRights.dataDeletion.link')}</Link>
                            {step.split('Data Deletion Request page')[1]}
                          </>
                        ) : (
                          step
                        )}
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 mb-3">
                  <h4 className="font-semibold text-yellow-900 mb-2">{tSections('yourRights.dataDeletion.whatGetsDeleted.title')}</h4>
                  <ul className="list-disc pl-6 space-y-1 text-yellow-800 text-sm">
                    {(tSections.raw('yourRights.dataDeletion.whatGetsDeleted.items') as string[]).map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                  <p className="text-yellow-800 text-sm mt-2">
                    <strong>{tSections('yourRights.dataDeletion.whatGetsDeleted.note')}</strong> {tSections('yourRights.dataDeletion.whatGetsDeleted.noteContent')}
                  </p>
                </div>

                <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
                  <h4 className="font-semibold text-gray-900 mb-2">{tSections('yourRights.dataDeletion.processing.title')}</h4>
                  <ul className="list-disc pl-6 space-y-1 text-gray-700 text-sm">
                    {(tSections.raw('yourRights.dataDeletion.processing.items') as string[]).map((item, idx) => (
                      <li key={idx}>
                        {idx === 3 ? (
                          <>
                            {item.split('Data Deletion Status page')[0]}
                            <Link href={`/${locale}/data-deletion-status`} className="text-blue-600 hover:underline">{item.split('Data Deletion Status page')[0].split('at our')[0]}at our{' '}
                            <span>{item.split('Data Deletion Status page')[0].split('at our')[1]}</span>
                            </Link>
                            {item.split('Data Deletion Status page')[1]}
                          </>
                        ) : (
                          item
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <p className="text-sidebar-foreground mt-4">
                {tSections('yourRights.contact')} <a href="mailto:hello@antwork.io" className="text-blue-600 hover:underline">hello@antwork.io</a>. 
                {' '}{tSections('yourRights.contactNote')}
              </p>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  {tSections('dataRetention.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                {tSections('dataRetention.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                {(tSections.raw('dataRetention.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>

              <p className="text-sidebar-foreground">
                {tSections('dataRetention.content1')}
              </p>
              <p className="text-sidebar-foreground mt-2">
                {tSections('dataRetention.content2')} <strong>{tSections('dataRetention.content3')}</strong>
              </p>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  {tSections('thirdPartyServices.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                {tSections('thirdPartyServices.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                {thirdPartyServices.map((service, idx) => (
                  <li key={idx}><strong>{service.name}</strong> <a href={service.url} className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">{service.linkText}</a></li>
                ))}
              </ul>
              <p className="text-sidebar-foreground mt-2">
                {tSections('thirdPartyServices.note')}
              </p>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  {tSections('internationalTransfers.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                {tSections('internationalTransfers.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                {(tSections.raw('internationalTransfers.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  {tSections('childrenPrivacy.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                {tSections('childrenPrivacy.content')}
              </p>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  {tSections('changes.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                {tSections('changes.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                {(tSections.raw('changes.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>

              <p className="text-sidebar-foreground">
                {tSections('changes.content')}
              </p>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  {tSections('legalEntity.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  {tSections('legalEntity.content')}
                </p>
                <div className="bg-gradient-to-r from-gray-50 to-gray-100 p-6 rounded-lg border border-gray-200">
                  <div className="space-y-3">
                    <div>
                      <p className="text-gray-700"><strong>{tSections('legalEntity.companyName')}</strong></p>
                      <p className="text-gray-700">{tSections('legalEntity.company')}</p>
                    </div>
                    <div>
                      <p className="text-gray-700"><strong>{tSections('legalEntity.address')}</strong></p>
                      <p className="text-gray-700">{tSections('legalEntity.addressLine1')}</p>
                      <p className="text-gray-700">{tSections('legalEntity.addressLine2')}</p>
                    </div>
                    <div>
                      <p className="text-gray-700"><strong>{tSections('legalEntity.taxId')}</strong></p>
                      <p className="text-gray-700">{tSections('legalEntity.taxIdValue')}</p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Mail className="w-6 h-6 text-palette-gold" />
                  {tSections('contact.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                {tSections('contact.intro')}
              </p>
              
              <div className="bg-gradient-to-r from-gray-50 to-gray-100 p-6 rounded-lg border border-gray-200">
                <div className="flex items-center gap-2 mb-3">
                  <Mail className="w-5 h-5 text-palette-gold" />
                  <h4 className="font-semibold text-palette-navy">{tSections('contact.contactTitle')}</h4>
                </div>
                <div className="space-y-2">
                  <p className="text-gray-700"><strong>{tSections('contact.generalInquiries')}</strong> <a href="mailto:hello@antwork.io" className="text-blue-600 hover:underline">hello@antwork.io</a></p>
                  <p className="text-gray-700"><strong>{tSections('contact.privacyConcerns')}</strong> <a href="mailto:hello@antwork.io" className="text-blue-600 hover:underline">hello@antwork.io</a></p>
                  <p className="text-gray-700"><strong>{tSections('contact.support')}</strong> <a href="mailto:hello@antwork.io" className="text-blue-600 hover:underline">hello@antwork.io</a></p>
                </div>
              </div>
            </CardContent>
            </Card>

          {/* Contact CTA */}
          <div className="mt-8 p-8 bg-gradient-to-br from-palette-navy to-blue-900 text-white rounded-lg shadow-lg">
            <div className="flex items-start gap-4">
              <div className="flex-shrink-0">
                <div className="w-12 h-12 bg-palette-gold/20 rounded-full flex items-center justify-center">
                  <Mail className="w-6 h-6 text-palette-gold" />
                </div>
              </div>
              <div className="flex-1">
                <h3 className="text-xl font-bold mb-2">{tSections('cta.title')}</h3>
                <p className="text-palette-cream/80 mb-4">
                  {tSections('cta.subtitle')}
                </p>
                <a 
                  href="mailto:hello@antwork.io" 
                  className="inline-flex items-center gap-2 bg-palette-navy text-white px-6 py-3 rounded-lg font-semibold hover:bg-palette-navy/90 transition-colors"
                >
                  <Mail className="w-4 h-4" />
                  {tSections('cta.button')}
                </a>
              </div>
            </div>
          </div>

          <div className="mt-6 p-6 bg-blue-50 border border-blue-200 rounded-lg">
            <div className="flex items-start gap-3">
              <Shield className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm text-blue-800 leading-relaxed">
                  <strong>{tSections('commitment.text')}</strong> {tSections('commitment.content')}
                </p>
              </div>
            </div>
          </div>
        </div>
        </div>
      </main>
      
      <Footer />
    </div>
  );
}
