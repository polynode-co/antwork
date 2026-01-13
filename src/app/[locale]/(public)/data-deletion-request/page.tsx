'use client'

import { useState } from 'react'
import * as React from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AlertCircle, CheckCircle, Loader2, Trash2 } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations } from 'next-intl'
import { Header } from '@/components/layout/header'
import { Footer } from '@/components/layout/footer'

/**
 * Data Deletion Request Page
 * 
 * This page serves as the "Data deletion instructions URL" for all platforms.
 * Users can request deletion of their social media account data.
 * Works for ALL platforms (Facebook, Instagram, Threads, LinkedIn, X, YouTube, etc.).
 * 
 * This page is accessible WITHOUT login for compliance purposes.
 * 
 * Users can:
 * 1. Request deletion if logged in (shows their connected accounts)
 * 2. Request deletion by email if not logged in
 * 3. View deletion status with confirmation code
 * 
 * Note: Deletions are NOT automatic - admin receives email notification for manual review
 * to prevent unintended deletions.
 */

export default function DataDeletionRequestPage() {
  const { user, loading: authLoading } = useAuth()
  const t = useTranslations('dataDeletion.request')
  const tErrors = useTranslations('dataDeletion.request.errors')
  const [email, setEmail] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [confirmationCode, setConfirmationCode] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)

  // Check for error in URL params (from verification redirect)
  React.useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search)
    const errorParam = urlParams.get('error')
    if (errorParam) {
      switch (errorParam) {
        case 'missing_token':
          setError(tErrors('missingToken'))
          break
        case 'invalid_token':
          setError(tErrors('invalidToken'))
          break
        case 'already_verified':
          setError(tErrors('alreadyVerified'))
          break
        case 'token_expired':
          setError(tErrors('tokenExpired'))
          break
        case 'verification_failed':
          setError(tErrors('verificationFailed'))
          break
        default:
          setError(tErrors('verificationError'))
      }
      // Clean up URL
      window.history.replaceState({}, '', '/data-deletion-request')
    }
  }, [tErrors])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setIsSubmitting(true)

    try {
      const identifier = user?.email || email
      if (!identifier) {
        setError(tErrors('emailRequired'))
        setIsSubmitting(false)
        return
      }

      const response = await fetch('/api/data-deletion-request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          email: identifier,
          userId: user?.uid || null,
        }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || tErrors('failedToSubmit'))
      }

      // Check if verification is required
      if (data.requiresVerification) {
        // Show verification message instead of confirmation code
        setConfirmationCode('VERIFICATION_REQUIRED')
        // Show informational message if email was already sent
        if (data.alreadySent && data.message) {
          setInfoMessage(data.message)
          setError(null) // Clear any previous errors
        } else {
          setInfoMessage(null)
        }
      } else {
        setConfirmationCode(data.confirmationCode)
        setInfoMessage(null)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : tErrors('errorOccurred'))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (authLoading) {
    return (
      <main className="bg-[#222222] min-h-screen">
        <Header />
        <div className="pt-32 pb-20 flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-palette-gold" />
        </div>
        <Footer />
      </main>
    )
  }

  // Success state - show confirmation code or verification message
  if (confirmationCode) {
    // Show verification required message
    if (confirmationCode === 'VERIFICATION_REQUIRED') {
      return (
        <main className="bg-[#222222] min-h-screen">
          <Header />
          <div className="pt-32 pb-20 flex items-center justify-center p-4">
            <Card className="w-full max-w-md bg-[#2a2a2a] border border-palette-cream/10">
              <CardHeader>
                <div className="flex items-center gap-3 mb-2">
                  <div className="p-2 rounded-full bg-blue-500/20">
                    <AlertCircle className="w-6 h-6 text-blue-400" />
                  </div>
                  <div className="flex-1">
                    <CardTitle className="text-xl text-palette-cream">
                      {t('verificationEmailSent')}
                    </CardTitle>
                    <CardDescription className="text-palette-cream/70">
                      {t('verificationEmailDescription')}
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {infoMessage && (
                  <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 text-yellow-400 mt-0.5 flex-shrink-0" />
                      <p className="text-sm text-yellow-300">{infoMessage}</p>
                    </div>
                  </div>
                )}
                <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4">
                  <p className="text-sm font-semibold text-blue-300 mb-2">
                    {t('nextSteps')}
                  </p>
                  <p className="text-xs text-blue-200 mb-2">
                    {t('verificationEmailContent', { email: user?.email || email })}
                  </p>
                  <p className="text-xs text-blue-200 mt-2">
                    <strong>{t('securityNote')}</strong> {t('securityNoteContent')}
                  </p>
                </div>

                <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4">
                  <p className="text-xs text-yellow-300">
                    <strong>{t('didntReceiveEmail')}</strong> {t('didntReceiveEmailContent')}
                  </p>
                </div>

              <div className="space-y-2">
                <Button
                  variant="outline"
                  className="w-full hover:text-foreground"
                  onClick={() => {
                    setConfirmationCode(null)
                    setEmail('')
                    setError(null)
                    setInfoMessage(null)
                  }}
                >
                  {t('submitAnotherRequest')}
                </Button>
                <Button
                  variant="outline"
                  className="w-full hover:text-foreground"
                  asChild
                >
                  <Link href="/">
                    {t('returnToAntwork')}
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>
          </div>
          <Footer />
        </main>
      )
    }

    // Show confirmation code (for direct requests without verification)
    return (
      <main className="bg-[#222222] min-h-screen">
        <Header />
        <div className="pt-32 pb-20 flex items-center justify-center p-4">
          <Card className="w-full max-w-md bg-[#2a2a2a] border border-palette-cream/10">
            <CardHeader>
              <div className="flex items-center gap-3 mb-2">
                <div className="p-2 rounded-full bg-green-500/20">
                  <CheckCircle className="w-6 h-6 text-green-400" />
                </div>
                <div className="flex-1">
                  <CardTitle className="text-xl text-palette-cream">
                    {t('deletionRequestSubmitted')}
                  </CardTitle>
                  <CardDescription className="text-palette-cream/70">
                    {t('deletionRequestDescription')}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="bg-green-500/10 border border-green-500/30 rounded-lg p-4">
                <p className="text-sm font-semibold text-green-300 mb-2">
                  {t('confirmationCode')}
                </p>
                <p className="text-xs text-green-200 font-mono bg-[#222222] p-2 rounded border border-palette-cream/10 break-all">
                  {confirmationCode}
                </p>
                <p className="text-xs text-green-200 mt-2">
                  {t('confirmationCodeHelp')}
                </p>
              </div>

            <div className="space-y-2">
              <Button
                asChild
                className="w-full bg-palette-navy hover:bg-palette-navy/90 text-white"
              >
                <Link href={`/data-deletion-status?id=${confirmationCode}`}>
                  {t('checkDeletionStatus')}
                </Link>
              </Button>
              <Button
                variant="outline"
                className="w-full hover:text-foreground"
                onClick={() => {
                  setConfirmationCode(null)
                  setEmail('')
                  setError(null)
                }}
              >
                {t('submitAnotherRequest')}
              </Button>
            </div>
          </CardContent>
        </Card>
        </div>
        <Footer />
      </main>
    )
  }

  return (
    <main className="bg-[#222222] min-h-screen">
      <Header />
      <div className="pt-32 pb-20 flex items-center justify-center p-4">
        <Card className="w-full max-w-lg bg-[#2a2a2a] border border-palette-cream/10 shadow-lg">
          <CardHeader className="pb-4">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 rounded-full bg-red-500/20">
                <Trash2 className="w-6 h-6 text-red-400" />
              </div>
              <div className="flex-1">
                <CardTitle className="text-xl text-palette-cream">
                  {t('title')}
                </CardTitle>
                <CardDescription className="text-palette-cream/70">
                  {t('subtitle')}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Information Section */}
            <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-blue-400 mt-0.5 flex-shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-blue-300 mb-1">
                    {t('whatWillBeDeleted')}
                  </p>
                  <ul className="text-sm text-blue-200 space-y-1">
                    <li>• {t('whatWillBeDeletedItems.connections')}</li>
                    <li>• {t('whatWillBeDeletedItems.tokens')}</li>
                    <li>• {t('whatWillBeDeletedItems.cached')}</li>
                  </ul>
                  <p className="text-xs text-blue-200 mt-2">
                    <strong>{t('note')}</strong> {t('noteContent')}
                  </p>
                </div>
              </div>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email" className="text-palette-cream">{t('emailLabel')}</Label>
                <Input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('emailPlaceholder')}
                  required
                  className="bg-[#222222] border-palette-cream/10 text-palette-cream focus:border-[#ff6d1f] focus:ring-[#ff6d1f]/20"
                />
                <p className="text-xs text-palette-cream/60">
                  {t('emailHelp')}
                </p>
              </div>

              {error && (
                <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-3">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-400 mt-0.5 flex-shrink-0" />
                    <p className="text-sm text-red-300">{error}</p>
                  </div>
                </div>
              )}

              <div className="pt-2">
                <Button
                  type="submit"
                  disabled={isSubmitting || !(email || user?.email)}
                  className="w-full bg-red-600 hover:bg-red-700 text-white"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      {t('processing')}
                    </>
                  ) : (
                    <>
                      <Trash2 className="w-4 h-4 mr-2" />
                      {t('submitButton')}
                    </>
                  )}
                </Button>
              </div>
            </form>

            {/* Important Note */}
            <div className="bg-yellow-500/10 border border-yellow-500/30 rounded-lg p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-yellow-400 mt-0.5 flex-shrink-0" />
                <div className="flex-1">
                  <p className="text-sm font-semibold text-yellow-300 mb-1">
                    {t('importantTitle')}
                  </p>
                  <ul className="text-sm text-yellow-200 space-y-1">
                    <li>• {t('importantItems.permanent')}</li>
                    <li>• {t('importantItems.manual')}</li>
                    <li>• {t('importantItems.processing')}</li>
                    <li>• {t('importantItems.confirmation')}</li>
                    <li>• {t('importantItems.reconnect')}</li>
                  </ul>
                </div>
              </div>
            </div>

            {/* Links */}
            <div className="pt-2 space-y-2">
              <Link
                href="/"
                className="text-sm text-palette-gold hover:text-palette-gold/80 font-medium underline block text-center"
              >
                {t('returnToAntwork')}
              </Link>
              <Link
                href="/privacy"
                className="text-xs text-palette-cream/60 hover:text-palette-cream/80 underline block text-center"
              >
                {t('privacyPolicy')}
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
      <Footer />
    </main>
  )
}

