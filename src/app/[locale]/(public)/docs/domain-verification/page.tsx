import React from 'react';
import { Badge } from '@/components/ui/badge';
import { TableOfContents } from '@/components/docs/table-of-contents';
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb';
import { Separator } from '@/components/ui/separator';
import { SidebarTrigger } from '@/components/ui/sidebar';
import { Mail, CheckCircle2, AlertCircle } from 'lucide-react';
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
    <>
      <header className="flex h-16 shrink-0 items-center gap-2 border-b border-palette-cream/10 bg-palette-dark">
        <div className="flex items-center gap-2 px-4">
          <SidebarTrigger />
          <Separator orientation="vertical" className="mr-2 h-4" />
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem className="hidden md:block">
                <BreadcrumbLink href={locale === 'es' ? '/es/docs' : '/docs'} className="text-palette-cream/70 hover:text-palette-cream">
                  Documentation
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="hidden md:block text-palette-cream/50" />
              <BreadcrumbItem>
                <BreadcrumbPage className="text-palette-cream">Domain Verification</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </div>
      </header>
      <div className="flex flex-1 gap-8 p-4 md:p-6">
        <div className="flex-1 max-w-3xl space-y-6 mx-auto">
          {/* Hero Section */}
          <div className="space-y-4">
            <div className="space-y-2">
              <h1 className="text-3xl font-bold tracking-tight text-palette-cream">
                Domain Verification for Vertex AI Search
              </h1>
              <p className="text-palette-cream/70">
                Technical documentation on how domain verification works for website indexing
              </p>
            </div>
          </div>

          <div className="space-y-8">
            {/* Overview */}
            <div className="space-y-4" id="overview">
              <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
                Overview
              </h2>
              <p className="text-palette-cream/70 leading-relaxed">
                Domain verification is a security requirement by Google Cloud Platform (GCP) for Vertex AI Search datastores. 
                It ensures that only authorized website owners can index their content for AI-powered search and content generation.
              </p>
              <p className="text-palette-cream/70 leading-relaxed">
                When you add your website to Antwork, we create a Vertex AI Search datastore that needs to verify domain ownership 
                before it can begin indexing your pages. This verification process protects your content and ensures compliance with 
                Google&apos;s security policies.
              </p>
            </div>

            {/* Why Verification is Required */}
            <div className="space-y-4" id="why-verification-required">
              <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
                Why Verification is Required
              </h2>
              <ul className="list-disc pl-6 space-y-2 text-palette-cream/70">
                <li><strong className="text-palette-cream">Security:</strong> Prevents unauthorized indexing of websites you don&apos;t own</li>
                <li><strong className="text-palette-cream">Content Protection:</strong> Ensures only legitimate website owners can use their content for AI training</li>
                <li><strong className="text-palette-cream">Compliance:</strong> Meets Google Cloud Platform security requirements</li>
                <li><strong className="text-palette-cream">Data Integrity:</strong> Guarantees that indexed content comes from verified sources</li>
              </ul>
            </div>

            {/* How Verification Works */}
            <div className="space-y-4" id="how-verification-works">
              <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
                How Verification Works
              </h2>
              <div className="space-y-4">
                <div>
                  <h3 className="text-lg font-semibold mb-2 text-palette-cream">Step 1: Datastore Creation</h3>
                  <p className="text-palette-cream/70 mb-3">
                    When you add your website URL in Antwork, our system automatically creates a Vertex AI Search datastore 
                    configured for advanced site search (required for RAG-powered content generation).
                  </p>
                  <div className="bg-palette-dark border border-palette-cream/10 rounded-lg p-4">
                    <p className="text-sm text-palette-cream/70 font-mono">
                      Status: <Badge variant="outline" className="ml-2 border-palette-cream/20 text-palette-cream/80">verification_pending</Badge>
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
                  <div className="bg-palette-dark border border-palette-cream/10 rounded-lg p-4">
                    <div className="flex items-start gap-3">
                      <Mail className="w-5 h-5 text-primary flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-semibold mb-1 text-palette-cream">Check Your Email</p>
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
                  <div className="bg-palette-dark border border-palette-cream/10 rounded-lg p-4">
                    <p className="text-sm text-palette-cream/70 font-mono mb-2">
                      Status progression:
                    </p>
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="border-palette-cream/20 text-palette-cream/80">verification_pending</Badge>
                        <span className="text-sm text-palette-cream/70">→ Waiting for verification</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="border-palette-cream/20 text-palette-cream/80">indexing</Badge>
                        <span className="text-sm text-palette-cream/70">→ Pages being indexed (24-48 hours)</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="border-palette-cream/20 text-palette-cream/80">active</Badge>
                        <span className="text-sm text-palette-cream/70">→ Ready for AI-powered content generation</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Technical Details */}
            <div className="space-y-4" id="technical-implementation">
              <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
                Technical Implementation
              </h2>
              <div className="space-y-4">
                <div>
                  <h3 className="text-lg font-semibold mb-2 text-palette-cream">API Methods</h3>
                  <p className="text-palette-cream/70 mb-3">
                    Antwork uses Google Cloud Discovery Engine APIs to check verification status:
                  </p>
                  <div className="bg-palette-dark border border-palette-cream/10 rounded-lg p-4 space-y-3">
                    <div>
                      <p className="text-sm font-semibold mb-1 text-palette-cream">Primary Method (Basic Site Search)</p>
                      <code className="text-xs text-palette-cream/70 block bg-palette-dark p-2 rounded border border-palette-cream/10">
                        fetchDomainVerificationStatus()
                      </code>
                    </div>
                    <div>
                      <p className="text-sm font-semibold mb-1 text-palette-cream">Fallback Method (Advanced Site Search)</p>
                      <code className="text-xs text-palette-cream/70 block bg-palette-dark p-2 rounded border border-palette-cream/10">
                        listTargetSites()
                      </code>
                      <p className="text-xs text-palette-cream/50 mt-1">
                        Used for advanced site search datastores (required for RAG functionality)
                      </p>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-lg font-semibold mb-2 text-palette-cream">Verification States</h3>
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-green-500" />
                      <span className="text-sm text-palette-cream/70"><strong className="text-palette-cream">VERIFIED:</strong> Domain ownership confirmed</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-green-500" />
                      <span className="text-sm text-palette-cream/70"><strong className="text-palette-cream">EXEMPTED:</strong> Public websites exempt from verification</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-amber-500" />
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
                    <li>Every 30 seconds while status is <code className="bg-palette-dark px-1 rounded border border-palette-cream/10">verification_pending</code></li>
                    <li>When you manually refresh the status</li>
                  </ul>
                </div>
              </div>
            </div>

            {/* Troubleshooting */}
            <div className="space-y-4" id="troubleshooting">
              <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
                Troubleshooting
              </h2>
              <div className="space-y-4">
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
                    <li><strong className="text-palette-cream">Immediate to 1 hour:</strong> If you click the verification link promptly</li>
                    <li><strong className="text-palette-cream">1-24 hours:</strong> If verification requires Google Search Console confirmation</li>
                    <li><strong className="text-palette-cream">Up to 48 hours:</strong> In rare cases with complex domain configurations</li>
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
              </div>
            </div>

            {/* Timeline */}
            <div className="space-y-4" id="expected-timeline">
              <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
                Expected Timeline
              </h2>
              <div className="space-y-4">
                <div className="flex gap-4">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center">
                    <span className="text-primary font-bold text-sm">1</span>
                  </div>
                  <div className="flex-1">
                    <h4 className="font-semibold mb-1 text-palette-cream">Datastore Creation</h4>
                    <p className="text-sm text-palette-cream/70">Immediate - happens when you add your website</p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center">
                    <span className="text-primary font-bold text-sm">2</span>
                  </div>
                  <div className="flex-1">
                    <h4 className="font-semibold mb-1 text-palette-cream">Verification Email Sent</h4>
                    <p className="text-sm text-palette-cream/70">Within 5-10 minutes of datastore creation</p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center">
                    <span className="text-primary font-bold text-sm">3</span>
                  </div>
                  <div className="flex-1">
                    <h4 className="font-semibold mb-1 text-palette-cream">Domain Verification</h4>
                    <p className="text-sm text-palette-cream/70">Immediate to 24 hours after clicking verification link</p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center">
                    <span className="text-primary font-bold text-sm">4</span>
                  </div>
                  <div className="flex-1">
                    <h4 className="font-semibold mb-1 text-palette-cream">Page Indexing</h4>
                    <p className="text-sm text-palette-cream/70">24-48 hours after verification completes</p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-green-500/20 flex items-center justify-center">
                    <CheckCircle2 className="w-5 h-5 text-green-500" />
                  </div>
                  <div className="flex-1">
                    <h4 className="font-semibold mb-1 text-palette-cream">Ready for Use</h4>
                    <p className="text-sm text-palette-cream/70">Once pages are indexed, your website content is available for AI-powered content generation</p>
                  </div>
                </div>
              </div>
            </div>

            {/* Support */}
            <div className="space-y-4" id="need-help">
              <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
                Need Help?
              </h2>
              <p className="text-palette-cream/70">
                If you&apos;re experiencing issues with domain verification or have questions about the process, 
                please contact our support team:
              </p>
              <div className="bg-palette-dark border border-palette-cream/10 p-6 rounded-lg">
                <div className="flex items-center gap-2 mb-3">
                  <Mail className="w-5 h-5 text-primary" />
                  <h4 className="font-semibold text-palette-cream">Contact Support</h4>
                </div>
                <a 
                  href="mailto:hello@antwork.io" 
                  className="text-primary hover:underline font-medium"
                >
                  hello@antwork.io
                </a>
              </div>
            </div>
          </div>
        </div>
        <TableOfContents 
          headings={[
            { id: 'overview', text: 'Overview', level: 2 },
            { id: 'why-verification-required', text: 'Why Verification is Required', level: 2 },
            { id: 'how-verification-works', text: 'How Verification Works', level: 2 },
            { id: 'technical-implementation', text: 'Technical Implementation', level: 2 },
            { id: 'troubleshooting', text: 'Troubleshooting', level: 2 },
            { id: 'expected-timeline', text: 'Expected Timeline', level: 2 },
            { id: 'need-help', text: 'Need Help?', level: 2 },
          ]}
        />
      </div>
    </>
  );
}
