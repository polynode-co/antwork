import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CheckCircle, AlertCircle, Loader2, ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { FacebookDataDeletionService } from '@/services/facebook-data-deletion-service';
import { CopyConfirmationCode } from '@/components/data-deletion/copy-confirmation-code';
import { setRequestLocale } from 'next-intl/server';
import { getMessages, createTranslator } from '@/lib/translations';
import type { Metadata } from 'next';
import { generatePageMetadata } from '@/lib/seo';

interface DataDeletionStatusPageProps {
  searchParams: {
    id?: string;
  };
  params: Promise<{ locale: string }>;
}

/**
 * Data Deletion Status Page
 * Shows users the status of their data deletion request
 * Used for tracking user-initiated data deletion requests
 */

// Force dynamic rendering since this page uses searchParams
export const dynamic = 'force-dynamic';

// Generate metadata for SEO
export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  
  const titles = {
    en: 'Data Deletion Status - Antwork',
    es: 'Estado de Eliminación de Datos - Antwork',
  };
  
  const descriptions = {
    en: 'Check the status of your data deletion request from Antwork.',
    es: 'Verifica el estado de tu solicitud de eliminación de datos de Antwork.',
  };
  
  return generatePageMetadata({
    locale,
    title: titles[locale as keyof typeof titles] || titles.en,
    description: descriptions[locale as keyof typeof descriptions] || descriptions.en,
    path: '/data-deletion-status',
    noIndex: true, // This page should not be indexed (contains user-specific data)
  });
}

export default async function DataDeletionStatusPage({ searchParams, params }: DataDeletionStatusPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);
  
  const messages = getMessages(locale);
  const t = createTranslator(messages, 'dataDeletion.status');
  
  const confirmationCode = searchParams.id;

  if (!confirmationCode) {
    return (
      <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4">
        <Card className="w-full max-w-md bg-white">
          <CardHeader>
            <CardTitle className="text-palette-navy">{String(t('title'))}</CardTitle>
            <CardDescription>
              {String(t('invalidCode'))}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-palette-navy/70 text-sm">
              {String(t('invalidCodeDescription'))}
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Fetch deletion status directly from service
  let deletionStatus = null;
  let error: string | null = null;

  try {
    deletionStatus = await FacebookDataDeletionService.getDeletionStatus(confirmationCode);
    if (!deletionStatus) {
      error = String(t('unableToFetch'));
    }
  } catch (err) {
    console.error('Error fetching deletion status:', err);
    error = String(t('unableToFetch'));
  }

  // Show error state
  if (error || !deletionStatus) {
    return (
      <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4">
        <Card className="w-full max-w-md bg-white">
          <CardHeader>
            <CardTitle className="text-palette-navy flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-red-600" />
              {String(t('errorLoadingStatus'))}
            </CardTitle>
            <CardDescription>
              {error || String(t('unableToFetch'))}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="text-sm font-medium text-palette-navy">{String(t('confirmationCode'))}</label>
              <p className="text-sm text-palette-navy/70 font-mono bg-palette-cream/50 p-2 rounded border">
                {confirmationCode}
              </p>
            </div>
            <p className="text-sm text-palette-navy/70">
              {String(t('tryAgainLater'))}
            </p>
            <div className="pt-2">
              <Link 
                href="/" 
                className="text-palette-gold hover:text-palette-gold/80 text-sm font-medium underline"
              >
                {String(t('returnToAntwork'))}
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  // Determine status badge and icon
  const statusConfig = {
    pending: {
      badge: 'bg-yellow-100 text-yellow-800',
      icon: Loader2,
      label: String(t('status.pending.label')),
      title: String(t('status.pending.title')),
      description: String(t('status.pending.description'))
    },
    completed: {
      badge: 'bg-green-100 text-green-800',
      icon: CheckCircle,
      label: String(t('status.completed.label')),
      title: String(t('status.completed.title')),
      description: String(t('status.completed.description'))
    },
    failed: {
      badge: 'bg-red-100 text-red-800',
      icon: AlertCircle,
      label: String(t('status.failed.label')),
      title: String(t('status.failed.title')),
      description: String(t('status.failed.description'))
    }
  };

  const config = statusConfig[deletionStatus.status];
  const StatusIcon = config.icon;
  
  // Handle date formatting - Firestore Timestamps need special handling
  let requestedDate = 'Unknown';
  let requestedTime = '';
  try {
    if (deletionStatus.requestedAt) {
      // Handle Firestore Timestamp objects
      let date: Date;
      if (deletionStatus.requestedAt instanceof Date) {
        date = deletionStatus.requestedAt;
      } else if (typeof deletionStatus.requestedAt === 'object' && 'toDate' in deletionStatus.requestedAt) {
        date = (deletionStatus.requestedAt as { toDate: () => Date }).toDate();
      } else {
        date = new Date(deletionStatus.requestedAt);
      }
      
      if (!isNaN(date.getTime())) {
        requestedDate = date.toLocaleDateString(locale === 'es' ? 'es-ES' : 'en-US', { 
          year: 'numeric', 
          month: 'long', 
          day: 'numeric' 
        });
        requestedTime = date.toLocaleTimeString(locale === 'es' ? 'es-ES' : 'en-US', { 
          hour: '2-digit', 
          minute: '2-digit' 
        });
      }
    }
  } catch (e) {
    console.error('Error formatting date:', e);
  }

  const platformName = deletionStatus.platform 
    ? deletionStatus.platform.charAt(0).toUpperCase() + deletionStatus.platform.slice(1)
    : 'Facebook';

  return (
    <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4 py-8">
      <Card className="w-full max-w-lg bg-white border border-gray-200 shadow-lg">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-3 mb-2">
            <div className={`p-2 rounded-full ${
              deletionStatus.status === 'completed' ? 'bg-green-100' :
              deletionStatus.status === 'failed' ? 'bg-red-100' :
              'bg-yellow-100'
            }`}>
              <StatusIcon className={`w-6 h-6 ${
                deletionStatus.status === 'completed' ? 'text-green-600' :
                deletionStatus.status === 'failed' ? 'text-red-600' :
                'text-yellow-600'
              } ${deletionStatus.status === 'pending' ? 'animate-spin' : ''}`} />
            </div>
            <div className="flex-1">
              <CardTitle className="text-xl text-palette-navy mb-1">
                {config.title}
              </CardTitle>
              <CardDescription className="text-sm">
                {config.description}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Confirmation Code Section */}
          <div className="space-y-2">
            <label className="text-sm font-semibold text-palette-navy">{String(t('confirmationCode'))}</label>
            <div className="relative">
              <div className="flex items-center gap-2 bg-white border border-gray-300 rounded-lg p-3 pr-12">
                <code className="text-xs text-palette-navy/80 font-mono flex-1 break-all">
                  {confirmationCode}
                </code>
              </div>
              <CopyConfirmationCode code={confirmationCode} />
            </div>
            <p className="text-xs text-palette-navy/60">
              {String(t('saveCodeForRecords'))}
            </p>
          </div>

          {/* Status Badge and Date */}
          <div className="flex items-center justify-between flex-wrap gap-3">
            <Badge 
              variant="secondary" 
              className={`${config.badge} px-3 py-1.5 font-medium`}
            >
              <StatusIcon className={`w-3.5 h-3.5 mr-1.5 ${deletionStatus.status === 'pending' ? 'animate-spin' : ''}`} />
              {config.label}
            </Badge>
            <div className="text-sm text-palette-navy/70">
              <span className="font-medium">{String(t('requested'))}</span>{' '}
              <span>{requestedDate}</span>
              {requestedTime && <span className="text-palette-navy/60"> {locale === 'es' ? 'a las' : 'at'} {requestedTime}</span>}
            </div>
          </div>

          {/* What was deleted (for completed status) */}
          {deletionStatus.status === 'completed' && (
            <div className="bg-green-50 border border-green-200 rounded-lg p-4 space-y-3">
              <h3 className="text-sm font-semibold text-green-900 flex items-center gap-2">
                <CheckCircle className="w-4 h-4" />
                {String(t('whatWasDeleted'))}
              </h3>
              <ul className="space-y-2 text-sm text-green-800">
                <li className="flex items-start gap-2">
                  <span className="text-green-600 mt-1">•</span>
                  <span>{String(t('whatWasDeletedItems.allData', { platform: platformName }))}</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-600 mt-1">•</span>
                  <span>{String(t('whatWasDeletedItems.tokens'))}</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-600 mt-1">•</span>
                  <span>{String(t('whatWasDeletedItems.connections'))}</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="text-green-600 mt-1">•</span>
                  <span>{String(t('whatWasDeletedItems.cached'))}</span>
                </li>
              </ul>
            </div>
          )}

          {/* Error message (for failed status) */}
          {deletionStatus.status === 'failed' && (
            <div className="bg-red-50 border border-red-200 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-red-600 mt-0.5 flex-shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-red-900 mb-1">{String(t('processingError'))}</p>
                  <p className="text-sm text-red-800">
                    {String(t('processingErrorContent'))}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Processing message (for pending status) */}
          {deletionStatus.status === 'pending' && (
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <Loader2 className="w-5 h-5 text-blue-600 mt-0.5 flex-shrink-0 animate-spin" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-blue-900 mb-1">{String(t('processing'))}</p>
                  <p className="text-sm text-blue-800">
                    {String(t('processingContent'))}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Important Note */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-blue-600 mt-0.5 flex-shrink-0" />
              <div className="flex-1">
                <p className="text-sm font-semibold text-blue-900 mb-1">{String(t('importantNote'))}</p>
                <p className="text-sm text-blue-800">
                  {String(t('importantNoteContent'))}
                </p>
              </div>
            </div>
          </div>

          {/* Return Button */}
          <div className="pt-2">
            <Button 
              asChild
              className="w-full bg-palette-navy hover:bg-palette-navy/90 text-white"
            >
              <Link href="/" className="flex items-center justify-center gap-2">
                <ExternalLink className="w-4 h-4" />
                {String(t('returnToAntwork'))}
              </Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}


