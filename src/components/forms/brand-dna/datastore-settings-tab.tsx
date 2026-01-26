"use client"

import React from 'react'
import { Workspace, SearchConfig } from '@/types/database'
import {
  Database,
  Globe,
  FileText,
  CheckCircle2,
  AlertCircle,
  Clock,
  Loader2,
  Server,
  Link2
} from 'lucide-react'
import { cn } from '@/components/ui/utils'

interface DatastoreSettingsTabProps {
  workspace: Workspace
  searchConfig?: SearchConfig | null
  isLoading?: boolean
  brandWebsite?: string
}

function ContactSupportCard({ title, description }: { title: string; description: string }) {
  return (
    <div className="mt-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/50 rounded-lg p-4">
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
        <div>
          <h4 className="text-sm font-medium text-amber-800 dark:text-amber-300 mb-1">
            {title}
          </h4>
          <p className="text-sm text-amber-700 dark:text-amber-400/80 mb-3">
            {description}
          </p>
          <a
            href="mailto:support@antwork.io?subject=Datastore Configuration Issue"
            className="inline-flex items-center gap-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-sm font-medium rounded-md transition-colors"
          >
            Contact Support
          </a>
        </div>
      </div>
    </div>
  )
}

const STATUS_CONFIG: Record<SearchConfig['status'], {
  label: string
  icon: React.ElementType
  color: string
  bgColor: string
  description: string
}> = {
  not_configured: {
    label: 'Not Configured',
    icon: AlertCircle,
    color: 'text-gray-500 dark:text-gray-400',
    bgColor: 'bg-gray-100 dark:bg-gray-800',
    description: 'Datastore has not been set up for this workspace.'
  },
  provisioning: {
    label: 'Provisioning',
    icon: Loader2,
    color: 'text-blue-600 dark:text-blue-400',
    bgColor: 'bg-blue-50 dark:bg-blue-900/20',
    description: 'Setting up your datastore. This may take a few moments.'
  },
  verification_pending: {
    label: 'Verification Pending',
    icon: Clock,
    color: 'text-amber-600 dark:text-amber-400',
    bgColor: 'bg-amber-50 dark:bg-amber-900/20',
    description: 'Waiting for domain verification to complete.'
  },
  indexing: {
    label: 'Indexing',
    icon: Loader2,
    color: 'text-purple-600 dark:text-purple-400',
    bgColor: 'bg-purple-50 dark:bg-purple-900/20',
    description: 'Your website content is being indexed.'
  },
  active: {
    label: 'Active',
    icon: CheckCircle2,
    color: 'text-green-600 dark:text-green-400',
    bgColor: 'bg-green-50 dark:bg-green-900/20',
    description: 'Your datastore is active and ready to use.'
  },
  failed: {
    label: 'Failed',
    icon: AlertCircle,
    color: 'text-red-600 dark:text-red-400',
    bgColor: 'bg-red-50 dark:bg-red-900/20',
    description: 'There was an error setting up your datastore.'
  }
}

function StatusBadge({ status }: { status: SearchConfig['status'] }) {
  const config = STATUS_CONFIG[status]
  const Icon = config.icon
  const isSpinning = status === 'provisioning' || status === 'indexing'

  return (
    <div className={cn(
      "inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-sm font-medium",
      config.bgColor,
      config.color
    )}>
      <Icon className={cn("w-4 h-4", isSpinning && "animate-spin")} />
      {config.label}
    </div>
  )
}

function InfoRow({
  icon: Icon,
  label,
  value,
  valueClassName
}: {
  icon: React.ElementType
  label: string
  value: React.ReactNode
  valueClassName?: string
}) {
  return (
    <div className="flex items-start gap-3 py-3 border-b border-gray-200 dark:border-palette-cream/10 last:border-0">
      <Icon className="w-5 h-5 text-gray-400 dark:text-palette-cream/50 mt-0.5 flex-shrink-0" />
      <div className="flex-1 min-w-0">
        <p className="text-sm text-gray-500 dark:text-palette-cream/60">{label}</p>
        <p className={cn(
          "text-sm font-medium text-palette-navy dark:text-palette-cream mt-0.5 break-all",
          valueClassName
        )}>
          {value || '—'}
        </p>
      </div>
    </div>
  )
}

export function DatastoreSettingsTab({
  workspace,
  searchConfig: propSearchConfig,
  isLoading = false,
  brandWebsite
}: DatastoreSettingsTabProps) {
  // Use passed searchConfig if available, otherwise fall back to workspace.searchConfig
  const searchConfig = propSearchConfig !== undefined ? propSearchConfig : workspace.searchConfig

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div>
          <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream mb-4">
            Datastore Configuration
          </h3>

          <div className="flex items-center justify-center py-12">
            <Loader2 className="w-8 h-8 animate-spin text-palette-navy dark:text-palette-cream" />
          </div>
        </div>
      </div>
    )
  }

  // Check if website is entered but no datastore configured
  const hasWebsiteButNoDatastore = !searchConfig && brandWebsite && brandWebsite.trim() !== ''

  if (!searchConfig) {
    return (
      <div className="space-y-6">
        <div>
          <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream mb-4">
            Datastore Configuration
          </h3>

          <div className="bg-gray-50 dark:bg-palette-dark-lighter rounded-lg border border-gray-200 dark:border-palette-cream/10 p-6 text-center">
            <Database className="w-12 h-12 text-gray-400 dark:text-palette-cream/40 mx-auto mb-4" />
            <h4 className="text-base font-medium text-palette-navy dark:text-palette-cream mb-2">
              No Datastore Configured
            </h4>
            <p className="text-sm text-gray-500 dark:text-palette-cream/60 max-w-md mx-auto">
              {hasWebsiteButNoDatastore
                ? "Your website URL has been entered but the datastore hasn't been created yet."
                : "Add your website URL in the Brand Identity tab to enable datastore indexing. This allows AI to generate content based on your website."}
            </p>
          </div>

          {hasWebsiteButNoDatastore && (
            <ContactSupportCard
              title="Need help with datastore setup?"
              description="If your datastore hasn't been automatically created after adding your website, please contact our support team for assistance."
            />
          )}
        </div>
      </div>
    )
  }

  const statusConfig = STATUS_CONFIG[searchConfig.status]

  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream mb-4">
          Datastore Configuration
        </h3>

        {/* Status Section */}
        <div className={cn(
          "rounded-lg border p-4 mb-6",
          searchConfig.status === 'failed'
            ? "border-red-200 dark:border-red-800/50 bg-red-50 dark:bg-red-900/10"
            : "border-gray-200 dark:border-palette-cream/10 bg-gray-50 dark:bg-palette-dark-lighter"
        )}>
          <div className="flex items-start justify-between gap-4 flex-wrap">
            <div>
              <p className="text-sm text-gray-500 dark:text-palette-cream/60 mb-2">Status</p>
              <StatusBadge status={searchConfig.status} />
            </div>
            {searchConfig.indexedPagesCount !== undefined && searchConfig.pageLimit !== undefined && (
              <div className="text-right">
                <p className="text-sm text-gray-500 dark:text-palette-cream/60 mb-1">Pages Indexed</p>
                <p className="text-2xl font-semibold text-palette-navy dark:text-palette-cream">
                  {searchConfig.indexedPagesCount}
                  <span className="text-sm font-normal text-gray-400 dark:text-palette-cream/50">
                    {' '}/{' '}{searchConfig.pageLimit}
                  </span>
                </p>
              </div>
            )}
          </div>
          <p className="text-sm text-gray-600 dark:text-palette-cream/70 mt-3">
            {statusConfig.description}
          </p>
          {searchConfig.status === 'failed' && searchConfig.error && (
            <div className="mt-3 p-3 bg-red-100 dark:bg-red-900/30 rounded-md">
              <p className="text-sm text-red-700 dark:text-red-300">
                <span className="font-medium">Error:</span> {searchConfig.error}
              </p>
            </div>
          )}
          {searchConfig.status === 'failed' && (
            <ContactSupportCard
              title="Datastore setup failed"
              description="There was an issue setting up your datastore. Please contact our support team to resolve this issue and get your datastore configured."
            />
          )}
        </div>

        {/* Details Section */}
        <div className="bg-white dark:bg-palette-dark-lighter rounded-lg border border-gray-200 dark:border-palette-cream/10">
          <InfoRow
            icon={Globe}
            label="Domain"
            value={searchConfig.domain}
          />
          <InfoRow
            icon={Server}
            label="Data Store ID"
            value={searchConfig.dataStoreId}
          />
          {searchConfig.engineId && (
            <InfoRow
              icon={Database}
              label="Engine ID"
              value={searchConfig.engineId}
            />
          )}
          <InfoRow
            icon={FileText}
            label="Page Limit"
            value={searchConfig.pageLimit ? `${searchConfig.pageLimit} pages` : undefined}
          />
          {searchConfig.updatedAt && (
            <InfoRow
              icon={Clock}
              label="Last Updated"
              value={new Date(searchConfig.updatedAt).toLocaleString()}
            />
          )}
        </div>
      </div>

      {/* Sitemaps Section */}
      {searchConfig.sitemaps && searchConfig.sitemaps.length > 0 && (
        <div className="border-t border-gray-200 dark:border-palette-cream/10 pt-6">
          <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream mb-4">
            Sitemaps
          </h3>
          <div className="bg-white dark:bg-palette-dark-lighter rounded-lg border border-gray-200 dark:border-palette-cream/10 divide-y divide-gray-200 dark:divide-palette-cream/10">
            {searchConfig.sitemaps.map((sitemap, index) => (
              <div key={index} className="flex items-center gap-3 px-4 py-3">
                <Link2 className="w-4 h-4 text-gray-400 dark:text-palette-cream/50 flex-shrink-0" />
                <a
                  href={sitemap}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-sm text-palette-navy dark:text-palette-cream hover:text-palette-gold dark:hover:text-palette-gold truncate"
                >
                  {sitemap}
                </a>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
