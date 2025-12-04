'use client'

import { useState } from 'react'
import * as React from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AlertCircle, CheckCircle, Loader2, Trash2 } from 'lucide-react'
import Link from 'next/link'
import { useAuth } from '@/components/auth/auth-context'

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
          setError('Verification token is missing. Please submit a new deletion request.')
          break
        case 'invalid_token':
          setError('Invalid verification token. Please submit a new deletion request.')
          break
        case 'already_verified':
          setError('This verification link has already been used. Please submit a new deletion request.')
          break
        case 'token_expired':
          setError('Verification link has expired. Please submit a new deletion request.')
          break
        case 'verification_failed':
          setError('Verification failed. Please try again.')
          break
        default:
          setError('An error occurred during verification.')
      }
      // Clean up URL
      window.history.replaceState({}, '', '/data-deletion-request')
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setIsSubmitting(true)

    try {
      const identifier = user?.email || email
      if (!identifier) {
        setError('Please provide an email address')
        setIsSubmitting(false)
        return
      }

      const response = await fetch('/api/public/data-deletion-request', {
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
        throw new Error(data.error || 'Failed to submit deletion request')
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
      setError(err instanceof Error ? err.message : 'An error occurred')
    } finally {
      setIsSubmitting(false)
    }
  }

  if (authLoading) {
    return (
      <div className="min-h-screen bg-palette-cream flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-palette-gold" />
      </div>
    )
  }

  // Success state - show confirmation code or verification message
  if (confirmationCode) {
    // Show verification required message
    if (confirmationCode === 'VERIFICATION_REQUIRED') {
      return (
        <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4">
          <Card className="w-full max-w-md bg-white border border-gray-200">
            <CardHeader>
              <div className="flex items-center gap-3 mb-2">
                <div className="p-2 rounded-full bg-blue-100">
                  <AlertCircle className="w-6 h-6 text-blue-600" />
                </div>
                <div className="flex-1">
                  <CardTitle className="text-xl text-palette-navy">
                    Verification Email Sent
                  </CardTitle>
                  <CardDescription>
                    Please check your email to verify your deletion request
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              {infoMessage && (
                <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-yellow-600 mt-0.5 flex-shrink-0" />
                    <p className="text-sm text-yellow-800">{infoMessage}</p>
                  </div>
                </div>
              )}
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <p className="text-sm font-semibold text-blue-900 mb-2">
                  Next Steps
                </p>
                <p className="text-xs text-blue-800 mb-2">
                  We&apos;ve sent a verification email to <strong>{user?.email || email}</strong>. 
                  Please check your inbox and click the verification link to confirm your deletion request.
                </p>
                <p className="text-xs text-blue-700 mt-2">
                  <strong>Security Note:</strong> This verification step ensures that only you can request 
                  deletion of your data. The verification link will expire in 24 hours.
                </p>
              </div>

              <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
                <p className="text-xs text-yellow-800">
                  <strong>Didn&apos;t receive the email?</strong> Check your spam folder or try submitting 
                  another request. If you didn&apos;t request this deletion, you can safely ignore the email.
                </p>
              </div>

              <div className="space-y-2">
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    setConfirmationCode(null)
                    setEmail('')
                    setError(null)
                    setInfoMessage(null)
                  }}
                >
                  Submit Another Request
                </Button>
                <Button
                  variant="outline"
                  className="w-full"
                  asChild
                >
                  <Link href="/">
                    Return to AntWork
                  </Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      )
    }

    // Show confirmation code (for direct requests without verification)
    return (
      <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4">
        <Card className="w-full max-w-md bg-white border border-gray-200">
          <CardHeader>
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 rounded-full bg-green-100">
                <CheckCircle className="w-6 h-6 text-green-600" />
              </div>
              <div className="flex-1">
                <CardTitle className="text-xl text-palette-navy">
                  Deletion Request Submitted
                </CardTitle>
                <CardDescription>
                  Your request has been received and will be reviewed by our team
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="bg-green-50 border border-green-200 rounded-lg p-4">
              <p className="text-sm font-semibold text-green-900 mb-2">
                Confirmation Code
              </p>
              <p className="text-xs text-green-800 font-mono bg-white p-2 rounded border break-all">
                {confirmationCode}
              </p>
              <p className="text-xs text-green-700 mt-2">
                Save this code for your records. You can use it to check the status of your deletion request. 
                Our team will review your request and process it manually to ensure accuracy. You will receive 
                an email confirmation once the deletion is complete.
              </p>
            </div>

            <div className="space-y-2">
              <Button
                asChild
                className="w-full bg-palette-navy hover:bg-palette-navy/90 text-white"
              >
                <Link href={`/data-deletion-status?id=${confirmationCode}`}>
                  Check Deletion Status
                </Link>
              </Button>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  setConfirmationCode(null)
                  setEmail('')
                  setError(null)
                }}
              >
                Submit Another Request
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4 py-8">
      <Card className="w-full max-w-lg bg-white border border-gray-200 shadow-lg">
        <CardHeader className="pb-4">
          <div className="flex items-center gap-3 mb-2">
            <div className="p-2 rounded-full bg-red-100">
              <Trash2 className="w-6 h-6 text-red-600" />
            </div>
            <div className="flex-1">
              <CardTitle className="text-xl text-palette-navy">
                Request Data Deletion
              </CardTitle>
              <CardDescription>
                Request deletion of your social media account data
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {/* Information Section */}
          <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-blue-600 mt-0.5 flex-shrink-0" />
              <div className="flex-1">
                <p className="text-sm font-semibold text-blue-900 mb-1">
                  What will be deleted?
                </p>
                <ul className="text-sm text-blue-800 space-y-1">
                  <li>• All stored social account connections (Facebook, Instagram, Threads, LinkedIn, X, YouTube, etc.)</li>
                  <li>• Authentication tokens and access tokens</li>
                  <li>• Any cached content from these platforms</li>
                </ul>
                <p className="text-xs text-blue-700 mt-2">
                  <strong>Note:</strong> Your AntWork account and other data will not be affected. Only social media account connections will be removed.
                </p>
              </div>
            </div>
          </div>

          {/* Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email Address</Label>
              <Input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email address"
                required
              />
              <p className="text-xs text-palette-navy/60">
                Enter the email address associated with your AntWork account
              </p>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 flex-shrink-0" />
                  <p className="text-sm text-red-800">{error}</p>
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
                    Processing...
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4 mr-2" />
                    Request Data Deletion
                  </>
                )}
              </Button>
            </div>
          </form>

          {/* Important Note */}
          <div className="bg-yellow-50 border border-yellow-200 rounded-lg p-4">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-yellow-600 mt-0.5 flex-shrink-0" />
              <div className="flex-1">
                <p className="text-sm font-semibold text-yellow-900 mb-1">
                  Important Information
                </p>
                <ul className="text-sm text-yellow-800 space-y-1">
                  <li>• Data deletion is permanent and cannot be undone</li>
                  <li>• Requests are reviewed manually to prevent unintended deletions</li>
                  <li>• Processing typically takes 24-48 hours after review</li>
                  <li>• You will receive an email confirmation once deletion is complete</li>
                  <li>• If you wish to use our service again, you&apos;ll need to reconnect your accounts</li>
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
              Return to AntWork
            </Link>
            <Link
              href="/privacy"
              className="text-xs text-palette-navy/60 hover:text-palette-navy/80 underline block text-center"
            >
              Privacy Policy
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

