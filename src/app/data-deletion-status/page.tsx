import { Suspense } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CheckCircle, Clock, AlertCircle } from 'lucide-react';

interface DataDeletionStatusPageProps {
  searchParams: {
    id?: string;
  };
}

/**
 * Data Deletion Status Page
 * Shows users the status of their data deletion request
 * Required by Facebook's data deletion callback requirements
 */
export default function DataDeletionStatusPage({ searchParams }: DataDeletionStatusPageProps) {
  const confirmationCode = searchParams.id;

  if (!confirmationCode) {
    return (
      <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="text-palette-navy">Data Deletion Request</CardTitle>
            <CardDescription>
              Invalid or missing confirmation code
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-palette-navy/70 text-sm">
              Please check the confirmation code provided in your deletion request email.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="text-palette-navy flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-green-600" />
            Data Deletion Request Received
          </CardTitle>
          <CardDescription>
            Your request to delete your data has been processed
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <label className="text-sm font-medium text-palette-navy">Confirmation Code</label>
            <p className="text-sm text-palette-navy/70 font-mono bg-palette-cream/50 p-2 rounded border">
              {confirmationCode}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Badge variant="secondary" className="bg-green-100 text-green-800">
              <CheckCircle className="w-3 h-3 mr-1" />
              Completed
            </Badge>
            <span className="text-xs text-palette-navy/60">
              {new Date().toLocaleDateString()}
            </span>
          </div>

          <div className="space-y-3 text-sm text-palette-navy/70">
            <p>
              <strong>What was deleted:</strong>
            </p>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>Your account information</li>
              <li>All stored Facebook data</li>
              <li>Authentication tokens</li>
              <li>Any cached content</li>
            </ul>
          </div>

          <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-blue-600 mt-0.5 flex-shrink-0" />
              <div className="text-xs text-blue-800">
                <p className="font-medium mb-1">Important Note:</p>
                <p>
                  Data deletion is permanent and cannot be undone. If you wish to use our service again, 
                  you will need to create a new account.
                </p>
              </div>
            </div>
          </div>

          <div className="pt-2">
            <a 
              href="/" 
              className="text-palette-gold hover:text-palette-gold/80 text-sm font-medium underline"
            >
              Return to AntWork
            </a>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}


