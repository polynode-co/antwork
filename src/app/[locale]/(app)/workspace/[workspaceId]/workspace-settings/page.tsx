'use client';

import { useState, useEffect, useRef } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { useWorkspace } from '@/contexts/workspace-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Trash2, AlertTriangle, Building2, ImageIcon, Loader2, Globe, Users } from 'lucide-react';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { useParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants';
import { DatabaseService } from '@/services/database-service';
import { StorageService } from '@/services/storage-service';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { getImageUrl } from '@/lib/image-utils';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import type { BrandDNA } from '@/types/database';
import { validateWebsiteFormat, normalizeWebsiteUrl } from '@/lib/website-validation';
import { ContactsManager } from '@/components/workspace/contacts-manager';

type WorkspaceTab = 'general' | 'contacts' | 'delete';

const NAV_ITEMS: { id: WorkspaceTab; icon: typeof Building2; labelKey: string; danger?: boolean }[] = [
  { id: 'general', icon: Building2, labelKey: 'general' },
  { id: 'contacts', icon: Users, labelKey: 'contacts' },
  { id: 'delete', icon: Trash2, labelKey: 'deleteWorkspace', danger: true },
];

export default function WorkspaceSettingsPage() {
  const { user } = useAuth();
  const { currentWorkspace, refreshData } = useWorkspace();
  const params = useParams();
  const workspaceId = params.workspaceId as string;
  const t = useTranslations('workspaceSettings');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('general');

  // Workspace state
  const [workspaceName, setWorkspaceName] = useState(currentWorkspace?.name || '');
  const [website, setWebsite] = useState('');
  const [initialWebsite, setInitialWebsite] = useState('');
  const [websiteError, setWebsiteError] = useState<string | null>(null);
  const [, setIsUpdatingWorkspace] = useState(false);
  const [isDeletingWorkspace, setIsDeletingWorkspace] = useState(false);

  // Logo state
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (currentWorkspace?.name) {
      setWorkspaceName(currentWorkspace.name);
    }
  }, [currentWorkspace?.name]);

  // Load logo and website from brand_dna
  useEffect(() => {
    const loadBrandData = async () => {
      if (!workspaceId) return;
      try {
        const brandDoc = await getDoc(doc(db, 'brand_dna', workspaceId));
        if (brandDoc.exists()) {
          const brandDna = brandDoc.data() as BrandDNA;
          setLogoUrl(brandDna.brandIdentity?.branding?.logo || null);
          const savedWebsite = brandDna.brandIdentity?.website || '';
          setWebsite(savedWebsite);
          setInitialWebsite(savedWebsite);
        }
      } catch (error) {
        console.error('Error loading brand data:', error);
      }
    };
    loadBrandData();
  }, [workspaceId]);

  const handleWebsiteChange = (value: string) => {
    setWebsite(value);
    if (value.trim()) {
      const error = validateWebsiteFormat(value);
      setWebsiteError(error);
    } else {
      setWebsiteError(null);
    }
  };

  const handleUpdateWorkspace = async () => {
    if (!user || !workspaceId || !workspaceName.trim()) return;
    if (websiteError) return;
    setIsUpdatingWorkspace(true);
    try {
      await DatabaseService.updateWorkspace(workspaceId, { name: workspaceName.trim() });

      // Save website to brand_dna if changed
      const normalizedWebsite = normalizeWebsiteUrl(website);
      if (normalizedWebsite !== initialWebsite) {
        const brandRef = doc(db, 'brand_dna', workspaceId);
        const brandSnap = await getDoc(brandRef);
        await setDoc(brandRef, {
          brandIdentity: {
            ...(brandSnap.exists() ? brandSnap.data().brandIdentity : {}),
            website: normalizedWebsite,
          },
        }, { merge: true });
        setInitialWebsite(normalizedWebsite);
        setWebsite(normalizedWebsite);
      }

      await refreshData();
      toast.success(t('updateSuccess'));
    } catch (error) {
      console.error('Error updating workspace:', error);
      toast.error(t('updateError'));
    } finally {
      setIsUpdatingWorkspace(false);
    }
  };

  const handleDeleteWorkspace = async () => {
    if (!user || !workspaceId) return;
    setIsDeletingWorkspace(true);
    try {
      await DatabaseService.deleteWorkspace(workspaceId);
      toast.success(t('deleteSuccess'));
      // Redirect first, then refresh — avoids getting stuck on deleted workspace's layout
      window.location.href = '/home';
    } catch (error) {
      console.error('Error deleting workspace:', error);
      toast.error(t('deleteError'));
    } finally {
      setIsDeletingWorkspace(false);
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user || !workspaceId) return;

    if (file.size > 5 * 1024 * 1024) {
      toast.error(t('logoTooLarge'));
      return;
    }

    setIsUploadingLogo(true);
    try {
      // Upload to Firebase Storage
      const uploadedUrl = await StorageService.uploadWorkspaceLogo(workspaceId, file);

      // Save logo URL to brand_dna document
      const brandRef = doc(db, 'brand_dna', workspaceId);
      const brandSnap = await getDoc(brandRef);

      if (brandSnap.exists()) {
        await setDoc(brandRef, {
          brandIdentity: {
            ...brandSnap.data().brandIdentity,
            branding: {
              ...(brandSnap.data().brandIdentity?.branding || {}),
              logo: uploadedUrl,
            },
          },
        }, { merge: true });
      } else {
        await setDoc(brandRef, {
          brandIdentity: {
            branding: { logo: uploadedUrl },
          },
        }, { merge: true });
      }

      setLogoUrl(uploadedUrl);
      await refreshData();
      toast.success(t('logoUpdated'));
    } catch (error) {
      console.error('Error uploading logo:', error);
      toast.error(t('logoUploadError'));
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const inputClass = "h-10 border-[#2a2a2a] bg-[#0F0F0F] text-[#FAFAFA] focus:border-palette-orange/40 placeholder:text-[#4B5563] rounded-none font-jetbrains text-[13px]";

  const getIcon = (name: string) => name.substring(0, 1).toUpperCase();

  return (
    <div className="flex-1 overflow-auto bg-[#0A0A0A]">
      <div className="max-w-5xl mx-auto px-6 py-6 md:px-8 md:py-8">
        {/* Header */}
        <div className="mb-8">
          <h1 className="font-jetbrains text-xl font-bold text-[#FAFAFA]">
            {'// '}{t('title').toLowerCase()}
          </h1>
          <p className="font-jetbrains text-xs text-[#6B7280] mt-1">
            {t('subtitle').toLowerCase()}
          </p>
        </div>

        {/* Settings Body */}
        <div className="flex border border-[#1a1a1a] overflow-hidden min-h-[500px]">
          {/* Sidebar Nav */}
          <nav className="w-[200px] flex-shrink-0 border-r border-[#1a1a1a] py-3 bg-[#0A0A0A]">
            {NAV_ITEMS.map((item, index) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              const showDivider = item.danger && index > 0;
              return (
                <div key={item.id}>
                  {showDivider && (
                    <div className="mx-3 my-1.5 border-t border-[#1a1a1a]" />
                  )}
                  <button
                    onClick={() => setActiveTab(item.id)}
                    className={cn(
                      "flex items-center gap-2.5 w-full px-4 py-2.5 font-jetbrains text-[12px] transition-colors",
                      isActive && !item.danger && "bg-palette-orange/5 text-palette-orange font-medium border-l-2 border-palette-orange",
                      !isActive && !item.danger && "text-[#6B7280] hover:text-[#FAFAFA]",
                      item.danger && "text-red-400 hover:bg-red-950/20",
                      item.danger && isActive && "bg-red-950/20 font-medium"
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
          <div className="flex-1 p-8 bg-[#0A0A0A]">
            {/* General Tab */}
            {activeTab === 'general' && (
              <div className="space-y-7">
                <h2 className="font-jetbrains text-base font-bold text-[#FAFAFA]">{'// '}{t('general').toLowerCase()}</h2>

                {/* Logo */}
                <div className="space-y-3">
                  <Label className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase">
                    {t('workspaceIcon')}
                  </Label>
                  <div className="flex items-center gap-4">
                    <Avatar className="w-16 h-16 rounded-[12px] border border-[#2a2a2a]">
                      {logoUrl ? (
                        <AvatarImage src={getImageUrl(logoUrl)} alt={currentWorkspace?.name || ''} className="object-contain p-1" />
                      ) : null}
                      <AvatarFallback className="rounded-[12px] bg-[#1a1a1a] text-[#6B7280] font-jetbrains text-xl font-bold">
                        {currentWorkspace?.name ? getIcon(currentWorkspace.name) : 'W'}
                      </AvatarFallback>
                    </Avatar>
                    <div className="space-y-2">
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/svg+xml,image/webp"
                        className="hidden"
                        onChange={handleLogoUpload}
                      />
                      <Button
                        variant="outline"
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isUploadingLogo}
                        className="border-[#2a2a2a] bg-transparent text-[#9CA3AF] hover:bg-[#1a1a1a] hover:text-[#FAFAFA] font-jetbrains text-xs rounded-none h-9 gap-2"
                      >
                        {isUploadingLogo ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ImageIcon className="w-3.5 h-3.5" />
                        )}
                        {t('uploadIcon')}
                      </Button>
                      <p className="font-jetbrains text-[10px] text-[#4B5563]">{t('iconHelp')}</p>
                    </div>
                  </div>
                </div>

                {/* Name */}
                <div className="space-y-1.5">
                  <Label htmlFor="workspace-name" className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase">
                    {t('workspaceName')}
                  </Label>
                  <Input
                    id="workspace-name"
                    type="text"
                    value={workspaceName}
                    onChange={(e) => setWorkspaceName(e.target.value)}
                    onBlur={() => handleUpdateWorkspace()}
                    placeholder={t('workspaceNamePlaceholder')}
                    maxLength={FORM_CONSTANTS.MAX_LENGTHS.WORKSPACE_NAME}
                    className={inputClass}
                  />
                </div>

                {/* Website */}
                <div className="space-y-1.5">
                  <Label htmlFor="workspace-website" className="font-jetbrains text-[10px] font-semibold text-[#4B5563] tracking-wider uppercase">
                    {t('website')} <span className="text-[#374151] font-normal">({t('optional')})</span>
                  </Label>
                  <div className="relative">
                    <Globe className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#4B5563]" />
                    <Input
                      id="workspace-website"
                      type="text"
                      value={website}
                      onChange={(e) => handleWebsiteChange(e.target.value)}
                      onBlur={() => handleUpdateWorkspace()}
                      placeholder={t('websitePlaceholder')}
                      className={cn(inputClass, "pl-9", websiteError && "border-red-500/50 focus:border-red-500/50")}
                    />
                  </div>
                  {websiteError ? (
                    <p className="font-jetbrains text-[10px] text-red-400">{t('invalidWebsite')}</p>
                  ) : (
                    <p className="font-jetbrains text-[10px] text-[#4B5563]">{t('websiteHelp')}</p>
                  )}
                </div>

              </div>
            )}

            {/* Contacts Tab */}
            {activeTab === 'contacts' && (
              <div className="space-y-7">
                <div>
                  <h2 className="font-jetbrains text-base font-bold text-[#FAFAFA]">{'// '}contacts</h2>
                  <p className="font-jetbrains text-xs text-[#6B7280] mt-1">
                    Manage your @mention contacts. These appear as suggestions when you type @ in the compose editor.
                  </p>
                </div>
                <ContactsManager
                  workspaceId={workspaceId}
                  getAuthToken={async () => {
                    const token = await user?.getIdToken()
                    return token
                  }}
                />
              </div>
            )}

            {/* Delete Tab */}
            {activeTab === 'delete' && (
              <div className="space-y-7">
                <h2 className="font-jetbrains text-base font-bold text-red-400">{'// '}{t('deleteWorkspace').toLowerCase()}</h2>

                <div className="flex items-start gap-3 p-4 bg-red-950/20 border-l-2 border-red-600">
                  <AlertTriangle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <p className="text-sm font-medium text-red-300">{t('deleteWarning')}</p>
                    <p className="text-sm text-red-400/80 leading-relaxed">{t('deleteDescription')}</p>
                  </div>
                </div>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" className="border-red-800 text-red-400 text-sm h-9 px-5 rounded-none font-jetbrains" disabled={isDeletingWorkspace}>
                      <Trash2 className="w-4 h-4 mr-2" />
                      {isDeletingWorkspace ? t('deleting') : t('deleteWorkspace')}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="bg-[#0F0F0F] border-[#2a2a2a] max-w-md rounded-none">
                    <AlertDialogHeader>
                      <div className="flex items-center gap-3">
                        <div className="p-2 bg-red-900/30">
                          <AlertTriangle className="w-5 h-5 text-red-400" />
                        </div>
                        <AlertDialogTitle className="text-red-400 font-jetbrains">{t('deleteWorkspace')}</AlertDialogTitle>
                      </div>
                      <AlertDialogDescription className="text-[#6B7280] font-jetbrains text-xs">
                        {t('deleteConfirmDescription')}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-3">
                      <AlertDialogCancel className="text-sm h-9 px-5 rounded-none bg-transparent border-[#2a2a2a] text-[#9CA3AF] font-jetbrains">{t('cancel')}</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleDeleteWorkspace}
                        className="bg-red-700 text-white text-sm h-9 px-5 rounded-none font-jetbrains"
                        disabled={isDeletingWorkspace}
                      >
                        {isDeletingWorkspace ? t('deleting') : t('deleteWorkspace')}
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
