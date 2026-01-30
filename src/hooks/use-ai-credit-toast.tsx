'use client'

import { useCallback } from 'react'
import { toast } from 'sonner'
import { useAuth } from '@/components/auth/auth-context'
import { useTranslations } from 'next-intl'
import { AlertTriangle, Zap } from 'lucide-react'

interface CreditErrorToastOptions {
  isTrialing?: boolean
  onPayAsYouGoEnabled?: () => void
  onTrialEnded?: () => void
}

export function useAICreditToast() {
  const { user } = useAuth()
  const t = useTranslations('common.aiCredits')

  const enablePayAsYouGo = useCallback(async (toastId: string | number, onSuccess?: () => void) => {
    if (!user) return false

    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/user/pay-as-you-go', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ enabled: true }),
      })

      const data = await response.json()

      if (!response.ok) {
        // Handle specific error codes with translations
        if (data.errorCode === 'TRIAL_NOT_ALLOWED' || data.error === 'TRIAL_NOT_ALLOWED') {
          // Show translated error toast directly instead of throwing
          toast(t('trialNotAllowed'), {
            style: {
              backgroundColor: '#18181b',
              color: 'white',
              border: '1px solid #27272a',
            },
          })
          return false
        }
        toast(t('enablePayAsYouGoError'), {
          style: {
            backgroundColor: '#18181b',
            color: 'white',
            border: '1px solid #27272a',
          },
        })
        return false
      }

      // Dismiss the error toast
      toast.dismiss(toastId)

      // Show success toast
      toast.success(t('payAsYouGoEnabled'), {
        description: t('payAsYouGoEnabledDescription'),
        duration: 5000,
      })

      onSuccess?.()
      return true
    } catch (error) {
      console.error('Error enabling pay-as-you-go:', error)
      toast(t('enablePayAsYouGoError'), {
        style: {
          backgroundColor: '#18181b',
          color: 'white',
          border: '1px solid #27272a',
        },
      })
      return false
    }
  }, [user, t])

  const endTrialEarly = useCallback(async (toastId: string | number, onSuccess?: () => void) => {
    if (!user) return false

    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/stripe/end-trial', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
      })

      const data = await response.json()

      if (!response.ok) {
        // Handle specific error codes with translations
        if (data.errorCode === 'NOT_ON_TRIAL') {
          toast(t('notOnTrial'), {
            style: {
              backgroundColor: '#18181b',
              color: 'white',
              border: '1px solid #27272a',
            },
          })
          return false
        }
        if (data.errorCode === 'NO_SUBSCRIPTION') {
          toast(t('noSubscription'), {
            style: {
              backgroundColor: '#18181b',
              color: 'white',
              border: '1px solid #27272a',
            },
          })
          return false
        }
        toast(t('activateSubscriptionError'), {
          style: {
            backgroundColor: '#18181b',
            color: 'white',
            border: '1px solid #27272a',
          },
        })
        return false
      }

      // Dismiss the error toast
      toast.dismiss(toastId)

      // Show success toast
      toast.success(t('subscriptionActivated'), {
        description: t('subscriptionActivatedDescription'),
        duration: 5000,
      })

      onSuccess?.()
      // Reload the page to refresh subscription state
      setTimeout(() => {
        window.location.reload()
      }, 1500)
      return true
    } catch (error) {
      console.error('Error ending trial:', error)
      toast(t('activateSubscriptionError'), {
        style: {
          backgroundColor: '#18181b',
          color: 'white',
          border: '1px solid #27272a',
        },
      })
      return false
    }
  }, [user, t])

  const showCreditErrorToast = useCallback((options: CreditErrorToastOptions = {}) => {
    const { isTrialing = false, onPayAsYouGoEnabled, onTrialEnded } = options

    const toastId = toast(
      <div className="flex items-start gap-3">
        <div className="flex-shrink-0 w-10 h-10 rounded-full bg-red-500/20 flex items-center justify-center">
          <AlertTriangle className="w-5 h-5 text-red-400" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-white">
            {t('insufficientCredits')}
          </p>
          <p className="text-sm mt-1 text-gray-300">
            {isTrialing ? t('trialCreditsExhausted') : t('creditsExhausted')}
          </p>
          <div className="flex items-center gap-2 mt-3 flex-wrap">
            {isTrialing ? (
              // Trial users: show activate subscription button that ends trial early
              <button
                onClick={() => endTrialEarly(toastId, onTrialEnded)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg transition-all shadow-sm bg-orange-500 hover:bg-orange-600 text-white"
              >
                <Zap className="w-4 h-4" />
                {t('activateSubscription')}
              </button>
            ) : (
              // Active users: show enable pay-as-you-go button
              <button
                onClick={() => enablePayAsYouGo(toastId, onPayAsYouGoEnabled)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg transition-all shadow-sm bg-orange-500 hover:bg-orange-600 text-white"
              >
                <Zap className="w-4 h-4" />
                {t('enablePayAsYouGo')}
              </button>
            )}
            <button
              onClick={() => window.location.href = '/usage'}
              className="inline-flex items-center px-3 py-1.5 text-sm font-medium rounded-lg transition-all bg-white/10 hover:bg-white/20 text-white"
            >
              {t('viewUsage')}
            </button>
          </div>
        </div>
      </div>,
      {
        duration: Infinity,
        dismissible: true,
        closeButton: true,
        style: {
          backgroundColor: '#18181b',
          color: 'white',
          padding: '16px',
          maxWidth: '420px',
          border: '1px solid #27272a',
        },
      }
    )

    return toastId
  }, [enablePayAsYouGo, endTrialEarly, t])

  const showLowCreditsWarning = useCallback((remainingCredits: number, totalCredits: number) => {
    const percentage = Math.round((remainingCredits / totalCredits) * 100)

    toast(
      <div className="flex items-start gap-3">
        <div className="flex-shrink-0 w-10 h-10 rounded-full bg-amber-500/20 flex items-center justify-center">
          <AlertTriangle className="w-5 h-5 text-amber-400" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-white">
            {t('lowCreditsTitle')}
          </p>
          <p className="text-sm mt-1 text-gray-300">
            {t('lowCreditsDescription', { remaining: remainingCredits, percentage })}
          </p>
        </div>
      </div>,
      {
        duration: 10000,
        dismissible: true,
        closeButton: true,
        style: {
          backgroundColor: '#18181b',
          color: 'white',
          padding: '16px',
          maxWidth: '420px',
          border: '1px solid #27272a',
        },
      }
    )
  }, [t])

  return {
    showCreditErrorToast,
    showLowCreditsWarning,
    enablePayAsYouGo,
    endTrialEarly,
  }
}
