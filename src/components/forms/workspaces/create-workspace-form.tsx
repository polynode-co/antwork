"use client"

import React from 'react'
import { createPortal } from 'react-dom'
import { ActionDialog, FormField } from '@/components/ui/action-dialog'
import { DatabaseService } from '@/services/database-service'
import { useAuth } from '@/components/auth/auth-context'
import { useWorkspace } from '@/contexts/workspace-context'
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

interface CreateWorkspaceDialogProps {
  trigger: React.ReactNode
  onSuccess?: () => void
}

export function CreateWorkspaceDialog({ trigger, onSuccess }: CreateWorkspaceDialogProps) {
  const { user } = useAuth()
  const { refreshData } = useWorkspace()
  const router = useRouter()
  const [website, setWebsite] = React.useState('')
  const [noWebsite, setNoWebsite] = React.useState(false)
  const [isExtracting, setIsExtracting] = React.useState(false)
  const [showExtractionLoading, setShowExtractionLoading] = React.useState(false)
  const [workspaceName, setWorkspaceName] = React.useState('')
  const [websiteError, setWebsiteError] = React.useState<string | null>(null)
  const dialogCloseRef = React.useRef<((open: boolean) => void) | null>(null)
  const websiteValidationTimeoutRef = React.useRef<NodeJS.Timeout | null>(null)
  const [mounted, setMounted] = React.useState(false)

  // Ensure component is mounted before using portal
  React.useEffect(() => {
    setMounted(true)
    return () => {
      // Cleanup timeout on unmount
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

    try {
      // Show branded loading modal during extraction (same as onboarding)
      setShowExtractionLoading(true)
      setIsExtracting(true)
      const token = await user.getIdToken()
      const response = await fetch('/api/brand/extract', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          website: websiteUrl,
          workspaceId,
        }),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Failed to extract brand information')
      }

      const result = await response.json()
      const extractedData = result.data

      // Build brand DNA from extracted data
      const brandDnaData: Partial<BrandDNA> = {
        workspaceId,
        updatedAt: Timestamp.now().toDate(),
      }

      // Build Brand Identity block
      const brandIdentity: Partial<BrandIdentity> = {
        website: websiteUrl,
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

      // Update workspace with name and logo
      await DatabaseService.updateWorkspace(workspaceId, {
        name: workspaceName,
        ...(extractedData.branding?.logo ? { logoUrl: extractedData.branding.logo } : {})
      })

      // Save brand DNA
      const brandDnaRef = doc(db, 'brand_dna', workspaceId)
      await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true })

      toast.success('Brand information extracted successfully!')
    } catch (error) {
      console.error('Error extracting brand info:', error)
      toast.error('Failed to extract brand information. You can fill it in manually later.')
    } finally {
      setIsExtracting(false)
      setShowExtractionLoading(false)
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const handleSubmit = async (_data: Record<string, string>) => {
    if (!user?.uid) {
      toast.error('You must be logged in to create a workspace')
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
      
      // Extract brand info if website is provided
      let extracted = false
      if (!noWebsite && website.trim()) {
        // Normalize URL (remove https:// prefix) and add it back for API call
        const normalizedUrl = normalizeWebsiteUrl(website.trim())
        const urlString = normalizedUrl.startsWith('http://') || normalizedUrl.startsWith('https://')
          ? normalizedUrl
          : `https://${normalizedUrl}`
        await extractBrandInfo(urlString, workspaceId)
        extracted = true
      }
      
      // Refresh data to include the new workspace
      await refreshData()
      
      // Reset form state
      setWebsite('')
      setNoWebsite(false)
      setWorkspaceName('')
      setWebsiteError(null)
      
      toast.success('Workspace created successfully!')
      
      // Redirect to the brand DNA page with extraction flag
      const redirectUrl = extracted 
        ? `/workspace/${workspaceId}/brand-dna?extracted=true`
        : `/workspace/${workspaceId}/brand-dna`
      router.push(redirectUrl)
      
      onSuccess?.()
    } catch (error) {
      console.error('Error creating workspace:', error)
      toast.error('Failed to create workspace. Please try again.')
    }
  }

  const handleDialogOpenChange = (open: boolean) => {
    if (!open) {
      // Reset form state when dialog closes
      setWebsite('')
      setNoWebsite(false)
      setWorkspaceName('')
      setWebsiteError(null)
      setIsExtracting(false)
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
                    disabled={noWebsite || isLoading || isExtracting}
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
                    disabled={isLoading || isExtracting}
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
                {isExtracting && (
                  <div className="flex items-center gap-2 text-sm text-palette-navy/70">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Extracting brand information...
                  </div>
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
                    disabled={isLoading || isExtracting}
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
                disabled={isLoading || isExtracting}
              >
                Cancel
              </Button>
              <Button 
                type="button"
                onClick={submit} 
                className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90 gap-2 px-6 shadow-sm"
                disabled={isLoading || isExtracting || (noWebsite && !workspaceName.trim())}
              >
                {isLoading || isExtracting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    {isExtracting ? 'Extracting...' : 'Creating...'}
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

      {/* Brand Extraction Loading Modal - Same as onboarding */}
      {mounted && showExtractionLoading ? createPortal(
        <div className="fixed inset-0 z-[99999] bg-palette-cream flex items-center justify-center backdrop-blur-sm">
          <div className="text-center space-y-6">
            <div className="relative">
              <Image 
                src="/logo.svg"
                alt="Antwork Logo"
                width={64}
                height={64}
                className="object-contain opacity-90 mx-auto"
                priority
              />
            </div>
            <div className="flex flex-col items-center space-y-4">
              <div className="w-12 h-12 border-4 border-palette-gold border-t-transparent rounded-full animate-spin"></div>
              <div className="space-y-2">
                <h2 className="text-2xl font-bold text-palette-navy">
                  Extracting Brand Information
                </h2>
                <p className="text-palette-navy font-medium text-base text-center max-w-md mx-auto">
                  We&apos;re analyzing your website and extracting brand information. This may take a moment...
                </p>
              </div>
            </div>
          </div>
        </div>,
        document.body
      ) : null}
    </>
  )
}