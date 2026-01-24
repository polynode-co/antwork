import React from 'react';
import { Link } from '@/i18n/routing';
import Image from 'next/image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { FileText, Shield, Scale, AlertCircle, Mail, Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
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
  const t = createTranslator(messages, 'terms');
  
  const descriptions = {
    en: 'Please read these terms carefully before using Antwork. Understand your rights, responsibilities, and our service usage policies for AI-powered social media automation.',
    es: 'Por favor lee estos términos cuidadosamente antes de usar Antwork. Entiende tus derechos, responsabilidades y nuestras políticas de uso del servicio para automatización de redes sociales con IA.',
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
                <Scale className="w-10 h-10 text-palette-orange" />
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
                  {tSections('acceptance.title')}
            </CardTitle>
          </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('acceptance.content1', { appName })}
                </p>
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('acceptance.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-orange" />
                  {tSections('useLicense.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('useLicense.content1')}
                </p>
                <ul className="list-disc pl-6 space-y-2 text-palette-cream/70">
                  {(tSections.raw('useLicense.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('useLicense.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <AlertCircle className="w-6 h-6 text-palette-orange" />
                  {tSections('accountResponsibilities.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('accountResponsibilities.content')}
                </p>
                <div>
                  <h3 className="text-lg font-semibold text-palette-cream mb-2">{tSections('accountResponsibilities.responsibleFor')}</h3>
                  <ul className="list-disc pl-6 space-y-2 text-palette-cream/70">
                    {(tSections.raw('accountResponsibilities.items') as string[]).map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-orange" />
                  {tSections('serviceUsage.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-cream mb-2">{tSections('serviceUsage.acceptableUse.title')}</h3>
                  <p className="text-palette-cream/70 leading-relaxed mb-3">
                    {tSections('serviceUsage.acceptableUse.content')}
                  </p>
                  <ul className="list-disc pl-6 space-y-2 text-palette-cream/70">
                    {(tSections.raw('serviceUsage.acceptableUse.items') as string[]).map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-cream mb-2">{tSections('serviceUsage.usageLimits.title')}</h3>
                  <p className="text-palette-cream/70 leading-relaxed">
                    {tSections('serviceUsage.usageLimits.content1')}
                  </p>
                  <p className="text-palette-cream/70 leading-relaxed mt-2">
                    {tSections('serviceUsage.usageLimits.content2')}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-orange" />
                  {tSections('intellectualProperty.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-cream mb-2">{tSections('intellectualProperty.ourContent.title')}</h3>
                  <p className="text-palette-cream/70 leading-relaxed">
                    {tSections('intellectualProperty.ourContent.content', { appName })}
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-cream mb-2">{tSections('intellectualProperty.yourContent.title')}</h3>
                  <p className="text-palette-cream/70 leading-relaxed">
                    {tSections('intellectualProperty.yourContent.content1')}
                  </p>
                  <p className="text-palette-cream/70 leading-relaxed mt-2">
                    {tSections('intellectualProperty.yourContent.content2')}
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-cream mb-2">{tSections('intellectualProperty.aiGenerated.title')}</h3>
                  <p className="text-palette-cream/70 leading-relaxed">
                    {tSections('intellectualProperty.aiGenerated.content1')}
                  </p>
                  <p className="text-palette-cream/70 leading-relaxed mt-2">
                    {tSections('intellectualProperty.aiGenerated.content2')}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <AlertCircle className="w-6 h-6 text-palette-orange" />
                  {tSections('disclaimers.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-cream mb-2">{tSections('disclaimers.serviceAvailability.title')}</h3>
                  <p className="text-palette-cream/70 leading-relaxed">
                    {tSections('disclaimers.serviceAvailability.content', { appName })}
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-cream mb-2">{tSections('disclaimers.limitationOfLiability.title')}</h3>
                  <p className="text-palette-cream/70 leading-relaxed">
                    {tSections('disclaimers.limitationOfLiability.content', { appName })}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-orange" />
                  {tSections('payments.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-cream mb-2">{tSections('payments.billing.title')}</h3>
                  <p className="text-palette-cream/70 leading-relaxed">
                    {tSections('payments.billing.content1')}
                  </p>
                  <p className="text-palette-cream/70 leading-relaxed mt-2">
                    {tSections('payments.billing.content2')}
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-cream mb-2">{tSections('payments.aiCredits.title')}</h3>
                  <p className="text-palette-cream/70 leading-relaxed">
                    {tSections('payments.aiCredits.content')}
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-cream mb-2">{tSections('payments.cancellation.title')}</h3>
                  <p className="text-palette-cream/70 leading-relaxed">
                    {tSections('payments.cancellation.content')}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <FileText className="w-6 h-6 text-palette-orange" />
                  {tSections('termination.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('termination.content1')}
                </p>
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('termination.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-orange" />
                  {tSections('privacyPolicy.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('privacyPolicy.content')}{' '}
                  <Link href="/privacy" className="text-palette-orange hover:underline font-semibold">{tSections('privacyPolicy.link')}</Link>,{' '}
                  {tSections('privacyPolicy.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-orange" />
                  {tSections('socialMediaIntegration.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('socialMediaIntegration.content1')}
                </p>
                <ul className="list-disc pl-6 space-y-2 text-palette-cream/70">
                  {(tSections.raw('socialMediaIntegration.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
                <p className="text-palette-cream/70 leading-relaxed mt-2">
                  {tSections('socialMediaIntegration.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-orange" />
                  {tSections('changes.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('changes.content1')}
                </p>
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('changes.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-palette-dark-lighter">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-orange" />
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
                <p className="text-palette-cream/70 leading-relaxed">
                  {tSections('contact.intro')}
                </p>
                <div className="bg-gradient-to-r from-palette-dark-lighter to-palette-dark-lighter p-6 rounded-lg border border-palette-cream/10">
                  <div className="flex items-center gap-2 mb-3">
                    <Mail className="w-5 h-5 text-palette-orange" />
                    <h4 className="font-semibold text-palette-cream">{tSections('contact.getInTouch')}</h4>
                  </div>
                  <div className="space-y-2">
                    <p className="text-palette-cream/70"><strong>{tSections('contact.email')}</strong> <a href="mailto:hello@antwork.io" className="text-palette-orange hover:underline">hello@antwork.io</a></p>
                    <p className="text-palette-cream/70"><strong>{tSections('contact.website')}</strong> <a href="https://antwork.io" className="text-palette-orange hover:underline" target="_blank" rel="noopener noreferrer">antwork.io</a></p>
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
                  <p className="text-palette-cream/80 mb-4">
                    {tSections('cta.subtitle')}
                  </p>
                  <a 
                    href="mailto:hello@antwork.io" 
                    className="inline-flex items-center gap-2 bg-palette-orange text-white px-6 py-3 rounded-lg font-semibold hover:bg-palette-orange/90 transition-colors"
                  >
                    <Mail className="w-4 h-4" />
                    {tSections('cta.button')}
                  </a>
                </div>
              </div>
            </div>

            <div className="mt-6 p-6 bg-palette-orange/10 border border-palette-orange/20 rounded-lg">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-palette-orange flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm text-palette-cream/80 leading-relaxed">
                    <strong>{tSections('important.text')}</strong> {tSections('important.content')}
                  </p>
                </div>
              </div>
            </div>
          </div>
      </div>
      </main></div>
  );
}
