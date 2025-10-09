import React from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-palette-cream py-20">
      <div className="container mx-auto px-6 max-w-4xl">
        <Card className="bg-white border border-sidebar-border">
          <CardHeader>
            <CardTitle className="text-3xl font-bold text-palette-navy text-center">
              Terms of Service
            </CardTitle>
            <p className="text-center text-muted-foreground mt-2">
              Last updated: {new Date().toLocaleDateString()}
            </p>
          </CardHeader>
          <CardContent className="prose prose-lg max-w-none">
            <div className="space-y-6 text-sidebar-foreground">
              <section>
                <h2 className="text-2xl font-semibold text-palette-navy mb-4">1. Acceptance of Terms</h2>
                <p>
                  By accessing and using {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} (&quot;the Service&quot;), 
                  you accept and agree to be bound by the terms and provision of this agreement.
                </p>
              </section>

              <section>
                <h2 className="text-2xl font-semibold text-palette-navy mb-4">2. Use License</h2>
                <p>
                  Permission is granted to temporarily download one copy of the materials on the Service 
                  for personal, non-commercial transitory viewing only. This is the grant of a license, 
                  not a transfer of title, and under this license you may not:
                </p>
                <ul className="list-disc pl-6 mt-2">
                  <li>modify or copy the materials</li>
                  <li>use the materials for any commercial purpose or for any public display</li>
                  <li>attempt to reverse engineer any software contained on the Service</li>
                  <li>remove any copyright or other proprietary notations from the materials</li>
                </ul>
              </section>

              <section>
                <h2 className="text-2xl font-semibold text-palette-navy mb-4">3. Disclaimer</h2>
                <p>
                  The materials on the Service are provided on an &apos;as is&apos; basis. 
                  {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} makes no warranties, expressed or implied, 
                  and hereby disclaims and negates all other warranties including without limitation, 
                  implied warranties or conditions of merchantability, fitness for a particular purpose, 
                  or non-infringement of intellectual property or other violation of rights.
                </p>
              </section>

              <section>
                <h2 className="text-2xl font-semibold text-palette-navy mb-4">4. Limitations</h2>
                <p>
                  In no event shall {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} or its suppliers 
                  be liable for any damages (including, without limitation, damages for loss of data 
                  or profit, or due to business interruption) arising out of the use or inability to 
                  use the materials on the Service, even if {process.env.NEXT_PUBLIC_APP_NAME || 'Antwork'} 
                  or an authorized representative has been notified orally or in writing of the 
                  possibility of such damage.
                </p>
              </section>

              <section>
                <h2 className="text-2xl font-semibold text-palette-navy mb-4">5. Privacy Policy</h2>
                <p>
                  Your privacy is important to us. Please review our Privacy Policy, 
                  which also governs your use of the Service, to understand our practices.
                </p>
              </section>

              <section>
                <h2 className="text-2xl font-semibold text-palette-navy mb-4">6. Contact Information</h2>
                <p>
                  If you have any questions about these Terms of Service, please contact us.
                </p>
              </section>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
