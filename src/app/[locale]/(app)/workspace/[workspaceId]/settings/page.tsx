'use client';

import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { User, Trash2, AlertTriangle, Download, Bell, Mail, Smartphone, Globe, Info, Key, Copy, Plus, Loader2, Building2 } from 'lucide-react';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { CorporateButton } from '@/components/ui/corporate-button';
import { useRouter, usePathname } from '@/i18n/routing';
import { useLocale } from 'next-intl';
import { localeConfig, locales } from '@/i18n/config';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useTranslations } from 'next-intl';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useParams } from 'next/navigation';
import { useWorkspace } from '@/contexts/workspace-context';
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants';

type SettingsTab = 'account' | 'workspace' | 'language' | 'privacy' | 'notifications' | 'apiKeys' | 'delete';

const NAV_ITEMS: { id: SettingsTab; icon: typeof User; labelKey: string; danger?: boolean }[] = [
  { id: 'account', icon: User, labelKey: 'tabs.account' },
  { id: 'workspace', icon: Building2, labelKey: 'tabs.workspace' },
  { id: 'language', icon: Globe, labelKey: 'tabs.language' },
  { id: 'apiKeys', icon: Key, labelKey: 'tabs.apiKeys' },
  { id: 'privacy', icon: Download, labelKey: 'tabs.privacy' },
  { id: 'notifications', icon: Bell, labelKey: 'tabs.notifications' },
  { id: 'delete', icon: Trash2, labelKey: 'tabs.deleteAccount', danger: true },
];

interface ApiKeyInfo {
  id: string;
  label: string;
  scopes: string[];
  createdAt: string | null;
  createdBy: string;
}

export default function SettingsPage() {
  const { user, userProfile, updateUserProfile, logout } = useAuth();
  const { currentWorkspace, refreshData } = useWorkspace();
  const router = useRouter();
  const pathname = usePathname();
  const locale = useLocale();
  const params = useParams();
  const workspaceId = params.workspaceId as string;
  const t = useTranslations('settings');
  const tAccount = useTranslations('settings.account');
  const tBasicInfo = useTranslations('settings.account.basicInfo');
  const tProfessionalInfo = useTranslations('settings.account.professionalInfo');
  const tPrivacy = useTranslations('settings.privacy');
  const tNotifications = useTranslations('settings.notifications');
  const tDeleteAccount = useTranslations('settings.deleteAccount');
  const tApiKeys = useTranslations('settings.apiKeys');
  const [activeTab, setActiveTab] = useState<SettingsTab>('account');
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isSavingLanguage, setIsSavingLanguage] = useState(false);

  // Workspace state
  const [workspaceName, setWorkspaceName] = useState(currentWorkspace?.name || '');
  const [isUpdatingWorkspace, setIsUpdatingWorkspace] = useState(false);
  const [isDeletingWorkspace, setIsDeletingWorkspace] = useState(false);

  useEffect(() => {
    if (currentWorkspace?.name) {
      setWorkspaceName(currentWorkspace.name);
    }
  }, [currentWorkspace?.name]);

  // API Keys state
  const [apiKeys, setApiKeys] = useState<ApiKeyInfo[]>([]);
  const [apiKeysLoading, setApiKeysLoading] = useState(false);
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [isCreatingKey, setIsCreatingKey] = useState(false);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [formData, setFormData] = useState({
    displayName: userProfile?.displayName || user?.displayName || '',
    firstName: userProfile?.firstName || '',
    lastName: userProfile?.lastName || '',
    company: userProfile?.company || '',
    role: userProfile?.role || '',
  });
  const [selectedLocale, setSelectedLocale] = useState<string>(userProfile?.preferredLocale || locale || 'en');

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
      await updateUserProfile({ preferredLocale: newLocale });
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
      if (!response.ok) throw new Error('Failed to delete account');
      toast.success(tDeleteAccount('deleteSuccess'));
      await logout();
    } catch (error) {
      console.error('Error deleting account:', error);
      toast.error(tDeleteAccount('deleteError'));
    } finally {
      setIsDeleting(false);
    }
  };

  // API Keys handlers
  const fetchApiKeys = useCallback(async () => {
    if (!user || !workspaceId) return;
    setApiKeysLoading(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/workspace/${workspaceId}/api-keys`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Failed to fetch API keys');
      const data = await res.json();
      setApiKeys(data.keys || []);
    } catch (error) {
      console.error('Error fetching API keys:', error);
    } finally {
      setApiKeysLoading(false);
    }
  }, [user, workspaceId]);

  useEffect(() => {
    if (activeTab === 'apiKeys') {
      fetchApiKeys();
    }
  }, [activeTab, fetchApiKeys]);

  const handleCreateApiKey = async () => {
    if (!user || !workspaceId) return;
    setIsCreatingKey(true);
    setNewlyCreatedKey(null);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/workspace/${workspaceId}/api-keys`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ label: newKeyLabel || 'Untitled' }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || 'Failed to create API key');
      }
      const data = await res.json();
      setNewlyCreatedKey(data.key);
      setNewKeyLabel('');
      await fetchApiKeys();
      toast.success(tApiKeys('createSuccess'));
    } catch (error) {
      console.error('Error creating API key:', error);
      toast.error(error instanceof Error ? error.message : tApiKeys('createError'));
    } finally {
      setIsCreatingKey(false);
    }
  };

  const handleDeleteApiKey = async (keyId: string) => {
    if (!user || !workspaceId) return;
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/workspace/${workspaceId}/api-keys`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ keyId }),
      });
      if (!res.ok) throw new Error('Failed to delete API key');
      await fetchApiKeys();
      toast.success(tApiKeys('deleteSuccess'));
    } catch (error) {
      console.error('Error deleting API key:', error);
      toast.error(tApiKeys('deleteError'));
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast.success(tApiKeys('copied'));
  };

  const handleUpdateWorkspace = async () => {
    if (!user || !workspaceId || !workspaceName.trim()) return;
    setIsUpdatingWorkspace(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/workspace/${workspaceId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ name: workspaceName.trim() }),
      });
      if (!res.ok) throw new Error('Failed to update workspace');
      await refreshData();
      toast.success('Workspace updated');
    } catch (error) {
      console.error('Error updating workspace:', error);
      toast.error('Failed to update workspace');
    } finally {
      setIsUpdatingWorkspace(false);
    }
  };

  const handleDeleteWorkspace = async () => {
    if (!user || !workspaceId) return;
    setIsDeletingWorkspace(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch(`/api/workspace/${workspaceId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Failed to delete workspace');
      toast.success('Workspace deleted. You have 30 days to restore it.');
      await refreshData();
      router.push('/home');
    } catch (error) {
      console.error('Error deleting workspace:', error);
      toast.error('Failed to delete workspace');
    } finally {
      setIsDeletingWorkspace(false);
    }
  };

  const inputClass = "h-10 border-gray-200 dark:border-[#2a2a2a] dark:bg-[#0F0F0F] dark:text-[#FAFAFA] focus:border-gray-400 dark:focus:border-palette-orange/40 placeholder:text-gray-400 dark:placeholder:text-[#4B5563] rounded-none font-jetbrains text-[13px]";

  return (
    <div className="flex-1 overflow-auto bg-white dark:bg-[#0A0A0A]">
      <div className="max-w-5xl mx-auto px-6 py-6 md:px-8 md:py-8">
        {/* Header */}
        <div className="mb-8">
          <h1 className="font-jetbrains text-xl font-bold text-gray-900 dark:text-[#FAFAFA]">
            {'// '}{t('title').toLowerCase()}
          </h1>
          <p className="font-jetbrains text-xs text-gray-500 dark:text-[#6B7280] mt-1">
            {t('subtitle').toLowerCase()}
          </p>
        </div>

        {/* Settings Body: Sidebar + Content */}
        <div className="flex border border-gray-200 dark:border-[#1a1a1a] overflow-hidden min-h-[500px]">
          {/* Sidebar Nav */}
          <nav className="w-[200px] flex-shrink-0 border-r border-gray-200 dark:border-[#1a1a1a] py-3 bg-white dark:bg-[#0A0A0A]">
            {NAV_ITEMS.map((item, index) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const showDivider = item.danger && index > 0;
              return (
                <div key={item.id}>
                  {showDivider && (
                    <div className="mx-3 my-1.5 border-t border-gray-200 dark:border-[#1a1a1a]" />
                  )}
                  <button
                    onClick={() => setActiveTab(item.id)}
                    className={cn(
                      "flex items-center gap-2.5 w-full px-4 py-2.5 font-jetbrains text-[12px] transition-colors",
                      isActive && !item.danger && "bg-palette-orange/5 text-palette-orange font-medium border-l-2 border-palette-orange",
                      !isActive && !item.danger && "text-gray-500 dark:text-[#6B7280] hover:text-gray-700 dark:hover:text-[#FAFAFA]",
                      item.danger && "text-red-500 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/20",
                      item.danger && isActive && "bg-red-50 dark:bg-red-950/20 font-medium"
                    )}
                  >
                    <Icon className="w-4 h-4" />
                    {t(item.labelKey).toLowerCase()}
                  </button>
                </div>
              );
            })}
          </nav>

          {/* Content Area */}
          <div className="flex-1 p-8 bg-white dark:bg-[#0A0A0A]">
            {/* Account Tab */}
            {activeTab === 'account' && (
              <form onSubmit={handleSubmit} className="space-y-7">
                <h2 className="font-jetbrains text-base font-bold text-gray-900 dark:text-[#FAFAFA]">{'// '}{tAccount('title').toLowerCase()}</h2>

                <div className="grid grid-cols-2 gap-5">
                  <div className="space-y-1.5">
                    <Label htmlFor="firstName" className="font-jetbrains text-[10px] font-semibold text-gray-500 dark:text-[#4B5563] tracking-wider uppercase">{tBasicInfo('firstName')}</Label>
                    <Input id="firstName" value={formData.firstName} onChange={(e) => handleInputChange('firstName', e.target.value)} placeholder={tBasicInfo('firstNamePlaceholder')} className={inputClass} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="lastName" className="font-jetbrains text-[10px] font-semibold text-gray-500 dark:text-[#4B5563] tracking-wider uppercase">{tBasicInfo('lastName')}</Label>
                    <Input id="lastName" value={formData.lastName} onChange={(e) => handleInputChange('lastName', e.target.value)} placeholder={tBasicInfo('lastNamePlaceholder')} className={inputClass} />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="displayName" className="text-[13px] font-medium text-gray-900 dark:text-white flex items-center gap-1.5">
                    {tBasicInfo('displayName')}
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild><Info className="h-3.5 w-3.5 text-gray-300 dark:text-white/30 cursor-help" /></TooltipTrigger>
                        <TooltipContent side="top" className="max-w-xs"><p className="text-sm">{tBasicInfo('tooltips.displayName')}</p></TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </Label>
                  <Input id="displayName" value={formData.displayName} onChange={(e) => handleInputChange('displayName', e.target.value)} placeholder={tBasicInfo('displayNamePlaceholder')} className={inputClass} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="email" className="font-jetbrains text-[10px] font-semibold text-gray-500 dark:text-[#4B5563] tracking-wider uppercase">{tBasicInfo('email')}</Label>
                  <Input id="email" type="email" value={user?.email || ''} disabled className={cn(inputClass, "bg-gray-50 dark:bg-palette-cream/5 text-gray-400 dark:text-white/40 cursor-not-allowed")} />
                  <p className="text-xs text-gray-400 dark:text-white/40">{tBasicInfo('emailCannotChange')}</p>
                </div>

                <div className="border-t border-gray-200 dark:border-[#222222] pt-7">
                  <h3 className="text-[15px] font-semibold text-gray-900 dark:text-white mb-5">{tProfessionalInfo('title')}</h3>
                  <div className="grid grid-cols-2 gap-5">
                    <div className="space-y-1.5">
                      <Label htmlFor="company" className="font-jetbrains text-[10px] font-semibold text-gray-500 dark:text-[#4B5563] tracking-wider uppercase">{tProfessionalInfo('company')}</Label>
                      <Input id="company" value={formData.company} onChange={(e) => handleInputChange('company', e.target.value)} placeholder={tProfessionalInfo('companyPlaceholder')} className={inputClass} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="role" className="font-jetbrains text-[10px] font-semibold text-gray-500 dark:text-[#4B5563] tracking-wider uppercase">{tProfessionalInfo('role')}</Label>
                      <Input id="role" value={formData.role} onChange={(e) => handleInputChange('role', e.target.value)} placeholder={tProfessionalInfo('rolePlaceholder')} className={inputClass} />
                    </div>
                  </div>
                </div>

                <div className="pt-2">
                  <CorporateButton type="submit" disabled={isLoading} loading={isLoading}>
                    {isLoading ? tAccount('savingChanges') : tAccount('saveChanges')}
                  </CorporateButton>
                </div>
              </form>
            )}

            {/* Workspace Tab */}
            {activeTab === 'workspace' && (
              <div className="space-y-7">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                  Workspace
                </h2>

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="workspace-name" className="font-jetbrains text-[10px] font-semibold text-gray-500 dark:text-[#4B5563] tracking-wider uppercase">
                      Workspace Name
                    </Label>
                    <Input
                      id="workspace-name"
                      type="text"
                      value={workspaceName}
                      onChange={(e) => setWorkspaceName(e.target.value)}
                      placeholder="Enter workspace name"
                      maxLength={FORM_CONSTANTS.MAX_LENGTHS.WORKSPACE_NAME}
                      className={inputClass}
                    />
                  </div>

                  <CorporateButton
                    onClick={handleUpdateWorkspace}
                    disabled={!workspaceName.trim() || workspaceName.trim() === currentWorkspace?.name || isUpdatingWorkspace}
                    loading={isUpdatingWorkspace}
                  >
                    {isUpdatingWorkspace ? 'Updating...' : 'Update Workspace'}
                  </CorporateButton>
                </div>

                <div className="border-t border-gray-200 dark:border-[#222222] pt-7">
                  <h3 className="text-[15px] font-semibold text-red-600 dark:text-red-400 mb-4">
                    Danger Zone
                  </h3>
                  <p className="text-sm text-gray-500 dark:text-white/60 mb-4">
                    Deleting a workspace deactivates it. You have 30 days to restore before permanent deletion.
                  </p>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="outline"
                        className="border-gray-200 dark:border-palette-cream/15 text-red-600 dark:text-red-400 text-sm h-9 px-5 rounded-sm"
                      >
                        <Trash2 className="w-4 h-4 mr-2" />
                        Delete Workspace
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent className="bg-white dark:bg-[#0A0A0A] border-gray-200 dark:border-[#222222] max-w-md">
                      <AlertDialogHeader>
                        <div className="flex items-center gap-3">
                          <div className="p-2 rounded-md bg-red-100 dark:bg-red-900/30">
                            <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
                          </div>
                          <AlertDialogTitle className="text-red-600 dark:text-red-400">Delete Workspace</AlertDialogTitle>
                        </div>
                        <AlertDialogDescription className="text-gray-500 dark:text-white/60">
                          This will deactivate your workspace. All posts, social connections, and settings will become inaccessible. You have 30 days to restore it before permanent deletion.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter className="gap-3">
                        <AlertDialogCancel className="text-sm h-9 px-5 rounded-sm">Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          onClick={handleDeleteWorkspace}
                          className="bg-red-600 dark:bg-red-700 text-white text-sm h-9 px-5 rounded-sm"
                          disabled={isDeletingWorkspace}
                        >
                          {isDeletingWorkspace ? 'Deleting...' : 'Delete Workspace'}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              </div>
            )}

            {/* Language Tab */}
            {activeTab === 'language' && (
              <div className="space-y-7">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{t('language.title')}</h2>
                <div className="space-y-1.5 max-w-sm">
                  <Label htmlFor="language" className="font-jetbrains text-[10px] font-semibold text-gray-500 dark:text-[#4B5563] tracking-wider uppercase">{t('language.label')}</Label>
                  <Select value={selectedLocale} onValueChange={handleLanguageChange} disabled={isSavingLanguage}>
                    <SelectTrigger id="language" className={inputClass}>
                      <SelectValue>
                        {selectedLocale && localeConfig[selectedLocale as keyof typeof localeConfig] ? (
                          <span className="flex items-center gap-2">
                            <span>{localeConfig[selectedLocale as keyof typeof localeConfig].flag}</span>
                            <span>{localeConfig[selectedLocale as keyof typeof localeConfig].label}</span>
                          </span>
                        ) : selectedLocale}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {locales.map((loc) => {
                        const config = localeConfig[loc as keyof typeof localeConfig];
                        return (
                          <SelectItem key={loc} value={loc} className="cursor-pointer">
                            <span className="flex items-center gap-2">
                              <span>{config.flag}</span>
                              <span>{config.label}</span>
                            </span>
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-gray-400 dark:text-white/40">{t('language.help')}</p>
                </div>
              </div>
            )}

            {/* Privacy & Data Tab */}
            {activeTab === 'privacy' && (
              <div className="space-y-7">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{tPrivacy('title')}</h2>
                <p className="text-sm text-gray-500 dark:text-white/60 leading-relaxed">{tPrivacy('exportDescription')}</p>
                <div className="bg-gray-50 dark:bg-palette-cream/5 border-l-2 border-gray-300 dark:border-palette-cream/20 rounded-r-sm p-4">
                  <h4 className="font-medium text-sm text-gray-900 dark:text-white mb-2">{tPrivacy('exportTitle')}</h4>
                  <ul className="text-sm text-gray-500 dark:text-white/60 space-y-1.5">
                    {['profile', 'workspaces', 'posts', 'socialMedia', 'billing'].map((item) => (
                      <li key={item} className="flex items-center gap-2">
                        <span className="w-1 h-1 rounded-full bg-gray-400 dark:bg-palette-cream/40" />
                        {tPrivacy(`exportItems.${item}`)}
                      </li>
                    ))}
                  </ul>
                </div>
                <Button variant="outline" className="border-gray-200 dark:border-palette-cream/15 dark:text-white text-sm h-9 px-5 rounded-sm">
                  <Download className="w-4 h-4 mr-2" />
                  {tPrivacy('requestExport')}
                </Button>
              </div>
            )}

            {/* Notifications Tab */}
            {activeTab === 'notifications' && (
              <div className="space-y-7">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{tNotifications('title')}</h2>

                <div className="space-y-4">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-gray-500 dark:text-white/50" />
                    <h3 className="text-[15px] font-medium text-gray-900 dark:text-white">{tNotifications('email.title')}</h3>
                  </div>
                  <p className="text-sm text-gray-500 dark:text-white/60">{tNotifications('email.comingSoon')}</p>
                  <ul className="text-sm text-gray-500 dark:text-white/60 space-y-1.5 ml-1">
                    {['publishing', 'performance', 'security', 'updates'].map((item) => (
                      <li key={item} className="flex items-center gap-2">
                        <span className="w-1 h-1 rounded-full bg-gray-400 dark:bg-palette-cream/40" />
                        {tNotifications(`email.items.${item}`)}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="border-t border-gray-200 dark:border-[#222222] pt-6 space-y-4">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-gray-500 dark:text-white/50" />
                    <h3 className="text-[15px] font-medium text-gray-900 dark:text-white">{tNotifications('push.title')}</h3>
                  </div>
                  <p className="text-sm text-gray-500 dark:text-white/60">{tNotifications('push.comingSoon')}</p>
                  <ul className="text-sm text-gray-500 dark:text-white/60 space-y-1.5 ml-1">
                    {['publishing', 'milestones', 'maintenance', 'features'].map((item) => (
                      <li key={item} className="flex items-center gap-2">
                        <span className="w-1 h-1 rounded-full bg-gray-400 dark:bg-palette-cream/40" />
                        {tNotifications(`push.items.${item}`)}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {/* API Keys Tab */}
            {activeTab === 'apiKeys' && (
              <div className="space-y-7">
                <div>
                  <h2 className="text-lg font-semibold text-gray-900 dark:text-white">{tApiKeys('title')}</h2>
                  <p className="text-sm text-gray-500 dark:text-white/60 mt-1">{tApiKeys('description')}</p>
                </div>

                {/* Newly created key banner */}
                {newlyCreatedKey && (
                  <div className="p-4 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/30 rounded-md">
                    <p className="text-sm font-medium text-emerald-900 dark:text-emerald-300 mb-2">{tApiKeys('newKeyCreated')}</p>
                    <div className="flex items-center gap-2">
                      <code className="flex-1 bg-white dark:bg-[#0A0A0A] text-sm px-3 py-2 rounded-sm border border-emerald-200 dark:border-emerald-900/30 font-mono text-gray-900 dark:text-white break-all">
                        {newlyCreatedKey}
                      </code>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => copyToClipboard(newlyCreatedKey)}
                        className="flex-shrink-0 border-emerald-200 dark:border-emerald-900/30 h-9"
                      >
                        <Copy className="w-4 h-4" />
                      </Button>
                    </div>
                    <p className="text-xs text-emerald-700 dark:text-emerald-400/80 mt-2">{tApiKeys('newKeyWarning')}</p>
                  </div>
                )}

                {/* Create new key */}
                <div className="flex items-end gap-3">
                  <div className="space-y-1.5 flex-1 max-w-sm">
                    <Label htmlFor="keyLabel" className="font-jetbrains text-[10px] font-semibold text-gray-500 dark:text-[#4B5563] tracking-wider uppercase">{tApiKeys('labelField')}</Label>
                    <Input
                      id="keyLabel"
                      value={newKeyLabel}
                      onChange={(e) => setNewKeyLabel(e.target.value)}
                      placeholder={tApiKeys('labelPlaceholder')}
                      className={inputClass}
                    />
                  </div>
                  <CorporateButton
                    onClick={handleCreateApiKey}
                    disabled={isCreatingKey}
                    loading={isCreatingKey}
                    className="h-10"
                  >
                    <Plus className="w-4 h-4 mr-1.5" />
                    {tApiKeys('createKey')}
                  </CorporateButton>
                </div>

                {/* Existing keys list */}
                <div className="border-t border-gray-200 dark:border-[#222222] pt-6">
                  <h3 className="text-[15px] font-semibold text-gray-900 dark:text-white mb-4">{tApiKeys('existingKeys')}</h3>

                  {apiKeysLoading ? (
                    <div className="flex items-center gap-2 text-sm text-gray-500 dark:text-white/50 py-4">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {tApiKeys('loading')}
                    </div>
                  ) : apiKeys.length === 0 ? (
                    <p className="text-sm text-gray-500 dark:text-white/50 py-4">{tApiKeys('noKeys')}</p>
                  ) : (
                    <div className="space-y-3">
                      {apiKeys.map((key) => (
                        <div
                          key={key.id}
                          className="flex items-center justify-between p-4 border border-gray-200 dark:border-[#222222] rounded-md"
                        >
                          <div className="space-y-0.5">
                            <p className="text-sm font-medium text-gray-900 dark:text-white">
                              {key.label || tApiKeys('untitled')}
                            </p>
                            <p className="text-xs text-gray-400 dark:text-white/40">
                              {key.createdAt
                                ? new Date(key.createdAt).toLocaleDateString(locale, {
                                    year: 'numeric',
                                    month: 'short',
                                    day: 'numeric',
                                  })
                                : ''}
                            </p>
                          </div>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button variant="outline" size="sm" className="border-gray-200 dark:border-palette-cream/15 text-gray-500 dark:text-white/60 h-8">
                                <Trash2 className="w-3.5 h-3.5" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent className="bg-white dark:bg-[#0A0A0A] border-gray-200 dark:border-[#222222] max-w-md">
                              <AlertDialogHeader>
                                <AlertDialogTitle className="text-gray-900 dark:text-white">{tApiKeys('deleteConfirmTitle')}</AlertDialogTitle>
                                <AlertDialogDescription className="text-gray-500 dark:text-white/60">
                                  {tApiKeys('deleteConfirmDescription')}
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter className="gap-3">
                                <AlertDialogCancel className="text-sm h-9 px-5 rounded-sm">{tApiKeys('cancel')}</AlertDialogCancel>
                                <AlertDialogAction
                                  onClick={() => handleDeleteApiKey(key.id)}
                                  className="bg-red-600 dark:bg-red-700 text-white text-sm h-9 px-5 rounded-sm"
                                >
                                  {tApiKeys('deleteKey')}
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Delete Account Tab */}
            {activeTab === 'delete' && (
              <div className="space-y-7">
                <h2 className="text-lg font-semibold text-red-600 dark:text-red-400">{tDeleteAccount('title')}</h2>

                <div className="flex items-start gap-3 p-4 bg-red-50 dark:bg-red-950/20 border-l-2 border-red-500 dark:border-red-600 rounded-r-sm">
                  <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <p className="text-sm font-medium text-red-900 dark:text-red-300">{tDeleteAccount('warning')}</p>
                    <p className="text-sm text-red-800/80 dark:text-red-400/80 leading-relaxed">{tDeleteAccount('warningDescription')}</p>
                  </div>
                </div>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive" className="bg-red-600 dark:bg-red-700 text-white text-sm h-9 px-5 rounded-sm" disabled={isDeleting}>
                      <Trash2 className="w-4 h-4 mr-2" />
                      {isDeleting ? tDeleteAccount('deleting') : tDeleteAccount('delete')}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="bg-white dark:bg-[#0A0A0A] border-gray-200 dark:border-[#222222] max-w-lg">
                    <AlertDialogHeader className="space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-md bg-red-100 dark:bg-red-900/30">
                          <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400" />
                        </div>
                        <AlertDialogTitle className="text-xl text-red-600 dark:text-red-400">{tDeleteAccount('confirmTitle')}</AlertDialogTitle>
                      </div>
                      <AlertDialogDescription className="space-y-4 text-left">
                        <p className="text-sm text-gray-700 dark:text-white/80">{tDeleteAccount('confirmQuestion')}</p>
                        <div className="bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/30 rounded-sm p-4">
                          <p className="font-medium text-sm text-red-900 dark:text-red-300 mb-2">{tDeleteAccount('confirmDescription')}</p>
                          <ul className="space-y-1.5 text-sm text-red-800 dark:text-red-400/80">
                            {['account', 'workspaces', 'subscription', 'settings'].map((item) => (
                              <li key={item} className="flex items-center gap-2">
                                <span className="w-1 h-1 rounded-full bg-red-500" />
                                {tDeleteAccount(`confirmItems.${item}`)}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <p className="font-medium text-sm text-red-600 dark:text-red-400 text-center py-2 bg-red-50 dark:bg-red-950/20 rounded-sm border border-red-200 dark:border-red-900/30">
                          {tDeleteAccount('cannotUndone')}
                        </p>
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-3 mt-4">
                      <AlertDialogCancel className="text-sm h-9 px-5 rounded-sm">{tDeleteAccount('cancel')}</AlertDialogCancel>
                      <AlertDialogAction onClick={handleDeleteAccount} className="bg-red-600 dark:bg-red-700 text-white text-sm h-9 px-5 rounded-sm" disabled={isDeleting}>
                        {isDeleting ? tDeleteAccount('deletingConfirm') : tDeleteAccount('deleteConfirm')}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
