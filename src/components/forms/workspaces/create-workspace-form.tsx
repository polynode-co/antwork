"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { setupWorkspace } from '@/services/workspace-setup-service'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { Button } from '@/components/ui/button'
import { Globe, Sparkles, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { useTranslations } from 'next-intl'
import { getSubscriptionLimits } from '@/lib/subscription-limits'

interface CreateWorkspaceDialogProps {
  trigger: React.ReactNode
  onSuccess?: () => void
}

export function CreateWorkspaceDialog({ trigger, onSuccess }: CreateWorkspaceDialogProps) {
  const { user } = useAuth()
  const { refreshData } = useWorkspace()
  const router = useRouter()
  const tToasts = useTranslations('toasts.common')
  const t = useTranslations('workspaceForm.createDialog')
  const [website, setWebsite] = React.useState('')
  const [noWebsite, setNoWebsite] = React.useState(false)
  const [workspaceName, setWorkspaceName] = React.useState('')
  const [websiteError, setWebsiteError] = React.useState<string | null>(null)
  const dialogCloseRef = React.useRef<((open: boolean) => void) | null>(null)
  const websiteValidationTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)

  // Cleanup timeout on unmount
  React.useEffect(() => {
    return () => {
      if (websiteValidationTimeoutRef.current) {
        clearTimeout(websiteValidationTimeoutRef.current)
      }
    }
  }, [])

  // Website URL validation (same as onboarding)
  const validateWebsite = (url: string): string | null => {
    if (!url || url.trim() === '') {
      return null; // Empty is allowed (optional field)
    }

    // Remove any leading/trailing whitespace
    const trimmedUrl = url.trim();
    
    // Check for valid domain format
    // Allow domains with or without protocol, with optional www
    const domainPattern = /^(https?:\/\/)?(www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_\+.~#?&//=]*)$/;
    
    if (!domainPattern.test(trimmedUrl)) {
      return t('errors.invalidUrl');
    }

    // Additional check: must have at least a domain and TLD
    const urlWithoutProtocol = trimmedUrl.replace(/^https?:\/\//, '').replace(/^www\./, '');
    const parts = urlWithoutProtocol.split('.');
    
    if (parts.length < 2 || parts[parts.length - 1].length < 2) {
      return t('errors.invalidUrlWithExtension');
    }

    return null;
  };

  // Normalize website URL for storage (remove https:// prefix since it's shown in UI)
  const normalizeWebsiteUrl = (url: string): string => {
    if (!url || url.trim() === '') {
      return '';
    }
    const trimmed = url.trim();
    // Remove https:// or http:// prefix if user entered it
    return trimmed.replace(/^https?:\/\//, '');
  };

  const handleNoWebsiteChange = (checked: boolean | 'indeterminate') => {
    const isChecked = checked === true
    setNoWebsite(isChecked)
    if (isChecked) {
      setWebsite('')
    }
  }

  const handleWebsiteChange = (value: string) => {
    setWebsite(value)
    if (value.trim()) {
      setNoWebsite(false)
    }

    // Clear previous timeout
    if (websiteValidationTimeoutRef.current) {
      clearTimeout(websiteValidationTimeoutRef.current)
    }
    
    // Set new timeout for validation (debounce)
    websiteValidationTimeoutRef.current = setTimeout(() => {
      const error = validateWebsite(value)
      setWebsiteError(error)
    }, 300) // Wait 300ms after user stops typing
  }

  const fields: FormField[] = []

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleSubmit = async (_data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error(tToasts('mustBeLoggedInToCreateWorkspace'))
      return
    }

    // Validate website input
    if (!noWebsite && website.trim()) {
      const error = validateWebsite(website.trim())
      if (error) {
        setWebsiteError(error)
        toast.error(error)
        return
      }
    }

    try {
      // Check workspace limit by counting existing workspaces
      const userWorkspaces = await DatabaseService.getWorkspacesByUser(user.uid)
      const ownedWorkspaces = userWorkspaces.filter(ws => ws.ownerId === user.uid)
      
      // Get subscription data via API (since SubscriptionService uses Admin SDK)
      const token = await user.getIdToken()
      const subscriptionResponse = await fetch('/api/user/subscription', {
        headers: { 'Authorization': `Bearer ${token}` }
      })
      const subscription = subscriptionResponse.ok ? await subscriptionResponse.json() : null
      
      // Determine effective plan (trial users now get their actual plan's limits, except AI credits)
      const isTrialing = subscription?.subscriptionStatus === 'trialing'
      const actualPlan = subscription?.plan || 'starter'
      const effectivePlan = actualPlan // Trial users get their plan's limits (except AI credits)
      
      // Use client-safe utility for subscription limits
      const limits = getSubscriptionLimits(effectivePlan)
      
      if (ownedWorkspaces.length >= limits.maxWorkspaces) {
        const displayPlan = isTrialing ? `${actualPlan} (trial)` : effectivePlan
        toast.error(`Workspace limit reached. Your ${displayPlan} plan allows ${limits.maxWorkspaces} workspace${limits.maxWorkspaces === 1 ? '' : 's'}. ${isTrialing ? 'Trial users have starter plan limits. ' : ''}Please upgrade to create more workspaces.`)
        return
      }
      
      // Determine workspace name
      let finalWorkspaceName = 'My Workspace'
      
      if (noWebsite) {
        // Use name from state when no website
        finalWorkspaceName = workspaceName.trim() || 'My Workspace'
      } else if (website.trim()) {
        // If website is provided, we'll extract the name during brand extraction
        // Try to extract domain name as fallback
        try {
          const normalizedUrl = normalizeWebsiteUrl(website.trim())
          const urlString = normalizedUrl.startsWith('http://') || normalizedUrl.startsWith('https://')
            ? normalizedUrl
            : `https://${normalizedUrl}`
          const url = new URL(urlString)
          finalWorkspaceName = url.hostname.replace(/^www\./, '')
        } catch {
          // Keep default name if URL parsing fails
        }
      }
      
      // Prepare website for setup (if provided)
      const websiteToSave = !noWebsite && website.trim() ? website.trim() : undefined;
      
      // Use the centralized workspace setup service
      // This handles: workspace creation, brand DNA saving, brand extraction, and datastore creation
      const result = await setupWorkspace({
        userId: user.uid,
        workspaceName: finalWorkspaceName,
        website: websiteToSave,
        userToken: token,
      });
      
      console.log('[Create Workspace] Workspace setup completed:', result);
      
      // Close dialog
      if (dialogCloseRef.current) {
        dialogCloseRef.current(false)
      }
      
      // Reset form state
      setWebsite('')
      setNoWebsite(false)
      setWorkspaceName('')
      setWebsiteError(null)
      
      // Refresh workspace context and wait for it to complete before redirecting
      console.log('[Create Workspace] Refreshing workspace data...')
      try {
        await refreshData()
        console.log('[Create Workspace] Workspace data refreshed')
      } catch (refreshError) {
        console.error('[Create Workspace] Error refreshing workspace data:', refreshError)
        // Continue with redirect even if refresh fails
      }
      
      onSuccess?.()
      
      // Redirect to brand setup page (where user can review extracted data)
      // Use router.replace to avoid back button issues and prevent redirect loops
      if (websiteToSave) {
        console.log('[Create Workspace] Redirecting to brand setup with website:', websiteToSave)
        router.replace(`/workspace/${result.workspaceId}/brand-setup?from=workspace`)
      } else {
        console.log('[Create Workspace] No website provided, redirecting to dashboard')
        toast.success('Workspace created successfully!')
        router.replace(`/workspace/${result.workspaceId}/dashboard`)
      }
    } catch (error) {
      console.error('Error creating workspace:', error)
      toast.error(tToasts('failedCreateWorkspace'))
    }
  }


  const handleDialogOpenChange = (open: boolean) => {
    if (!open) {
      // Reset form state when dialog closes
      setWebsite('')
      setNoWebsite(false)
      setWorkspaceName('')
      setWebsiteError(null)
    }
  }

  return (
    <>
      <ActionDialog
        trigger={trigger}
        title={t('title')}
        description={t('description')}
        fields={fields}
        onSubmit={handleSubmit}
        submitLabel={t('create')}
        onOpenChange={handleDialogOpenChange}
        footer={({ handleSubmit: submit, canSubmit, isLoading, setDialogOpen }) => {
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          void canSubmit; // Required by ActionDialog interface but not used
          // Store setDialogOpen in ref so we can close dialog from handleSubmit
          dialogCloseRef.current = setDialogOpen
          
          return (
          <div className="w-full space-y-4 -mt-8">
            {/* Website Input Section */}
            <div className="space-y-2 pb-3 border-b border-palette-navy/10 dark:border-palette-cream/10">
              <div className="flex items-center gap-2">
                <Globe className="w-5 h-5 text-palette-navy/60 dark:text-palette-cream/60" />
                <Label htmlFor="website" className="text-sm font-semibold text-palette-navy dark:text-palette-cream">
                  {t('websiteUrl')}
                </Label>
              </div>
              <div className="space-y-2">
              <div className="relative">
                  {/* Globe icon */}
                  <div className={`absolute left-3 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10 transition-colors ${
                    websiteError 
                      ? 'text-red-400 dark:text-red-400' 
                      : 'text-palette-navy dark:text-palette-cream'
                  }`}>
                    <Globe className="w-5 h-5" />
                  </div>
                  
                  {/* https:// prefix */}
                  <div className="absolute left-12 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10">
                    <span className={`text-sm font-medium transition-colors ${
                      websiteError 
                        ? 'text-red-400 dark:text-red-400' 
                        : 'text-palette-navy dark:text-palette-cream'
                    }`}>
                      https://
                    </span>
                  </div>
                  
                  <Input
                    id="website"
                    type="text"
                    placeholder={t('placeholder')}
                    value={website}
                    onChange={(e) => {
                      const value = e.target.value
                      // Prevent errors by using a controlled input
                      try {
                        handleWebsiteChange(value)
                      } catch {
                        // Silently handle any errors from browser extensions
                        setWebsite(value)
                      }
                    }}
                    onBlur={(e) => {
                      // Validate on blur
                      const error = validateWebsite(e.target.value)
                      setWebsiteError(error)
                    }}
                    disabled={noWebsite || isLoading}
                    className={`bg-white dark:bg-palette-dark border-2 transition-all duration-200 h-12 pl-24 pr-12 text-base rounded-lg shadow-sm hover:shadow-md focus:shadow-lg ${
                      websiteError 
                        ? 'border-red-300 dark:border-red-500 focus:border-red-400 dark:focus:border-red-400 focus:ring-2 focus:ring-red-400/20 dark:focus:ring-red-400/30' 
                        : 'border-gray-300 dark:border-palette-cream/20 focus:border-palette-gold dark:focus:border-palette-gold focus:ring-2 focus:ring-palette-gold/20 dark:focus:ring-palette-gold/30 hover:border-palette-gold/50 dark:hover:border-palette-gold/50'
                    } ${
                      website 
                        ? 'font-semibold text-palette-navy dark:text-palette-cream' 
                        : 'font-normal text-gray-600 dark:text-palette-cream/70 placeholder:text-gray-400 dark:placeholder:text-palette-cream/40'
                    }`}
                  />
                  
                  {/* Status icon on the right */}
                  {websiteError && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                      <div className="flex items-center justify-center w-5 h-5 rounded-full bg-red-100 dark:bg-red-900/30">
                        <AlertCircle className="w-3.5 h-3.5 text-red-500 dark:text-red-400" />
                      </div>
                    </div>
                  )}
                  {!websiteError && website && !noWebsite && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                      <div className="flex items-center justify-center w-5 h-5 rounded-full bg-green-100 dark:bg-green-900/30">
                        <CheckCircle2 className="w-3.5 h-3.5 text-green-500 dark:text-green-400" />
                      </div>
                    </div>
                  )}
              </div>
              
              {websiteError && (
                <div className="flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 border-2 border-red-200 dark:border-red-800 rounded-lg shadow-sm animate-in fade-in slide-in-from-top-1">
                  <div className="flex-shrink-0 mt-0.5">
                    <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400" />
                  </div>
                  <p className="text-xs text-red-700 dark:text-red-300 leading-relaxed font-medium">
                    {websiteError}
                  </p>
                </div>
              )}
                <div className="flex items-center space-x-2">
                  <Checkbox
                    id="no-website"
                    checked={noWebsite}
                    onCheckedChange={handleNoWebsiteChange}
                    disabled={isLoading}
                    className="border-gray-300 dark:border-palette-cream/30"
                  />
                  <Label
                    htmlFor="no-website"
                    className="text-sm text-palette-navy/70 dark:text-palette-cream/70 cursor-pointer font-normal"
                  >
                    {t('noWebsite')}
                  </Label>
                </div>
                {!noWebsite && website.trim() && (
                  <p className="text-xs text-palette-navy/60 dark:text-palette-cream/60 flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    {t('brandInfoExtract')}
                  </p>
                )}
              </div>
            </div>

            {/* Workspace Name Section - Only shown when noWebsite is true */}
            {noWebsite && (
              <div className="pb-3 border-b border-palette-navy/10 dark:border-palette-cream/10">
                <div className="space-y-1.5">
                  <Label htmlFor="workspace-name" className="text-sm font-semibold text-palette-navy dark:text-palette-cream">
                    {t('workspaceNameRequired')}
                  </Label>
                  <Input
                    id="workspace-name"
                    type="text"
                    placeholder={t('workspaceNamePlaceholder')}
                    value={workspaceName}
                    onChange={(e) => {
                      const newValue = e.target.value.slice(0, FORM_CONSTANTS.MAX_LENGTHS.WORKSPACE_NAME)
                      setWorkspaceName(newValue)
                    }}
                    maxLength={FORM_CONSTANTS.MAX_LENGTHS.WORKSPACE_NAME}
                    disabled={isLoading}
                    className="bg-white dark:bg-palette-dark border-gray-300 dark:border-palette-cream/20 focus:border-palette-navy/40 dark:focus:border-palette-gold focus:ring-2 focus:ring-palette-navy/20 dark:focus:ring-palette-gold/30 placeholder:text-gray-400 dark:placeholder:text-palette-cream/40 text-palette-navy dark:text-palette-cream"
                  />
                  <p className="text-xs text-palette-navy/60 dark:text-palette-cream/60">
                    {workspaceName.length}/{FORM_CONSTANTS.MAX_LENGTHS.WORKSPACE_NAME} {t('characters')}
                  </p>
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex justify-end gap-3 pt-1">
              <Button 
                type="button"
                variant="outline" 
                onClick={() => setDialogOpen(false)} 
                className="bg-white dark:bg-palette-dark border-gray-300 dark:border-palette-cream/20 text-palette-navy dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-dark-lighter px-6 shadow-sm"
                disabled={isLoading}
              >
                {t('cancel')}
              </Button>
              <Button 
                type="button"
                onClick={submit} 
                className="bg-palette-navy dark:bg-palette-gold text-white dark:text-white hover:bg-palette-navy/90 dark:hover:bg-palette-gold/90 gap-2 px-6 shadow-sm"
                disabled={isLoading || (noWebsite && !workspaceName.trim())}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {t('creating')}
                  </>
                ) : (
                  <>
                    {t('create')}
                  </>
                )}
              </Button>
            </div>
          </div>
        )
        }}
      />
    </>
  )
}