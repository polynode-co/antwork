'use client'

import React, { useState, useEffect } from 'react'
import { useSearchParams } from 'next/navigation'
import { useAuth } from '@/components/auth/auth-context-lite'
import { BrandedLoading } from '@/components/ui/branded-loading'
import { Shield, Check, X } from 'lucide-react'
import { AntworkLogo } from '@/components/ui/antwork-logo'

const SCOPE_LABELS: Record<string, { label: string; description: string }> = {
  read: { label: 'Read', description: 'View your posts, accounts, and analytics' },
  write: { label: 'Write', description: 'Create and edit posts and drafts' },
  publish: { label: 'Publish', description: 'Publish and schedule posts' },
  media: { label: 'Media', description: 'Upload and manage media files' },
}

export default function OAuthConsentPage() {
  const searchParams = useSearchParams()
  const { user, loading: authLoading } = useAuth()
  const [submitting, setSubmitting] = useState(false)
  const [authorized, setAuthorized] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const code = searchParams.get('code') || ''
  const clientId = searchParams.get('client_id') || ''
  const clientName = searchParams.get('client_name') || 'Unknown App'
  const scope = searchParams.get('scope') || 'read write'

  const scopes = scope.split(' ').filter(Boolean)

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!authLoading && !user) {
      const currentUrl = window.location.href
      const returnUrl = encodeURIComponent(currentUrl)
      // Detect locale: with 'as-needed' prefix, only /es/ paths have a locale prefix
      const firstSegment = window.location.pathname.split('/')[1]
      const localePrefix = firstSegment === 'es' ? '/es' : ''
      window.location.href = `${localePrefix}/login?returnUrl=${returnUrl}`
    }
  }, [authLoading, user])

  if (authLoading || !user) {
    return <BrandedLoading />
  }

  if (!code || !clientId) {
    return (
      <div className="min-h-screen bg-[#0A0A0A] flex items-center justify-center">
        <div className="text-center space-y-4">
          <p className="text-red-500 text-sm">Invalid authorization request.</p>
          <p className="text-[#555555] text-xs">Missing required parameters.</p>
        </div>
      </div>
    )
  }

  const handleAction = async (action: 'approve' | 'deny') => {
    setSubmitting(true)
    setError(null)

    try {
      const idToken = await user.getIdToken()
      // Derive agent service URL from current origin:
      // dev.antwork.io → api-dev.antwork.io
      // antwork.io → api.antwork.io
      // localhost:3000 → localhost:8081 (from env var)
      const origin = window.location.origin
      let agentServiceUrl: string
      if (origin.includes('localhost')) {
        agentServiceUrl = process.env.NEXT_PUBLIC_AGENT_SERVICE_URL || 'http://localhost:8081'
      } else if (origin.includes('dev.antwork.io')) {
        agentServiceUrl = 'https://api-dev.antwork.io'
      } else {
        agentServiceUrl = 'https://api.antwork.io'
      }

      const response = await fetch(`${agentServiceUrl}/oauth/callback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          code,
          user_id: user.uid,
          action,
        }),
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.detail || 'Authorization failed')
      }

      const data = await response.json()
      if (data.redirect_uri) {
        window.location.href = data.redirect_uri
        // For non-http redirects (custom protocols, localhost callbacks),
        // the browser stays on this page after opening the external app.
        // Show a success state so the user knows it worked.
        setTimeout(() => {
          setAuthorized(true)
          setSubmitting(false)
        }, 1500)
      } else {
        throw new Error('No redirect URI received')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong')
      setSubmitting(false)
    }
  }

  if (authorized) {
    return (
      <div className="min-h-screen bg-[#0A0A0A] flex items-center justify-center p-4">
        <div className="w-full max-w-md">
          <div className="bg-[#141414] border border-[#222222] rounded-2xl overflow-hidden p-8 text-center space-y-4">
            <div className="flex justify-center mb-2">
              <div className="w-12 h-12 rounded-full bg-green-500/10 flex items-center justify-center">
                <Check className="w-6 h-6 text-green-500" />
              </div>
            </div>
            <h1 className="text-xl font-bold text-white">Connected!</h1>
            <p className="text-sm text-[#777777]">
              {clientName} has been authorized. You can close this tab and return to the app.
            </p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#0A0A0A] flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        {/* Card */}
        <div className="bg-[#141414] border border-[#222222] rounded-2xl overflow-hidden">
          {/* Header */}
          <div className="p-8 text-center space-y-4">
            <div className="flex justify-center mb-2">
              <AntworkLogo size="lg" />
            </div>

            <div className="space-y-2">
              <h1 className="text-xl font-bold text-white">Authorize {clientName}</h1>
              <p className="text-sm text-[#777777]">
                This application wants to access your Antwork workspace on your behalf.
              </p>
            </div>
          </div>

          {/* Scopes */}
          <div className="px-8 pb-6">
            <div className="space-y-3">
              <p className="font-jetbrains text-[10px] font-semibold text-[#555555] tracking-[2px] uppercase">
                Permissions requested
              </p>
              {scopes.map((s) => {
                const info = SCOPE_LABELS[s]
                return (
                  <div key={s} className="flex items-start gap-3 py-2">
                    <Shield className="w-4 h-4 text-palette-orange mt-0.5 flex-shrink-0" />
                    <div>
                      <p className="text-sm font-medium text-white">{info?.label || s}</p>
                      <p className="text-xs text-[#555555]">{info?.description || ''}</p>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* User info */}
          <div className="px-8 pb-6">
            <div className="flex items-center gap-3 p-3 rounded-lg bg-[#0A0A0A] border border-[#222222]">
              <div className="w-8 h-8 rounded-full bg-palette-orange/20 flex items-center justify-center">
                <span className="text-xs font-bold text-palette-orange">
                  {(user.displayName || user.email || '?')[0].toUpperCase()}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-white truncate">{user.displayName || 'User'}</p>
                <p className="text-xs text-[#555555] truncate">{user.email}</p>
              </div>
            </div>
          </div>

          {/* Error */}
          {error && (
            <div className="px-8 pb-4">
              <p className="text-sm text-red-500">{error}</p>
            </div>
          )}

          {/* Actions */}
          <div className="flex gap-3 p-6 border-t border-[#222222]">
            <button
              onClick={() => handleAction('deny')}
              disabled={submitting}
              className="flex-1 flex items-center justify-center gap-2 py-3 rounded-lg border border-[#222222] text-[#777777] text-sm font-medium hover:text-white hover:border-[#333333] transition-colors disabled:opacity-50"
            >
              <X className="w-4 h-4" />
              Deny
            </button>
            <button
              onClick={() => handleAction('approve')}
              disabled={submitting}
              className="flex-1 flex items-center justify-center gap-2 py-3 rounded-lg bg-palette-orange text-[#0A0A0A] text-sm font-semibold hover:bg-palette-orange/90 transition-colors disabled:opacity-50"
            >
              <Check className="w-4 h-4" />
              {submitting ? 'Authorizing...' : 'Authorize'}
            </button>
          </div>
        </div>

        {/* Footer */}
        <p className="text-center text-[10px] text-[#333333] mt-4">
          You can revoke access at any time from your workspace settings.
        </p>
      </div>
    </div>
  )
}
