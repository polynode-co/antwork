'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/components/auth/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MessageSquare, CheckCircle2, Lightbulb, BookOpen } from 'lucide-react';
import { toast } from 'sonner';
import { FeedbackService } from '@/services/feedback-service';
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants';

export default function SupportPage() {
  const t = useTranslations('supportTicket');
  const { user } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [formData, setFormData] = useState({
    subject: '',
    description: '',
    category: '',
    priority: '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!user?.uid || !user?.email) {
      toast.error(t('toasts.mustBeLoggedIn'));
      return;
    }

    setIsLoading(true);

    try {
      await FeedbackService.submitSupportRequest(formData, user.uid, user.email);
      toast.success(t('toasts.submitSuccess'));
      
      // Reset form
      setFormData({
        subject: '',
        description: '',
        category: '',
        priority: '',
      });
    } catch (error) {
      console.error('Error submitting support request:', error);
      toast.error(t('toasts.submitError'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  return (
    <div className="flex-1 overflow-auto py-4 sm:py-6 bg-white dark:bg-palette-dark relative">
      {/* Decorative Background Elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {/* Scattered Ants Decoration - Hidden on mobile */}
        <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
          <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-15 dark:opacity-10 dark:brightness-0 dark:invert transform rotate-45" />
          <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-25 dark:opacity-8 dark:brightness-0 dark:invert transform rotate-12" />
          <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-15 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-30" />
          <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-15 dark:opacity-10 dark:brightness-0 dark:invert transform rotate-20" />
          <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-15 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-15" />
          <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-15 dark:opacity-10 dark:brightness-0 dark:invert transform rotate-60" />
          <Image src="/logo.svg" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-15 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-25" />
          <Image src="/logo.svg" alt="" width={36} height={36} className="absolute top-[70%] right-[30%] opacity-15 dark:opacity-10 dark:brightness-0 dark:invert transform rotate-35" />
          <Image src="/logo.svg" alt="" width={22} height={22} className="absolute bottom-[25%] left-[30%] opacity-15 dark:opacity-10 dark:brightness-0 dark:invert transform -rotate-45" />
        </div>

        {/* Top right circle */}
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-gradient-to-br from-blue-100/30 to-purple-100/30 dark:from-blue-900/10 dark:to-purple-900/10 rounded-full blur-3xl" />
        {/* Bottom left circle */}
        <div className="absolute -bottom-32 -left-32 w-96 h-96 bg-gradient-to-tr from-orange-100/20 to-pink-100/20 dark:from-orange-900/10 dark:to-pink-900/10 rounded-full blur-3xl" />
        {/* Middle circle */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-gradient-to-br from-green-100/20 to-blue-100/20 dark:from-green-900/10 dark:to-blue-900/10 rounded-full blur-3xl" />
        
        {/* Decorative shapes */}
        <div className="absolute top-20 right-1/4 w-4 h-4 bg-blue-400/20 dark:bg-blue-500/10 rounded-full animate-pulse" />
        <div className="absolute top-40 left-1/4 w-3 h-3 bg-purple-400/20 dark:bg-purple-500/10 rounded-full animate-pulse delay-75" />
        <div className="absolute bottom-40 right-1/3 w-5 h-5 bg-orange-400/20 dark:bg-orange-500/10 rounded-full animate-pulse delay-150" />
        <div className="absolute top-60 right-1/2 w-2 h-2 bg-green-400/20 dark:bg-green-500/10 rounded-full animate-pulse delay-300" />
      </div>

      <div className="w-full space-y-4 sm:space-y-6 relative z-10">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8">
          {/* Main Support Form */}
          <div className="lg:col-span-2">
            <Card className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-lg hover:shadow-xl transition-all duration-300 overflow-hidden">
              <CardHeader className="border-b border-gray-300 dark:border-palette-cream/10 bg-gradient-to-r from-blue-50/50 to-purple-50/50 dark:from-blue-900/10 dark:to-purple-900/10 pb-6 pt-6">
                <div className="flex items-center gap-3">
                  <div className="relative p-3 rounded-xl bg-gradient-to-br from-blue-500/10 to-purple-600/10 dark:from-blue-500/20 dark:to-purple-600/20">
                    <div className="absolute inset-0 bg-gradient-to-br from-blue-500/20 to-purple-600/20 dark:from-blue-500/10 dark:to-purple-600/10 rounded-xl blur-sm" />
                    <MessageSquare className="w-6 h-6 text-palette-navy dark:text-palette-cream relative z-10" />
                  </div>
                  <div>
                    <CardTitle className="text-2xl font-bold text-palette-navy dark:text-palette-cream">{t('title')}</CardTitle>
                    <CardDescription className="text-base mt-1 text-gray-600 dark:text-palette-cream/70">
                      {t('subtitle')}
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-8 pb-8">
                <form onSubmit={handleSubmit} className="space-y-6">
                  {/* Subject */}
                  <div className="space-y-2.5">
                    <Label htmlFor="subject" className="text-sm font-medium text-palette-navy dark:text-palette-cream">
                      {t('form.subject.label')} <span className="text-red-500 dark:text-red-400">*</span>
                    </Label>
                    <Input
                      id="subject"
                      type="text"
                      value={formData.subject}
                      onChange={(e) => handleInputChange('subject', e.target.value)}
                      placeholder={t('form.subject.placeholder')}
                      maxLength={FORM_CONSTANTS.MAX_LENGTHS.SUBJECT}
                      required
                      className="h-11 border-gray-300 dark:border-palette-cream/10 focus:border-palette-navy dark:focus:border-palette-orange focus:ring-palette-navy/20 dark:focus:ring-palette-orange/20 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 transition-all duration-200 hover:border-gray-400 dark:hover:border-palette-cream/20 bg-white dark:bg-palette-dark-lighter text-gray-900 dark:text-palette-cream"
                    />
                  </div>

                  {/* Category */}
                  <div className="space-y-2.5">
                    <Label htmlFor="category" className="text-sm font-medium text-palette-navy dark:text-palette-cream">
                      {t('form.category.label')} <span className="text-red-500 dark:text-red-400">*</span>
                    </Label>
                    <Select
                      value={formData.category}
                      onValueChange={(value) => handleInputChange('category', value)}
                      required
                    >
                      <SelectTrigger className="h-11 border-gray-300 dark:border-palette-cream/10 focus:border-palette-navy dark:focus:border-palette-orange focus:ring-palette-navy/20 dark:focus:ring-palette-orange/20 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 transition-all duration-200 hover:border-gray-400 dark:hover:border-palette-cream/20 bg-white dark:bg-palette-dark-lighter text-gray-900 dark:text-palette-cream">
                        <SelectValue placeholder={t('form.category.placeholder')} />
                      </SelectTrigger>
                      <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-lg">
                        <SelectItem value="account" className="text-gray-900 dark:text-palette-cream">{t('form.category.options.account')}</SelectItem>
                        <SelectItem value="technical" className="text-gray-900 dark:text-palette-cream">{t('form.category.options.technical')}</SelectItem>
                        <SelectItem value="features" className="text-gray-900 dark:text-palette-cream">{t('form.category.options.features')}</SelectItem>
                        <SelectItem value="billing" className="text-gray-900 dark:text-palette-cream">{t('form.category.options.billing')}</SelectItem>
                        <SelectItem value="general" className="text-gray-900 dark:text-palette-cream">{t('form.category.options.general')}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Priority */}
                  <div className="space-y-2.5">
                    <Label htmlFor="priority" className="text-sm font-medium text-palette-navy dark:text-palette-cream">
                      {t('form.priority.label')}
                    </Label>
                    <Select
                      value={formData.priority}
                      onValueChange={(value) => handleInputChange('priority', value)}
                    >
                      <SelectTrigger className="h-11 border-gray-300 dark:border-palette-cream/10 focus:border-palette-navy dark:focus:border-palette-orange focus:ring-palette-navy/20 dark:focus:ring-palette-orange/20 placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 transition-all duration-200 hover:border-gray-400 dark:hover:border-palette-cream/20 bg-white dark:bg-palette-dark-lighter text-gray-900 dark:text-palette-cream">
                        <SelectValue placeholder={t('form.priority.placeholder')} />
                      </SelectTrigger>
                      <SelectContent className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-lg">
                        {FORM_CONSTANTS.PRIORITY_LEVELS.map((level) => (
                          <SelectItem key={level.value} value={level.value} className="text-gray-900 dark:text-palette-cream">
                            {t(`form.priority.options.${level.value}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Description */}
                  <div className="space-y-2.5">
                    <Label htmlFor="description" className="text-sm font-medium text-palette-navy dark:text-palette-cream">
                      {t('form.description.label')} <span className="text-red-500 dark:text-red-400">*</span>
                    </Label>
                    <Textarea
                      id="description"
                      value={formData.description}
                      onChange={(e) => handleInputChange('description', e.target.value)}
                      placeholder={t('form.description.placeholder')}
                      rows={6}
                      maxLength={1000}
                      required
                      className="border-gray-300 dark:border-palette-cream/10 focus:border-palette-navy dark:focus:border-palette-orange focus:ring-palette-navy/20 dark:focus:ring-palette-orange/20 resize-none placeholder:text-gray-400 dark:placeholder:text-palette-cream/50 transition-all duration-200 hover:border-gray-400 dark:hover:border-palette-cream/20 bg-white dark:bg-palette-dark-lighter text-gray-900 dark:text-palette-cream"
                    />
                    <p className="text-xs text-gray-500 dark:text-palette-cream/70">
                      {t('form.description.characterCount', { current: formData.description.length, max: 1000 })}
                    </p>
                  </div>

                  <div className="pt-4 border-t border-gray-300 dark:border-palette-cream/10">
                    <Button 
                      type="submit" 
                      disabled={isLoading}
                      className="bg-palette-navy dark:bg-palette-orange hover:bg-palette-navy/90 dark:hover:bg-palette-orange/90 text-white dark:text-palette-cream font-semibold h-11 px-8 shadow-md transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0"
                    >
                      {isLoading ? (
                        <span className="flex items-center gap-2">
                          <span className="h-4 w-4 border-2 border-white dark:border-palette-cream border-t-transparent rounded-full animate-spin" />
                          {t('toasts.submitting')}
                        </span>
                      ) : t('form.submitButton')}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>

          {/* Sidebar Information */}
          <div className="lg:col-span-1 space-y-6">
            {/* Response Time */}
            <Card className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-lg hover:shadow-xl transition-all duration-300 hover:-translate-y-1 overflow-hidden">
              <CardHeader className="pb-4 pt-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-green-100 to-green-50 dark:from-green-900/30 dark:to-green-900/20">
                    <CheckCircle2 className="w-5 h-5 text-green-600 dark:text-green-400" />
                  </div>
                  <CardTitle className="text-lg font-semibold text-palette-navy dark:text-palette-cream">{t('responseTime.title')}</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-gray-600 dark:text-palette-cream/70 leading-relaxed">
                  {t('responseTime.description').split('**').map((part, index) => 
                    index % 2 === 1 ? (
                      <span key={index} className="font-semibold text-palette-navy dark:text-palette-cream">{part}</span>
                    ) : (
                      part
                    )
                  )}
                </p>
              </CardContent>
            </Card>

            {/* Tips for Better Support */}
            <Card className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-lg hover:shadow-xl transition-all duration-300 hover:-translate-y-1 overflow-hidden">
              <CardHeader className="pb-4 pt-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-blue-100 to-purple-50 dark:from-blue-900/30 dark:to-purple-900/20">
                    <Lightbulb className="w-5 h-5 text-blue-600 dark:text-blue-400" />
                  </div>
                  <CardTitle className="text-lg font-semibold text-palette-navy dark:text-palette-cream">{t('tips.title')}</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="text-sm text-gray-600 dark:text-palette-cream/70 space-y-3">
                  <li className="flex items-start gap-3">
                    <div className="mt-1 w-1.5 h-1.5 rounded-full bg-palette-navy dark:bg-palette-cream flex-shrink-0" />
                    <span>{t('tips.beSpecific')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="mt-1 w-1.5 h-1.5 rounded-full bg-palette-navy dark:bg-palette-cream flex-shrink-0" />
                    <span>{t('tips.includeErrors')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="mt-1 w-1.5 h-1.5 rounded-full bg-palette-navy dark:bg-palette-cream flex-shrink-0" />
                    <span>{t('tips.mentionSteps')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="mt-1 w-1.5 h-1.5 rounded-full bg-palette-navy dark:bg-palette-cream flex-shrink-0" />
                    <span>{t('tips.chooseCategory')}</span>
                  </li>
                </ul>
              </CardContent>
            </Card>

            {/* Common Categories */}
            <Card className="bg-white dark:bg-palette-dark-lighter border-gray-300 dark:border-palette-cream/10 shadow-lg hover:shadow-xl transition-all duration-300 hover:-translate-y-1 overflow-hidden">
              <CardHeader className="pb-4 pt-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-orange-100 to-pink-50 dark:from-orange-900/30 dark:to-pink-900/20">
                    <BookOpen className="w-5 h-5 text-orange-600 dark:text-palette-orange" />
                  </div>
                  <CardTitle className="text-lg font-semibold text-palette-navy dark:text-palette-cream">{t('commonCategories.title')}</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="text-sm text-gray-600 dark:text-palette-cream/70 space-y-3">
                  <li className="flex items-start gap-3">
                    <span className="font-semibold text-palette-navy dark:text-palette-cream min-w-[80px]">{t('commonCategories.account.label')}</span>
                    <span className="text-gray-600 dark:text-palette-cream/70">{t('commonCategories.account.description')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-semibold text-palette-navy dark:text-palette-cream min-w-[80px]">{t('commonCategories.technical.label')}</span>
                    <span className="text-gray-600 dark:text-palette-cream/70">{t('commonCategories.technical.description')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-semibold text-palette-navy dark:text-palette-cream min-w-[80px]">{t('commonCategories.features.label')}</span>
                    <span className="text-gray-600 dark:text-palette-cream/70">{t('commonCategories.features.description')}</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-semibold text-palette-navy dark:text-palette-cream min-w-[80px]">{t('commonCategories.billing.label')}</span>
                    <span className="text-gray-600 dark:text-palette-cream/70">{t('commonCategories.billing.description')}</span>
                  </li>
                </ul>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

