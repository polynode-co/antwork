'use client'

import { useEffect, useState } from 'react'
import { reportHandledError } from '@/lib/error-reporting';
import { useAuth } from '@/components/auth/auth-context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { User, Trash2, AlertTriangle, Download, Bell, Mail, Smartphone, Globe, Info } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { RaisedButton } from '@/components/ui/raised-button'
import { useRouter, usePathname } from '@/i18n/routing'
import { useLocale, useTranslations } from 'next-intl'
import { localeConfig, locales } from '@/i18n/config'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

type SettingsTab = 'account' | 'language' | 'privacy' | 'notifications' | 'delete'

const NAV_ITEMS: { id: SettingsTab; icon: typeof User; labelKey: string; danger?: boolean }[] = [
  { id: 'account', icon: User, labelKey: 'tabs.account' },
  { id: 'language', icon: Globe, labelKey: 'tabs.language' },
  { id: 'privacy', icon: Download, labelKey: 'tabs.privacy' },
  { id: 'notifications', icon: Bell, labelKey: 'tabs.notifications' },
  { id: 'delete', icon: Trash2, labelKey: 'tabs.deleteAccount', danger: true },
]

interface UserSettingsModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function UserSettingsModal({ open, onOpenChange }: UserSettingsModalProps) {
  const { user, userProfile, updateUserProfile, logout } = useAuth()
  const router = useRouter()
  const pathname = usePathname()
  const locale = useLocale()
  const t = useTranslations('settings')
  const tAccount = useTranslations('settings.account')
  const tBasicInfo = useTranslations('settings.account.basicInfo')
  const tProfessionalInfo = useTranslations('settings.account.professionalInfo')
  const tPrivacy = useTranslations('settings.privacy')
  const tNotifications = useTranslations('settings.notifications')
  const tDeleteAccount = useTranslations('settings.deleteAccount')
  const [activeTab, setActiveTab] = useState<SettingsTab>('account')
  const [isLoading, setIsLoading] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [isSavingLanguage, setIsSavingLanguage] = useState(false)

  const [formData, setFormData] = useState({
    displayName: userProfile?.displayName || user?.displayName || '',
    firstName: userProfile?.firstName || '',
    lastName: userProfile?.lastName || '',
    company: userProfile?.company || '',
    role: userProfile?.role || '',
  })
  const [selectedLocale, setSelectedLocale] = useState<string>(userProfile?.preferredLocale || locale || 'en')

  useEffect(() => {
    if (userProfile?.preferredLocale) setSelectedLocale(userProfile.preferredLocale)
    else setSelectedLocale(locale || 'en')
  }, [userProfile?.preferredLocale, locale])

  // Re-hydrate form when modal opens (so external profile changes are reflected).
  useEffect(() => {
    if (!open) return
    setFormData({
      displayName: userProfile?.displayName || user?.displayName || '',
      firstName: userProfile?.firstName || '',
      lastName: userProfile?.lastName || '',
      company: userProfile?.company || '',
      role: userProfile?.role || '',
    })
    setActiveTab('account')
  }, [open, userProfile, user])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    try {
      await updateUserProfile(formData)
      toast.success(tAccount('saveSuccess'))
    } catch (error) {
      reportHandledError(error, 'user_settings_modal.handle_submit');
      console.error('Error updating profile:', error)
      toast.error(tAccount('saveError'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }))
  }

  const handleLanguageChange = async (newLocale: string) => {
    if (!user || newLocale === selectedLocale) return
    setIsSavingLanguage(true)
    try {
      await updateUserProfile({ preferredLocale: newLocale })
      router.replace(pathname, { locale: newLocale })
      toast.success(t('language.saveSuccess'))
    } catch (error) {
      reportHandledError(error, 'user_settings_modal.handle_language_change');
      console.error('Error updating language preference:', error)
      toast.error(t('language.saveError'))
    } finally {
      setIsSavingLanguage(false)
    }
  }

  const handleDeleteAccount = async () => {
    if (!user?.uid) {
      toast.error(tDeleteAccount('unableToDelete'))
      return
    }
    setIsDeleting(true)
    try {
      const token = await user.getIdToken()
      const response = await fetch('/api/user/delete-account', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
        },
        body: JSON.stringify({ userId: user.uid }),
      })
      if (!response.ok) throw new Error('Failed to delete account')
      toast.success(tDeleteAccount('deleteSuccess'))
      await logout()
    } catch (error) {
      reportHandledError(error, 'user_settings_modal.handle_delete_account');
      console.error('Error deleting account:', error)
      toast.error(tDeleteAccount('deleteError'))
    } finally {
      setIsDeleting(false)
    }
  }

  const inputClass =
    'h-10 border-gray-200 focus:border-gray-400 placeholder:text-gray-400 rounded-none font-jetbrains text-[13px]'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[1040px] w-[92vw] max-h-[85vh] p-0 gap-0 bg-[#FDFCF9] border-[#E5E2DC] rounded-none overflow-hidden">
        <DialogHeader className="px-6 pt-5 pb-3 border-b border-[#E5E2DC]">
          <DialogTitle className="text-[20px] font-bold text-[#1A1A1A] tracking-tight">
            {t('title')}
          </DialogTitle>
        </DialogHeader>

        <div className="flex h-[calc(85vh-72px)] min-h-[500px]">
          {/* Sidebar Nav */}
          <nav className="w-[200px] flex-shrink-0 border-r border-gray-200 py-3 bg-[#FAF7F1]">
            {NAV_ITEMS.map((item, index) => {
              const Icon = item.icon
              const isActive = activeTab === item.id
              const showDivider = item.danger && index > 0
              return (
                <div key={item.id}>
                  {showDivider && <div className="mx-3 my-1.5 border-t border-gray-200" />}
                  <button
                    onClick={() => setActiveTab(item.id)}
                    className={cn(
                      'flex items-center gap-2.5 w-full px-4 py-2.5 font-jetbrains text-[12px] transition-colors',
                      isActive && !item.danger && 'bg-palette-orange/5 text-palette-orange font-medium border-l-2 border-palette-orange',
                      !isActive && !item.danger && 'text-gray-500 hover:text-gray-700',
                      item.danger && 'text-red-500 hover:bg-red-50',
                      item.danger && isActive && 'bg-red-50 font-medium',
                    )}
                  >
                    <Icon className="w-4 h-4" />
                    {t(item.labelKey).toLowerCase()}
                  </button>
                </div>
              )
            })}
          </nav>

          {/* Content Area */}
          <div className="flex-1 p-5 bg-white overflow-y-auto">
            {activeTab === 'account' && (
              <form onSubmit={handleSubmit} className="space-y-5">
                <h2 className="font-sans text-[14px] font-semibold text-gray-900">{tAccount('title')}</h2>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="firstName" className="font-jetbrains text-[10px] font-semibold text-gray-500 tracking-wider uppercase">{tBasicInfo('firstName')}</Label>
                    <Input id="firstName" value={formData.firstName} onChange={(e) => handleInputChange('firstName', e.target.value)} placeholder={tBasicInfo('firstNamePlaceholder')} className={inputClass} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="lastName" className="font-jetbrains text-[10px] font-semibold text-gray-500 tracking-wider uppercase">{tBasicInfo('lastName')}</Label>
                    <Input id="lastName" value={formData.lastName} onChange={(e) => handleInputChange('lastName', e.target.value)} placeholder={tBasicInfo('lastNamePlaceholder')} className={inputClass} />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="displayName" className="text-[13px] font-medium text-gray-900 flex items-center gap-1.5">
                    {tBasicInfo('displayName')}
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger asChild><Info className="h-3.5 w-3.5 text-gray-300 cursor-help" /></TooltipTrigger>
                        <TooltipContent side="top" className="max-w-xs"><p className="text-sm">{tBasicInfo('tooltips.displayName')}</p></TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </Label>
                  <Input id="displayName" value={formData.displayName} onChange={(e) => handleInputChange('displayName', e.target.value)} placeholder={tBasicInfo('displayNamePlaceholder')} className={inputClass} />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="email" className="font-jetbrains text-[10px] font-semibold text-gray-500 tracking-wider uppercase">{tBasicInfo('email')}</Label>
                  <Input id="email" type="email" value={user?.email || ''} disabled className={cn(inputClass, 'bg-gray-50 text-gray-400 cursor-not-allowed')} />
                  <p className="text-xs text-gray-400">{tBasicInfo('emailCannotChange')}</p>
                </div>

                <div className="border-t border-gray-200 pt-5">
                  <h3 className="font-sans text-[14px] font-semibold text-gray-900 mb-3">{tProfessionalInfo('title')}</h3>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="company" className="font-jetbrains text-[10px] font-semibold text-gray-500 tracking-wider uppercase">{tProfessionalInfo('company')}</Label>
                      <Input id="company" value={formData.company} onChange={(e) => handleInputChange('company', e.target.value)} placeholder={tProfessionalInfo('companyPlaceholder')} className={inputClass} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="role" className="font-jetbrains text-[10px] font-semibold text-gray-500 tracking-wider uppercase">{tProfessionalInfo('role')}</Label>
                      <Input id="role" value={formData.role} onChange={(e) => handleInputChange('role', e.target.value)} placeholder={tProfessionalInfo('rolePlaceholder')} className={inputClass} />
                    </div>
                  </div>
                </div>

                <div className="pt-2">
                  <RaisedButton
                    type="submit"
                    variant="primary"
                    disabled={isLoading}
                    className="px-5 py-2.5 font-sans text-[13px] font-semibold"
                  >
                    {isLoading ? tAccount('savingChanges') : tAccount('saveChanges')}
                  </RaisedButton>
                </div>
              </form>
            )}

            {activeTab === 'language' && (
              <div className="space-y-5">
                <h2 className="font-sans text-[14px] font-semibold text-gray-900">{t('language.title')}</h2>
                <div className="space-y-1.5 max-w-sm">
                  <Label htmlFor="language" className="font-jetbrains text-[10px] font-semibold text-gray-500 tracking-wider uppercase">{t('language.label')}</Label>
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
                        const config = localeConfig[loc as keyof typeof localeConfig]
                        return (
                          <SelectItem key={loc} value={loc} className="cursor-pointer">
                            <span className="flex items-center gap-2">
                              <span>{config.flag}</span>
                              <span>{config.label}</span>
                            </span>
                          </SelectItem>
                        )
                      })}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-gray-400">{t('language.help')}</p>
                </div>
              </div>
            )}

            {activeTab === 'privacy' && (
              <div className="space-y-5">
                <h2 className="font-sans text-[14px] font-semibold text-gray-900">{tPrivacy('title')}</h2>
                <p className="text-sm text-gray-500 leading-relaxed">{tPrivacy('exportDescription')}</p>
                <div className="bg-gray-50 border-l-2 border-gray-300 rounded-r-sm p-4">
                  <h4 className="font-medium text-sm text-gray-900 mb-2">{tPrivacy('exportTitle')}</h4>
                  <ul className="text-sm text-gray-500 space-y-1.5">
                    {['profile', 'workspaces', 'posts', 'socialMedia', 'billing'].map((item) => (
                      <li key={item} className="flex items-center gap-2">
                        <span className="w-1 h-1 rounded-full bg-gray-400" />
                        {tPrivacy(`exportItems.${item}`)}
                      </li>
                    ))}
                  </ul>
                </div>
                <Button variant="outline" className="border-gray-200 text-sm h-9 px-5 rounded-sm">
                  <Download className="w-4 h-4 mr-2" />
                  {tPrivacy('requestExport')}
                </Button>
              </div>
            )}

            {activeTab === 'notifications' && (
              <div className="space-y-5">
                <h2 className="font-sans text-[14px] font-semibold text-gray-900">{tNotifications('title')}</h2>

                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-gray-500" />
                    <h3 className="font-sans text-[14px] font-semibold text-gray-900">{tNotifications('email.title')}</h3>
                  </div>
                  <p className="text-sm text-gray-500">{tNotifications('email.comingSoon')}</p>
                  <ul className="text-sm text-gray-500 space-y-1.5 ml-1">
                    {['publishing', 'performance', 'security', 'updates'].map((item) => (
                      <li key={item} className="flex items-center gap-2">
                        <span className="w-1 h-1 rounded-full bg-gray-400" />
                        {tNotifications(`email.items.${item}`)}
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="border-t border-gray-200 pt-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-gray-500" />
                    <h3 className="font-sans text-[14px] font-semibold text-gray-900">{tNotifications('push.title')}</h3>
                  </div>
                  <p className="text-sm text-gray-500">{tNotifications('push.comingSoon')}</p>
                  <ul className="text-sm text-gray-500 space-y-1.5 ml-1">
                    {['publishing', 'milestones', 'maintenance', 'features'].map((item) => (
                      <li key={item} className="flex items-center gap-2">
                        <span className="w-1 h-1 rounded-full bg-gray-400" />
                        {tNotifications(`push.items.${item}`)}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {activeTab === 'delete' && (
              <div className="space-y-5">
                <h2 className="font-sans text-[14px] font-semibold text-red-600">{tDeleteAccount('title')}</h2>

                <div className="flex items-start gap-3 p-4 bg-red-50 border-l-2 border-red-500 rounded-r-sm">
                  <AlertTriangle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <p className="text-sm font-medium text-red-900">{tDeleteAccount('warning')}</p>
                    <p className="text-sm text-red-800/80 leading-relaxed">{tDeleteAccount('warningDescription')}</p>
                  </div>
                </div>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive" className="bg-red-600 text-white text-sm h-9 px-5 rounded-sm" disabled={isDeleting}>
                      <Trash2 className="w-4 h-4 mr-2" />
                      {isDeleting ? tDeleteAccount('deleting') : tDeleteAccount('delete')}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="bg-white border-gray-200 max-w-lg">
                    <AlertDialogHeader className="space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-md bg-red-100">
                          <AlertTriangle className="w-5 h-5 text-red-600" />
                        </div>
                        <AlertDialogTitle className="text-xl text-red-600">{tDeleteAccount('confirmTitle')}</AlertDialogTitle>
                      </div>
                      <AlertDialogDescription className="space-y-4 text-left">
                        <p className="text-sm text-gray-700">{tDeleteAccount('confirmQuestion')}</p>
                        <div className="bg-red-50 border border-red-200 rounded-sm p-4">
                          <p className="font-medium text-sm text-red-900 mb-2">{tDeleteAccount('confirmDescription')}</p>
                          <ul className="space-y-1.5 text-sm text-red-800">
                            {['account', 'workspaces', 'subscription', 'settings'].map((item) => (
                              <li key={item} className="flex items-center gap-2">
                                <span className="w-1 h-1 rounded-full bg-red-500" />
                                {tDeleteAccount(`confirmItems.${item}`)}
                              </li>
                            ))}
                          </ul>
                        </div>
                        <p className="font-medium text-sm text-red-600 text-center py-2 bg-red-50 rounded-sm border border-red-200">
                          {tDeleteAccount('cannotUndone')}
                        </p>
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-3 mt-4">
                      <AlertDialogCancel className="text-sm h-9 px-5 rounded-sm">{tDeleteAccount('cancel')}</AlertDialogCancel>
                      <AlertDialogAction onClick={handleDeleteAccount} className="bg-red-600 text-white text-sm h-9 px-5 rounded-sm" disabled={isDeleting}>
                        {isDeleting ? tDeleteAccount('deletingConfirm') : tDeleteAccount('deleteConfirm')}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
