import React from 'react';
import { Link } from '@/i18n/routing';
import Image from 'next/image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Shield, Lock, FileText, Globe, Users, Clock, Mail } from 'lucide-react';
import { setRequestLocale } from 'next-intl/server';
import { getMessages, createTranslator } from '@/lib/translations';
import { generatePageMetadata } from '@/lib/seo';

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
    en: 'Your privacy is our priority. Learn how Antwork protects your data, handles social media integrations, and ensures GDPR compliance. Understand your rights and how we use AI to generate personalized content.',
    es: 'Tu privacidad es nuestra prioridad. Aprende cómo Antwork protege tus datos, gestiona integraciones de redes sociales y garantiza el cumplimiento del RGPD. Entiende tus derechos y cómo usamos IA para generar contenido personalizado.',
  };
  
  return generatePageMetadata({
    locale,
    title: `${t('title')} - Antwork`,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/privacy',
  });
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
    { name: 'Threads:', url: 'https://www.threads.net/privacy', linkText: tSections('thirdPartyServices.services.7.link') },
    { name: 'TikTok:', url: 'https://www.tiktok.com/legal/privacy-policy', linkText: tSections('thirdPartyServices.services.8.link') },
    { name: 'Google Cloud (Gemini API):', url: 'https://policies.google.com/privacy', linkText: tSections('thirdPartyServices.services.9.link') },
    { name: 'Stripe:', url: 'https://stripe.com/privacy', linkText: tSections('thirdPartyServices.services.10.link') },
  ];

  return (
    <div className="min-h-screen bg-palette-dark flex flex-col"><main className="flex-1">
          {/* Hero Section */}
          <div className="bg-palette-dark text-palette-cream py-20 relative overflow-hidden flex items-center min-h-[400px]">
            {/* Ant decorations */}
            <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
              <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-10 transform -rotate-12 brightness-0 invert" />
              <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-8 transform rotate-45 brightness-0 invert" />
              <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-12 transform rotate-12 brightness-0 invert" />
              <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-10 transform -rotate-30 brightness-0 invert" />
              <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-8 transform rotate-20 brightness-0 invert" />
              <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-10 transform -rotate-15 brightness-0 invert" />
            </div>
            
            <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10 w-full">
              <div className="inline-flex items-center justify-center w-20 h-20 bg-palette-orange/20 rounded-full mb-6">
                <Shield className="w-10 h-10 text-palette-orange" />
              </div>
              <h1 className="text-4xl md:text-5xl font-bold mb-4 text-palette-cream">{t('title')}</h1>
              <p className="text-xl text-palette-cream/70 mb-4">
                {t('subtitle')}
              </p>
              <div className="flex items-center justify-center gap-4 text-sm text-palette-cream/70">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  <span>{t('lastUpdated')}: {new Date().toLocaleDateString(locale)}</span>
                </div>
                <Badge variant="outline" className="bg-palette-orange/10 text-palette-cream border-palette-orange/20">
                  Antwork
                </Badge>
              </div>
            </div>
          </div>

        {/* Content */}
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">

          <div className="space-y-6">
            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <FileText className="w-6 h-6 text-palette-orange" />
                  {tSections('introduction.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('introduction.content1')}
                </p>
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('introduction.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Globe className="w-6 h-6 text-palette-orange" />
                  {tSections('informationWeCollect.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <div>
                <h3 className="text-lg font-semibold mb-2 text-palette-cream">{tSections('informationWeCollect.personalInfo.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                  {(tSections.raw('informationWeCollect.personalInfo.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
              
              <div>
                <h3 className="text-lg font-semibold mb-2 text-palette-cream">{tSections('informationWeCollect.socialMediaInfo.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                  {(tSections.raw('informationWeCollect.socialMediaInfo.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2 text-palette-cream">{tSections('informationWeCollect.brandProfile.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                  {(tSections.raw('informationWeCollect.brandProfile.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2 text-palette-cream">{tSections('informationWeCollect.aiGenerated.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                  {(tSections.raw('informationWeCollect.aiGenerated.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2 text-palette-cream">{tSections('informationWeCollect.usageData.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                  {(tSections.raw('informationWeCollect.usageData.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>
            </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Lock className="w-6 h-6 text-palette-orange" />
                  {tSections('howWeUse.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-palette-cream/70 mb-4">
                {tSections('howWeUse.intro')}
              </p>

              <ul className="list-disc pl-6 space-y-2 text-palette-cream/70 mb-6">
                {(tSections.raw('howWeUse.items') as Array<{label: string, text: string}>).map((item, idx) => (
                  <li key={idx}><strong>{item.label}</strong> {item.text}</li>
                ))}
              </ul>

              <div className="bg-palette-dark-lighter/50 border-2 border-palette-cream/10 rounded-lg p-5 mb-6">
                <div className="flex items-start gap-3 mb-3">
                  <Lock className="w-6 h-6 text-palette-orange flex-shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-lg font-bold text-palette-cream mb-2">{tSections('howWeUse.socialMediaData.title')}</h3>
                    <p className="text-palette-cream/70 mb-3">
                      <strong>{tSections('howWeUse.socialMediaData.important')}</strong> {tSections('howWeUse.socialMediaData.content1')} <strong>{tSections('howWeUse.socialMediaData.exclusively')}</strong> {tSections('howWeUse.socialMediaData.content2')}
                    </p>
                    <ul className="list-disc pl-6 space-y-1 text-palette-cream/70 mb-3">
                      {(tSections.raw('howWeUse.socialMediaData.items') as string[]).map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                    <p className="text-palette-cream/70 font-semibold">
                      {tSections('howWeUse.socialMediaData.neverUsed')} <strong>{tSections('howWeUse.socialMediaData.never')}</strong> {tSections('howWeUse.socialMediaData.content3')}
                    </p>
                  </div>
                </div>
              </div>
            </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Users className="w-6 h-6 text-palette-orange" />
                  {tSections('informationSharing.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-palette-cream/70">
                {tSections('informationSharing.intro')}
              </p>
              
              <div>
                <h3 className="text-lg font-semibold mb-2 text-palette-cream">{tSections('informationSharing.serviceProviders.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                  {(tSections.raw('informationSharing.serviceProviders.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
                <p className="text-palette-cream/70 mt-2">
                  {tSections('informationSharing.serviceProviders.note')}
                </p>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2 text-palette-cream">{tSections('informationSharing.legalRequirements.title')}</h3>
                <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                  {(tSections.raw('informationSharing.legalRequirements.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2 text-palette-cream">{tSections('informationSharing.businessTransfers.title')}</h3>
                <p className="text-palette-cream/70">
                  {tSections('informationSharing.businessTransfers.content')}
                </p>
              </div>
            </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-orange" />
                  {tSections('dataSecurity.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-palette-cream/70">
                {tSections('dataSecurity.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                {(tSections.raw('dataSecurity.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-orange" />
                  {tSections('yourRights.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-palette-cream/70">
                {tSections('yourRights.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                {(tSections.raw('yourRights.items') as Array<{label: string, text: string}>).map((item, idx) => (
                  <li key={idx}><strong>{item.label}</strong> {item.text}</li>
                ))}
              </ul>

              <div className="mt-4">
                <h3 className="text-lg font-semibold mb-2 text-palette-cream">{tSections('yourRights.dataDeletion.title')}</h3>
                <p className="text-palette-cream/70 mb-3">
                  {tSections('yourRights.dataDeletion.content1')}{' '}
                  <Link href="/data-deletion-request" className="text-palette-orange hover:underline font-medium">{tSections('yourRights.dataDeletion.link')}</Link>
                  {' '}{tSections('yourRights.dataDeletion.content2')}
                </p>
                
                <div className="bg-palette-orange/10 border border-palette-orange/20 rounded-lg p-4 mb-3">
                  <h4 className="font-semibold text-palette-cream mb-2">{tSections('yourRights.dataDeletion.howToTitle')}</h4>
                  <ol className="list-decimal pl-6 space-y-2 text-palette-cream/70 text-sm">
                    {(tSections.raw('yourRights.dataDeletion.steps') as string[]).map((step, idx) => (
                      <li key={idx}>
                        {idx === 0 ? (
                          <>
                            {step.split('Data Deletion Request page')[0]}
                            <Link href="/data-deletion-request" className="text-palette-orange hover:underline font-medium">{tSections('yourRights.dataDeletion.link')}</Link>
                            {step.split('Data Deletion Request page')[1]}
                          </>
                        ) : (
                          step
                        )}
                      </li>
                    ))}
                  </ol>
                </div>

                <div className="bg-palette-orange/10 border border-palette-orange/20 rounded-lg p-4 mb-3">
                  <h4 className="font-semibold text-palette-cream mb-2">{tSections('yourRights.dataDeletion.whatGetsDeleted.title')}</h4>
                  <ul className="list-disc pl-6 space-y-1 text-palette-cream/70 text-sm">
                    {(tSections.raw('yourRights.dataDeletion.whatGetsDeleted.items') as string[]).map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                  <p className="text-palette-cream/70 text-sm mt-2">
                    <strong>{tSections('yourRights.dataDeletion.whatGetsDeleted.note')}</strong> {tSections('yourRights.dataDeletion.whatGetsDeleted.noteContent')}
                  </p>
                </div>

                <div className="bg-palette-dark-lighter/50 border border-palette-cream/10 rounded-lg p-4">
                  <h4 className="font-semibold text-palette-cream mb-2">{tSections('yourRights.dataDeletion.processing.title')}</h4>
                  <ul className="list-disc pl-6 space-y-1 text-palette-cream/70 text-sm">
                    {(tSections.raw('yourRights.dataDeletion.processing.items') as string[]).map((item, idx) => (
                      <li key={idx}>
                        {idx === 3 ? (
                          <>
                            {item.split('Data Deletion Status page')[0]}
                            <Link href="/data-deletion-status" className="text-palette-orange hover:underline">{item.split('Data Deletion Status page')[0].split('at our')[0]}at our{' '}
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

              <p className="text-palette-cream/70 mt-4">
                {tSections('yourRights.contact')} <a href="mailto:hello@antwork.io" className="text-palette-orange hover:underline">hello@antwork.io</a>. 
                {' '}{tSections('yourRights.contactNote')}
              </p>
            </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-orange" />
                  {tSections('dataRetention.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-palette-cream/70">
                {tSections('dataRetention.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                {(tSections.raw('dataRetention.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>

              <p className="text-palette-cream/70">
                {tSections('dataRetention.content1')}
              </p>
              <p className="text-palette-cream/70 mt-2">
                {tSections('dataRetention.content2')} <strong>{tSections('dataRetention.content3')}</strong>
              </p>
            </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-orange" />
                  {tSections('thirdPartyServices.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-palette-cream/70">
                {tSections('thirdPartyServices.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                {thirdPartyServices.map((service, idx) => (
                  <li key={idx}><strong>{service.name}</strong> <a href={service.url} className="text-palette-orange hover:underline" target="_blank" rel="noopener noreferrer">{service.linkText}</a></li>
                ))}
              </ul>
              <p className="text-palette-cream/70 mt-2">
                {tSections('thirdPartyServices.note')}
              </p>
            </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-orange" />
                  {tSections('internationalTransfers.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-palette-cream/70">
                {tSections('internationalTransfers.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                {(tSections.raw('internationalTransfers.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-orange" />
                  {tSections('childrenPrivacy.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-palette-cream/70">
                {tSections('childrenPrivacy.content')}
              </p>
            </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-orange" />
                  {tSections('changes.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-palette-cream/70">
                {tSections('changes.intro')}
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                {(tSections.raw('changes.items') as string[]).map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>

              <p className="text-palette-cream/70">
                {tSections('changes.content')}
              </p>
            </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-orange" />
                  {tSections('legalEntity.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('legalEntity.content')}
                </p>
                <div className="bg-gradient-to-r from-palette-dark-lighter to-palette-dark-lighter p-6 rounded-lg border border-palette-cream/10">
                  <div className="space-y-3">
                    <div>
                      <p className="text-palette-cream/70"><strong>{tSections('legalEntity.companyName')}</strong></p>
                      <p className="text-palette-cream/70">{tSections('legalEntity.company')}</p>
                    </div>
                    <div>
                      <p className="text-palette-cream/70"><strong>{tSections('legalEntity.address')}</strong></p>
                      <p className="text-palette-cream/70">{tSections('legalEntity.addressLine1')}</p>
                      <p className="text-palette-cream/70">{tSections('legalEntity.addressLine2')}</p>
                    </div>
                    <div>
                      <p className="text-palette-cream/70"><strong>{tSections('legalEntity.taxId')}</strong></p>
                      <p className="text-palette-cream/70">{tSections('legalEntity.taxIdValue')}</p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Mail className="w-6 h-6 text-palette-orange" />
                  {tSections('contact.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-palette-cream/70">
                {tSections('contact.intro')}
              </p>
              
              <div className="bg-gradient-to-r from-palette-dark-lighter to-palette-dark-lighter p-6 rounded-lg border border-palette-cream/10">
                <div className="flex items-center gap-2 mb-3">
                  <Mail className="w-5 h-5 text-palette-orange" />
                  <h4 className="font-semibold text-palette-cream">{tSections('contact.contactTitle')}</h4>
                </div>
                <div className="space-y-2">
                  <p className="text-palette-cream/70"><strong>{tSections('contact.generalInquiries')}</strong> <a href="mailto:hello@antwork.io" className="text-palette-orange hover:underline">hello@antwork.io</a></p>
                  <p className="text-palette-cream/70"><strong>{tSections('contact.privacyConcerns')}</strong> <a href="mailto:hello@antwork.io" className="text-palette-orange hover:underline">hello@antwork.io</a></p>
                  <p className="text-palette-cream/70"><strong>{tSections('contact.support')}</strong> <a href="mailto:hello@antwork.io" className="text-palette-orange hover:underline">hello@antwork.io</a></p>
                </div>
              </div>
            </CardContent>
            </Card>

          {/* Contact CTA */}
          <div className="mt-8 p-8 bg-gradient-to-br from-palette-dark to-palette-dark-lighter text-white rounded-lg shadow-lg">
            <div className="flex items-start gap-4">
              <div className="flex-shrink-0">
                <div className="w-12 h-12 bg-palette-orange/20 rounded-full flex items-center justify-center">
                  <Mail className="w-6 h-6 text-palette-orange" />
                </div>
              </div>
              <div className="flex-1">
                <h3 className="text-xl font-bold mb-2">{tSections('cta.title')}</h3>
                <p className="text-palette-cream/70 mb-4">
                  {tSections('cta.subtitle')}
                </p>
                <a 
                  href="mailto:hello@antwork.io" 
                  className="inline-flex items-center gap-2 bg-palette-navy text-white px-6 py-3 rounded-lg font-semibold hover:bg-palette-orange/90/90 transition-colors"
                >
                  <Mail className="w-4 h-4" />
                  {tSections('cta.button')}
                </a>
              </div>
            </div>
          </div>

          <div className="mt-6 p-6 bg-palette-orange/10 border border-palette-orange/20 rounded-lg">
            <div className="flex items-start gap-3">
              <Shield className="w-5 h-5 text-palette-orange flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm text-palette-cream/70 leading-relaxed">
                  <strong>{tSections('commitment.text')}</strong> {tSections('commitment.content')}
                </p>
              </div>
            </div>
          </div>
        </div>
        </div>
      </main></div>
  );
}
