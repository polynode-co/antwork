'use client';

import { useParams } from 'next/navigation';
import { SearchSettings } from '@/components/settings/search-settings';
import { Card } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Settings as SettingsIcon, Search, Bell } from 'lucide-react';

export default function SettingsPage() {
  const params = useParams();
  const workspaceId = params.workspaceId as string;

  return (
    <div className="container mx-auto py-8 px-4 max-w-5xl">
      {/* Header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <SettingsIcon className="w-8 h-8 text-gray-700" />
          <h1 className="text-3xl font-bold text-gray-900">Workspace Settings</h1>
        </div>
        <p className="text-gray-600">
          Configure your workspace preferences and integrations
        </p>
      </div>

      {/* Settings Tabs */}
      <Tabs defaultValue="search" className="space-y-6">
        <TabsList className="bg-white border border-gray-200">
          <TabsTrigger value="search" className="gap-2">
            <Search className="w-4 h-4" />
            Site Search & RAG
          </TabsTrigger>
          <TabsTrigger value="notifications" className="gap-2">
            <Bell className="w-4 h-4" />
            Notifications
          </TabsTrigger>
        </TabsList>

        {/* Site Search & RAG Tab */}
        <TabsContent value="search" className="space-y-4">
          <SearchSettings workspaceId={workspaceId} />
        </TabsContent>

        {/* Notifications Tab (Placeholder) */}
        <TabsContent value="notifications">
          <Card className="p-6 bg-white border-gray-200">
            <h3 className="text-lg font-semibold text-gray-900 mb-2">
              Notification Settings
            </h3>
            <p className="text-gray-600">
              Notification preferences will be available here soon.
            </p>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

