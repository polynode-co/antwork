import React from 'react';
import Link from 'next/link';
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
import { 
  Shield, 
  Sparkles, 
  MessageSquare, 
  Globe, 
  Megaphone, 
  Calendar, 
  Image as ImageIcon, 
  Users, 
  BarChart3 
} from 'lucide-react';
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
    title: 'Overview - Antwork Documentation',
    description: 'Learn about Antwork: AI-powered social media management platform with brand DNA extraction, multi-platform scheduling, and team collaboration.',
    path: '/docs/overview',
  });
}

export default async function DocsOverviewPage({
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
                <BreadcrumbLink href={`/${locale === 'es' ? 'es/' : ''}docs`} className="text-palette-cream/70 hover:text-palette-cream">
                  Documentation
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator className="hidden md:block text-palette-cream/50" />
              <BreadcrumbItem>
                <BreadcrumbPage className="text-palette-cream">Overview</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </div>
      </header>
      <div className="flex flex-1 gap-8 p-4 md:p-6">
        <div className="flex-1 max-w-3xl space-y-6 mx-auto">
          {/* Hero Section */}
          <div className="space-y-2">
            <h1 className="text-3xl font-bold tracking-tight text-palette-cream">
              Antwork Overview
            </h1>
            <p className="text-palette-cream/70 text-lg">
              AI-powered social media management platform that helps teams create, schedule, and publish authentic content across multiple platforms.
            </p>
          </div>

          {/* What is Antwork */}
          <div className="space-y-4" id="what-is-antwork">
            <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
              What is Antwork?
            </h2>
            <p className="text-palette-cream/70 leading-relaxed">
              Antwork is an AI-powered social media management platform designed to help teams and businesses create, 
              schedule, and publish authentic content across 8+ social media platforms. Unlike generic AI tools, 
              Antwork learns your brand&apos;s unique voice, style, and audience to generate content that sounds like you, 
              not a robot.
            </p>
            <p className="text-palette-cream/70 leading-relaxed">
              The platform combines intelligent automation with human control, allowing teams to scale their social media 
              presence while maintaining brand consistency and quality. Whether you&apos;re managing a single brand, 
              multiple clients, or a product portfolio, Antwork adapts to your workflow.
            </p>
          </div>

          {/* Core Features */}
          <div className="space-y-6" id="core-features">
            <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
              Core Features
            </h2>
            <div className="space-y-6">
                {/* Brand DNA Extraction */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-5 h-5 text-primary" />
                    <h3 className="font-semibold text-palette-cream">Brand DNA Extraction</h3>
                  </div>
                  <p className="text-palette-cream/70 leading-relaxed">
                    Automatically extract your brand voice, colors, typography, and audience insights from your website 
                    in seconds. The AI analyzes your existing content to understand your unique style and messaging.
                  </p>
                </div>

                {/* AI Content Generation */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <MessageSquare className="w-5 h-5 text-primary" />
                    <h3 className="font-semibold text-palette-cream">AI Content Generation</h3>
                  </div>
                  <p className="text-palette-cream/70 leading-relaxed">
                    Generate authentic, on-brand content that matches your voice and style. The AI understands context, 
                    platform requirements, and your brand guidelines to create content that resonates with your audience.
                  </p>
                </div>

                {/* Multi-Platform Management */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Globe className="w-5 h-5 text-primary" />
                    <h3 className="font-semibold text-palette-cream">8+ Platform Support</h3>
                  </div>
                  <p className="text-palette-cream/70 leading-relaxed">
                    Manage and publish to LinkedIn, X (Twitter), Instagram, Facebook, YouTube, TikTok, Pinterest, 
                    and Threads from a single dashboard. Each platform&apos;s unique requirements are automatically handled.
                  </p>
                </div>

                {/* Campaign Management */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Megaphone className="w-5 h-5 text-primary" />
                    <h3 className="font-semibold text-palette-cream">Campaign Auto-Generation</h3>
                  </div>
                  <p className="text-palette-cream/70 leading-relaxed">
                    Generate complete 30+ post campaigns with strategic themes, timing, and platform-specific content. 
                    Review, edit, and approve posts before scheduling across all platforms.
                  </p>
                </div>

                {/* Smart Scheduling */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-5 h-5 text-primary" />
                    <h3 className="font-semibold text-palette-cream">Smart Scheduling</h3>
                  </div>
                  <p className="text-palette-cream/70 leading-relaxed">
                    Schedule posts to optimal times across all platforms with intelligent timing suggestions. 
                    Visualize your entire content calendar and manage posting schedules efficiently.
                  </p>
                </div>

                {/* Media Library */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <ImageIcon className="w-5 h-5 text-primary" />
                    <h3 className="font-semibold text-palette-cream">Media Library</h3>
                  </div>
                  <p className="text-palette-cream/70 leading-relaxed">
                    Centralized media storage for organizing and managing images and videos. Support for multi-media posts 
                    including carousels on Instagram and other platform-specific formats.
                  </p>
                </div>

                {/* Team Collaboration */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Users className="w-5 h-5 text-primary" />
                    <h3 className="font-semibold text-palette-cream">Team Collaboration</h3>
                  </div>
                  <p className="text-palette-cream/70 leading-relaxed">
                    Built-in review and approval workflows for team collaboration. Role-based permissions, 
                    workspace management, and client collaboration features for agencies.
                  </p>
                </div>

                {/* Analytics & Insights */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <BarChart3 className="w-5 h-5 text-primary" />
                    <h3 className="font-semibold text-palette-cream">Analytics & Insights</h3>
                  </div>
                  <p className="text-palette-cream/70 leading-relaxed">
                    Track performance across platforms with engagement metrics, reach analytics, and post performance data. 
                    Gain insights into what content resonates with your audience.
                  </p>
                </div>
            </div>
          </div>

          {/* Use Cases */}
          <div className="space-y-4" id="who-uses-antwork">
            <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
              Who Uses Antwork?
            </h2>
            <div className="space-y-4">
              <div className="space-y-4">
                {/* Agencies */}
                <div>
                  <h3 className="font-semibold mb-2 text-palette-cream">Marketing Agencies</h3>
                  <p className="text-palette-cream/70 mb-2">
                    Manage multiple client workspaces with isolated brand DNA, content calendars, and social accounts. 
                    Each client gets their own workspace with AI that learns their unique brand voice.
                  </p>
                  <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                    <li>Unlimited client workspaces with separate brand learning</li>
                    <li>Team collaboration with role-based permissions</li>
                    <li>Client reporting and performance analytics</li>
                    <li>Approval workflows for client sign-off</li>
                  </ul>
                </div>

                {/* SaaS Companies */}
                <div>
                  <h3 className="font-semibold mb-2 text-palette-cream">SaaS Companies</h3>
                  <p className="text-palette-cream/70 mb-2">
                    Manage multiple products with separate workspaces, each with its own brand voice and social media strategy. 
                    Coordinate product launches and feature announcements across all platforms.
                  </p>
                  <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                    <li>Multi-product workspace management</li>
                    <li>Product-specific brand DNA extraction</li>
                    <li>Coordinated launch campaigns</li>
                    <li>Cross-product performance insights</li>
                  </ul>
                </div>

                {/* Brands */}
                <div>
                  <h3 className="font-semibold mb-2 text-palette-cream">Enterprise Brands</h3>
                  <p className="text-palette-cream/70 mb-2">
                    Maintain brand consistency across all social media platforms with AI-enforced brand guidelines. 
                    Scale content creation while protecting brand reputation.
                  </p>
                  <ul className="list-disc pl-6 space-y-1 text-palette-cream/70">
                    <li>8-platform social media management</li>
                    <li>Brand voice consistency enforcement</li>
                    <li>Visual brand guidelines integration</li>
                    <li>Brand safety controls and compliance</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>

          {/* Key Benefits */}
          <div className="space-y-4" id="key-benefits">
            <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
              Key Benefits
            </h2>
            <div className="space-y-4">
              <div className="space-y-4">
                <div className="space-y-2">
                  <h3 className="font-semibold text-palette-cream">Save Time</h3>
                  <p className="text-palette-cream/70">
                    Generate weeks of content in minutes instead of hours. AI handles the heavy lifting while you focus 
                    on strategy and refinement.
                  </p>
                </div>
                <div className="space-y-2">
                  <h3 className="font-semibold text-palette-cream">Maintain Brand Consistency</h3>
                  <p className="text-palette-cream/70">
                    AI learns and enforces your brand voice, ensuring every post matches your style and messaging guidelines.
                  </p>
                </div>
                <div className="space-y-2">
                  <h3 className="font-semibold text-palette-cream">Scale Efficiently</h3>
                  <p className="text-palette-cream/70">
                    Manage multiple brands, clients, or products without increasing team headcount. Automation handles 
                    repetitive tasks while you maintain quality control.
                  </p>
                </div>
                <div className="space-y-2">
                  <h3 className="font-semibold text-palette-cream">Multi-Platform Excellence</h3>
                  <p className="text-palette-cream/70">
                    Optimize content for each platform&apos;s unique requirements automatically. Format, hashtags, 
                    and timing are handled per platform best practices.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Getting Started */}
          <div className="space-y-4" id="getting-started">
            <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
              Getting Started
            </h2>
            <div className="space-y-4">
              <p className="text-palette-cream/70 leading-relaxed">
                Ready to get started with Antwork? Here&apos;s a quick overview of the setup process:
              </p>
              <div className="space-y-3">
                <div className="flex gap-4">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center">
                    <span className="text-primary font-bold text-sm">1</span>
                  </div>
                  <div className="flex-1">
                    <h4 className="font-semibold mb-1 text-palette-cream">Create Your Account</h4>
                    <p className="text-sm text-palette-cream/70">
                      Sign up for Antwork and complete the onboarding process. Choose a plan that fits your needs.
                    </p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center">
                    <span className="text-primary font-bold text-sm">2</span>
                  </div>
                  <div className="flex-1">
                    <h4 className="font-semibold mb-1 text-palette-cream">Create a Workspace</h4>
                    <p className="text-sm text-palette-cream/70">
                      Set up your first workspace and add your website URL. Antwork will automatically extract your 
                      brand DNA from your website.
                    </p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center">
                    <span className="text-primary font-bold text-sm">3</span>
                  </div>
                  <div className="flex-1">
                    <h4 className="font-semibold mb-1 text-palette-cream">Connect Social Accounts</h4>
                    <p className="text-sm text-palette-cream/70">
                      Connect your social media accounts (LinkedIn, X, Instagram, Facebook, YouTube, TikTok, Pinterest, Threads) 
                      to enable scheduling and publishing.
                    </p>
                  </div>
                </div>
                <div className="flex gap-4">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-primary/20 flex items-center justify-center">
                    <span className="text-primary font-bold text-sm">4</span>
                  </div>
                  <div className="flex-1">
                    <h4 className="font-semibold mb-1 text-palette-cream">Start Creating Content</h4>
                    <p className="text-sm text-palette-cream/70">
                      Use the AI content generator or create campaigns to generate multiple posts. Review, edit, 
                      and schedule your content across all platforms.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Security & Compliance */}
          <div className="space-y-4" id="security-compliance">
            <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">
              Security & Compliance
            </h2>
            <div className="space-y-4">
              <p className="text-palette-cream/70 leading-relaxed">
                Antwork takes security and data privacy seriously. The platform includes:
              </p>
              <ul className="list-disc pl-6 space-y-2 text-palette-cream/70">
                <li><strong className="text-palette-cream">Secure Authentication:</strong> Firebase Authentication with email verification</li>
                <li><strong className="text-palette-cream">Data Encryption:</strong> All data is encrypted in transit and at rest</li>
                <li><strong className="text-palette-cream">Workspace Isolation:</strong> Each workspace&apos;s data is isolated and secure</li>
                <li><strong className="text-palette-cream">Role-Based Access:</strong> Granular permissions for team members</li>
                <li><strong className="text-palette-cream">Audit Logs:</strong> Track all actions and changes within workspaces</li>
                <li><strong className="text-palette-cream">GDPR Compliant:</strong> Data deletion requests and privacy controls</li>
              </ul>
            </div>
          </div>

          {/* Next Steps */}
          <div className="space-y-4" id="next-steps">
            <h2 className="text-2xl font-semibold tracking-tight text-palette-cream">Next Steps</h2>
            <div className="space-y-4">
              <p className="text-palette-cream/70">
                Now that you understand what Antwork is, explore the technical documentation to learn more about specific features:
              </p>
              <div className="flex flex-wrap gap-2">
                <Link
                  href={`/${locale === 'es' ? 'es/' : ''}docs/domain-verification`}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-primary/10 hover:bg-primary/20 text-primary rounded-md transition-colors"
                >
                  <Shield className="w-4 h-4" />
                  Domain Verification Guide
                </Link>
              </div>
            </div>
          </div>
        </div>
        <TableOfContents 
          headings={[
            { id: 'what-is-antwork', text: 'What is Antwork?', level: 2 },
            { id: 'core-features', text: 'Core Features', level: 2 },
            { id: 'who-uses-antwork', text: 'Who Uses Antwork?', level: 2 },
            { id: 'key-benefits', text: 'Key Benefits', level: 2 },
            { id: 'getting-started', text: 'Getting Started', level: 2 },
            { id: 'security-compliance', text: 'Security & Compliance', level: 2 },
            { id: 'next-steps', text: 'Next Steps', level: 2 },
          ]}
        />
      </div>
    </>
  );
}
