'use client'

import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { UserProfileUpdate } from '@/types/user';
import { DatabaseService } from '@/services/database-service';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import Image from 'next/image';
import { 
  ShoppingCart, 
  Users, 
  Briefcase, 
  UserCircle, 
  Store, 
  Megaphone, 
  GraduationCap, 
  HelpCircle,
  Radio,
  Twitter,
  Facebook,
  Instagram,
  Linkedin,
  Youtube,
  ChevronLeft
} from 'lucide-react';

const INDUSTRY_OPTIONS = [
  { id: 'ecommerce', label: 'eCommerce', icon: ShoppingCart },
  { id: 'agency', label: 'Agency', icon: Users },
  { id: 'saas', label: 'SaaS', icon: Briefcase },
  { id: 'content-creator', label: 'Content Creator', icon: UserCircle },
  { id: 'marketplace', label: 'Marketplace', icon: Store },
  { id: 'marketing', label: 'Marketing / Advertising', icon: Megaphone },
  { id: 'education', label: 'Education', icon: GraduationCap },
  { id: 'other', label: 'Other', icon: HelpCircle },
];

const REFERRAL_OPTIONS = [
  { id: 'social-media', label: 'Social Media' },
  { id: 'search-engine', label: 'Search Engine' },
  { id: 'friend', label: 'Friend or Colleague' },
  { id: 'blog', label: 'Blog or Article' },
  { id: 'podcast', label: 'Podcast' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'advertisement', label: 'Advertisement' },
  { id: 'other', label: 'Other' },
];

const SOCIAL_PLATFORMS = [
  { id: 'twitter', label: 'X (Twitter)', icon: Twitter, color: 'bg-black' },
  { id: 'facebook', label: 'Facebook', icon: Facebook, color: 'bg-blue-600' },
  { id: 'instagram', label: 'Instagram', icon: Instagram, color: 'bg-gradient-to-br from-purple-600 to-pink-500' },
  { id: 'linkedin', label: 'LinkedIn', icon: Linkedin, color: 'bg-blue-700' },
  { id: 'youtube', label: 'YouTube', icon: Youtube, color: 'bg-red-600' },
];

export default function OnboardingPage() {
  const { user, userProfile, updateUserProfile } = useAuth();
  const { refreshData } = useWorkspace();
  const router = useRouter();
  const [currentStep, setCurrentStep] = useState(1);
  const [formData, setFormData] = useState({
    industry: '',
    referralSource: '',
    firstName: userProfile?.firstName || '',
    lastName: userProfile?.lastName || '',
    company: userProfile?.company || '',
    role: userProfile?.role || '',
    workspaceName: '',
  });

  const totalSteps = 5;

  useEffect(() => {
    if (!user) {
      router.push('/login');
    } else if (userProfile?.onboardingCompleted) {
      router.push('/home');
    }
  }, [user, userProfile, router]);

  const handleChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const canProceedStep = () => {
    switch (currentStep) {
      case 1:
        return formData.industry !== '';
      case 2:
        return formData.referralSource !== '';
      case 3:
        return formData.firstName.trim() !== '' && formData.lastName.trim() !== '';
      case 4:
        return true; // Social accounts are optional
      case 5:
        return formData.workspaceName.trim() !== '';
      default:
        return false;
    }
  };

  const handleNext = () => {
    if (canProceedStep() && currentStep < totalSteps) {
      setCurrentStep(currentStep + 1);
    }
  };

  const handleBack = () => {
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
    }
  };

  const handleSkip = () => {
    if (currentStep < totalSteps) {
      setCurrentStep(currentStep + 1);
    }
  };

  const handleComplete = async () => {
    if (!user?.uid) {
      toast.error('User not authenticated');
      return;
    }

    try {
      const { workspaceName, industry, referralSource, ...profileData } = formData;
      
      await updateUserProfile({
        ...profileData,
        industry,
        referralSource,
        onboardingCompleted: true
      } as UserProfileUpdate);
      
      await DatabaseService.createWorkspace(user.uid, {
        name: workspaceName,
        description: ''
      });
      
      await refreshData();
      
      toast.success('Welcome! Let\'s set up your payment method.');
      
      if (typeof window !== 'undefined') {
        localStorage.removeItem('antwork_tour_completed');
      }
      
      router.push('/payment-setup');
    } catch (error) {
      console.error('Error during onboarding:', error);
      toast.error('Failed to complete setup. Please try again.');
    }
  };

  if (!user || userProfile?.onboardingCompleted) {
    return <BrandedLoading message="Redirecting..." size="sm" />;
  }

  const steps = [
    { number: 1, title: 'What do you do?', subtitle: 'Current step' },
    { number: 2, title: 'Where did you hear about Antwork?' },
    { number: 3, title: 'Tell us about yourself' },
    { number: 4, title: 'Add your social media accounts' },
    { number: 5, title: 'Create your workspace' },
  ];

  return (
    <div className="min-h-screen flex bg-white">
      {/* Left Sidebar - Navy Blue with Progress */}
      <div className="w-[400px] bg-palette-navy text-white p-8 flex flex-col relative overflow-hidden">
        {/* Decorative background pattern */}
        <div className="absolute inset-0 opacity-5">
          <div className="absolute top-0 left-0 w-64 h-64 bg-palette-gold rounded-full -translate-x-1/2 -translate-y-1/2"></div>
          <div className="absolute bottom-0 right-0 w-96 h-96 bg-palette-blue rounded-full translate-x-1/3 translate-y-1/3"></div>
        </div>

        <div className="relative z-10 flex flex-col h-full">
          {/* Logo and Welcome */}
          <div className="mb-12">
            <div className="mb-6">
              <Image 
                src="/logo.png" 
                alt="Antwork Logo" 
                width={48} 
                height={48}
                className="object-contain"
              />
            </div>
            <h1 className="text-3xl font-bold mb-2">Welcome to Antwork! 👋</h1>
            <p className="text-white/70 text-sm">
              Let&apos;s get your account set up in just a few quick steps. 
              You can always go back and change your answers later.
            </p>
          </div>

          {/* Setup Progress */}
          <div className="mb-6">
            <h3 className="text-sm font-semibold mb-4 text-white/90">Setup Progress</h3>
            <div className="space-y-3">
              {steps.map((step) => (
                <div 
                  key={step.number}
                  className={`flex items-center gap-3 transition-all cursor-pointer hover:bg-white/5 rounded-lg p-2 -mx-2 ${
                    currentStep === step.number ? 'bg-white/10' : ''
                  }`}
                  onClick={() => step.number < currentStep && setCurrentStep(step.number)}
                >
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold transition-all ${
                    currentStep === step.number 
                      ? 'bg-palette-gold text-palette-navy' 
                      : currentStep > step.number
                      ? 'bg-palette-gold/30 text-palette-gold'
                      : 'bg-white/10 text-white/50'
                  }`}>
                    {step.number}
                  </div>
                  <div className="flex-1">
                    <div className={`text-sm font-medium transition-all ${
                      currentStep === step.number 
                        ? 'text-white' 
                        : currentStep > step.number
                        ? 'text-white/80'
                        : 'text-white/50'
                    }`}>
                      {step.title}
                    </div>
                    {currentStep === step.number && step.subtitle && (
                      <div className="text-xs text-palette-gold mt-0.5">{step.subtitle}</div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Progress Bar */}
          <div className="mt-auto">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm text-white/70">Progress</span>
              <span className="text-sm font-semibold text-white">{currentStep} of {totalSteps}</span>
            </div>
            <div className="h-2 bg-white/10 rounded-full overflow-hidden">
              <div 
                className="h-full bg-palette-gold rounded-full transition-all duration-500 ease-out"
                style={{ width: `${(currentStep / totalSteps) * 100}%` }}
              ></div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Content Area - White */}
      <div className="flex-1 flex flex-col">
        {/* User Avatar in Top Right */}
        <div className="flex justify-end p-6">
          <div className="w-10 h-10 rounded-full bg-palette-navy text-white flex items-center justify-center font-semibold text-sm">
            {user?.email?.[0].toUpperCase() || 'U'}
          </div>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex items-center justify-center px-12 pb-12">
          <div className="w-full max-w-2xl">
            {/* Step 1: What do you do? */}
            {currentStep === 1 && (
              <div className="animate-in fade-in duration-300">
                <h2 className="text-3xl font-bold text-palette-navy mb-3">What do you do?</h2>
                <p className="text-palette-navy/60 mb-8">
                  Please select the option that best describes you/your company and what it does.
                </p>
                
                <div className="grid grid-cols-2 gap-4">
                  {INDUSTRY_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    return (
                      <button
                        key={option.id}
                        onClick={() => handleChange('industry', option.id)}
                        className={`flex items-center gap-3 p-4 rounded-lg border-2 transition-all text-left ${
                          formData.industry === option.id
                            ? 'border-palette-gold bg-palette-gold/5'
                            : 'border-gray-200 hover:border-gray-300 bg-white'
                        }`}
                      >
                        <Icon className={`w-5 h-5 ${
                          formData.industry === option.id ? 'text-palette-navy' : 'text-gray-400'
                        }`} />
                        <span className={`font-medium ${
                          formData.industry === option.id ? 'text-palette-navy' : 'text-gray-700'
                        }`}>
                          {option.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Step 2: Where did you hear about us? */}
            {currentStep === 2 && (
              <div className="animate-in fade-in duration-300">
                <h2 className="text-3xl font-bold text-palette-navy mb-3">Where did you hear about Antwork?</h2>
                <p className="text-palette-navy/60 mb-8">
                  Help us understand how you discovered us.
                </p>
                
                <div className="grid grid-cols-2 gap-4">
                  {REFERRAL_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      onClick={() => handleChange('referralSource', option.id)}
                      className={`flex items-center gap-3 p-4 rounded-lg border-2 transition-all text-left ${
                        formData.referralSource === option.id
                          ? 'border-palette-gold bg-palette-gold/5'
                          : 'border-gray-200 hover:border-gray-300 bg-white'
                      }`}
                    >
                      <Radio className={`w-5 h-5 ${
                        formData.referralSource === option.id ? 'text-palette-navy' : 'text-gray-400'
                      }`} />
                      <span className={`font-medium ${
                        formData.referralSource === option.id ? 'text-palette-navy' : 'text-gray-700'
                      }`}>
                        {option.label}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Step 3: Personal Information */}
            {currentStep === 3 && (
              <div className="animate-in fade-in duration-300">
                <h2 className="text-3xl font-bold text-palette-navy mb-3">Tell us about yourself</h2>
                <p className="text-palette-navy/60 mb-8">
                  Help us personalize your experience.
                </p>
                
                <div className="space-y-6 bg-white border border-gray-200 rounded-lg p-6">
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
                        className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-11"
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
                        className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-11"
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
                        className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-11"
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
                        className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-11"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Step 4: Social Media Accounts */}
            {currentStep === 4 && (
              <div className="animate-in fade-in duration-300">
                <h2 className="text-3xl font-bold text-palette-navy mb-3">Add your social media accounts</h2>
                <p className="text-palette-navy/60 mb-8">
                  Connect your social media accounts to start scheduling posts. You can do this later too.
                </p>
                
                <div className="space-y-3">
                  {SOCIAL_PLATFORMS.map((platform) => {
                    const Icon = platform.icon;
                    return (
                      <div
                        key={platform.id}
                        className="flex items-center gap-4 p-4 bg-white border border-gray-200 rounded-lg hover:border-gray-300 transition-all"
                      >
                        <div className={`w-12 h-12 rounded-lg ${platform.color} flex items-center justify-center flex-shrink-0`}>
                          <Icon className="w-6 h-6 text-white" />
                        </div>
                        <div className="flex-1">
                          <h4 className="font-semibold text-palette-navy">{platform.label}</h4>
                          <p className="text-sm text-gray-500">Not connected</p>
                        </div>
                        <Button 
                          variant="outline" 
                          size="sm"
                          className="border-gray-300 text-palette-navy hover:bg-gray-50"
                        >
                          Connect
                        </Button>
                      </div>
                    );
                  })}
                </div>

                <div className="mt-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
                  <p className="text-sm text-blue-900">
                    💡 <strong>Tip:</strong> You can connect more social accounts later from your workspace settings.
                  </p>
                </div>
              </div>
            )}

            {/* Step 5: Workspace Setup */}
            {currentStep === 5 && (
              <div className="animate-in fade-in duration-300">
                <h2 className="text-3xl font-bold text-palette-navy mb-3">Create your workspace</h2>
                <p className="text-palette-navy/60 mb-8">
                  Your workspace is where you&apos;ll manage all your social media content and campaigns.
                </p>
                
                <div className="space-y-6 bg-white border border-gray-200 rounded-lg p-6">
                  <div className="space-y-2">
                    <Label htmlFor="workspaceName" className="text-base font-semibold text-palette-navy">
                      Workspace Name <span className="text-red-500">*</span>
                    </Label>
                    <p className="text-xs text-palette-navy/60 mb-3">
                      Choose a name that represents your brand or team
                    </p>
                    <Input
                      id="workspaceName"
                      placeholder="e.g., Marketing Workspace"
                      value={formData.workspaceName}
                      onChange={(e) => handleChange('workspaceName', e.target.value)}
                      className="bg-white border-gray-300 focus:border-palette-gold focus:ring-palette-gold h-12 text-lg"
                    />
                  </div>

                  <div className="pt-4 border-t border-gray-200">
                    <h4 className="font-semibold text-palette-navy mb-2">What you&apos;ll get:</h4>
                    <ul className="space-y-2 text-sm text-palette-navy/70">
                      <li className="flex items-start gap-2">
                        <span className="text-palette-gold mt-0.5">✓</span>
                        <span>Unlimited post scheduling across all platforms</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-palette-gold mt-0.5">✓</span>
                        <span>AI-powered content generation</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-palette-gold mt-0.5">✓</span>
                        <span>Campaign management and analytics</span>
                      </li>
                      <li className="flex items-start gap-2">
                        <span className="text-palette-gold mt-0.5">✓</span>
                        <span>Team collaboration tools</span>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer Navigation */}
        <div className="border-t border-gray-200 bg-white px-12 py-6">
          <div className="max-w-2xl mx-auto flex items-center justify-between">
            <div>
              {currentStep > 1 && (
                <Button
                  variant="ghost"
                  onClick={handleBack}
                  className="text-palette-navy hover:bg-gray-100 gap-2"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Back
                </Button>
              )}
            </div>

            <div className="flex items-center gap-3">
              {currentStep === 4 && (
                <Button
                  variant="ghost"
                  onClick={handleSkip}
                  className="text-palette-navy/60 hover:bg-gray-100"
                >
                  Skip
                </Button>
              )}
              
              {currentStep < totalSteps ? (
                <Button
                  onClick={handleNext}
                  disabled={!canProceedStep()}
                  className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90 px-8 font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Continue
                </Button>
              ) : (
                <Button
                  onClick={handleComplete}
                  disabled={!canProceedStep()}
                  className="bg-palette-gold text-palette-navy hover:bg-palette-gold/90 px-8 font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Complete Setup
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
} 