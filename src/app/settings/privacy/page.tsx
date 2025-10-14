'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Download } from 'lucide-react';

export default function PrivacySettings() {

  return (
    <div className="flex justify-center w-full p-6 md:p-8">
      <div className="w-full max-w-5xl">
        {/* Header Section */}
        <div className="mb-10">
          <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Privacy & Data</h1>
          <p className="text-palette-navy/60 mt-3 text-lg">
            Control your data, privacy settings, and account management
          </p>
        </div>

      <div className="space-y-8">
        {/* Data Export */}
        <Card className="bg-white border-gray-300 shadow-sm">
          <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-palette-navy/5">
                <Download className="w-6 h-6 text-palette-navy" />
              </div>
              <div>
                <CardTitle className="text-2xl text-palette-navy">Export Your Data</CardTitle>
                <CardDescription className="text-base mt-1">
                  Download a copy of your account data and content
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-8 pb-8">
            <div className="space-y-6">
              <p className="text-sm text-gray-600 leading-relaxed">
                Request a complete export of your account data, including posts, projects, campaigns, and settings.
              </p>
              <div className="bg-blue-50 border-l-4 border-blue-500 rounded-r-lg p-5">
                <h4 className="font-semibold text-blue-900 mb-3 text-base">What&apos;s included in the export:</h4>
                <ul className="text-sm text-blue-800 space-y-2">
                  <li className="flex items-start gap-2">
                    <span className="text-blue-600 mt-0.5">•</span>
                    <span>Your profile information and settings</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-blue-600 mt-0.5">•</span>
                    <span>All projects and campaigns</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-blue-600 mt-0.5">•</span>
                    <span>All posts and scheduled content</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-blue-600 mt-0.5">•</span>
                    <span>Social media connection history</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-blue-600 mt-0.5">•</span>
                    <span>Billing and subscription data</span>
                  </li>
                </ul>
              </div>
              <Button 
                variant="outline" 
                className="border-gray-300 hover:bg-gray-50 h-11 px-6 font-medium shadow-sm transition-all duration-200 hover:shadow-md"
              >
                <Download className="w-4 h-4 mr-2" />
                Request Data Export
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
      </div>
    </div>
  );
}
