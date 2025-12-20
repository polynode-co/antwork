"use client"

import React from 'react'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
import { useBackgroundJobs } from '@/contexts/background-jobs-context'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants'
import { Button } from '@/components/ui/button'
import { Globe, Sparkles, Loader2, AlertCircle, CheckCircle2 } from 'lucide-react'
import Image from 'next/image'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { doc, setDoc, Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import type { BrandDNA, BrandIdentity, TargetAudience, ContentGuidelines } from '@/types/database'
import { useTranslations } from 'next-intl'

interface CreateWorkspaceDialogProps {
  trigger: React.ReactNode
  onSuccess?: () => void
}

export function CreateWorkspaceDialog({ trigger, onSuccess }: CreateWorkspaceDialogProps) {
  const { user } = useAuth()
  const { refreshData } = useWorkspace()
  const { addJob, updateJob } = useBackgroundJobs()
  const router = useRouter()
  const tToasts = useTranslations('toasts.common')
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
      return 'Please enter a valid website URL (e.g., example.com or www.example.com)';
    }

    // Additional check: must have at least a domain and TLD
    const urlWithoutProtocol = trimmedUrl.replace(/^https?:\/\//, '').replace(/^www\./, '');
    const parts = urlWithoutProtocol.split('.');
    
    if (parts.length < 2 || parts[parts.length - 1].length < 2) {
      return 'Please enter a valid website URL with a domain and extension';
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

  const extractBrandInfo = async (websiteUrl: string, workspaceId: string) => {
    if (!user?.uid) return

    // Create background job
    const jobId = addJob({
      type: 'brand-extraction',
      title: 'Extracting brand information',
      description: `Analyzing ${websiteUrl}`,
      status: 'pending',
      workspaceId,
    })

    try {
      updateJob(jobId, { 
        status: 'running', 
        description: 'Extracting brand information (3 tasks running in parallel)...',
        progress: 10 
      })
      const token = await user.getIdToken()
      
      // Track completion count for progress updates
      let completedCount = 0
      const totalCount = 3
      
      // Call all three brand extraction endpoints in parallel with progress tracking
      const [brandingResponse, brandDataResponse, targetAudienceResponse] = await Promise.allSettled([
        fetch('/api/ai/brand/extract/branding', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            website: websiteUrl,
            workspaceId,
          }),
        }).then(res => {
          completedCount++
          updateJob(jobId, { 
            description: `Extracting brand information (${completedCount}/${totalCount} completed)...`,
            progress: 10 + (completedCount / totalCount) * 60 
          })
          return res
        }),
        fetch('/api/ai/brand/extract/brand-data', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            website: websiteUrl,
            workspaceId,
          }),
        }).then(res => {
          completedCount++
          updateJob(jobId, { 
            description: `Extracting brand information (${completedCount}/${totalCount} completed)...`,
            progress: 10 + (completedCount / totalCount) * 60 
          })
          return res
        }),
        fetch('/api/ai/brand/extract/target-audience', {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            website: websiteUrl,
            workspaceId,
          }),
        }).then(res => {
          completedCount++
          updateJob(jobId, { 
            description: `Extracting brand information (${completedCount}/${totalCount} completed)...`,
            progress: 10 + (completedCount / totalCount) * 60 
          })
          return res
        }),
      ])

      updateJob(jobId, { 
        description: 'Processing extracted brand data...',
        progress: 75 
      })

      // Process branding response
      let brandingData = null
      let brandingError = null
      if (brandingResponse.status === 'fulfilled' && brandingResponse.value.ok) {
        const brandingResult = await brandingResponse.value.json()
        brandingData = brandingResult.data
      } else {
        console.warn('[Brand Extraction] Branding extraction failed or returned error')
        if (brandingResponse.status === 'rejected') {
          brandingError = brandingResponse.reason
        } else if (brandingResponse.status === 'fulfilled' && !brandingResponse.value.ok) {
          try {
            const errorData = await brandingResponse.value.json()
            brandingError = errorData
          } catch {
            brandingError = { error: 'Branding extraction failed' }
          }
        }
      }

      // Process brand-data response
      let brandData = null
      let brandDataError = null
      if (brandDataResponse.status === 'fulfilled' && brandDataResponse.value.ok) {
        const brandDataResult = await brandDataResponse.value.json()
        brandData = brandDataResult.data
      } else {
        console.warn('[Brand Extraction] Brand data extraction failed or returned error')
        if (brandDataResponse.status === 'rejected') {
          brandDataError = brandDataResponse.reason
        } else if (brandDataResponse.status === 'fulfilled' && !brandDataResponse.value.ok) {
          try {
            const errorData = await brandDataResponse.value.json()
            brandDataError = errorData
          } catch {
            brandDataError = { error: 'Brand data extraction failed' }
          }
        }
      }

      // Process target-audience response
      let targetAudienceData = null
      let targetAudienceError = null
      if (targetAudienceResponse.status === 'fulfilled' && targetAudienceResponse.value.ok) {
        const targetAudienceResult = await targetAudienceResponse.value.json()
        targetAudienceData = targetAudienceResult.data
      } else {
        console.warn('[Brand Extraction] Target audience extraction failed or returned error')
        if (targetAudienceResponse.status === 'rejected') {
          targetAudienceError = targetAudienceResponse.reason
        } else if (targetAudienceResponse.status === 'fulfilled' && !targetAudienceResponse.value.ok) {
          try {
            const errorData = await targetAudienceResponse.value.json()
            targetAudienceError = errorData
          } catch {
            targetAudienceError = { error: 'Target audience extraction failed' }
          }
        }
      }

      // Count successes and failures
      const successCount = [brandingData, brandData, targetAudienceData].filter(Boolean).length

      // Show warnings for partial success
      if (successCount > 0 && successCount < totalCount) {
        const failedParts = []
        if (brandingError) failedParts.push('visual branding')
        if (brandDataError) failedParts.push('brand details')
        if (targetAudienceError) failedParts.push('target audience')
        
        toast.warning(`${successCount} of ${totalCount} extractions succeeded. ${failedParts.join(', ')} could not be extracted.`, {
          duration: 5000,
        })
      }

      // Ensure we have at least some data
      if (!brandingData && !brandData && !targetAudienceData) {
        const errorMessage = brandingError?.error || brandDataError?.error || targetAudienceError?.error || 'Failed to extract brand information'
        const errorDetails = brandingError?.details || brandDataError?.details || targetAudienceError?.details
        const errorSuggestion = brandingError?.suggestion || brandDataError?.suggestion || targetAudienceError?.suggestion
        
        const fullErrorMessage = errorSuggestion 
          ? `${errorMessage}. ${errorSuggestion}`
          : errorDetails
            ? `${errorMessage}. ${errorDetails}`
            : errorMessage
        
        updateJob(jobId, { 
          status: 'failed', 
          error: fullErrorMessage,
          progress: 100 
        })
        throw new Error(fullErrorMessage)
      }

      updateJob(jobId, { 
        description: 'Saving brand information...',
        progress: 85 
      })

      // Combine extracted data
      const extractedData = {
        branding: brandingData?.branding || null,
        brandData: brandData?.brandData || null,
        targetAudienceData: targetAudienceData?.targetAudienceData || null,
      }

      // Build brand DNA from extracted data
      const brandDnaData: Partial<BrandDNA> = {
        workspaceId,
        updatedAt: Timestamp.now().toDate(),
      }

      // Build Brand Identity block
      // Normalize website URL to remove https:// prefix for storage
      const normalizedWebsiteForStorage = normalizeWebsiteUrl(websiteUrl)
      const brandIdentity: Partial<BrandIdentity> = {
        website: normalizedWebsiteForStorage,
      }

      if (extractedData.branding) {
        brandIdentity.branding = extractedData.branding
      }

      if (extractedData.brandData) {
        const brandData = extractedData.brandData
        if (brandData.brandName) brandIdentity.brandName = brandData.brandName
        if (brandData.brandType) brandIdentity.brandType = brandData.brandType as 'personal' | 'business'
        if (brandData.industry) brandIdentity.industry = brandData.industry
        if (brandData.tagline) brandIdentity.tagline = brandData.tagline
        if (brandData.mission) brandIdentity.mission = brandData.mission
        if (brandData.values && Array.isArray(brandData.values)) {
          brandIdentity.values = brandData.values
        }
        if (brandData.competitiveDifferentiators) {
          brandIdentity.competitiveDifferentiators = brandData.competitiveDifferentiators
        }
        if (brandData.tone) brandIdentity.tone = brandData.tone
        if (brandData.energy) brandIdentity.energy = brandData.energy
      }

      if (Object.keys(brandIdentity).length > 0) {
        brandDnaData.brandIdentity = brandIdentity
      }

      // Build Content Guidelines block
      if (extractedData.brandData?.toneOfVoice) {
        const toneOfVoiceArray = typeof extractedData.brandData.toneOfVoice === 'string'
          ? extractedData.brandData.toneOfVoice.split(',').map((t: string) => t.trim()).filter((t: string) => t)
          : Array.isArray(extractedData.brandData.toneOfVoice)
          ? extractedData.brandData.toneOfVoice
          : []

        if (toneOfVoiceArray.length > 0) {
          brandDnaData.contentGuidelines = {
            toneOfVoice: toneOfVoiceArray
          } as ContentGuidelines
        }
      }

      // Build Target Audience block
      if (extractedData.targetAudienceData) {
        const audienceData = extractedData.targetAudienceData
        const targetAudienceFields: Partial<TargetAudience> = {}

        if (audienceData.targetAudience && typeof audienceData.targetAudience === 'string' && audienceData.targetAudience.trim().length > 0) {
          targetAudienceFields.targetAudience = audienceData.targetAudience
        }

        if (audienceData.ageRange && Array.isArray(audienceData.ageRange) && audienceData.ageRange.length > 0) {
          targetAudienceFields.ageRange = audienceData.ageRange
        }
        if (audienceData.gender) targetAudienceFields.gender = audienceData.gender
        if (audienceData.location && Array.isArray(audienceData.location) && audienceData.location.length > 0) {
          targetAudienceFields.location = audienceData.location
        }
        if (audienceData.incomeLevel) targetAudienceFields.incomeLevel = audienceData.incomeLevel
        if (audienceData.businessType) targetAudienceFields.businessType = audienceData.businessType
        if (audienceData.interests && Array.isArray(audienceData.interests) && audienceData.interests.length > 0) {
          targetAudienceFields.interests = audienceData.interests
        }
        if (audienceData.lifestyle && Array.isArray(audienceData.lifestyle) && audienceData.lifestyle.length > 0) {
          targetAudienceFields.lifestyle = audienceData.lifestyle
        }
        if (audienceData.painPoints && typeof audienceData.painPoints === 'string' && audienceData.painPoints.trim().length > 0) {
          targetAudienceFields.painPoints = audienceData.painPoints
        }
        if (audienceData.goals && typeof audienceData.goals === 'string' && audienceData.goals.trim().length > 0) {
          targetAudienceFields.goals = audienceData.goals
        }
        if (audienceData.buyingMotivations && Array.isArray(audienceData.buyingMotivations) && audienceData.buyingMotivations.length > 0) {
          targetAudienceFields.buyingMotivations = audienceData.buyingMotivations
        }
        if (audienceData.decisionStyle && Array.isArray(audienceData.decisionStyle) && audienceData.decisionStyle.length > 0) {
          targetAudienceFields.decisionStyle = audienceData.decisionStyle
        }
        if (audienceData.favoritePlatforms && Array.isArray(audienceData.favoritePlatforms) && audienceData.favoritePlatforms.length > 0) {
          targetAudienceFields.favoritePlatforms = audienceData.favoritePlatforms
        }
        if (audienceData.influencers && typeof audienceData.influencers === 'string' && audienceData.influencers.trim().length > 0) {
          targetAudienceFields.influencers = audienceData.influencers
        }
        if (audienceData.brandPerception && Array.isArray(audienceData.brandPerception) && audienceData.brandPerception.length > 0) {
          targetAudienceFields.brandPerception = audienceData.brandPerception
        }

        if (Object.keys(targetAudienceFields).length > 0) {
          brandDnaData.targetAudience = targetAudienceFields
        }
      }

      // Get current workspace name
      const workspaceDoc = await DatabaseService.getWorkspace(workspaceId)
      let workspaceName = workspaceDoc?.name || 'My Workspace'
      
      // Update workspace name with extracted brand name
      if (extractedData.brandData?.brandName) {
        workspaceName = extractedData.brandData.brandName
      } else if (websiteUrl) {
        try {
          let urlString = websiteUrl.trim()
          if (!urlString.startsWith('http://') && !urlString.startsWith('https://')) {
            urlString = `https://${urlString}`
          }
          const url = new URL(urlString)
          workspaceName = url.hostname.replace(/^www\./, '')
        } catch {
          // Keep original name if URL parsing fails
        }
      }

      updateJob(jobId, { progress: 80 })
      
      // Update workspace with name and logo
      await DatabaseService.updateWorkspace(workspaceId, {
        name: workspaceName,
        ...(extractedData.branding?.logo ? { logoUrl: extractedData.branding.logo } : {})
      })

      // Save brand DNA
      const brandDnaRef = doc(db, 'brand_dna', workspaceId)
      await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true })
      
      console.log('[Brand Extraction] Brand DNA saved:', brandDnaData)

      updateJob(jobId, { progress: 100 })
      
      // Ensure workspace data is refreshed
      await refreshData()
      
      // Mark job as completed with redirect to brand DNA page
      updateJob(jobId, { 
        status: 'completed',
        title: 'Brand extraction completed',
        description: successCount === totalCount 
          ? 'Brand DNA updated successfully' 
          : `${successCount} of ${totalCount} extractions completed`,
        workspaceId,
        redirectTo: `/workspace/${workspaceId}/brand-dna`
      })

      // Show success toast when extraction completes
      toast.success('Brand information extracted successfully!', {
        description: 'Your brand DNA has been updated with the extracted information.',
        duration: 5000,
      })
    } catch (error) {
      console.error('Error extracting brand info:', error)
      const errorMessage = error instanceof Error ? error.message : 'Failed to extract brand information'
      updateJob(jobId, { 
        status: 'failed', 
        error: errorMessage,
        progress: 100 
      })
      // Error toast is shown by the caller
      throw error
    }
  }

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
      const plan = subscription?.plan || 'starter' // Default to starter plan
      
      // Use client-safe utility for subscription limits
      const { getSubscriptionLimits } = await import('@/lib/subscription-limits')
      const limits = getSubscriptionLimits(plan)
      
      if (ownedWorkspaces.length >= limits.maxWorkspaces) {
        toast.error(`Workspace limit reached. Your ${plan} plan allows ${limits.maxWorkspaces} workspace${limits.maxWorkspaces === 1 ? '' : 's'}. Please upgrade to create more workspaces.`)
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
      
      // Create workspace first
      const workspaceId = await DatabaseService.createWorkspace(user.uid, {
        name: finalWorkspaceName
      })
      
      // Close dialog before starting extraction (if website provided)
      if (!noWebsite && website.trim() && dialogCloseRef.current) {
        dialogCloseRef.current(false)
        // Small delay to allow dialog to close
        await new Promise(resolve => setTimeout(resolve, 100))
      }
      
      // Refresh data to include the new workspace BEFORE extraction/navigation
      await refreshData()
      
      // Add a small delay to ensure workspace data is fully loaded in context
      await new Promise(resolve => setTimeout(resolve, 300))
      
      // Extract brand info if website is provided (run in background, don't block)
      if (!noWebsite && website.trim()) {
        // Normalize URL (remove https:// prefix) and add it back for API call
        const normalizedUrl = normalizeWebsiteUrl(website.trim())
        const urlString = normalizedUrl.startsWith('http://') || normalizedUrl.startsWith('https://')
          ? normalizedUrl
          : `https://${normalizedUrl}`
        
        // Show toast notification that extraction is starting in background
        toast.info('Brand extraction started in the background. Your workspace is ready to use!', {
          duration: 5000,
        })
        
        // Navigate to dashboard (no blocking, extraction happens in background)
        router.push(`/workspace/${workspaceId}/dashboard`)
        
        // Start extraction in background (fire and forget)
        extractBrandInfo(urlString, workspaceId).catch((error) => {
          console.error('[Brand Extraction] Background extraction error:', error)
          // Show error toast if extraction fails
          toast.error(tToasts('failedExtractBrand'), {
            description: 'You can manually fill in the brand information in Brand DNA settings.',
            duration: 8000,
          })
        })
        
        return // Exit early - navigation already happened
      }
      
      // Reset form state
      setWebsite('')
      setNoWebsite(false)
      setWorkspaceName('')
      setWebsiteError(null)
      
      toast.success('Workspace created successfully!')
      
      // Redirect to dashboard (only if no extraction happened)
      router.push(`/workspace/${workspaceId}/dashboard`)
      
      onSuccess?.()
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
        title="Create New Workspace"
        description="Create a new workspace to organize your campaigns and content. Add your website to automatically extract brand information."
        fields={fields}
        onSubmit={handleSubmit}
        submitLabel="Create Workspace"
        onOpenChange={handleDialogOpenChange}
        footer={({ handleSubmit: submit, canSubmit, isLoading, setDialogOpen }) => {
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          void canSubmit; // Required by ActionDialog interface but not used
          // Store setDialogOpen in ref so we can close dialog from handleSubmit
          dialogCloseRef.current = setDialogOpen
          
          return (
          <div className="w-full space-y-4 -mt-8">
            {/* Website Input Section */}
            <div className="space-y-2 pb-3 border-b border-palette-navy/10">
              <div className="flex items-center gap-2">
                <Globe className="w-5 h-5 text-palette-navy/60" />
                <Label htmlFor="website" className="text-sm font-semibold text-palette-navy">
                  Website URL
                </Label>
              </div>
              <div className="space-y-2">
              <div className="relative">
                  {/* Globe icon */}
                  <div className={`absolute left-3 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10 transition-colors ${
                    websiteError 
                      ? 'text-red-400' 
                      : 'text-palette-navy'
                  }`}>
                    <Globe className="w-5 h-5" />
                  </div>
                  
                  {/* https:// prefix */}
                  <div className="absolute left-12 top-1/2 -translate-y-1/2 flex items-center pointer-events-none z-10">
                    <span className={`text-sm font-medium transition-colors ${
                      websiteError 
                        ? 'text-red-400' 
                        : 'text-palette-navy'
                    }`}>
                      https://
                    </span>
                  </div>
                  
                  <Input
                    id="website"
                    type="text"
                    placeholder="example.com"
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
                    className={`bg-white border-2 transition-all duration-200 h-12 pl-24 pr-12 text-base rounded-lg shadow-sm hover:shadow-md focus:shadow-lg ${
                      websiteError 
                        ? 'border-red-300 focus:border-red-400 focus:ring-2 focus:ring-red-400/20' 
                        : 'border-gray-300 focus:border-palette-gold focus:ring-2 focus:ring-palette-gold/20 hover:border-palette-gold/50'
                    } ${
                      website 
                        ? 'font-semibold text-palette-navy' 
                        : 'font-normal text-gray-600 placeholder:text-gray-400'
                    }`}
                  />
                  
                  {/* Status icon on the right */}
                  {websiteError && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                      <div className="flex items-center justify-center w-5 h-5 rounded-full bg-red-100">
                        <AlertCircle className="w-3.5 h-3.5 text-red-500" />
                      </div>
                    </div>
                  )}
                  {!websiteError && website && !noWebsite && (
                    <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none animate-in fade-in">
                      <div className="flex items-center justify-center w-5 h-5 rounded-full bg-green-100">
                        <CheckCircle2 className="w-3.5 h-3.5 text-green-500" />
                      </div>
                    </div>
                  )}
              </div>
              
              {websiteError && (
                <div className="flex items-start gap-2 p-3 bg-red-50 border-2 border-red-200 rounded-lg shadow-sm animate-in fade-in slide-in-from-top-1">
                  <div className="flex-shrink-0 mt-0.5">
                    <AlertCircle className="w-4 h-4 text-red-600" />
                  </div>
                  <p className="text-xs text-red-700 leading-relaxed font-medium">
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
                    className="border-gray-300"
                  />
                  <Label
                    htmlFor="no-website"
                    className="text-sm text-palette-navy/70 cursor-pointer font-normal"
                  >
                    I do not have a website
                  </Label>
                </div>
                {!noWebsite && website.trim() && (
                  <p className="text-xs text-palette-navy/60 flex items-center gap-1">
                    <Sparkles className="w-3 h-3" />
                    Brand information will be automatically extracted from your website
                  </p>
                )}
              </div>
            </div>

            {/* Workspace Name Section - Only shown when noWebsite is true */}
            {noWebsite && (
              <div className="pb-3 border-b border-palette-navy/10">
                <div className="space-y-1.5">
                  <Label htmlFor="workspace-name" className="text-sm font-semibold text-palette-navy">
                    Workspace Name <span className="text-red-500">*</span>
                  </Label>
                  <Input
                    id="workspace-name"
                    type="text"
                    placeholder="Enter workspace name"
                    value={workspaceName}
                    onChange={(e) => {
                      const newValue = e.target.value.slice(0, FORM_CONSTANTS.MAX_LENGTHS.WORKSPACE_NAME)
                      setWorkspaceName(newValue)
                    }}
                    maxLength={FORM_CONSTANTS.MAX_LENGTHS.WORKSPACE_NAME}
                    disabled={isLoading}
                    className="bg-white border-gray-300 focus:border-palette-navy/40 focus:ring-2 focus:ring-palette-navy/20 placeholder:text-gray-400"
                  />
                  <p className="text-xs text-palette-navy/60">
                    {workspaceName.length}/{FORM_CONSTANTS.MAX_LENGTHS.WORKSPACE_NAME} characters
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
                className="bg-white border-gray-300 text-palette-navy hover:bg-gray-50 px-6 shadow-sm"
                disabled={isLoading}
              >
                Cancel
              </Button>
              <Button 
                type="button"
                onClick={submit} 
                className="bg-palette-navy text-white hover:bg-palette-navy/90 gap-2 px-6 shadow-sm"
                disabled={isLoading || (noWebsite && !workspaceName.trim())}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Creating...
                  </>
                ) : (
                  <>
                    Create Workspace
                    <Image 
                      src="/logo.svg" 
                      alt="Antwork Logo" 
                      width={16} 
                      height={16}
                      className="object-contain"
                    />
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