"use client"

import React, { useState } from 'react'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Loader2, Users, Folder, Megaphone, ArrowRight, ChevronRight, User } from 'lucide-react'
import Image from 'next/image'

interface UserOnboardingDialogTemplateProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: Record<string, string>) => void;
  initialData?: Record<string, string>;
}

export function UserOnboardingDialogTemplate({
  open,
  onOpenChange,
  onSubmit,
  initialData = {}
}: UserOnboardingDialogTemplateProps) {
  const [currentStep, setCurrentStep] = useState(1);
  const [formData, setFormData] = useState({
    firstName: initialData.firstName || '',
    lastName: initialData.lastName || '',
    company: initialData.company || '',
    role: initialData.role || '',
    teamName: initialData.teamName || '',
    projectName: initialData.projectName || '',
    campaignName: initialData.campaignName || '',
  });
  const [isLoading, setIsLoading] = useState(false);

  const handleChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const canProceedToStep2 = formData.firstName.trim() && formData.lastName.trim();
  const canSubmit = canProceedToStep2 && 
                     formData.teamName.trim() && 
                     formData.projectName.trim() && 
                     formData.campaignName.trim();

  const handleNext = () => {
    if (canProceedToStep2) {
      setCurrentStep(2);
    }
  };

  const handleBack = () => {
    setCurrentStep(1);
  };

  const handleSubmit = async () => {
    if (!canSubmit) return;
    
    setIsLoading(true);
    try {
      await onSubmit(formData);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent 
        className="max-h-[90vh] flex flex-col max-w-3xl bg-white border border-gray-200 [&>button]:hidden"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader className="flex-shrink-0 space-y-4">
          <DialogTitle className="text-3xl font-bold text-palette-navy">Welcome to Antwork! 🎉</DialogTitle>
          {currentStep === 1 && (
            <DialogDescription className="text-palette-navy/70 text-base">
              Let&apos;s set up your workspace in 2 simple steps
            </DialogDescription>
          )}

          {/* Step Indicator */}
          <div className="flex items-center gap-3 pt-2">
            <div className="flex items-center gap-2">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold transition-all ${
                currentStep === 1 
                  ? 'bg-palette-gold text-palette-navy' 
                  : 'bg-palette-gold/20 text-palette-navy'
              }`}>
                1
              </div>
              <div className="flex flex-col">
                <span className={`text-sm font-semibold ${currentStep === 1 ? 'text-palette-navy' : 'text-palette-navy/60'}`}>
                  Personal Info
                </span>
              </div>
            </div>
            
            <ChevronRight className="h-5 w-5 text-gray-400" />
            
            <div className="flex items-center gap-2">
              <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold transition-all ${
                currentStep === 2 
                  ? 'bg-palette-gold text-palette-navy' 
                  : 'bg-gray-200 text-gray-500'
              }`}>
                2
              </div>
              <div className="flex flex-col">
                <span className={`text-sm font-semibold ${currentStep === 2 ? 'text-palette-navy' : 'text-palette-navy/60'}`}>
                  Project Setup
                </span>
              </div>
            </div>
          </div>
        </DialogHeader>
        
        <div className="flex-1 overflow-y-auto pr-2 -mr-2">
          {/* Step 1: Personal Information */}
          {currentStep === 1 && (
            <div className="space-y-6 pb-4 animate-in fade-in duration-300">
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-6">
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-12 h-12 rounded-full bg-palette-gold/20 flex items-center justify-center">
                    <User className="h-6 w-6 text-palette-navy" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-palette-navy">Tell us about yourself</h3>
                    <p className="text-sm text-palette-navy/60">Help us personalize your experience</p>
                  </div>
                </div>
                
                <div className="space-y-5">
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="firstName" className="text-sm font-medium text-palette-navy">
                        First Name <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        id="firstName"
                        placeholder="John"
                        value={formData.firstName}
                        onChange={(e) => handleChange('firstName', e.target.value)}
                        className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-11 placeholder:text-gray-400"
                        autoFocus
                      />
                    </div>
                    
                    <div className="space-y-2">
                      <Label htmlFor="lastName" className="text-sm font-medium text-palette-navy">
                        Last Name <span className="text-red-500">*</span>
                      </Label>
                      <Input
                        id="lastName"
                        placeholder="Doe"
                        value={formData.lastName}
                        onChange={(e) => handleChange('lastName', e.target.value)}
                        className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-11 placeholder:text-gray-400"
                      />
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="company" className="text-sm font-medium text-palette-navy">
                        Company <span className="text-gray-400 text-xs">(optional)</span>
                      </Label>
                      <Input
                        id="company"
                        placeholder="Acme Inc."
                        value={formData.company}
                        onChange={(e) => handleChange('company', e.target.value)}
                        className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-11 placeholder:text-gray-400"
                      />
                    </div>
                    
                    <div className="space-y-2">
                      <Label htmlFor="role" className="text-sm font-medium text-palette-navy">
                        Role <span className="text-gray-400 text-xs">(optional)</span>
                      </Label>
                      <Input
                        id="role"
                        placeholder="Marketing Manager"
                        value={formData.role}
                        onChange={(e) => handleChange('role', e.target.value)}
                        className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-11 placeholder:text-gray-400"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Step 2: Project Setup */}
          {currentStep === 2 && (
            <div className="space-y-6 pb-4 animate-in fade-in duration-300">
              <div className="bg-gray-50 border border-gray-200 rounded-lg p-6">
                <div className="mb-6">
                  <h3 className="text-xl font-bold text-palette-navy mb-2">Set up your workspace</h3>
                  <p className="text-sm text-palette-navy/60">
                    Create your organizational structure. Don&apos;t worry, you can add more or change these later!
                  </p>
                </div>

                {/* Hierarchy Visual */}
                <div className="mb-6 bg-white border border-gray-200 rounded-lg p-4">
                  <p className="text-xs font-medium text-palette-navy/70 mb-3">ORGANIZATIONAL HIERARCHY</p>
                  <div className="flex items-center gap-2 text-sm">
                    <div className="flex items-center gap-2 px-3 py-1.5 bg-blue-50 border border-blue-200 rounded-md">
                      <Users className="h-4 w-4 text-palette-blue" />
                      <span className="font-medium text-palette-navy">Team</span>
                    </div>
                    <ArrowRight className="h-4 w-4 text-gray-400" />
                    <div className="flex items-center gap-2 px-3 py-1.5 bg-yellow-50 border border-yellow-200 rounded-md">
                      <Folder className="h-4 w-4 text-palette-gold" />
                      <span className="font-medium text-palette-navy">Project</span>
                    </div>
                    <ArrowRight className="h-4 w-4 text-gray-400" />
                    <div className="flex items-center gap-2 px-3 py-1.5 bg-purple-50 border border-purple-200 rounded-md">
                      <Megaphone className="h-4 w-4 text-purple-600" />
                      <span className="font-medium text-palette-navy">Campaign</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  {/* Team */}
                  <div className="space-y-3">
                    <div className="flex items-start gap-3 p-4 bg-white border border-gray-200 rounded-lg hover:border-palette-blue/50 transition-colors">
                      <div className="w-12 h-12 rounded-lg bg-blue-50 flex items-center justify-center flex-shrink-0">
                        <Users className="h-6 w-6 text-palette-blue" />
                      </div>
                      <div className="flex-1 space-y-2">
                        <div>
                          <Label htmlFor="teamName" className="text-base font-semibold text-palette-navy">
                            Team Name <span className="text-red-500">*</span>
                          </Label>
                          <p className="text-xs text-palette-navy/60 mt-1">
                            Your top-level organization unit (e.g., department or company)
                          </p>
                        </div>
                        <Input
                          id="teamName"
                          placeholder="e.g., Marketing Team"
                          value={formData.teamName}
                          onChange={(e) => handleChange('teamName', e.target.value)}
                          className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-11 placeholder:text-gray-400"
                          autoFocus
                        />
                      </div>
                    </div>
                  </div>

                  {/* Arrow indicator */}
                  <div className="flex items-center gap-2 pl-6">
                    <div className="w-0.5 h-2 bg-gradient-to-b from-gray-300 to-transparent"></div>
                  </div>

                  {/* Project */}
                  <div className="space-y-3">
                    <div className="flex items-start gap-3 p-4 bg-white border border-gray-200 rounded-lg hover:border-palette-gold/50 transition-colors">
                      <div className="w-12 h-12 rounded-lg bg-yellow-50 flex items-center justify-center flex-shrink-0">
                        <Folder className="h-6 w-6 text-palette-gold" />
                      </div>
                      <div className="flex-1 space-y-2">
                        <div>
                          <Label htmlFor="projectName" className="text-base font-semibold text-palette-navy">
                            Project Name <span className="text-red-500">*</span>
                          </Label>
                          <p className="text-xs text-palette-navy/60 mt-1">
                            Projects belong to a team and contain campaigns
                          </p>
                        </div>
                        <Input
                          id="projectName"
                          placeholder="e.g., Q1 Social Media Campaign"
                          value={formData.projectName}
                          onChange={(e) => handleChange('projectName', e.target.value)}
                          className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-11 placeholder:text-gray-400"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Arrow indicator */}
                  <div className="flex items-center gap-2 pl-6">
                    <div className="w-0.5 h-2 bg-gradient-to-b from-gray-300 to-transparent"></div>
                  </div>

                  {/* Campaign */}
                  <div className="space-y-3">
                    <div className="flex items-start gap-3 p-4 bg-white border border-gray-200 rounded-lg hover:border-purple-300 transition-colors">
                      <div className="w-12 h-12 rounded-lg bg-purple-50 flex items-center justify-center flex-shrink-0">
                        <Megaphone className="h-6 w-6 text-purple-600" />
                      </div>
                      <div className="flex-1 space-y-2">
                        <div>
                          <Label htmlFor="campaignName" className="text-base font-semibold text-palette-navy">
                            Campaign Name <span className="text-red-500">*</span>
                          </Label>
                          <p className="text-xs text-palette-navy/60 mt-1">
                            Campaigns belong to a project and organize your posts
                          </p>
                        </div>
                        <Input
                          id="campaignName"
                          placeholder="e.g., January Product Launch"
                          value={formData.campaignName}
                          onChange={(e) => handleChange('campaignName', e.target.value)}
                          className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-11 placeholder:text-gray-400"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
        
        {/* Footer with Navigation */}
        <div className="flex justify-end items-center gap-3 pt-4 flex-shrink-0 -mx-6 px-6 -mb-6 pb-6 bg-white border-t border-gray-200">
          <div className="flex gap-3">
            {currentStep === 2 && (
              <Button 
                type="button"
                variant="outline" 
                onClick={handleBack} 
                className="bg-white border-gray-300 text-palette-navy hover:bg-gray-50 px-6"
                disabled={isLoading}
              >
                Back
              </Button>
            )}
            
            {currentStep === 1 ? (
              <Button 
                type="button"
                onClick={handleNext} 
                className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90 gap-2 px-8 font-semibold"
                disabled={!canProceedToStep2}
              >
                Next
                <ArrowRight className="w-4 h-4" />
              </Button>
            ) : (
              <Button 
                type="button"
                onClick={handleSubmit} 
                className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90 gap-2 px-8 font-semibold"
                disabled={!canSubmit || isLoading}
              >
                {isLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Setting up...
                  </>
                ) : (
                  <>
                    Complete Setup
                    <Image 
                      src="/logo.png" 
                      alt="Antwork Logo" 
                      width={16} 
                      height={16}
                      className="object-contain"
                    />
                  </>
                )}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

