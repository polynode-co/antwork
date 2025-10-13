'use client';

import { useEffect } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { CreditCard, Receipt, AlertCircle, ExternalLink } from 'lucide-react';
import { useAuth } from '@/components/auth/auth-context';
import { useRouter } from 'next/navigation';

export default function BillingSettings() {
  const { user } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!user) {
      router.push('/auth');
    }
  }, [user, router]);

  if (!user) {
    return null;
  }
  return (
    <div className="flex justify-center w-full p-6 md:p-8">
      <div className="w-full max-w-5xl">
        {/* Header Section */}
        <div className="mb-10">
          <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Billing & Subscription</h1>
          <p className="text-palette-navy/60 mt-3 text-lg">
            Manage your subscription, billing information, and payment methods
          </p>
        </div>

        <div className="space-y-8">
          {/* Subscription Management */}
          <Card className="bg-white border-gray-300 shadow-sm">
            <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5">
                  <CreditCard className="w-6 h-6 text-palette-navy" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy">Manage Subscription</CardTitle>
                  <CardDescription className="text-base mt-1">
                    Update your plan, payment methods, and billing information
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <div className="space-y-5">
                <p className="text-sm text-gray-600 leading-relaxed">
                  Manage your subscription plan, update payment methods, view invoices, and access your complete billing history through our secure customer portal.
                </p>
                <Button 
                  onClick={() => router.push('/billing')}
                  className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold h-11 px-6 shadow-sm transition-all duration-200 hover:shadow-md"
                >
                  <ExternalLink className="w-4 h-4 mr-2" />
                  Go to Billing Dashboard
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Billing History */}
          <Card className="bg-white border-gray-300 shadow-sm">
            <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5">
                  <Receipt className="w-6 h-6 text-palette-navy" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy">Billing History</CardTitle>
                  <CardDescription className="text-base mt-1">
                    View and download your past invoices
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <p className="text-sm text-gray-600 leading-relaxed">
                Access your complete billing history and download invoices from the Customer Portal using the button above.
              </p>
            </CardContent>
          </Card>

          {/* Important Information */}
          <Card className="bg-white border-blue-200 shadow-sm border-2">
            <CardHeader className="border-b border-blue-100 bg-gradient-to-r from-blue-50/50 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-100">
                  <AlertCircle className="w-6 h-6 text-blue-600" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-blue-900">Important Information</CardTitle>
                  <CardDescription className="text-base mt-1 text-blue-800/70">
                    Key details about your subscription and billing
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <ul className="text-sm text-blue-900 space-y-3">
                <li className="flex items-start gap-3">
                  <span className="text-blue-600 mt-0.5">•</span>
                  <span>Your subscription will automatically renew unless cancelled</span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="text-blue-600 mt-0.5">•</span>
                  <span>You can cancel or change your plan at any time</span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="text-blue-600 mt-0.5">•</span>
                  <span>Refunds are processed according to our refund policy</span>
                </li>
                <li className="flex items-start gap-3">
                  <span className="text-blue-600 mt-0.5">•</span>
                  <span>Contact support if you need assistance with billing</span>
                </li>
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

