"use client"

import React, { useState } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { BrandingInfo, BrandIdentity } from '@/types/database'
import { doc, setDoc, Timestamp } from 'firebase/firestore'
import { db } from '@/lib/firebase'
import { BrandDNA } from '@/types/database'
import { toast } from 'sonner'
import { Loader2, Palette, Type, Image as ImageIcon, Sparkles } from 'lucide-react'
import Image from 'next/image'

interface QuickBrandingData {
  logo?: string
  colors?: {
    primary?: string
    secondary?: string
    accent?: string
    background?: string
    textPrimary?: string
    textSecondary?: string
  }
  typography?: {
    primaryFont?: string
    headingFont?: string
  }
  brandName?: string
}

interface SimplifiedBrandModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  brandingData: QuickBrandingData
  workspaceId: string
  website?: string
  onSave?: () => void
}

export function SimplifiedBrandModal({
  open,
  onOpenChange,
  brandingData,
  workspaceId,
  website,
  onSave,
}: SimplifiedBrandModalProps) {
  const [isSaving, setIsSaving] = useState(false)
  const [editedData, setEditedData] = useState<QuickBrandingData>(brandingData)

  // Update edited data when brandingData changes
  React.useEffect(() => {
    setEditedData(brandingData)
  }, [brandingData])

  const handleSave = async () => {
    if (!workspaceId) {
      toast.error('Workspace ID is required')
      return
    }

    setIsSaving(true)

    try {
      const brandDnaRef = doc(db, 'brand_dna', workspaceId)

      // Build branding info
      const branding: BrandingInfo = {}
      
      if (editedData.logo) {
        branding.logo = editedData.logo
      }

      if (editedData.colors) {
        branding.colors = {
          primary: editedData.colors.primary,
          secondary: editedData.colors.secondary,
          accent: editedData.colors.accent,
          background: editedData.colors.background,
          textPrimary: editedData.colors.textPrimary,
          textSecondary: editedData.colors.textSecondary,
        }
      }

      if (editedData.typography) {
        const fonts: { family: string }[] = []
        if (editedData.typography.primaryFont) {
          fonts.push({ family: editedData.typography.primaryFont })
        }
        if (editedData.typography.headingFont) {
          fonts.push({ family: editedData.typography.headingFont })
        }
        if (fonts.length > 0) {
          branding.fonts = fonts
        }
      }

      // Build brand identity
      const brandIdentity: Partial<BrandIdentity> = {}

      if (Object.keys(branding).length > 0) {
        brandIdentity.branding = branding
      }

      if (editedData.brandName) {
        brandIdentity.brandName = editedData.brandName
      }


      if (website) {
        brandIdentity.website = website
      }

      // Save to Firestore
      const brandDnaData: Partial<BrandDNA> = {
        workspaceId,
        updatedAt: Timestamp.now().toDate(),
        brandIdentity: brandIdentity as BrandIdentity,
      }

      await setDoc(brandDnaRef, brandDnaData as unknown as Record<string, unknown>, { merge: true })

      toast.success('Brand information saved successfully!')
      onOpenChange(false)
      onSave?.()
    } catch (error) {
      console.error('[Simplified Brand Modal] Error saving:', error)
      toast.error('Failed to save brand information. Please try again.')
    } finally {
      setIsSaving(false)
    }
  }

  const ColorSwatch = ({ color, label, colorKey }: { color?: string; label: string; colorKey: keyof NonNullable<QuickBrandingData['colors']> }) => {
    if (!color) return null

    return (
      <div className="flex items-center gap-2">
        <div
          className="w-10 h-10 rounded border-2 border-palette-navy/20 flex-shrink-0"
          style={{ backgroundColor: color }}
        />
        <div className="flex-1 min-w-0">
          <Label className="text-xs font-medium text-palette-navy">{label}</Label>
          <Input
            value={color}
            onChange={(e) => {
              setEditedData((prev) => ({
                ...prev,
                colors: {
                  ...prev.colors,
                  [colorKey]: e.target.value,
                },
              }))
            }}
            className="h-8 text-xs font-mono !border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-palette-dark-lighter focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20 dark:focus-visible:ring-palette-orange/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream mt-1"
            placeholder="#000000"
          />
        </div>
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="!max-w-4xl sm:!max-w-4xl w-full max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-palette-navy">
            <Sparkles className="w-5 h-5 text-palette-gold" />
            Review Your Brand Information
          </DialogTitle>
          <DialogDescription className="text-palette-navy/70">
            We&apos;ve extracted your brand information from your website. Review and edit as needed, then save to continue.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-4">
          {/* Logo Section */}
          {editedData.logo && (
            <div className="space-y-3">
              <Label className="flex items-center gap-2 text-sm font-semibold text-palette-navy">
                <ImageIcon className="w-4 h-4" />
                Logo
              </Label>
              <div className="flex items-center gap-4 p-4 bg-white rounded-lg border-2 border-palette-navy/20">
                <div className="relative w-24 h-24 bg-white rounded border-2 border-palette-navy/20 flex items-center justify-center overflow-hidden">
                  <Image
                    src={editedData.logo}
                    alt="Brand logo"
                    width={96}
                    height={96}
                    className="object-contain"
                    onError={(e) => {
                      const target = e.target as HTMLImageElement
                      target.style.display = 'none'
                    }}
                  />
                </div>
                <div className="flex-1">
                  <Input
                    value={editedData.logo}
                    onChange={(e) =>
                      setEditedData((prev) => ({ ...prev, logo: e.target.value }))
                    }
                    placeholder="Logo URL"
                    className="font-mono text-sm !border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-palette-dark-lighter focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20 dark:focus-visible:ring-palette-orange/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream"
                  />
                  <p className="text-xs text-palette-navy/60 mt-1">
                    Logo has been saved to your media library
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Brand Name Section */}
          <div className="space-y-3">
            <Label htmlFor="brand-name" className="text-sm font-semibold text-palette-navy">
              Brand Name
            </Label>
            <Input
              id="brand-name"
              value={editedData.brandName || ''}
              onChange={(e) =>
                setEditedData((prev) => ({ ...prev, brandName: e.target.value }))
              }
              placeholder="Enter your brand name"
              className="!border-gray-300 dark:!border-palette-cream/10 bg-white dark:bg-palette-dark-lighter focus:!border-gray-400 dark:focus:!border-palette-cream/20 focus-visible:!border-gray-400 dark:focus-visible:!border-palette-cream/20 focus:ring-2 focus-visible:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20 dark:focus-visible:ring-palette-orange/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream"
            />
          </div>


          {/* Colors Section */}
          {editedData.colors && Object.values(editedData.colors).some(Boolean) && (
            <div className="space-y-3">
              <Label className="flex items-center gap-2 text-sm font-semibold text-palette-navy">
                <Palette className="w-4 h-4" />
                Color Palette
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4 bg-white rounded-lg border-2 border-palette-navy/20">
                <ColorSwatch color={editedData.colors.primary} label="Primary" colorKey="primary" />
                <ColorSwatch color={editedData.colors.secondary} label="Secondary" colorKey="secondary" />
                <ColorSwatch color={editedData.colors.accent} label="Accent" colorKey="accent" />
                <ColorSwatch color={editedData.colors.background} label="Background" colorKey="background" />
                <ColorSwatch color={editedData.colors.textPrimary} label="Text Primary" colorKey="textPrimary" />
                <ColorSwatch color={editedData.colors.textSecondary} label="Text Secondary" colorKey="textSecondary" />
              </div>
            </div>
          )}

          {/* Typography Section */}
          {editedData.typography && (editedData.typography.primaryFont || editedData.typography.headingFont) && (
            <div className="space-y-3">
              <Label className="flex items-center gap-2 text-sm font-semibold text-palette-navy">
                <Type className="w-4 h-4" />
                Typography
              </Label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 bg-white rounded-lg border-2 border-palette-navy/20">
                {editedData.typography.primaryFont && (
                  <div>
                    <Label className="text-xs font-medium text-palette-navy">Primary Font</Label>
                    <Input
                      value={editedData.typography.primaryFont}
                      onChange={(e) =>
                        setEditedData((prev) => ({
                          ...prev,
                          typography: {
                            ...prev.typography,
                            primaryFont: e.target.value,
                          },
                        }))
                      }
                      className="h-9 text-sm border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter focus:border-gray-400 dark:focus:border-palette-cream/20 focus:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream mt-1.5"
                      placeholder="Primary font family"
                    />
                  </div>
                )}
                {editedData.typography.headingFont && (
                  <div>
                    <Label className="text-xs font-medium text-palette-navy">Heading Font</Label>
                    <Input
                      value={editedData.typography.headingFont}
                      onChange={(e) =>
                        setEditedData((prev) => ({
                          ...prev,
                          typography: {
                            ...prev.typography,
                            headingFont: e.target.value,
                          },
                        }))
                      }
                      className="h-9 text-sm border-gray-300 dark:border-palette-cream/10 bg-white dark:bg-palette-dark-lighter focus:border-gray-400 dark:focus:border-palette-cream/20 focus:ring-2 focus:ring-gray-200 dark:focus:ring-palette-orange/20 transition-all duration-200 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 text-palette-navy dark:text-palette-cream mt-1.5"
                      placeholder="Heading font family"
                    />
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="pt-6 border-t border-palette-navy/20">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSaving}
            className="bg-white border-palette-navy/20 text-palette-navy hover:bg-white/80"
          >
            Skip for Now
          </Button>
          <Button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="bg-palette-navy text-white hover:bg-palette-navy/90"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                Saving...
              </>
            ) : (
              'Save Brand Information'
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

