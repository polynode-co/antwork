'use client';

import React from 'react';
import { useTranslations } from 'next-intl';

interface ErrorDisplayProps {
  error: Error | null;
}

export function ErrorDisplay({ error }: ErrorDisplayProps) {
  const t = useTranslations('errors.boundary');
  const isEnvError = error?.message?.includes('environment variable') || 
                    error?.message?.includes('NEXT_PUBLIC_') ||
                    error?.message?.includes('Firebase initialization');

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4">
      <div className="max-w-2xl w-full bg-white rounded-lg shadow-lg p-8 border border-red-200">
        <div className="flex items-center gap-3 mb-4">
          <div className="flex-shrink-0">
            <svg className="h-8 w-8 text-red-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
          </div>
          <h1 className="text-2xl font-bold text-gray-900">
            {isEnvError ? t('configurationError') : t('applicationError')}
          </h1>
        </div>

        <div className="mt-4">
          <p className="text-gray-700 mb-4">
            {isEnvError ? (
              <>
                {t('envErrorDescription')}
                {' '}
                {t('envErrorDescription2')}
              </>
            ) : (
              t('unexpectedError')
            )}
          </p>

          <div className="bg-red-50 border border-red-200 rounded-md p-4 mb-4">
            <p className="text-sm font-mono text-red-800 break-words">
              {error?.message || t('unknownError')}
            </p>
          </div>

          {isEnvError && (
            <div className="bg-yellow-50 border border-yellow-200 rounded-md p-4 mb-4">
              <h3 className="text-sm font-semibold text-yellow-800 mb-2">{t('howToFix')}</h3>
              <ul className="text-sm text-yellow-700 list-disc list-inside space-y-1">
                <li>{t('fixStep1')}</li>
                <li>{t('fixStep2')}</li>
                <li>{t('fixStep3')}</li>
                <li>{t('fixStep4')}</li>
              </ul>
            </div>
          )}

          <div className="mt-6 flex gap-3">
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors"
            >
              {t('reloadPage')}
            </button>
            {isEnvError && (
              <a
                href="https://console.cloud.google.com/cloud-build/builds"
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 bg-gray-200 text-gray-800 rounded-md hover:bg-gray-300 transition-colors"
              >
                {t('viewBuildLogs')}
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}



