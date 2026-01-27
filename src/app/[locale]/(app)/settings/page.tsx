'use client';

import { useState, useEffect } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { User, Building, Trash2, AlertTriangle, Download, Bell, Mail, Smartphone, Globe, Info } from 'lucide-react';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { CorporateButton } from '@/components/ui/corporate-button';
import { PageHeader } from '@/components/ui/page-header';
import { useRouter, usePathname } from '@/i18n/routing';
import { useLocale } from 'next-intl';
import { localeConfig, locales } from '@/i18n/config';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useTranslations } from 'next-intl';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

export default function SettingsPage() {
  const { user, userProfile, updateUserProfile, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const t = useTranslations('settings');
  const tAccount = useTranslations('settings.account');
  const tBasicInfo = useTranslations('settings.account.basicInfo');
  const tProfessionalInfo = useTranslations('settings.account.professionalInfo');
  const tPrivacy = useTranslations('settings.privacy');
  const tNotifications = useTranslations('settings.notifications');
  const tDeleteAccount = useTranslations('settings.deleteAccount');
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSavingLanguage, setIsSavingLanguage] = useState(false);
  const [formData, setFormData] = useState({
    displayName: userProfile?.displayName || user?.displayName || '',
    firstName: userProfile?.firstName || '',
    lastName: userProfile?.lastName || '',
    company: userProfile?.company || '',
    role: userProfile?.role || '',
  });
  const [selectedLocale, setSelectedLocale] = useState<string>(userProfile?.preferredLocale || locale || 'en');

  // Update selectedLocale when userProfile changes
  useEffect(() => {
    if (userProfile?.preferredLocale) {
      setSelectedLocale(userProfile.preferredLocale);
    } else {
      setSelectedLocale(locale || 'en');
    }
  }, [userProfile?.preferredLocale, locale]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      await updateUserProfile(formData);
      toast.success(tAccount('saveSuccess'));
    } catch (error) {
      console.error('Error updating profile:', error);
      toast.error(tAccount('saveError'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleLanguageChange = async (newLocale: string) => {
    if (!user || newLocale === selectedLocale) return;
    
    setIsSavingLanguage(true);
    try {
      // Update user profile with preferred locale
      await updateUserProfile({ preferredLocale: newLocale });
      
      // Update the locale in the URL and navigate
      router.replace(pathname, { locale: newLocale });
      
      toast.success(t('language.saveSuccess'));
    } catch (error) {
      console.error('Error updating language preference:', error);
      toast.error(t('language.saveError'));
    } finally {
      setIsSavingLanguage(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!user?.uid) {
      toast.error(tDeleteAccount('unableToDelete'));
      return;
    }

    setIsDeleting(true);
    try {
      const token = await user.getIdToken();
      const response = await fetch('/api/user/delete-account', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ userId: user.uid }),
      });

      if (!response.ok) {
        throw new Error('Failed to delete account');
      }

      toast.success(tDeleteAccount('deleteSuccess'));
      await logout();
    } catch (error) {
      console.error('Error deleting account:', error);
      toast.error(tDeleteAccount('deleteError'));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="flex-1 overflow-auto bg-white dark:bg-palette-dark">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Header */}
        <PageHeader
          title={t('title')}
          subtitle={t('subtitle')}
          icon={User}
          backButton={{
            label: t('backToWorkspace'),
            onClick: () => router.back()
          }}
        />

        <div className="space-y-8">
          {/* Account Settings */}
          <Card className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-sm">
            <CardHeader className="border-b border-gray-200 dark:border-palette-cream/10 bg-gradient-to-r from-palette-cream/30 dark:from-palette-cream/5 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5 dark:bg-palette-cream/10">
                  <User className="w-6 h-6 text-palette-navy dark:text-palette-cream" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy dark:text-palette-cream">{tAccount('title')}</CardTitle>
                  <CardDescription className="text-base mt-1 dark:text-palette-cream/70">
                    {tAccount('description')}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <form onSubmit={handleSubmit} className="space-y-8">
                {/* Basic Information Section */}
                <div className="space-y-5">
                  <div className="flex items-center gap-2.5 pb-3">
                    <div className="p-1.5 rounded-md bg-palette-navy/5 dark:bg-palette-cream/10">
                      <User className="w-4 h-4 text-palette-navy dark:text-palette-cream" />
                    </div>
                    <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream">{tBasicInfo('title')}</h3>
                  </div>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div className="space-y-2.5">
                      <Label htmlFor="firstName" className="text-sm font-medium text-palette-navy dark:text-palette-cream">{tBasicInfo('firstName')}</Label>
                      <Input
                        id="firstName"
                        type="text"
                        value={formData.firstName}
                        onChange={(e) => handleInputChange('firstName', e.target.value)}
                        placeholder={tBasicInfo('firstNamePlaceholder')}
                        className="h-11 border-gray-300 dark:border-palette-cream/20 dark:bg-palette-dark-lighter dark:text-palette-cream focus:border-palette-navy dark:focus:border-palette-cream/40 focus:ring-palette-navy/20 dark:focus:ring-palette-cream/20 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50"
                      />
                    </div>
                    <div className="space-y-2.5">
                      <Label htmlFor="lastName" className="text-sm font-medium text-palette-navy dark:text-palette-cream">{tBasicInfo('lastName')}</Label>
                      <Input
                        id="lastName"
                        type="text"
                        value={formData.lastName}
                        onChange={(e) => handleInputChange('lastName', e.target.value)}
                        placeholder={tBasicInfo('lastNamePlaceholder')}
                        className="h-11 border-gray-300 dark:border-palette-cream/20 dark:bg-palette-dark-lighter dark:text-palette-cream focus:border-palette-navy dark:focus:border-palette-cream/40 focus:ring-palette-navy/20 dark:focus:ring-palette-cream/20 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50"
                      />
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <Label htmlFor="displayName" className="text-sm font-medium text-palette-navy dark:text-palette-cream flex items-center gap-2">
                      {tBasicInfo('displayName')}
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                          </TooltipTrigger>
                          <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                            <p className="text-sm text-gray-700 dark:text-palette-cream">
                              {tBasicInfo('tooltips.displayName')}
                            </p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </Label>
                    <Input
                      id="displayName"
                      type="text"
                      value={formData.displayName}
                      onChange={(e) => handleInputChange('displayName', e.target.value)}
                      placeholder={tBasicInfo('displayNamePlaceholder')}
                      className="h-11 border-gray-300 dark:border-palette-cream/20 dark:bg-palette-dark-lighter dark:text-palette-cream focus:border-palette-navy dark:focus:border-palette-cream/40 focus:ring-palette-navy/20 dark:focus:ring-palette-cream/20 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50"
                    />
                  </div>

                  <div className="space-y-2.5">
                    <Label htmlFor="email" className="text-sm font-medium text-palette-navy dark:text-palette-cream">{tBasicInfo('email')}</Label>
                    <Input
                      id="email"
                      type="email"
                      value={user?.email || ''}
                      disabled
                      className="h-11 bg-gray-50 dark:bg-palette-dark-lighter/50 border-gray-300 dark:border-palette-cream/10 text-gray-600 dark:text-palette-cream/60 cursor-not-allowed"
                    />
                    <p className="text-xs text-gray-500 dark:text-palette-cream/70 flex items-center gap-1.5">
                      <span className="inline-block w-1 h-1 rounded-full bg-gray-400 dark:bg-palette-cream/50"></span>
                      {tBasicInfo('emailCannotChange')}
                    </p>
                  </div>
                </div>

                {/* Professional Information Section */}
                <div className="space-y-5 pt-2">
                  <div className="flex items-center gap-2.5 pb-3">
                    <div className="p-1.5 rounded-md bg-palette-navy/5 dark:bg-palette-cream/10">
                      <Building className="w-4 h-4 text-palette-navy dark:text-palette-cream" />
                    </div>
                    <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream">{tProfessionalInfo('title')}</h3>
                  </div>
                  
                  <div className="space-y-2.5">
                    <Label htmlFor="company" className="text-sm font-medium text-palette-navy dark:text-palette-cream">{tProfessionalInfo('company')}</Label>
                    <Input
                      id="company"
                      type="text"
                      value={formData.company}
                      onChange={(e) => handleInputChange('company', e.target.value)}
                      placeholder={tProfessionalInfo('companyPlaceholder')}
                      className="h-11 border-gray-300 dark:border-palette-cream/20 dark:bg-palette-dark-lighter dark:text-palette-cream focus:border-palette-navy dark:focus:border-palette-cream/40 focus:ring-palette-navy/20 dark:focus:ring-palette-cream/20 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50"
                    />
                  </div>

                  <div className="space-y-2.5">
                    <Label htmlFor="role" className="text-sm font-medium text-palette-navy dark:text-palette-cream">{tProfessionalInfo('role')}</Label>
                    <Input
                      id="role"
                      type="text"
                      value={formData.role}
                      onChange={(e) => handleInputChange('role', e.target.value)}
                      placeholder={tProfessionalInfo('rolePlaceholder')}
                      className="h-11 border-gray-300 dark:border-palette-cream/20 dark:bg-palette-dark-lighter dark:text-palette-cream focus:border-palette-navy dark:focus:border-palette-cream/40 focus:ring-palette-navy/20 dark:focus:ring-palette-cream/20 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50"
                    />
                  </div>
                </div>

                <div className="pt-6 border-t border-gray-200 dark:border-palette-cream/10">
                  <CorporateButton 
                    type="submit" 
                    disabled={isLoading}
                    loading={isLoading}
                  >
                    {isLoading ? tAccount('savingChanges') : tAccount('saveChanges')}
                  </CorporateButton>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Language Preferences */}
          <Card className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-sm">
            <CardHeader className="border-b border-gray-200 dark:border-palette-cream/10 bg-gradient-to-r from-palette-cream/30 dark:from-palette-cream/5 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5 dark:bg-palette-cream/10">
                  <Globe className="w-6 h-6 text-palette-navy dark:text-palette-cream" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy dark:text-palette-cream">{t('language.title')}</CardTitle>
                  <CardDescription className="text-base mt-1 dark:text-palette-cream/70">
                    {t('language.description')}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <div className="space-y-5">
                <div className="space-y-2.5">
                  <Label htmlFor="language" className="text-sm font-medium text-palette-navy dark:text-palette-cream flex items-center gap-2">
                    {t('language.label')}
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="h-3.5 w-3.5 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                          <p className="text-sm text-gray-700 dark:text-palette-cream">
                            {t('language.tooltip')}
                          </p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </Label>
                  <Select
                    value={selectedLocale}
                    onValueChange={handleLanguageChange}
                    disabled={isSavingLanguage}
                  >
                    <SelectTrigger 
                      id="language" 
                      className="h-11 border-gray-300 dark:border-palette-cream/20 dark:bg-palette-dark-lighter dark:text-palette-cream focus:border-palette-navy dark:focus:border-palette-cream/40 focus:ring-palette-navy/20 dark:focus:ring-palette-cream/20"
                    >
                      <SelectValue>
                        {selectedLocale && localeConfig[selectedLocale as keyof typeof localeConfig] ? (
                          <span className="flex items-center gap-2">
                            <span>{localeConfig[selectedLocale as keyof typeof localeConfig].flag}</span>
                            <span>{localeConfig[selectedLocale as keyof typeof localeConfig].label}</span>
                          </span>
                        ) : (
                          selectedLocale
                        )}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-200 dark:border-palette-cream/20">
                      {locales.map((loc) => {
                        const config = localeConfig[loc as keyof typeof localeConfig];
                        return (
                          <SelectItem
                            key={loc}
                            value={loc}
                            className="cursor-pointer dark:text-palette-cream dark:hover:bg-palette-cream/10"
                          >
                            <span className="flex items-center gap-2">
                              <span>{config.flag}</span>
                              <span>{config.label}</span>
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-gray-500 dark:text-palette-cream/70 flex items-center gap-1.5">
                    <span className="inline-block w-1 h-1 rounded-full bg-gray-400 dark:bg-palette-cream/50"></span>
                    {t('language.help')}
                  </p>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Privacy & Data */}
          <Card className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-sm">
            <CardHeader className="border-b border-gray-200 dark:border-palette-cream/10 bg-gradient-to-r from-palette-cream/30 dark:from-palette-cream/5 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5 dark:bg-palette-cream/10">
                  <Download className="w-6 h-6 text-palette-navy dark:text-palette-cream" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-2xl text-palette-navy dark:text-palette-cream">{tPrivacy('title')}</CardTitle>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Info className="h-4 w-4 text-gray-400 dark:text-palette-cream/50 cursor-help" />
                        </TooltipTrigger>
                        <TooltipContent side="top" className="max-w-xs bg-white dark:bg-palette-dark-lighter border border-gray-300 dark:border-palette-cream/10">
                          <p className="text-sm text-gray-700 dark:text-palette-cream">
                            {tPrivacy('tooltip')}
                          </p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                  <CardDescription className="text-base mt-1 dark:text-palette-cream/70">
                    {tPrivacy('description')}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <div className="space-y-6">
                <p className="text-sm text-gray-600 dark:text-palette-cream/70 leading-relaxed">
                  {tPrivacy('exportDescription')}
                </p>
                <div className="bg-gray-50 dark:bg-palette-cream/5 border-l-4 border-palette-navy dark:border-palette-cream/30 rounded-r-lg p-5">
                  <h4 className="font-semibold text-palette-navy dark:text-palette-cream mb-3 text-base">{tPrivacy('exportTitle')}</h4>
                  <ul className="text-sm text-gray-700 dark:text-palette-cream/70 space-y-2">
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tPrivacy('exportItems.profile')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tPrivacy('exportItems.workspaces')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tPrivacy('exportItems.posts')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tPrivacy('exportItems.socialMedia')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tPrivacy('exportItems.billing')}</span>
                    </li>
                  </ul>
                </div>
                <Button 
                  variant="outline" 
                  className="border-gray-300 dark:border-palette-cream/20 hover:bg-gray-50 dark:hover:bg-palette-cream/10 dark:bg-palette-dark-lighter dark:text-palette-cream h-11 px-6 font-medium shadow-sm transition-all duration-200 hover:shadow-md"
                >
                  <Download className="w-4 h-4 mr-2" />
                  {tPrivacy('requestExport')}
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Notifications */}
          <Card className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-sm">
            <CardHeader className="border-b border-gray-200 dark:border-palette-cream/10 bg-gradient-to-r from-palette-cream/30 dark:from-palette-cream/5 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5 dark:bg-palette-cream/10">
                  <Bell className="w-6 h-6 text-palette-navy dark:text-palette-cream" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy dark:text-palette-cream">{tNotifications('title')}</CardTitle>
                  <CardDescription className="text-base mt-1 dark:text-palette-cream/70">
                    {tNotifications('description')}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <div className="space-y-8">
                {/* Email Notifications */}
                <div className="space-y-5">
                  <div className="flex items-center gap-2.5 pb-3">
                    <div className="p-1.5 rounded-md bg-palette-navy/5 dark:bg-palette-cream/10">
                      <Mail className="w-4 h-4 text-palette-navy dark:text-palette-cream" />
                    </div>
                    <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream">{tNotifications('email.title')}</h3>
                  </div>
                  <p className="text-sm text-gray-600 dark:text-palette-cream/70 leading-relaxed">
                    {tNotifications('email.comingSoon')}
                  </p>
                  <ul className="text-sm text-gray-600 dark:text-palette-cream/70 space-y-2">
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tNotifications('email.items.publishing')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tNotifications('email.items.performance')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tNotifications('email.items.security')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tNotifications('email.items.updates')}</span>
                    </li>
                  </ul>
                </div>

                {/* Push Notifications */}
                <div className="space-y-5 pt-4 border-t border-gray-200 dark:border-palette-cream/10">
                  <div className="flex items-center gap-2.5 pb-3">
                    <div className="p-1.5 rounded-md bg-palette-navy/5 dark:bg-palette-cream/10">
                      <Smartphone className="w-4 h-4 text-palette-navy dark:text-palette-cream" />
                    </div>
                    <h3 className="text-lg font-semibold text-palette-navy dark:text-palette-cream">{tNotifications('push.title')}</h3>
                  </div>
                  <p className="text-sm text-gray-600 dark:text-palette-cream/70 leading-relaxed">
                    {tNotifications('push.comingSoon')}
                  </p>
                  <ul className="text-sm text-gray-600 dark:text-palette-cream/70 space-y-2">
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tNotifications('push.items.publishing')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tNotifications('push.items.milestones')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tNotifications('push.items.maintenance')}</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy dark:text-palette-cream mt-0.5">•</span>
                      <span>{tNotifications('push.items.features')}</span>
                    </li>
                  </ul>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Delete Account Section */}
          <Card className="bg-white dark:bg-palette-dark-lighter border-red-200 dark:border-red-900/50 shadow-sm border-2">
            <CardHeader className="border-b border-red-100 dark:border-red-900/30 bg-gradient-to-r from-red-50/50 dark:from-red-950/20 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-red-100 dark:bg-red-900/30">
                  <Trash2 className="w-6 h-6 text-red-600 dark:text-red-400" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-red-600 dark:text-red-400">{tDeleteAccount('title')}</CardTitle>
                  <CardDescription className="text-base mt-1 text-red-800/70 dark:text-red-400/70">
                    {tDeleteAccount('description')}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <div className="space-y-6">
                <div className="flex items-start gap-4 p-5 bg-red-50 dark:bg-red-950/20 border-l-4 border-red-500 dark:border-red-600 rounded-r-lg">
                  <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400 flex-shrink-0 mt-1" />
                  <div className="space-y-3">
                    <p className="text-sm font-semibold text-red-900 dark:text-red-300">
                      {tDeleteAccount('warning')}
                    </p>
                    <p className="text-sm text-red-800 dark:text-red-400/90 leading-relaxed">
                      {tDeleteAccount('warningDescription')}
                    </p>
                  </div>
                </div>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button 
                      variant="destructive" 
                      className="bg-red-600 hover:bg-red-700 dark:bg-red-700 dark:hover:bg-red-800 text-white font-semibold h-11 px-8 shadow-sm transition-all duration-200 hover:shadow-md"
                      disabled={isDeleting}
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      {isDeleting ? tDeleteAccount('deleting') : tDeleteAccount('delete')}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-xl max-w-lg">
                    <AlertDialogHeader className="space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 rounded-lg bg-red-100 dark:bg-red-900/30">
                          <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400" />
                        </div>
                        <AlertDialogTitle className="text-2xl text-red-600 dark:text-red-400">{tDeleteAccount('confirmTitle')}</AlertDialogTitle>
                      </div>
                      <AlertDialogDescription className="space-y-4 text-left">
                        <p className="text-base text-gray-700 dark:text-palette-cream/90 leading-relaxed">
                          {tDeleteAccount('confirmQuestion')}
                        </p>
                        <div className="bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/30 rounded-lg p-4">
                          <p className="font-semibold text-sm text-red-900 dark:text-red-300 mb-3">{tDeleteAccount('confirmDescription')}</p>
                          <ul className="space-y-2 text-sm text-red-800 dark:text-red-400/90">
                            <li className="flex items-start gap-2">
                              <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                              <span>{tDeleteAccount('confirmItems.account')}</span>
                            </li>
                            <li className="flex items-start gap-2">
                              <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                              <span>{tDeleteAccount('confirmItems.workspaces')}</span>
                            </li>
                            <li className="flex items-start gap-2">
                              <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                              <span>{tDeleteAccount('confirmItems.subscription')}</span>
                            </li>
                            <li className="flex items-start gap-2">
                              <span className="text-red-600 dark:text-red-400 mt-0.5">•</span>
                              <span>{tDeleteAccount('confirmItems.settings')}</span>
                            </li>
                          </ul>
                        </div>
                        <p className="font-semibold text-red-600 dark:text-red-400 text-center py-2 bg-red-50 dark:bg-red-950/20 rounded-md border border-red-200 dark:border-red-900/30">
                          {tDeleteAccount('cannotUndone')}
                        </p>
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-3 mt-6">
                      <AlertDialogCancel className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/20 text-palette-navy dark:text-palette-cream hover:bg-gray-50 dark:hover:bg-palette-cream/10 font-medium h-11 px-6">
                        {tDeleteAccount('cancel')}
                      </AlertDialogCancel>
                      <AlertDialogAction 
                        onClick={handleDeleteAccount}
                        className="bg-red-600 dark:bg-red-700 text-white hover:bg-red-700 dark:hover:bg-red-800 font-semibold h-11 px-6 shadow-sm"
                        disabled={isDeleting}
                      >
                        {isDeleting ? tDeleteAccount('deletingConfirm') : tDeleteAccount('deleteConfirm')}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

