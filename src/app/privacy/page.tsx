import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export const metadata = {
  title: 'Privacy Policy - Antwork',
  description: 'Antwork Privacy Policy - How we collect, use, and protect your data',
};

export default function PrivacyPolicyPage() {
  return (
    <div className="min-h-screen bg-palette-cream py-8">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-palette-navy mb-2">Privacy Policy</h1>
          <p className="text-muted-foreground">Last updated: {new Date().toLocaleDateString()}</p>
          <Badge variant="outline" className="mt-2">Antwork</Badge>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>1. Introduction</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sidebar-foreground">
                Antwork (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;) is committed to protecting your privacy. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our social media management platform.
              </p>
              <p className="text-sidebar-foreground">
                By using Antwork, you agree to the collection and use of information in accordance with this policy.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>2. Information We Collect</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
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
                  <li>LinkedIn, X (Twitter), and YouTube account credentials</li>
                  <li>Access tokens for social media platforms (encrypted and securely stored)</li>
                  <li>Social media profile information (name, handle, profile images)</li>
                  <li>Content you create, schedule, or publish through our platform</li>
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">2.3 Usage Data</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Platform usage patterns and analytics</li>
                  <li>Device information and IP addresses</li>
                  <li>Browser type and version</li>
                  <li>Log files and error reports</li>
                </ul>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>3. How We Use Your Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <h3 className="text-lg font-semibold mb-2">3.1 Service Provision</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Provide and maintain our social media management services</li>
                  <li>Schedule and publish content to your connected social media accounts</li>
                  <li>Generate AI-powered content suggestions (with your approval)</li>
                  <li>Provide analytics and performance insights</li>
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">3.2 Communication</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Send service-related notifications and updates</li>
                  <li>Respond to your inquiries and support requests</li>
                  <li>Send marketing communications (with your consent)</li>
                </ul>
              </div>

              <div>
                <h3 className="text-lg font-semibold mb-2">3.3 Platform Improvement</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Analyze usage patterns to improve our services</li>
                  <li>Develop new features and functionality</li>
                  <li>Ensure platform security and prevent fraud</li>
                </ul>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>4. Information Sharing and Disclosure</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sidebar-foreground">
                We do not sell, trade, or rent your personal information to third parties. We may share your information only in the following circumstances:
              </p>
              
              <div>
                <h3 className="text-lg font-semibold mb-2">4.1 Service Providers</h3>
                <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                  <li>Google Cloud Platform (hosting and infrastructure)</li>
                  <li>Firebase (authentication and database)</li>
                  <li>Stripe (payment processing)</li>
                  <li>Social media platforms (LinkedIn, X, YouTube APIs)</li>
                </ul>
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
                  In the event of a merger, acquisition, or sale of assets, your information may be transferred as part of the transaction.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>5. Data Security</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sidebar-foreground">
                We implement appropriate technical and organizational measures to protect your personal information:
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                <li>Encryption of sensitive data in transit and at rest</li>
                <li>Secure authentication and access controls</li>
                <li>Regular security audits and monitoring</li>
                <li>Compliance with industry security standards</li>
                <li>Secure cloud infrastructure through Google Cloud Platform</li>
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>6. Your Rights and Choices</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sidebar-foreground">
                You have the following rights regarding your personal information:
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                <li><strong>Access:</strong> Request a copy of your personal information</li>
                <li><strong>Correction:</strong> Update or correct inaccurate information</li>
                <li><strong>Deletion:</strong> Request deletion of your personal information</li>
                <li><strong>Portability:</strong> Export your data in a portable format</li>
                <li><strong>Opt-out:</strong> Unsubscribe from marketing communications</li>
                <li><strong>Account Deletion:</strong> Delete your Antwork account and associated data</li>
              </ul>

              <p className="text-sidebar-foreground">
                To exercise these rights, please contact us at privacy@antwork.com.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>7. Data Retention</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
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
                When you delete your account, we will delete your personal information within 30 days, except where retention is required by law.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>8. Third-Party Services</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sidebar-foreground">
                Our platform integrates with third-party services. Please review their privacy policies:
              </p>
              
              <ul className="list-disc pl-6 space-y-1 text-sidebar-foreground">
                <li><strong>LinkedIn:</strong> <a href="https://www.linkedin.com/legal/privacy-policy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">LinkedIn Privacy Policy</a></li>
                <li><strong>X (Twitter):</strong> <a href="https://twitter.com/privacy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">X Privacy Policy</a></li>
                <li><strong>YouTube:</strong> <a href="https://policies.google.com/privacy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">Google Privacy Policy</a></li>
                <li><strong>Stripe:</strong> <a href="https://stripe.com/privacy" className="text-blue-600 hover:underline" target="_blank" rel="noopener noreferrer">Stripe Privacy Policy</a></li>
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>9. International Data Transfers</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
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

          <Card>
            <CardHeader>
              <CardTitle>10. Children&apos;s Privacy</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sidebar-foreground">
                Antwork is not intended for children under 13 years of age. We do not knowingly collect personal information from children under 13. If you are a parent or guardian and believe your child has provided us with personal information, please contact us immediately.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>11. Changes to This Privacy Policy</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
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

          <Card>
            <CardHeader>
              <CardTitle>12. Contact Information</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sidebar-foreground">
                If you have any questions about this Privacy Policy or our data practices, please contact us:
              </p>
              
              <div className="bg-gray-50 p-4 rounded-lg">
                <p className="text-sidebar-foreground"><strong>Email:</strong> privacy@antwork.com</p>
                <p className="text-sidebar-foreground"><strong>Data Protection Officer:</strong> dpo@antwork.com</p>
                <p className="text-sidebar-foreground"><strong>Support:</strong> support@antwork.com</p>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="mt-8 p-4 bg-blue-50 rounded-lg">
          <p className="text-sm text-blue-800">
            <strong>Note:</strong> This Privacy Policy is effective as of the date listed above and applies to all users of Antwork. 
            We are committed to transparency and protecting your privacy rights.
          </p>
        </div>
      </div>
    </div>
  );
}
