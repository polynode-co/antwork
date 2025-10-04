import React from "react";
import { ActionDialog, FormField } from "@/components/ui/action-dialog";
import { Button } from "@/components/ui/button";
import { Plus, Bug, HelpCircle, Zap, User, Settings } from "lucide-react";

// Form field configurations for different actions
export const createProjectFields: FormField[] = [
  {
    name: 'name',
    label: 'Project Name',
    type: 'text',
    placeholder: 'e.g., AI Meal Planner',
    required: true,
    maxLength: 20
  },
  {
    name: 'description',
    label: 'Description',
    type: 'text',
    placeholder: 'Brief description of your project idea',
    required: true
  },
  {
    name: 'industry',
    label: 'Industry',
    type: 'text',
    placeholder: 'e.g., Health Tech, SaaS, E-commerce',
    required: false
  }
];

// Business context fields for project creation
export const businessContextFields: FormField[] = [
  {
    name: 'technicalSkills',
    label: 'Technical Skills',
    type: 'select',
    placeholder: 'Select your technical skills',
    required: false,
    options: [
      { value: 'frontend-development', label: 'Frontend Development' },
      { value: 'backend-development', label: 'Backend Development' },
      { value: 'mobile-development', label: 'Mobile Development' },
      { value: 'data-science', label: 'Data Science' },
      { value: 'devops', label: 'DevOps' },
      { value: 'ai-ml', label: 'AI/ML' },
      { value: 'blockchain', label: 'Blockchain' },
      { value: 'cloud-computing', label: 'Cloud Computing' },
      { value: 'cybersecurity', label: 'Cybersecurity' },
      { value: 'ui-ux-design', label: 'UI/UX Design' }
    ]
  },
  {
    name: 'marketKnowledge',
    label: 'Market Knowledge',
    type: 'select',
    placeholder: 'Select your market expertise',
    required: false,
    options: [
      { value: 'b2b-saas', label: 'B2B SaaS' },
      { value: 'b2c-saas', label: 'B2C SaaS' },
      { value: 'enterprise-software', label: 'Enterprise Software' },
      { value: 'smb-solutions', label: 'SMB Solutions' },
      { value: 'developer-tools', label: 'Developer Tools' },
      { value: 'healthcare-tech', label: 'Healthcare Tech' },
      { value: 'fintech', label: 'Fintech' },
      { value: 'edtech', label: 'Edtech' },
      { value: 'e-commerce', label: 'E-commerce' },
      { value: 'real-estate-tech', label: 'Real Estate Tech' },
      { value: 'legal-tech', label: 'Legal Tech' },
      { value: 'hr-tech', label: 'HR Tech' }
    ]
  },
  {
    name: 'investmentCapacity',
    label: 'Investment Capacity',
    type: 'select',
    placeholder: 'Select your investment capacity',
    required: false,
    options: [
      { value: 'bootstrapped', label: 'Bootstrapped (<$10k)' },
      { value: 'self-funded', label: 'Self-funded ($10k-$50k)' },
      { value: 'angel-investment', label: 'Angel investment ($50k-$500k)' },
      { value: 'vc-funding', label: 'VC funding ($500k+)' },
      { value: 'corporate-backing', label: 'Corporate backing' }
    ]
  },
  {
    name: 'timeCommitment',
    label: 'Time Commitment',
    type: 'select',
    placeholder: 'Select your time commitment',
    required: false,
    options: [
      { value: 'part-time', label: 'Part-time (10-20 hrs/week)' },
      { value: 'full-time', label: 'Full-time (40+ hrs/week)' },
      { value: 'weekends-only', label: 'Weekends only' },
      { value: 'flexible-schedule', label: 'Flexible schedule' }
    ]
  },
  {
    name: 'teamSize',
    label: 'Team Size',
    type: 'select',
    placeholder: 'Select your team size',
    required: false,
    options: [
      { value: 'solo-founder', label: 'Solo founder' },
      { value: '2-3-co-founders', label: '2-3 co-founders' },
      { value: 'small-team', label: 'Small team (4-10)' },
      { value: 'growing-team', label: 'Growing team (10+)' }
    ]
  },
  {
    name: 'riskTolerance',
    label: 'Risk Tolerance',
    type: 'select',
    placeholder: 'Select your risk tolerance',
    required: false,
    options: [
      { value: 'conservative', label: 'Conservative' },
      { value: 'moderate', label: 'Moderate' },
      { value: 'aggressive', label: 'Aggressive' },
      { value: 'very-aggressive', label: 'Very aggressive' }
    ]
  },
  {
    name: 'growthGoals',
    label: 'Growth Goals',
    type: 'select',
    placeholder: 'Select your growth goals',
    required: false,
    options: [
      { value: 'lifestyle-business', label: 'Lifestyle business' },
      { value: 'profitable-growth', label: 'Profitable growth' },
      { value: 'rapid-scaling', label: 'Rapid scaling' },
      { value: 'acquisition-target', label: 'Acquisition target' },
      { value: 'ipo-potential', label: 'IPO potential' }
    ]
  },
  {
    name: 'preferredBusinessModel',
    label: 'Preferred Business Model',
    type: 'select',
    placeholder: 'Select your preferred business model',
    required: false,
    options: [
      { value: 'subscription-saas', label: 'Subscription (SaaS)' },
      { value: 'marketplace', label: 'Marketplace' },
      { value: 'freemium', label: 'Freemium' },
      { value: 'enterprise-licensing', label: 'Enterprise licensing' },
      { value: 'transaction-based', label: 'Transaction-based' },
      { value: 'advertising', label: 'Advertising' },
      { value: 'data-monetization', label: 'Data monetization' }
    ]
  },
  {
    name: 'geographicFocus',
    label: 'Geographic Focus',
    type: 'select',
    placeholder: 'Select your geographic focus',
    required: false,
    options: [
      { value: 'local-regional', label: 'Local/Regional' },
      { value: 'national', label: 'National' },
      { value: 'north-america', label: 'North America' },
      { value: 'europe', label: 'Europe' },
      { value: 'asia-pacific', label: 'Asia Pacific' },
      { value: 'global', label: 'Global' }
    ]
  }
];

export const bugReportFields: FormField[] = [
  {
    name: 'title',
    label: 'Bug Title',
    type: 'text',
    placeholder: 'Brief description of the issue',
    required: true,
    maxLength: 100
  },
  {
    name: 'description',
    label: 'Bug Description',
    type: 'textarea',
    placeholder: 'Describe what happened, what you expected, and steps to reproduce...',
    required: true,
    rows: 4
  },
  {
    name: 'priority',
    label: 'Priority',
    type: 'select',
    placeholder: 'Select priority level',
    required: true,
    options: [
      { value: 'low', label: 'Low - Minor issue' },
      { value: 'medium', label: 'Medium - Affects functionality' },
      { value: 'high', label: 'High - Blocks progress' },
      { value: 'critical', label: 'Critical - App unusable' }
    ]
  },
  {
    name: 'browser',
    label: 'Browser/Device',
    type: 'text',
    placeholder: 'e.g., Chrome 120, Safari iOS, etc.',
    required: false
  }
];

export const supportFields: FormField[] = [
  {
    name: 'subject',
    label: 'Subject',
    type: 'text',
    placeholder: 'What do you need help with?',
    required: true,
    maxLength: 100
  },
  {
    name: 'category',
    label: 'Category',
    type: 'select',
    placeholder: 'Select category',
    required: true,
    options: [
      { value: 'account', label: 'Account & Billing' },
      { value: 'technical', label: 'Technical Issues' },
      { value: 'features', label: 'How to Use Features' },
      { value: 'general', label: 'General Questions' }
    ]
  },
  {
    name: 'description',
    label: 'Description',
    type: 'textarea',
    placeholder: 'Please provide details about your question or issue...',
    required: true,
    rows: 4
  }
];

export const featureRequestFields: FormField[] = [
  {
    name: 'title',
    label: 'Feature Title',
    type: 'text',
    placeholder: 'Brief name for the feature',
    required: true,
    maxLength: 80
  },
  {
    name: 'description',
    label: 'Feature Description',
    type: 'textarea',
    placeholder: 'Describe the feature you would like to see...',
    required: true,
    rows: 4
  },
  {
    name: 'useCase',
    label: 'Use Case',
    type: 'textarea',
    placeholder: 'How would this feature help you? What problem would it solve?',
    required: true,
    rows: 3
  },
  {
    name: 'priority',
    label: 'How important is this to you?',
    type: 'select',
    placeholder: 'Select importance',
    required: true,
    options: [
      { value: 'nice-to-have', label: 'Nice to have' },
      { value: 'would-help', label: 'Would help my workflow' },
      { value: 'important', label: 'Important for my success' },
      { value: 'critical', label: 'Critical - blocking my progress' }
    ]
  }
];

export const profileFields: FormField[] = [
  {
    name: 'firstName',
    label: 'First Name',
    type: 'text',
    placeholder: 'Your first name',
    required: true,
    maxLength: 50
  },
  {
    name: 'lastName',
    label: 'Last Name',
    type: 'text',
    placeholder: 'Your last name',
    required: true,
    maxLength: 50
  },
  {
    name: 'email',
    label: 'Email',
    type: 'email',
    placeholder: 'your.email@example.com',
    required: true
  },
  {
    name: 'bio',
    label: 'Bio',
    type: 'textarea',
    placeholder: 'Tell us about yourself and your entrepreneurial journey...',
    required: false,
    rows: 3
  },
  {
    name: 'industry',
    label: 'Primary Industry',
    type: 'select',
    placeholder: 'Select your industry focus',
    required: false,
    options: [
      { value: 'saas', label: 'SaaS/Software' },
      { value: 'ecommerce', label: 'E-commerce' },
      { value: 'fintech', label: 'Fintech' },
      { value: 'healthtech', label: 'Healthcare' },
      { value: 'edtech', label: 'Education' },
      { value: 'other', label: 'Other' }
    ]
  }
];

export const settingsFields: FormField[] = [
  {
    name: 'notifications',
    label: 'Email Notifications',
    type: 'select',
    placeholder: 'Choose notification frequency',
    required: true,
    options: [
      { value: 'all', label: 'All notifications' },
      { value: 'important', label: 'Important only' },
      { value: 'weekly', label: 'Weekly digest' },
      { value: 'none', label: 'None' }
    ]
  },
  {
    name: 'timezone',
    label: 'Timezone',
    type: 'select',
    placeholder: 'Select your timezone',
    required: true,
    options: [
      { value: 'UTC-8', label: 'Pacific Time (PST)' },
      { value: 'UTC-5', label: 'Eastern Time (EST)' },
      { value: 'UTC+0', label: 'UTC/GMT' },
      { value: 'UTC+1', label: 'Central European Time' },
      { value: 'UTC+8', label: 'China Standard Time' }
    ]
  },
  {
    name: 'language',
    label: 'Language',
    type: 'select',
    placeholder: 'Select language',
    required: true,
    options: [
      { value: 'en', label: 'English' },
      { value: 'es', label: 'Spanish' },
      { value: 'fr', label: 'French' },
      { value: 'de', label: 'German' },
      { value: 'zh', label: 'Chinese' }
    ]
  }
];

// Reusable Action Dialog Components
interface ActionDialogComponentProps {
  onSubmit: (data: Record<string, string>) => void;
  className?: string;
}

interface CreateProjectDialogProps extends ActionDialogComponentProps {
  userId?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function CreateProjectDialog({ onSubmit, className, userId, open, onOpenChange }: CreateProjectDialogProps) {
  // Create project fields with validation
  const projectFieldsWithValidation = createProjectFields.map(field => {
    if (field.name === 'name' && userId) {
      return {
        ...field,
        validate: async (value: string) => {
          if (!value.trim()) return null;
          
          try {
            // Import ProjectService dynamically to avoid circular dependency
            // Project service removed - customize as needed
            // Project validation removed - customize as needed
            return null;
          } catch (error) {
            console.error('Error validating project name:', error);
            return 'Unable to validate project name. Please try again.';
          }
        }
      };
    }
    return field;
  });

  const isControlled = open !== undefined && onOpenChange !== undefined;

  return (
    <ActionDialog
      trigger={
        !isControlled ? (
          <Button className="gap-2 bg-blue-600 hover:bg-blue-700 text-white shadow-lg hover:shadow-xl transition-all duration-200">
            <Plus className="w-4 h-4" />
            New Project
          </Button>
        ) : undefined
      }
      title="Create New Project"
      description="Start your journey from idea to validation with a new project"
      fields={projectFieldsWithValidation}
      onSubmit={onSubmit}
      submitLabel="Create Project"
      className={className}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}

export function BugReportDialog({ onSubmit, className, trigger, open, onOpenChange }: ActionDialogComponentProps & { trigger?: React.ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void; }) {
  return (
    <ActionDialog
      trigger={
        trigger ?? (
          <Button variant="ghost" className="gap-2 justify-start">
            <Bug className="w-4 h-4" />
            Bug Report
          </Button>
        )
      }
      title="Report a Bug"
      description="Help us improve by reporting any issues you encounter"
      fields={bugReportFields}
      onSubmit={onSubmit}
      submitLabel="Submit Bug Report"
      className={className}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}

export function SupportDialog({ onSubmit, className, trigger, open, onOpenChange }: ActionDialogComponentProps & { trigger?: React.ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void; }) {
  return (
    <ActionDialog
      trigger={
        trigger ?? (
          <Button variant="ghost" className="gap-2 justify-start">
            <HelpCircle className="w-4 h-4" />
            Get Support
          </Button>
        )
      }
      title="Get Support"
      description="We're here to help! Tell us what you need assistance with"
      fields={supportFields}
      onSubmit={onSubmit}
      submitLabel="Send Support Request"
      className={className}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}

export function FeatureRequestDialog({ onSubmit, className, trigger, open, onOpenChange }: ActionDialogComponentProps & { trigger?: React.ReactNode; open?: boolean; onOpenChange?: (open: boolean) => void; }) {
  return (
    <ActionDialog
      trigger={
        trigger ?? (
          <Button variant="ghost" className="gap-2 justify-start">
            <Zap className="w-4 h-4" />
            Feature Request
          </Button>
        )
      }
      title="Request a Feature"
      description="Share your ideas for new features that would help your workflow"
      fields={featureRequestFields}
      onSubmit={onSubmit}
      submitLabel="Submit Feature Request"
      className={className}
      open={open}
      onOpenChange={onOpenChange}
    />
  );
}


export function ProfileDialog({ onSubmit, className }: ActionDialogComponentProps) {
  return (
    <ActionDialog
      trigger={
        <Button variant="ghost" className="gap-2 justify-start">
          <User className="w-4 h-4" />
          Edit Profile
        </Button>
      }
      title="Edit Profile"
      description="Update your profile information and preferences"
      fields={profileFields}
      onSubmit={onSubmit}
      submitLabel="Save Profile"
      className={className}
    />
  );
}

export function SettingsDialog({ onSubmit, className }: ActionDialogComponentProps) {
  return (
    <ActionDialog
      trigger={
        <Button variant="ghost" className="gap-2 justify-start">
          <Settings className="w-4 h-4" />
          Settings
        </Button>
      }
      title="Settings"
      description="Manage your account settings and preferences"
      fields={settingsFields}
      onSubmit={onSubmit}
      submitLabel="Save Settings"
      className={className}
    />
  );
}

// ============================================================================
// CONVERTED FORMS - Using ActionDialog Template
// ============================================================================

/**
 * Account Settings Dialog
 * Allows users to update their personal information
 */
export function AccountSettingsDialogTemplate({ 
  onSubmit, 
  open, 
  onOpenChange,
  userEmail,
  initialData 
}: { 
  onSubmit: (data: Record<string, string>) => Promise<void> | void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  userEmail?: string;
  initialData?: {
    displayName?: string;
    firstName?: string;
    lastName?: string;
    company?: string;
    role?: string;
  };
}) {
  const accountFields: FormField[] = [
    {
      name: 'displayName',
      label: 'Display Name',
      type: 'text',
      placeholder: 'John Doe',
      required: false,
      defaultValue: initialData?.displayName || ''
    },
    {
      name: 'firstName',
      label: 'First Name',
      type: 'text',
      placeholder: 'John',
      required: false,
      defaultValue: initialData?.firstName || ''
    },
    {
      name: 'lastName',
      label: 'Last Name',
      type: 'text',
      placeholder: 'Doe',
      required: false,
      defaultValue: initialData?.lastName || ''
    },
    {
      name: 'company',
      label: 'Company',
      type: 'text',
      placeholder: 'Acme Inc.',
      required: false,
      defaultValue: initialData?.company || ''
    },
    {
      name: 'role',
      label: 'Role',
      type: 'text',
      placeholder: 'Product Manager',
      required: false,
      defaultValue: initialData?.role || ''
    }
  ];

  return (
    <ActionDialog
      trigger={undefined}
      title="Account Settings"
      description="Update your personal information. Changes will be saved to your profile."
      fields={accountFields}
      onSubmit={onSubmit}
      submitLabel="Save Changes"
      cancelLabel="Cancel"
      open={open}
      onOpenChange={onOpenChange}
      className="sm:max-w-[500px]"
    />
  );
}

/**
 * User Onboarding Dialog
 * Single-step onboarding for new users
 */
export function UserOnboardingDialogTemplate({ 
  onSubmit, 
  open, 
  onOpenChange,
  initialData 
}: { 
  onSubmit: (data: Record<string, string>) => Promise<void> | void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  initialData?: {
    firstName?: string;
    lastName?: string;
    company?: string;
    role?: string;
  };
}) {
  const onboardingFields: FormField[] = [
    {
      name: 'firstName',
      label: 'First Name',
      type: 'text',
      placeholder: 'Enter your first name',
      required: true,
      defaultValue: initialData?.firstName || ''
    },
    {
      name: 'lastName',
      label: 'Last Name',
      type: 'text',
      placeholder: 'Enter your last name',
      required: true,
      defaultValue: initialData?.lastName || ''
    },
    {
      name: 'company',
      label: 'Company',
      type: 'text',
      placeholder: 'Enter your company name',
      required: true,
      defaultValue: initialData?.company || ''
    },
    {
      name: 'role',
      label: 'Role',
      type: 'select',
      placeholder: 'Select your role',
      required: true,
      defaultValue: initialData?.role || '',
      options: [
        { value: 'Founder/CEO', label: 'Founder/CEO' },
        { value: 'Product Manager', label: 'Product Manager' },
        { value: 'Developer/Engineer', label: 'Developer/Engineer' },
        { value: 'Designer', label: 'Designer' },
        { value: 'Marketing Manager', label: 'Marketing Manager' },
        { value: 'Sales Manager', label: 'Sales Manager' },
        { value: 'Operations Manager', label: 'Operations Manager' },
        { value: 'Other', label: 'Other' }
      ]
    }
  ];

  return (
    <ActionDialog
      trigger={undefined}
      title="Welcome to PostPilot"
      description="Let's get to know you better"
      fields={onboardingFields}
      onSubmit={onSubmit}
      submitLabel="Complete Setup"
      cancelLabel="Cancel"
      open={open}
      onOpenChange={onOpenChange}
      className="sm:max-w-[500px]"
    />
  );
}
