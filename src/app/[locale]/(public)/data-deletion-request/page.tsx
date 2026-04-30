'use client'

import { useState } from 'react'
import * as React from 'react'
import { AlertCircle, CheckCircle, Loader2, Trash2, Mail, ArrowRight } from 'lucide-react'
import { Link } from '@/i18n/routing'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations } from 'next-intl'
import { LandingHeader } from '@/components/landing/ai-native/landing-header'
import { LandingFooter } from '@/components/landing/ai-native/landing-footer'

/**
 * Data Deletion Request — public, GDPR/CCPA-compliant entry point.
 * Cream/editorial design matching the new public site pattern.
 */

function Eyebrow({ children, tone = 'orange' }: { children: React.ReactNode; tone?: 'orange' | 'muted' }) {
  const colors =
    tone === 'orange'
      ? 'bg-[#FF6D1F] text-[#FF6D1F]'
      : 'bg-[#777777] text-[#777777]'
  const [bg, text] = colors.split(' ')
  return (
    <div className="flex items-center gap-2.5">
      <span className={`w-6 h-px ${bg}`} />
      <span className={`font-sans text-[11px] font-bold tracking-[0.25em] ${text} uppercase`}>
        {children}
      </span>
    </div>
  )
}

const labelClass =
  'block font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase mb-2'
const inputClass =
  'w-full px-4 py-3 bg-[#FDFCF9] border border-[#E5E2DC] text-[#1A1A1A] font-sans text-[14px] focus:outline-none focus:border-[#FF6D1F] transition-colors placeholder:text-[#999999]'

export default function DataDeletionRequestPage() {
  const { user, loading: authLoading } = useAuth()
  const t = useTranslations('dataDeletion.request')
  const tErrors = useTranslations('dataDeletion.request.errors')
  const [email, setEmail] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [confirmationCode, setConfirmationCode] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [infoMessage, setInfoMessage] = useState<string | null>(null)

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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: identifier, userId: user?.uid || null }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.error || tErrors('failedToSubmit'))
      }

      if (data.requiresVerification) {
        setConfirmationCode('VERIFICATION_REQUIRED')
        if (data.alreadySent && data.message) {
          setInfoMessage(data.message)
          setError(null)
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

  const Page = ({ children }: { children: React.ReactNode }) => (
    <div className="bg-[#FDFCF9] text-[#1A1A1A] min-h-screen">
      <LandingHeader />
      <main>{children}</main>
      <LandingFooter />
    </div>
  )

  if (authLoading) {
    return (
      <Page>
        <div className="px-6 md:px-12 lg:px-[72px] py-32 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#FF6D1F]" />
        </div>
      </Page>
    )
  }

  // Verification email sent — editorial notice card
  if (confirmationCode === 'VERIFICATION_REQUIRED') {
    return (
      <Page>
        <section className="px-6 md:px-12 lg:px-[72px] pt-16 md:pt-24 pb-20">
          <div className="max-w-2xl mx-auto flex flex-col gap-6">
            <Eyebrow>{t('verificationEmailSent')}</Eyebrow>
            <h1 className="font-playfair text-[36px] md:text-[44px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.1]">
              {t('verificationEmailSent')}
            </h1>
            <p className="font-sans text-[15px] md:text-[16px] text-[#555555] leading-[1.65]">
              {t('verificationEmailDescription')}
            </p>

            {infoMessage && (
              <div className="bg-[#FFF7F2] border border-[#F7D6C1] p-5 flex items-start gap-3">
                <AlertCircle className="w-4 h-4 text-[#FF6D1F] mt-0.5 shrink-0" />
                <p className="font-sans text-[13px] text-[#1A1A1A] leading-[1.6]">{infoMessage}</p>
              </div>
            )}

            <div className="bg-[#FAF7F1] border border-[#E5E2DC] p-6 flex flex-col gap-3">
              <Eyebrow>{t('nextSteps')}</Eyebrow>
              <p className="font-sans text-[14px] text-[#1A1A1A] leading-[1.6]">
                {t('verificationEmailContent', { email: user?.email || email })}
              </p>
              <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">
                <span className="font-semibold text-[#1A1A1A]">{t('securityNote')}</span>{' '}
                {t('securityNoteContent')}
              </p>
            </div>

            <div className="bg-[#FAF7F1] border border-[#E5E2DC] p-6">
              <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">
                <span className="font-semibold text-[#1A1A1A]">{t('didntReceiveEmail')}</span>{' '}
                {t('didntReceiveEmailContent')}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <button
                onClick={() => {
                  setConfirmationCode(null)
                  setEmail('')
                  setError(null)
                  setInfoMessage(null)
                }}
                className="flex-1 py-3 px-5 font-sans text-[14px] font-semibold border border-[#1A1A1A] text-[#1A1A1A] hover:bg-[#1A1A1A] hover:text-[#FDFCF9] transition-colors"
              >
                {t('submitAnotherRequest')}
              </button>
              <Link
                href="/"
                className="flex-1 py-3 px-5 inline-flex items-center justify-center gap-2 font-sans text-[14px] font-semibold bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] transition-colors"
              >
                {t('returnToAntwork')}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </section>
      </Page>
    )
  }

  // Confirmation code (direct submission, no verification)
  if (confirmationCode) {
    return (
      <Page>
        <section className="px-6 md:px-12 lg:px-[72px] pt-16 md:pt-24 pb-20">
          <div className="max-w-2xl mx-auto flex flex-col gap-6">
            <div className="flex items-center gap-2.5">
              <CheckCircle className="w-5 h-5 text-[#16A34A]" />
              <Eyebrow>{t('deletionRequestSubmitted')}</Eyebrow>
            </div>
            <h1 className="font-playfair text-[36px] md:text-[44px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.1]">
              {t('deletionRequestSubmitted')}
            </h1>
            <p className="font-sans text-[15px] md:text-[16px] text-[#555555] leading-[1.65]">
              {t('deletionRequestDescription')}
            </p>

            <div className="bg-[#F1F8F4] border border-[#BBE3C9] p-6 flex flex-col gap-3">
              <span className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#16A34A] uppercase">
                {t('confirmationCode')}
              </span>
              <code className="font-mono text-[13px] text-[#1A1A1A] bg-[#FDFCF9] border border-[#E5E2DC] p-3 break-all">
                {confirmationCode}
              </code>
              <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">
                {t('confirmationCodeHelp')}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              <Link
                href={`/data-deletion-status?id=${confirmationCode}`}
                className="flex-1 py-3 px-5 inline-flex items-center justify-center gap-2 font-sans text-[14px] font-semibold bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] transition-colors"
              >
                {t('checkDeletionStatus')}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
              <button
                onClick={() => {
                  setConfirmationCode(null)
                  setEmail('')
                  setError(null)
                }}
                className="flex-1 py-3 px-5 font-sans text-[14px] font-semibold border border-[#1A1A1A] text-[#1A1A1A] hover:bg-[#1A1A1A] hover:text-[#FDFCF9] transition-colors"
              >
                {t('submitAnotherRequest')}
              </button>
            </div>
          </div>
        </section>
      </Page>
    )
  }

  // Default: request form
  return (
    <Page>
      {/* Hero */}
      <section className="px-6 md:px-12 lg:px-[72px] pt-16 md:pt-24 pb-12 md:pb-16">
        <div className="max-w-4xl mx-auto flex flex-col gap-5 items-start">
          <Eyebrow>{t('eyebrow') || 'Data Deletion'}</Eyebrow>
          <h1 className="font-playfair text-[40px] sm:text-[52px] md:text-[64px] font-semibold text-[#1A1A1A] tracking-[-0.025em] leading-[1.05] max-w-3xl">
            {t('title')}
          </h1>
          <p className="font-sans text-[16px] md:text-[17px] text-[#555555] leading-[1.65] max-w-2xl">
            {t('subtitle')}
          </p>
        </div>
      </section>

      {/* Body */}
      <section className="px-6 md:px-12 lg:px-[72px] pb-20 md:pb-24">
        <div className="max-w-3xl mx-auto flex flex-col gap-8">
          {/* What will be deleted */}
          <div className="bg-[#FAF7F1] border border-[#E5E2DC] p-6 sm:p-8 flex flex-col gap-4">
            <Eyebrow>{t('whatWillBeDeleted')}</Eyebrow>
            <ul className="flex flex-col gap-2.5">
              {[
                t('whatWillBeDeletedItems.connections'),
                t('whatWillBeDeletedItems.tokens'),
                t('whatWillBeDeletedItems.cached'),
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span className="mt-2 w-3 h-px bg-[#FF6D1F] shrink-0" />
                  <span className="font-sans text-[14px] text-[#1A1A1A] leading-[1.55]">{item}</span>
                </li>
              ))}
            </ul>
            <p className="font-sans text-[13px] text-[#555555] leading-[1.6]">
              <span className="font-semibold text-[#1A1A1A]">{t('note')}</span> {t('noteContent')}
            </p>
          </div>

          {/* Form */}
          <form
            onSubmit={handleSubmit}
            className="bg-[#FAF7F1] border border-[#E5E2DC] p-6 sm:p-10 flex flex-col gap-5"
          >
            <div className="flex flex-col gap-3 mb-2">
              <Eyebrow>{t('formLabel') || 'Submit your request'}</Eyebrow>
              <h2 className="font-playfair text-[24px] md:text-[28px] font-semibold text-[#1A1A1A] tracking-[-0.02em]">
                {t('formHeadline') || t('title')}
              </h2>
            </div>

            <div>
              <label htmlFor="email" className={labelClass}>
                {t('emailLabel')}
              </label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#777777] pointer-events-none" />
                <input
                  id="email"
                  type="email"
                  value={user?.email || email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('emailPlaceholder')}
                  required
                  disabled={!!user?.email}
                  className={`${inputClass} pl-10 disabled:opacity-70 disabled:cursor-not-allowed`}
                />
              </div>
              <p className="font-sans text-[12px] text-[#777777] mt-2 leading-[1.5]">
                {t('emailHelp')}
              </p>
            </div>

            {error && (
              <div className="bg-[#FEF2F2] border border-[#FECACA] p-4 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-[#B91C1C] mt-0.5 shrink-0" />
                <p className="font-sans text-[13px] text-[#B91C1C] leading-[1.55]">{error}</p>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting || !(email || user?.email)}
              className="w-full py-3.5 px-5 inline-flex items-center justify-center gap-2 font-sans text-[14px] font-semibold bg-[#B91C1C] text-[#FDFCF9] hover:bg-[#991B1B] transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {t('processing')}
                </>
              ) : (
                <>
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('submitButton')}
                </>
              )}
            </button>
          </form>

          {/* Important */}
          <div className="bg-[#FAF7F1] border border-[#E5E2DC] p-6 sm:p-8 flex flex-col gap-4">
            <Eyebrow>{t('importantTitle')}</Eyebrow>
            <ul className="flex flex-col gap-2.5">
              {[
                t('importantItems.permanent'),
                t('importantItems.manual'),
                t('importantItems.processing'),
                t('importantItems.confirmation'),
                t('importantItems.reconnect'),
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span className="mt-2 w-3 h-px bg-[#FF6D1F] shrink-0" />
                  <span className="font-sans text-[14px] text-[#1A1A1A] leading-[1.55]">{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {/* Footer links */}
          <div className="flex items-center justify-center gap-4 pt-2 font-sans text-[13px]">
            <Link href="/" className="text-[#1A1A1A] hover:text-[#FF6D1F] transition-colors">
              {t('returnToAntwork')}
            </Link>
            <span className="text-[#CCCCCC]">·</span>
            <Link href="/privacy" className="text-[#777777] hover:text-[#FF6D1F] transition-colors">
              {t('privacyPolicy')}
            </Link>
          </div>
        </div>
      </section>
    </Page>
  )
}
