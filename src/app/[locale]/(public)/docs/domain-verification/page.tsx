import React from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Header } from '@/components/layout/header';
import { Footer } from '@/components/layout/footer';
import { Shield, Globe, Mail, CheckCircle2, Clock, AlertCircle, Code, BookOpen, ArrowLeft } from 'lucide-react';
import { setRequestLocale } from 'next-intl/server';
import { generatePageMetadata } from '@/lib/seo';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  return generatePageMetadata({
    locale,
    title: 'Domain Verification for Vertex AI Search - Technical Documentation',
    description: 'Complete guide to domain verification for Vertex AI Search datastores. Learn how verification works, why it\'s required, and how to complete the process.',
    path: '/docs/domain-verification',
  });
}

export default async function DomainVerificationDocsPage({
  params,
}: {
  params: Promise<{ locale: string }>
}) {
  const { locale } = await params;
  setRequestLocale(locale);

  return (
    <div className="min-h-screen bg-[#222222] flex flex-col">
      <Header />
      
      <main className="flex-1">
        {/* Hero Section */}
        <div className="bg-[#222222] text-palette-cream py-20 relative overflow-hidden flex items-center min-h-[400px]">
          {/* Ant decorations */}
          <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
            <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-10 transform -rotate-12 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-8 transform rotate-45 brightness-0 invert" />
            <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-12 transform rotate-12 brightness-0 invert" />
          </div>
          
          <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center relative z-10 w-full">
            <div className="inline-flex items-center justify-center w-20 h-20 bg-[#ff6d1f]/20 rounded-full mb-6">
              <Shield className="w-10 h-10 text-[#ff6d1f]" />
            </div>
            <h1 className="text-4xl md:text-5xl font-bold mb-4 text-palette-cream">
              Domain Verification for Vertex AI Search
            </h1>
            <p className="text-xl text-palette-cream/70 mb-4">
              Technical documentation on how domain verification works for website indexing
            </p>
            <Badge variant="outline" className="bg-[#ff6d1f]/10 text-palette-cream border-[#ff6d1f]/20">
              Technical Documentation
            </Badge>
          </div>
        </div>

        {/* Content */}
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 pb-16">
          {/* Back link */}
          <Link 
            href={`/${locale === 'es' ? 'es' : ''}/dashboard`}
            className="inline-flex items-center text-[#ff6d1f] hover:underline mb-8"
          >
            <ArrowLeft className="w-4 h-4 mr-2" />
            Back to Dashboard
          </Link>

          <div className="space-y-6">
            {/* Overview */}
            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-[#2a2a2a]">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <BookOpen className="w-6 h-6 text-[#ff6d1f]" />
                  Overview
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <p className="text-palette-cream/70 leading-relaxed">
                  Domain verification is a security requirement by Google Cloud Platform (GCP) for Vertex AI Search datastores. 
                  It ensures that only authorized website owners can index their content for AI-powered search and content generation.
                </p>
                <p className="text-palette-cream/70 leading-relaxed">
                  When you add your website to Antwork, we create a Vertex AI Search datastore that needs to verify domain ownership 
                  before it can begin indexing your pages. This verification process protects your content and ensures compliance with 
                  Google&apos;s security policies.
                </p>
              </CardContent>
            </Card>

            {/* Why Verification is Required */}
            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-[#2a2a2a]">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Shield className="w-6 h-6 text-[#ff6d1f]" />
                  Why Verification is Required
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <ul className="list-disc pl-6 space-y-2 text-palette-cream/70">
                  <li><strong className="text-palette-cream">Security:</strong> Prevents unauthorized indexing of websites you don&apos;t own</li>
                  <li><strong className="text-palette-cream">Content Protection:</strong> Ensures only legitimate website owners can use their content for AI training</li>
                  <li><strong className="text-palette-cream">Compliance:</strong> Meets Google Cloud Platform security requirements</li>
                  <li><strong className="text-palette-cream">Data Integrity:</strong> Guarantees that indexed content comes from verified sources</li>
                </ul>
              </CardContent>
            </Card>

            {/* How Verification Works */}
            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-[#2a2a2a]">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Globe className="w-6 h-6 text-[#ff6d1f]" />
                  How Verification Works
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div className="space-y-4">
                  <div>
                    <h3 className="text-lg font-semibold mb-2 text-palette-cream">Step 1: Datastore Creation</h3>
                    <p className="text-palette-cream/70 mb-3">
                      When you add your website URL in Antwork, our system automatically creates a Vertex AI Search datastore 
                      configured for advanced site search (required for RAG-powered content generation).
                    </p>
                    <div className="bg-[#2a2a2a]/50 border border-palette-cream/10 rounded-lg p-4">
                      <p className="text-sm text-palette-cream/70 font-mono">
                        Status: <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/30">verification_pending</Badge>
                      </p>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-lg font-semibold mb-2 text-palette-cream">Step 2: Email Verification Request</h3>
                    <p className="text-palette-cream/70 mb-3">
                      Google Cloud Platform automatically sends a verification email to the domain owner. The email is sent to:
                    </p>
                    <ul className="list-disc pl-6 space-y-1 text-palette-cream/70 mb-3">
                      <li>The email address associated with your domain&apos;s WHOIS record</li>
                      <li>Common administrative email addresses (admin@, webmaster@, etc.)</li>
                      <li>The email address registered with your domain registrar</li>
                    </ul>
                    <div className="bg-[#2a2a2a]/50 border border-palette-cream/10 rounded-lg p-4">
                      <div className="flex items-start gap-3">
                        <Mail className="w-5 h-5 text-[#ff6d1f] flex-shrink-0 mt-0.5" />
                        <div>
                          <p className="text-sm font-semibold text-palette-cream mb-1">Check Your Email</p>
                          <p className="text-sm text-palette-cream/70">
                            Look for an email from Google Cloud Platform with the subject line related to domain verification. 
                            This email typically arrives within a few minutes of datastore creation.
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-lg font-semibold mb-2 text-palette-cream">Step 3: Complete Verification</h3>
                    <p className="text-palette-cream/70 mb-3">
                      Follow the instructions in the verification email. This typically involves:
                    </p>
                    <ol className="list-decimal pl-6 space-y-2 text-palette-cream/70">
                      <li>Clicking a verification link in the email</li>
                      <li>Confirming domain ownership in Google Search Console (if required)</li>
                      <li>Waiting for Google to verify the domain (usually takes a few minutes to a few hours)</li>
                    </ol>
                  </div>

                  <div>
                    <h3 className="text-lg font-semibold mb-2 text-palette-cream">Step 4: Indexing Begins</h3>
                    <p className="text-palette-cream/70 mb-3">
                      Once verification is complete, Google automatically begins indexing your selected pages. 
                      The status in Antwork updates to reflect this progress.
                    </p>
                    <div className="bg-[#2a2a2a]/50 border border-palette-cream/10 rounded-lg p-4">
                      <p className="text-sm text-palette-cream/70 font-mono mb-2">
                        Status progression:
                      </p>
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/30">verification_pending</Badge>
                          <span className="text-sm text-palette-cream/70">→ Waiting for verification</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge className="bg-blue-500/20 text-blue-300 border-blue-500/30">indexing</Badge>
                          <span className="text-sm text-palette-cream/70">→ Pages being indexed (24-48 hours)</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <Badge className="bg-green-500/20 text-green-300 border-green-500/30">active</Badge>
                          <span className="text-sm text-palette-cream/70">→ Ready for AI-powered content generation</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Technical Details */}
            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-[#2a2a2a]">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Code className="w-6 h-6 text-[#ff6d1f]" />
                  Technical Implementation
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold mb-2 text-palette-cream">API Methods</h3>
                  <p className="text-palette-cream/70 mb-3">
                    Antwork uses Google Cloud Discovery Engine APIs to check verification status:
                  </p>
                  <div className="bg-[#2a2a2a]/50 border border-palette-cream/10 rounded-lg p-4 space-y-3">
                    <div>
                      <p className="text-sm font-semibold text-palette-cream mb-1">Primary Method (Basic Site Search)</p>
                      <code className="text-xs text-palette-cream/70 block bg-[#222222] p-2 rounded">
                        fetchDomainVerificationStatus()
                      </code>
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-palette-cream mb-1">Fallback Method (Advanced Site Search)</p>
                      <code className="text-xs text-palette-cream/70 block bg-[#222222] p-2 rounded">
                        listTargetSites()
                      </code>
                      <p className="text-xs text-palette-cream/60 mt-1">
                        Used for advanced site search datastores (required for RAG functionality)
                      </p>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-lg font-semibold mb-2 text-palette-cream">Verification States</h3>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-green-400" />
                      <span className="text-sm text-palette-cream/70"><strong className="text-palette-cream">VERIFIED:</strong> Domain ownership confirmed</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-green-400" />
                      <span className="text-sm text-palette-cream/70"><strong className="text-palette-cream">EXEMPTED:</strong> Public websites exempt from verification</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-400" />
                      <span className="text-sm text-palette-cream/70"><strong className="text-palette-cream">UNVERIFIED:</strong> Verification pending or failed</span>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-lg font-semibold mb-2 text-palette-cream">Status Checking</h3>
                  <p className="text-palette-cream/70 mb-3">
                    Antwork automatically checks verification status:
                  </p>
                  <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                    <li>When you visit the dashboard</li>
                    <li>Every 30 seconds while status is <code className="bg-[#222222] px-1 rounded">verification_pending</code></li>
                    <li>When you manually refresh the status</li>
                  </ul>
                </div>
              </CardContent>
            </Card>

            {/* Troubleshooting */}
            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-[#2a2a2a]">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <AlertCircle className="w-6 h-6 text-[#ff6d1f]" />
                  Troubleshooting
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div>
                  <h3 className="text-lg font-semibold mb-2 text-palette-cream">I didn&apos;t receive the verification email</h3>
                  <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                    <li>Check your spam/junk folder</li>
                    <li>Verify the email address associated with your domain&apos;s WHOIS record</li>
                    <li>Check common administrative email addresses (admin@, webmaster@, etc.)</li>
                    <li>Wait a few hours - emails can sometimes be delayed</li>
                    <li>Contact your domain registrar to verify the registered email address</li>
                  </ul>
                </div>

                <div>
                  <h3 className="text-lg font-semibold mb-2 text-palette-cream">Verification is taking too long</h3>
                  <p className="text-palette-cream/70 mb-2">
                    Domain verification typically completes within:
                  </p>
                  <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                    <li><strong>Immediate to 1 hour:</strong> If you click the verification link promptly</li>
                    <li><strong>1-24 hours:</strong> If verification requires Google Search Console confirmation</li>
                    <li><strong>Up to 48 hours:</strong> In rare cases with complex domain configurations</li>
                  </ul>
                </div>

                <div>
                  <h3 className="text-lg font-semibold mb-2 text-palette-cream">Status shows &quot;verification_pending&quot; but I verified</h3>
                  <p className="text-palette-cream/70 mb-2">
                    This can happen if:
                  </p>
                  <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                    <li>The status check hasn&apos;t refreshed yet (check again in a few minutes)</li>
                    <li>You verified a different domain than the one configured</li>
                    <li>There&apos;s a delay in Google&apos;s status update system</li>
                  </ul>
                  <p className="text-palette-cream/70 mt-3">
                    Try clicking &quot;Check Status&quot; in the dashboard to manually refresh the verification status.
                  </p>
                </div>
              </CardContent>
            </Card>

            {/* Timeline */}
            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-[#2a2a2a]">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Clock className="w-6 h-6 text-[#ff6d1f]" />
                  Expected Timeline
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                <div className="space-y-4">
                  <div className="flex gap-4">
                    <div className="flex-shrink-0 w-8 h-8 rounded-full bg-[#ff6d1f]/20 flex items-center justify-center">
                      <span className="text-[#ff6d1f] font-bold text-sm">1</span>
                    </div>
                    <div className="flex-1">
                      <h4 className="font-semibold text-palette-cream mb-1">Datastore Creation</h4>
                      <p className="text-sm text-palette-cream/70">Immediate - happens when you add your website</p>
                    </div>
                  </div>
                  <div className="flex gap-4">
                    <div className="flex-shrink-0 w-8 h-8 rounded-full bg-[#ff6d1f]/20 flex items-center justify-center">
                      <span className="text-[#ff6d1f] font-bold text-sm">2</span>
                    </div>
                    <div className="flex-1">
                      <h4 className="font-semibold text-palette-cream mb-1">Verification Email Sent</h4>
                      <p className="text-sm text-palette-cream/70">Within 5-10 minutes of datastore creation</p>
                    </div>
                  </div>
                  <div className="flex gap-4">
                    <div className="flex-shrink-0 w-8 h-8 rounded-full bg-[#ff6d1f]/20 flex items-center justify-center">
                      <span className="text-[#ff6d1f] font-bold text-sm">3</span>
                    </div>
                    <div className="flex-1">
                      <h4 className="font-semibold text-palette-cream mb-1">Domain Verification</h4>
                      <p className="text-sm text-palette-cream/70">Immediate to 24 hours after clicking verification link</p>
                    </div>
                  </div>
                  <div className="flex gap-4">
                    <div className="flex-shrink-0 w-8 h-8 rounded-full bg-[#ff6d1f]/20 flex items-center justify-center">
                      <span className="text-[#ff6d1f] font-bold text-sm">4</span>
                    </div>
                    <div className="flex-1">
                      <h4 className="font-semibold text-palette-cream mb-1">Page Indexing</h4>
                      <p className="text-sm text-palette-cream/70">24-48 hours after verification completes</p>
                    </div>
                  </div>
                  <div className="flex gap-4">
                    <div className="flex-shrink-0 w-8 h-8 rounded-full bg-green-500/20 flex items-center justify-center">
                      <CheckCircle2 className="w-5 h-5 text-green-400" />
                    </div>
                    <div className="flex-1">
                      <h4 className="font-semibold text-palette-cream mb-1">Ready for Use</h4>
                      <p className="text-sm text-palette-cream/70">Once pages are indexed, your website content is available for AI-powered content generation</p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Support */}
            <Card className="border-palette-cream/10 shadow-sm hover:shadow-md transition-shadow">
              <CardHeader className="bg-[#2a2a2a]">
                <CardTitle className="text-palette-cream flex items-center gap-3">
                  <Mail className="w-6 h-6 text-[#ff6d1f]" />
                  Need Help?
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4 pt-6">
                  <p className="text-palette-cream/70">
                  If you&apos;re experiencing issues with domain verification or have questions about the process, 
                  please contact our support team:
                </p>
                <div className="bg-gradient-to-r from-[#2a2a2a] to-[#2a2a2a] p-6 rounded-lg border border-palette-cream/10">
                  <div className="flex items-center gap-2 mb-3">
                    <Mail className="w-5 h-5 text-[#ff6d1f]" />
                    <h4 className="font-semibold text-palette-cream">Contact Support</h4>
                  </div>
                  <a 
                    href="mailto:hello@antwork.io" 
                    className="text-[#ff6d1f] hover:underline font-medium"
                  >
                    hello@antwork.io
                  </a>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>
      
      <Footer />
    </div>
  );
}





