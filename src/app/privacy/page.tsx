import React from 'react';
import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { Shield, Lock, FileText, Globe, Users, Clock, Mail } from 'lucide-react';

export const metadata = {
  title: 'Privacy Policy - Antwork',
  description: 'Antwork Privacy Policy - How we collect, use, and protect your data',
};

export default function PrivacyPolicyPage() {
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
              <h1 className="text-4xl md:text-5xl font-bold mb-4 text-palette-navy">Privacy Policy</h1>
              <p className="text-xl text-gray-700 mb-4">
                Your privacy is our priority. Learn how we protect your data.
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
                  1. Introduction
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-gray-700 leading-relaxed">
                  Antwork (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;) is committed to protecting your privacy. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our social media management platform.
                </p>
                <p className="text-gray-700 leading-relaxed">
                  By using Antwork, you agree to the collection and use of information in accordance with this policy.
                </p>
              </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Globe className="w-6 h-6 text-palette-gold" />
                  2. Information We Collect
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <div>
                <h3 className="text-lg font-semibold mb-2">2.1 Personal Information</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Name and email address</li>
                  <li>Profile information and preferences</li>
                  <li>Payment and billing information (processed securely through Stripe)</li>
                  <li>Account credentials and authentication data</li>
                </ul>
              </div>
              
              <div>
                <h3 className="text-lg font-semibold mb-2">2.2 Social Media Account Information</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Social media account credentials for LinkedIn, X (Twitter), YouTube, Facebook, Instagram, Pinterest, Reddit, Threads, and TikTok</li>
                  <li>Access tokens for social media platforms (encrypted and securely stored)</li>
                  <li>Social media profile information (name, handle, profile images)</li>
                  <li>Content you create, schedule, or publish through our platform</li>
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">2.3 Brand Profile and Knowledge Base Data</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Brand identity information (brand name, tagline, mission, values, tone of voice)</li>
                  <li>Target audience demographics and psychographics</li>
                  <li>Content guidelines and brand preferences</li>
                  <li>Branding assets (logos, colors, fonts, typography)</li>
                  <li>Knowledge base content (products, case studies, metrics, recent news, content assets)</li>
                  <li>Campaign information and settings</li>
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">2.4 AI-Generated Content and Usage Data</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>AI-generated content created using our AI features</li>
                  <li>AI credit usage and token consumption data</li>
                  <li>Content generation requests and prompts</li>
                  <li>Campaign planning data and post scheduling information</li>
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">2.5 Usage Data</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Platform usage patterns and analytics</li>
                  <li>Device information and IP addresses</li>
                  <li>Browser type and version</li>
                  <li>Log files and error reports</li>
                  <li>Workspace and team collaboration data</li>
                  <li>Media uploads and storage usage</li>
                </ul>
              </div>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Lock className="w-6 h-6 text-palette-gold" />
                  3. How We Use Your Information
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <div>
                <h3 className="text-lg font-semibold mb-2">3.1 Service Provision</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Provide and maintain our social media management services</li>
                  <li>Schedule and publish content to your connected social media accounts</li>
                  <li>Generate AI-powered content using your brand profile and knowledge base data</li>
                  <li>Create and manage campaigns with automated post generation</li>
                  <li>Provide analytics and performance insights</li>
                  <li>Store and manage your brand profile, knowledge base, and media assets</li>
                  <li>Enable workspace collaboration and team management features</li>
                </ul>
                <p className="text-sidebar-foreground mt-3">
                  <strong>Social Media Platform Data:</strong> When you connect your social media accounts (including but not limited to LinkedIn, X/Twitter, YouTube, Facebook, Instagram, Pinterest, Reddit, Threads, and TikTok) to Antwork, we use the data from these platforms solely to provide and improve user-facing features of our application, such as publishing content, managing your accounts, and providing analytics. We do not use social media platform data for advertising, selling to data brokers, training AI models, or any other purpose beyond providing or improving our application&apos;s functionality.
                </p>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">3.2 Communication</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Send service-related notifications and updates</li>
                  <li>Respond to your inquiries and support requests</li>
                  <li>Send marketing communications (with your consent, using only your Antwork account information, not social media platform data)</li>
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">3.3 AI Content Generation</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Process your brand profile and knowledge base data to generate personalized content</li>
                  <li>Use your brand profile data stored in our database to generate AI content</li>
                  <li>Track AI credit usage based on actual token consumption from AI models</li>
                  <li>Store AI-generated content for your review and approval before publishing</li>
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">3.4 Platform Improvement</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Analyze usage patterns to improve our services</li>
                  <li>Develop new features and functionality</li>
                  <li>Ensure platform security and prevent fraud</li>
                </ul>
              </div>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Users className="w-6 h-6 text-palette-gold" />
                  4. Information Sharing and Disclosure
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                We do not sell, trade, or rent your personal information to third parties. We may share your information only in the following circumstances:
              </p>
              
              <div>
                <h3 className="text-lg font-semibold mb-2">4.1 Service Providers</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Google Cloud Platform (hosting, infrastructure, and Cloud Tasks for scheduled publishing)</li>
                  <li>Firebase (authentication and database)</li>
                  <li>Google Gemini API (AI content generation)</li>
                  <li>Stripe (payment processing)</li>
                  <li>Social media platforms (LinkedIn, X, YouTube, Facebook, Instagram, Pinterest, Reddit, Threads, and TikTok APIs)</li>
                </ul>
                <p className="text-sidebar-foreground mt-2">
                  When we use third-party AI services, your brand profile data is sent to these services to generate personalized content. 
                  We ensure that data is processed securely and in accordance with our privacy commitments.
                </p>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">4.2 Legal Requirements</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Comply with legal obligations or court orders</li>
                  <li>Protect our rights, property, or safety</li>
                  <li>Prevent fraud or security threats</li>
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">4.3 Business Transfers</h3>
                <p className="text-sidebar-foreground">
                  In the event of a merger, acquisition, or sale of assets, your information may be transferred as part of the transaction. However, social media platform data will only be transferred in compliance with the applicable platform&apos;s policies and user consent requirements.
                </p>
              </div>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  5. Data Security
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                We implement appropriate technical and organizational measures to protect your personal information:
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                <li>Encryption of sensitive data in transit and at rest</li>
                <li>Secure authentication and access controls</li>
                <li>Regular security audits and monitoring</li>
                <li>Compliance with industry security standards</li>
                <li>Secure cloud infrastructure through Google Cloud Platform</li>
                <li>Encrypted storage of OAuth tokens and social media credentials</li>
                <li>Access controls for workspace and team collaboration features</li>
              </ul>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  6. Your Rights and Choices
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                You have the following rights regarding your personal information:
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                <li><strong>Access:</strong> Request a copy of your personal information, brand profile data, and usage statistics</li>
                <li><strong>Correction:</strong> Update or correct inaccurate information, including brand profile and knowledge base data</li>
                <li><strong>Deletion:</strong> Request deletion of your personal information, brand profile, and associated content</li>
                <li><strong>Portability:</strong> Export your data in a portable format, including posts, campaigns, and brand information</li>
                <li><strong>Opt-out:</strong> Unsubscribe from marketing communications</li>
                <li><strong>Account Deletion:</strong> Delete your Antwork account and associated data, including workspaces, campaigns, and posts</li>
                <li><strong>Disconnect Social Accounts:</strong> Remove social media account connections at any time through your account settings</li>
              </ul>

              <div className="mt-4">
                <h3 className="text-lg font-semibold mb-2">6.1 Data Deletion Request</h3>
                <p className="text-sidebar-foreground mb-3">
                  You have the right to request deletion of your social media account data stored in Antwork. We provide a dedicated 
                  <Link href="/data-deletion-request" className="text-blue-600 hover:underline font-medium"> Data Deletion Request page</Link> 
                  {' '}that allows you to request deletion of your connected social media account data.
                </p>
                
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mb-3">
                  <h4 className="font-semibold text-blue-900 mb-2">How to Request Data Deletion:</h4>
                  <ol className="list-decimal pl-6 space-y-2 text-blue-800 text-sm">
                    <li>Visit our <Link href="/data-deletion-request" className="text-blue-600 hover:underline font-medium">Data Deletion Request page</Link></li>
                    <li>Enter the email address associated with your Antwork account</li>
                    <li>Check your email inbox for a verification link</li>
                    <li>Click the verification link to confirm your deletion request</li>
                    <li>You will receive a confirmation code to track your request status</li>
                  </ol>
                </div>

                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4 mb-3">
                  <h4 className="font-semibold text-yellow-900 mb-2">What Gets Deleted:</h4>
                  <ul className="list-disc pl-6 space-y-1 text-yellow-800 text-sm">
                    <li>All stored social account connections (Facebook, Instagram, Threads, LinkedIn, X, YouTube, etc.)</li>
                    <li>Authentication tokens and access tokens</li>
                    <li>Any cached content from these platforms</li>
                  </ul>
                  <p className="text-yellow-800 text-sm mt-2">
                    <strong>Note:</strong> Your AntWork account and other data (workspaces, posts, campaigns) will not be affected. 
                    Only social media account connections will be removed.
                  </p>
                </div>

                <div className="bg-gray-50 border border-gray-200 rounded-lg p-4">
                  <h4 className="font-semibold text-gray-900 mb-2">Request Processing:</h4>
                  <ul className="list-disc pl-6 space-y-1 text-gray-700 text-sm">
                    <li>Deletion requests are reviewed manually by our team to prevent unintended deletions</li>
                    <li>Processing typically takes 24-48 hours after review</li>
                    <li>You will receive an email confirmation once deletion is complete</li>
                    <li>You can check the status of your request using your confirmation code at our <Link href="/data-deletion-status" className="text-blue-600 hover:underline">Data Deletion Status page</Link></li>
                  </ul>
                </div>
              </div>

              <p className="text-sidebar-foreground mt-4">
                To exercise these rights or for other privacy-related requests, please contact us at <a href="mailto:hello@antwork.io" className="text-blue-600 hover:underline">hello@antwork.io</a>. 
                You can also manage many of these settings directly through your account dashboard.
              </p>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  7. Data Retention
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                We retain your personal information for as long as necessary to:
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                <li>Provide our services to you</li>
                <li>Comply with legal obligations</li>
                <li>Resolve disputes and enforce agreements</li>
                <li>Improve our services and user experience</li>
              </ul>

              <p className="text-sidebar-foreground">
                When you delete your account, we will delete your personal information, brand profile data, knowledge base content, 
                campaigns, and scheduled posts within 30 days, except where retention is required by law. Published posts on social 
                media platforms will remain on those platforms unless you delete them directly through the platform.
              </p>
              <p className="text-sidebar-foreground mt-2">
                AI-generated content and usage statistics may be retained in aggregated, anonymized form for platform improvement purposes, 
                but will not be associated with your personal information. <strong>Social media platform data (including Google/YouTube user data) is never used for AI model training or improvement purposes.</strong>
              </p>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  8. Third-Party Services
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                Our platform integrates with third-party services. Please review their privacy policies:
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                <li><strong>LinkedIn:</strong> <a href="https://www.linkedin.com/legal/privacy-policy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">LinkedIn Privacy Policy</a></li>
                <li><strong>X (Twitter):</strong> <a href="https://twitter.com/privacy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">X Privacy Policy</a></li>
                <li><strong>YouTube:</strong> <a href="https://policies.google.com/privacy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">Google Privacy Policy</a></li>
                <li><strong>Facebook:</strong> <a href="https://www.facebook.com/privacy/" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">Facebook Privacy Policy</a></li>
                <li><strong>Instagram:</strong> <a href="https://privacycenter.instagram.com/policy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">Instagram Privacy Policy</a></li>
                <li><strong>Pinterest:</strong> <a href="https://policy.pinterest.com/privacy-policy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">Pinterest Privacy Policy</a></li>
                <li><strong>Reddit:</strong> <a href="https://www.reddit.com/policies/privacy-policy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">Reddit Privacy Policy</a></li>
                <li><strong>Threads:</strong> <a href="https://www.threads.net/privacy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">Threads Privacy Policy</a></li>
                <li><strong>TikTok:</strong> <a href="https://www.tiktok.com/legal/privacy-policy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">TikTok Privacy Policy</a></li>
                <li><strong>Google Cloud (Gemini API):</strong> <a href="https://policies.google.com/privacy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">Google Privacy Policy</a></li>
                <li><strong>Stripe:</strong> <a href="https://stripe.com/privacy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">Stripe Privacy Policy</a></li>
              </ul>
              <p className="text-sidebar-foreground mt-2">
                When you use our AI content generation features, your brand profile data is processed by Google Gemini API. 
                Please review Google&apos;s privacy policy to understand how they handle your data.
              </p>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  9. International Data Transfers
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                Your information may be transferred to and processed in countries other than your own. We ensure appropriate safeguards are in place for such transfers, including:
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                <li>Standard contractual clauses</li>
                <li>Adequacy decisions by relevant authorities</li>
                <li>Certification schemes and codes of conduct</li>
              </ul>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  10. Children&apos;s Privacy
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                Antwork is not intended for children under 13 years of age. We do not knowingly collect personal information from children under 13. If you are a parent or guardian and believe your child has provided us with personal information, please contact us immediately.
              </p>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
                  11. Changes to This Privacy Policy
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
              <p className="text-sidebar-foreground">
                We may update this Privacy Policy from time to time. We will notify you of any changes by:
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                <li>Posting the new Privacy Policy on this page</li>
                <li>Sending you an email notification</li>
                <li>Displaying a notice in our platform</li>
              </ul>

              <p className="text-sidebar-foreground">
                Your continued use of Antwork after any changes constitutes acceptance of the updated Privacy Policy.
              </p>
            </CardContent>
            </Card>

            <Card className="border-gray-300 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-white">
                <CardTitle className="text-palette-navy flex items-center gap-3">
                  <Shield className="w-6 h-6 text-palette-gold" />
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
              <p className="text-sidebar-foreground">
                If you have any questions about this Privacy Policy or our data practices, please contact us:
              </p>
              
              <div className="bg-gradient-to-r from-gray-50 to-gray-100 p-6 rounded-lg border border-gray-200">
                <div className="flex items-center gap-2 mb-3">
                  <Mail className="w-5 h-5 text-palette-gold" />
                  <h4 className="font-semibold text-palette-navy">Contact Information</h4>
                </div>
                <div className="space-y-2">
                  <p className="text-gray-700"><strong>General Inquiries:</strong> <a href="mailto:hello@antwork.io" className="text-blue-600 hover:underline">hello@antwork.io</a></p>
                  <p className="text-gray-700"><strong>Privacy Concerns:</strong> <a href="mailto:hello@antwork.io" className="text-blue-600 hover:underline">hello@antwork.io</a></p>
                  <p className="text-gray-700"><strong>Support:</strong> <a href="mailto:hello@antwork.io" className="text-blue-600 hover:underline">hello@antwork.io</a></p>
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
                <h3 className="text-xl font-bold mb-2">Questions About Your Privacy?</h3>
                <p className="text-palette-cream/80 mb-4">
                  We&apos;re here to help. Contact our team anytime.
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
              <Shield className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm text-blue-800 leading-relaxed">
                  <strong>Privacy Commitment:</strong> This Privacy Policy is effective as of the date listed above and applies to all users of Antwork. 
                  We are committed to transparency and protecting your privacy rights under GDPR, CCPA, and other applicable regulations.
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
