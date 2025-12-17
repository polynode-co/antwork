import React from 'react';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { FileText, Shield, Scale, AlertCircle, Mail, Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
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
  const t = createTranslator(messages, 'terms');
  
  return {
    title: `${t('title')} - Antwork`,
    description: t('subtitle'),
  };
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
                <Scale className="w-10 h-10 text-palette-gold" />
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
                  {tSections('acceptance.title')}
            </CardTitle>
          </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  {tSections('acceptance.content1', { appName })}
                </p>
                <p className="text-gray-700 leading-relaxed">
                  {tSections('acceptance.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  {tSections('useLicense.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  {tSections('useLicense.content1')}
                </p>
                <ul className="list-disc pl-6 space-y-2 text-gray-700">
                  {(tSections.raw('useLicense.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
                <p className="text-gray-700 leading-relaxed">
                  {tSections('useLicense.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <AlertCircle className="w-6 h-6 text-palette-gold" />
                  {tSections('accountResponsibilities.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  {tSections('accountResponsibilities.content')}
                </p>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">{tSections('accountResponsibilities.responsibleFor')}</h3>
                  <ul className="list-disc pl-6 space-y-2 text-gray-700">
                    {(tSections.raw('accountResponsibilities.items') as string[]).map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-gold" />
                  {tSections('serviceUsage.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">{tSections('serviceUsage.acceptableUse.title')}</h3>
                  <p className="text-gray-700 leading-relaxed mb-3">
                    {tSections('serviceUsage.acceptableUse.content')}
                  </p>
                  <ul className="list-disc pl-6 space-y-2 text-gray-700">
                    {(tSections.raw('serviceUsage.acceptableUse.items') as string[]).map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">{tSections('serviceUsage.usageLimits.title')}</h3>
                  <p className="text-gray-700 leading-relaxed">
                    {tSections('serviceUsage.usageLimits.content1')}
                  </p>
                  <p className="text-gray-700 leading-relaxed mt-2">
                    {tSections('serviceUsage.usageLimits.content2')}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  {tSections('intellectualProperty.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">{tSections('intellectualProperty.ourContent.title')}</h3>
                  <p className="text-gray-700 leading-relaxed">
                    {tSections('intellectualProperty.ourContent.content', { appName })}
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">{tSections('intellectualProperty.yourContent.title')}</h3>
                  <p className="text-gray-700 leading-relaxed">
                    {tSections('intellectualProperty.yourContent.content1')}
                  </p>
                  <p className="text-gray-700 leading-relaxed mt-2">
                    {tSections('intellectualProperty.yourContent.content2')}
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">{tSections('intellectualProperty.aiGenerated.title')}</h3>
                  <p className="text-gray-700 leading-relaxed">
                    {tSections('intellectualProperty.aiGenerated.content1')}
                  </p>
                  <p className="text-gray-700 leading-relaxed mt-2">
                    {tSections('intellectualProperty.aiGenerated.content2')}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <AlertCircle className="w-6 h-6 text-palette-gold" />
                  {tSections('disclaimers.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">{tSections('disclaimers.serviceAvailability.title')}</h3>
                  <p className="text-gray-700 leading-relaxed">
                    {tSections('disclaimers.serviceAvailability.content', { appName })}
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">{tSections('disclaimers.limitationOfLiability.title')}</h3>
                  <p className="text-gray-700 leading-relaxed">
                    {tSections('disclaimers.limitationOfLiability.content', { appName })}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-gold" />
                  {tSections('payments.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">{tSections('payments.billing.title')}</h3>
                  <p className="text-gray-700 leading-relaxed">
                    {tSections('payments.billing.content1')}
                  </p>
                  <p className="text-gray-700 leading-relaxed mt-2">
                    {tSections('payments.billing.content2')}
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">{tSections('payments.aiCredits.title')}</h3>
                  <p className="text-gray-700 leading-relaxed">
                    {tSections('payments.aiCredits.content')}
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">{tSections('payments.cancellation.title')}</h3>
                  <p className="text-gray-700 leading-relaxed">
                    {tSections('payments.cancellation.content')}
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <FileText className="w-6 h-6 text-palette-gold" />
                  {tSections('termination.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  {tSections('termination.content1')}
                </p>
                <p className="text-gray-700 leading-relaxed">
                  {tSections('termination.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  {tSections('privacyPolicy.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  {tSections('privacyPolicy.content')}{' '}
                  <Link href={`/${locale}/privacy`} className="text-blue-600 hover:underline font-semibold">{tSections('privacyPolicy.link')}</Link>,{' '}
                  {tSections('privacyPolicy.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-gold" />
                  {tSections('socialMediaIntegration.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  {tSections('socialMediaIntegration.content1')}
                </p>
                <ul className="list-disc pl-6 space-y-2 text-gray-700">
                  {(tSections.raw('socialMediaIntegration.items') as string[]).map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
                <p className="text-gray-700 leading-relaxed mt-2">
                  {tSections('socialMediaIntegration.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-gold" />
                  {tSections('changes.title')}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  {tSections('changes.content1')}
                </p>
                <p className="text-gray-700 leading-relaxed">
                  {tSections('changes.content2')}
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-gold" />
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
                <p className="text-gray-700 leading-relaxed">
                  {tSections('contact.intro')}
                </p>
                <div className="bg-gradient-to-r from-gray-50 to-gray-100 p-6 rounded-lg border border-gray-200">
                  <div className="flex items-center gap-2 mb-3">
                    <Mail className="w-5 h-5 text-palette-gold" />
                    <h4 className="font-semibold text-palette-navy">{tSections('contact.getInTouch')}</h4>
                  </div>
                  <div className="space-y-2">
                    <p className="text-gray-700"><strong>{tSections('contact.email')}</strong> <a href="mailto:hello@antwork.io" className="text-blue-600 hover:underline">hello@antwork.io</a></p>
                    <p className="text-gray-700"><strong>{tSections('contact.website')}</strong> <a href="https://antwork.io" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">antwork.io</a></p>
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
                <AlertCircle className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm text-blue-800 leading-relaxed">
                    <strong>{tSections('important.text')}</strong> {tSections('important.content')}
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
