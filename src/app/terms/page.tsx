import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { FileText, Shield, Scale, AlertCircle, Mail, Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

export const metadata = {
  title: 'Terms of Service - Antwork',
  description: 'Antwork Terms of Service - Legal terms and conditions for using our service',
};

export default function TermsPage() {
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
              <h1 className="text-4xl md:text-5xl font-bold mb-4 text-palette-navy">Terms of Service</h1>
              <p className="text-xl text-gray-700 mb-4">
                Please read these terms carefully before using our service.
              </p>
              <div className="flex items-center justify-center gap-4 text-sm text-gray-600">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4" />
                  <span>Last updated: {new Date().toLocaleDateString()}</span>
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
                  1. Acceptance of Terms
            </CardTitle>
          </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  By accessing and using {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} (&quot;the Service&quot;), 
                  you accept and agree to be bound by the terms and provision of this agreement. If you do not agree to these terms,
                  please do not use our Service.
                </p>
                <p className="text-gray-700 leading-relaxed">
                  These Terms of Service apply to all visitors, users, and others who access or use the Service.
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  2. Use License
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  Permission is granted to temporarily use the Service for personal or commercial purposes, subject to these terms. 
                  Under this license you may not:
                </p>
                <ul className="list-disc pl-6 space-y-2 text-gray-700">
                  <li>Modify or copy the materials without authorization</li>
                  <li>Use the materials for any unlawful purpose</li>
                  <li>Attempt to decompile or reverse engineer any software contained in the Service</li>
                  <li>Remove any copyright or other proprietary notations from the materials</li>
                  <li>Transfer the materials to another person or mirror the materials on any other server</li>
                  <li>Use the Service to spam, harass, or violate the rights of others</li>
                </ul>
                <p className="text-gray-700 leading-relaxed">
                  This license shall automatically terminate if you violate any of these restrictions.
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <AlertCircle className="w-6 h-6 text-palette-gold" />
                  3. Account Responsibilities
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  When you create an account with us, you must provide information that is accurate, complete, and current at all times. 
                  Failure to do so constitutes a breach of the Terms, which may result in immediate termination of your account.
                </p>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">You are responsible for:</h3>
                  <ul className="list-disc pl-6 space-y-2 text-gray-700">
                    <li>Safeguarding your password and any other credentials used to access the Service</li>
                    <li>All activities that occur under your account and any workspaces you own or manage</li>
                    <li>Notifying us immediately of any unauthorized access or security breaches</li>
                    <li>Ensuring your use of connected social media accounts complies with their terms of service</li>
                    <li>Reviewing and approving AI-generated content before it is published</li>
                    <li>Ensuring all content you create, schedule, or publish complies with applicable laws and platform policies</li>
                    <li>Maintaining the accuracy of your brand profile and knowledge base information</li>
                  </ul>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-gold" />
                  4. Service Usage and Limitations
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">Acceptable Use</h3>
                  <p className="text-gray-700 leading-relaxed mb-3">
                    You agree to use the Service only for lawful purposes and in accordance with these Terms. You agree not to:
                  </p>
                  <ul className="list-disc pl-6 space-y-2 text-gray-700">
                    <li>Post or transmit any content that is illegal, harmful, threatening, abusive, harassing, defamatory, vulgar, obscene, or otherwise objectionable</li>
                    <li>Impersonate any person or entity, or falsely state or misrepresent your affiliation with a person or entity</li>
                    <li>Use automated systems to access the Service in a manner that sends more request messages than a human can reasonably produce</li>
                    <li>Interfere with or disrupt the Service or servers or networks connected to the Service</li>
                  </ul>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">Usage Limits</h3>
                  <p className="text-gray-700 leading-relaxed">
                    Your use of the Service may be subject to limitations based on your subscription plan, including but not limited to:
                    number of social accounts, scheduled posts per month, AI credits per month, number of workspaces, storage limits, and API rate limits.
                  </p>
                  <p className="text-gray-700 leading-relaxed mt-2">
                    AI credits are consumed when you use AI-powered features such as content generation, campaign planning, and post optimization. 
                    Credits are calculated based on actual token usage from our AI models. Unused credits do not roll over to the next billing cycle unless otherwise specified.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  5. Intellectual Property
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">Our Content</h3>
                  <p className="text-gray-700 leading-relaxed">
                    The Service and its original content, features, and functionality are and will remain the exclusive property of 
                    {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} and its licensors. The Service is protected by copyright, trademark, 
                    and other laws.
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">Your Content</h3>
                  <p className="text-gray-700 leading-relaxed">
                    You retain all rights to the content you create and publish through the Service. By using the Service, you grant us a 
                    limited license to use, store, and process your content solely for the purpose of providing the Service to you.
                  </p>
                  <p className="text-gray-700 leading-relaxed mt-2">
                    This includes content you create manually, AI-generated content created using our AI features, brand profile information, 
                    knowledge base data, campaign information, and any media you upload. You are solely responsible for ensuring you have 
                    the rights to use and publish all content through the Service.
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">AI-Generated Content</h3>
                  <p className="text-gray-700 leading-relaxed">
                    Our Service includes AI-powered content generation features. AI-generated content is provided as-is and may require 
                    your review and editing before publication. You are responsible for reviewing, approving, and ensuring the accuracy 
                    and appropriateness of all AI-generated content before it is published to your social media accounts.
                  </p>
                  <p className="text-gray-700 leading-relaxed mt-2">
                    We do not guarantee the accuracy, completeness, or suitability of AI-generated content. You acknowledge that AI-generated 
                    content may contain errors, inaccuracies, or may not align with your brand voice or requirements. You are solely responsible 
                    for any content published through the Service, whether manually created or AI-generated.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <AlertCircle className="w-6 h-6 text-palette-gold" />
                  6. Disclaimers and Limitations
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">Service Availability</h3>
                  <p className="text-gray-700 leading-relaxed">
                    The Service is provided on an &apos;as is&apos; and &apos;as available&apos; basis. 
                    {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} makes no warranties, expressed or implied, including without limitation, 
                    implied warranties of merchantability, fitness for a particular purpose, or non-infringement.
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">Limitation of Liability</h3>
                  <p className="text-gray-700 leading-relaxed">
                    In no event shall {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} or its suppliers be liable for any damages 
                    (including, without limitation, damages for loss of data or profit, or due to business interruption) arising out of 
                    the use or inability to use the Service, even if we have been notified of the possibility of such damage.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-gold" />
                  7. Payments and Subscriptions
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">Billing</h3>
                  <p className="text-gray-700 leading-relaxed">
                    Certain features of the Service require payment. You agree to provide current, complete, and accurate purchase and 
                    account information. You agree to promptly update your account and payment information as needed.
                  </p>
                  <p className="text-gray-700 leading-relaxed mt-2">
                    Subscription plans include different limits for social accounts, scheduled posts, AI credits, and workspaces. 
                    Usage is tracked in real-time and displayed in your account dashboard. If you exceed your plan limits, certain 
                    features may be restricted until you upgrade your plan or your billing cycle renews.
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">AI Credits</h3>
                  <p className="text-gray-700 leading-relaxed">
                    AI credits are consumed when you use AI-powered features such as content generation and campaign planning. 
                    Credits are calculated based on actual token usage from our AI models. Unused credits do not roll over to the 
                    next billing cycle unless otherwise specified in your plan. Credits reset at the beginning of each billing cycle.
                  </p>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-palette-navy mb-2">Cancellation and Refunds</h3>
                  <p className="text-gray-700 leading-relaxed">
                    You may cancel your subscription at any time through your account settings. Refunds are handled on a case-by-case 
                    basis according to our refund policy. No refunds will be provided for partial subscription periods or unused AI credits.
                  </p>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <FileText className="w-6 h-6 text-palette-gold" />
                  8. Termination
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  We may terminate or suspend your account immediately, without prior notice or liability, for any reason whatsoever, 
                  including without limitation if you breach the Terms. Upon termination, your right to use the Service will immediately cease.
                </p>
                <p className="text-gray-700 leading-relaxed">
                  If you wish to terminate your account, you may simply discontinue using the Service or delete your account through your 
                  account settings.
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  9. Privacy Policy
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  Your privacy is important to us. Please review our <a href="/privacy" className="text-blue-600 hover:underline font-semibold">Privacy Policy</a>, 
                  which governs your use of the Service and explains how we collect, safeguard, and disclose information that results from your use of our Service.
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-gold" />
                  10. Social Media Platform Integration
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  Our Service integrates with multiple social media platforms including LinkedIn, X (Twitter), YouTube, Facebook, 
                  Instagram, Pinterest, Reddit, Threads, and TikTok. By connecting your social media accounts, you authorize us to:
                </p>
                <ul className="list-disc pl-6 space-y-2 text-gray-700">
                  <li>Access your account information and profile data</li>
                  <li>Publish content on your behalf according to your scheduled posts</li>
                  <li>Manage your social media presence as directed by you</li>
                </ul>
                <p className="text-gray-700 leading-relaxed mt-2">
                  You are responsible for ensuring your use of our Service complies with each platform&apos;s terms of service and 
                  community guidelines. We are not responsible for any actions taken by social media platforms that may affect your 
                  accounts or content.
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-gold" />
                  11. Changes to Terms
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  We reserve the right, at our sole discretion, to modify or replace these Terms at any time. We will provide notice of 
                  any material changes by posting the new Terms on this page and updating the &quot;Last updated&quot; date.
                </p>
                <p className="text-gray-700 leading-relaxed">
                  Your continued use of the Service after any changes constitutes acceptance of the new Terms. If you do not agree to the 
                  new terms, please stop using the Service.
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Scale className="w-6 h-6 text-palette-gold" />
                  12. Legal Entity Information
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  Antwork is operated by:
                </p>
                <div className="bg-gradient-to-r from-gray-50 to-gray-100 p-6 rounded-lg border border-gray-200">
                  <div className="space-y-3">
                    <div>
                      <p className="text-gray-700"><strong>Company Name:</strong></p>
                      <p className="text-gray-700">POLYNODE TECHNOLOGIES, SL</p>
                    </div>
                    <div>
                      <p className="text-gray-700"><strong>Registered Address:</strong></p>
                      <p className="text-gray-700">CL/GORDONIZ, 22 - 7</p>
                      <p className="text-gray-700">48012 BILBAO (BIZKAIA), Spain</p>
                    </div>
                    <div>
                      <p className="text-gray-700"><strong>Tax ID (CIF):</strong></p>
                      <p className="text-gray-700">ESB75994186</p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Mail className="w-6 h-6 text-palette-gold" />
                  13. Contact Information
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  If you have any questions about these Terms of Service, please contact us:
                </p>
                <div className="bg-gradient-to-r from-gray-50 to-gray-100 p-6 rounded-lg border border-gray-200">
                  <div className="flex items-center gap-2 mb-3">
                    <Mail className="w-5 h-5 text-palette-gold" />
                    <h4 className="font-semibold text-palette-navy">Get in Touch</h4>
                  </div>
                  <div className="space-y-2">
                    <p className="text-gray-700"><strong>Email:</strong> <a href="mailto:hello@antwork.io" className="text-blue-600 hover:underline">hello@antwork.io</a></p>
                    <p className="text-gray-700"><strong>Website:</strong> <a href="https://antwork.io" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">antwork.io</a></p>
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
                  <h3 className="text-xl font-bold mb-2">Questions About Our Terms?</h3>
                  <p className="text-palette-cream/80 mb-4">
                    We&apos;re here to clarify. Reach out to our team anytime.
                  </p>
                  <a 
                    href="mailto:hello@antwork.io" 
                    className="inline-flex items-center gap-2 bg-palette-gold text-palette-navy px-6 py-3 rounded-lg font-semibold hover:bg-palette-gold/90 transition-colors"
                  >
                    <Mail className="w-4 h-4" />
                    Contact Us
                  </a>
                </div>
              </div>
            </div>

            <div className="mt-6 p-6 bg-blue-50 border border-blue-200 rounded-lg">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm text-blue-800 leading-relaxed">
                    <strong>Important:</strong> These Terms of Service constitute a legally binding agreement between you and Antwork. 
                    By using our Service, you acknowledge that you have read, understood, and agree to be bound by these terms.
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
