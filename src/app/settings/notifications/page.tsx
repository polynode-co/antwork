'use client';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Bell, Mail, Smartphone } from 'lucide-react';

export default function NotificationSettings() {
  return (
    <div className="flex justify-center w-full p-6 md:p-8">
      <div className="w-full max-w-5xl">
        {/* Header Section */}
        <div className="mb-10">
          <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Notifications</h1>
          <p className="text-palette-navy/60 mt-3 text-lg">
            Choose how you want to be notified about important updates
          </p>
        </div>

      <div className="space-y-8">
        {/* Email Notifications */}
        <Card className="bg-white border-gray-300 shadow-sm">
          <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-palette-navy/5">
                <Mail className="w-6 h-6 text-palette-navy" />
              </div>
              <div>
                <CardTitle className="text-2xl text-palette-navy">Email Notifications</CardTitle>
                <CardDescription className="text-base mt-1">
                  Manage your email notification preferences
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-8 pb-8">
            <div className="space-y-5">
              <p className="text-sm text-gray-600 leading-relaxed">
                Email notification settings will be available soon. You&apos;ll be able to control:
              </p>
              <ul className="text-sm text-gray-600 space-y-2">
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>Post publishing confirmations</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>Campaign performance updates</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>Account security alerts</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>Product updates and announcements</span>
                </li>
              </ul>
            </div>
          </CardContent>
        </Card>

        {/* Push Notifications */}
        <Card className="bg-white border-gray-300 shadow-sm">
          <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-palette-navy/5">
                <Smartphone className="w-6 h-6 text-palette-navy" />
              </div>
              <div>
                <CardTitle className="text-2xl text-palette-navy">Push Notifications</CardTitle>
                <CardDescription className="text-base mt-1">
                  Control browser and mobile push notifications
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-8 pb-8">
            <div className="space-y-5">
              <p className="text-sm text-gray-600 leading-relaxed">
                Push notification settings will be available soon. You&apos;ll be able to control:
              </p>
              <ul className="text-sm text-gray-600 space-y-2">
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>Real-time post publishing alerts</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>Campaign milestone notifications</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>System maintenance alerts</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>New feature announcements</span>
                </li>
              </ul>
            </div>
          </CardContent>
        </Card>

        {/* General Notifications */}
        <Card className="bg-white border-gray-300 shadow-sm">
          <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-palette-navy/5">
                <Bell className="w-6 h-6 text-palette-navy" />
              </div>
              <div>
                <CardTitle className="text-2xl text-palette-navy">General Notifications</CardTitle>
                <CardDescription className="text-base mt-1">
                  Manage in-app notification preferences
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-8 pb-8">
            <div className="space-y-5">
              <p className="text-sm text-gray-600 leading-relaxed">
                General notification settings will be available soon. You&apos;ll be able to control:
              </p>
              <ul className="text-sm text-gray-600 space-y-2">
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>Dashboard alerts and updates</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>Performance insights notifications</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>Team collaboration alerts</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-palette-navy mt-0.5">•</span>
                  <span>System status updates</span>
                </li>
              </ul>
            </div>
          </CardContent>
        </Card>
      </div>
      </div>
    </div>
  );
}
