'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useAuth } from '@/components/auth/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { HelpCircle, MessageSquare, CheckCircle2, ArrowLeft, Lightbulb, BookOpen } from 'lucide-react';
import { toast } from 'sonner';
import { FeedbackService } from '@/services/feedback-service';
import { FORM_CONSTANTS } from '@/components/forms/shared/form-constants';
import { useRouter, useParams } from 'next/navigation';

export default function SupportPage() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useParams();
  const workspaceId = params.workspaceId as string;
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
      toast.error("You must be logged in to submit a support request.");
      return;
    }

    setIsLoading(true);

    try {
      await FeedbackService.submitSupportRequest(formData, user.uid, user.email);
      toast.success('Support request sent. We\'ll get back to you soon.');
      
      // Reset form
      setFormData({
        subject: '',
        description: '',
        category: '',
        priority: '',
      });
    } catch (error) {
      console.error('Error submitting support request:', error);
      toast.error('Failed to submit support request. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  return (
    <div className="flex-1 overflow-auto p-4 sm:p-6 bg-sidebar relative">
      {/* Decorative Background Elements */}
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        {/* Scattered Ants Decoration - Hidden on mobile */}
        <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
          <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-15 transform rotate-45" />
          <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-25 transform rotate-12" />
          <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-15 transform -rotate-30" />
          <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-15 transform rotate-20" />
          <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-15 transform -rotate-15" />
          <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-15 transform rotate-60" />
          <Image src="/logo.svg" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-15 transform -rotate-25" />
          <Image src="/logo.svg" alt="" width={36} height={36} className="absolute top-[70%] right-[30%] opacity-15 transform rotate-35" />
          <Image src="/logo.svg" alt="" width={22} height={22} className="absolute bottom-[25%] left-[30%] opacity-15 transform -rotate-45" />
        </div>

        {/* Top right circle */}
        <div className="absolute -top-24 -right-24 w-96 h-96 bg-gradient-to-br from-blue-100/30 to-purple-100/30 rounded-full blur-3xl" />
        {/* Bottom left circle */}
        <div className="absolute -bottom-32 -left-32 w-96 h-96 bg-gradient-to-tr from-orange-100/20 to-pink-100/20 rounded-full blur-3xl" />
        {/* Middle circle */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-gradient-to-br from-green-100/20 to-blue-100/20 rounded-full blur-3xl" />
        
        {/* Decorative shapes */}
        <div className="absolute top-20 right-1/4 w-4 h-4 bg-blue-400/20 rounded-full animate-pulse" />
        <div className="absolute top-40 left-1/4 w-3 h-3 bg-purple-400/20 rounded-full animate-pulse delay-75" />
        <div className="absolute bottom-40 right-1/3 w-5 h-5 bg-orange-400/20 rounded-full animate-pulse delay-150" />
        <div className="absolute top-60 right-1/2 w-2 h-2 bg-green-400/20 rounded-full animate-pulse delay-300" />
      </div>

      <div className="max-w-7xl mx-auto space-y-4 sm:space-y-6 relative z-10">
        {/* Enhanced Header */}
        <div className="relative">
          <div className="absolute inset-0 bg-gradient-to-r from-blue-500/5 via-purple-500/5 to-pink-500/5 rounded-2xl blur-xl" />
          <div className="relative bg-transparent backdrop-blur-0 border-transparent rounded-2xl p-4 sm:p-6 md:p-8 shadow-none">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push(`/workspace/${workspaceId}/dashboard`)}
              className="mb-4 text-gray-600 hover:text-gray-900 hover:bg-gray-100/50 transition-colors"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Dashboard
            </Button>

            <div className="flex items-center gap-3 sm:gap-4">
              <div className="relative p-3 rounded-xl bg-gradient-to-br from-blue-500/10 to-purple-600/10">
                <div className="absolute inset-0 bg-gradient-to-br from-blue-500/20 to-purple-600/20 rounded-xl blur-sm" />
                <HelpCircle className="w-8 h-8 sm:w-10 sm:h-10 text-palette-navy relative z-10" />
              </div>
              <div>
                <h1 className="text-2xl sm:text-3xl md:text-4xl font-bold bg-gradient-to-r from-gray-900 to-gray-600 bg-clip-text text-transparent">
                  Support
                </h1>
                <p className="text-gray-600 mt-1 text-sm sm:text-base md:text-lg">
                  Need help? Submit a support ticket and our team will get back to you as soon as possible.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8">
          {/* Main Support Form */}
          <div className="lg:col-span-2">
            <Card className="bg-white border-gray-300 shadow-lg hover:shadow-xl transition-all duration-300 overflow-hidden">
              <CardHeader className="border-b border-gray-300 bg-gradient-to-r from-blue-50/50 to-purple-50/50 pb-6 pt-6">
                <div className="flex items-center gap-3">
                  <div className="relative p-3 rounded-xl bg-gradient-to-br from-blue-500/10 to-purple-600/10">
                    <div className="absolute inset-0 bg-gradient-to-br from-blue-500/20 to-purple-600/20 rounded-xl blur-sm" />
                    <MessageSquare className="w-6 h-6 text-palette-navy relative z-10" />
                  </div>
                  <div>
                    <CardTitle className="text-2xl font-bold text-palette-navy">Submit Support Ticket</CardTitle>
                    <CardDescription className="text-base mt-1 text-gray-600">
                      Describe your issue and we&apos;ll help you resolve it
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-8 pb-8">
                <form onSubmit={handleSubmit} className="space-y-6">
                  {/* Subject */}
                  <div className="space-y-2.5">
                    <Label htmlFor="subject" className="text-sm font-medium text-palette-navy">
                      Subject <span className="text-red-500">*</span>
                    </Label>
                    <Input
                      id="subject"
                      type="text"
                      value={formData.subject}
                      onChange={(e) => handleInputChange('subject', e.target.value)}
                      placeholder="What do you need help with?"
                      maxLength={FORM_CONSTANTS.MAX_LENGTHS.SUBJECT}
                      required
                      className="h-11 border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20 placeholder:text-gray-400 transition-all duration-200 hover:border-gray-400"
                    />
                  </div>

                  {/* Category */}
                  <div className="space-y-2.5">
                    <Label htmlFor="category" className="text-sm font-medium text-palette-navy">
                      Category <span className="text-red-500">*</span>
                    </Label>
                    <Select
                      value={formData.category}
                      onValueChange={(value) => handleInputChange('category', value)}
                      required
                    >
                      <SelectTrigger className="h-11 border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20 placeholder:text-gray-400 transition-all duration-200 hover:border-gray-400">
                        <SelectValue placeholder="Select category" />
                      </SelectTrigger>
                      <SelectContent className="bg-white border-gray-300 shadow-lg">
                        <SelectItem value="account">Account</SelectItem>
                        <SelectItem value="technical">Technical</SelectItem>
                        <SelectItem value="features">Features</SelectItem>
                        <SelectItem value="billing">Billing</SelectItem>
                        <SelectItem value="general">General</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Priority */}
                  <div className="space-y-2.5">
                    <Label htmlFor="priority" className="text-sm font-medium text-palette-navy">
                      Priority
                    </Label>
                    <Select
                      value={formData.priority}
                      onValueChange={(value) => handleInputChange('priority', value)}
                    >
                      <SelectTrigger className="h-11 border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20 placeholder:text-gray-400 transition-all duration-200 hover:border-gray-400">
                        <SelectValue placeholder="Select priority" />
                      </SelectTrigger>
                      <SelectContent className="bg-white border-gray-300 shadow-lg">
                        {FORM_CONSTANTS.PRIORITY_LEVELS.map((level) => (
                          <SelectItem key={level.value} value={level.value}>
                            {level.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Description */}
                  <div className="space-y-2.5">
                    <Label htmlFor="description" className="text-sm font-medium text-palette-navy">
                      Description <span className="text-red-500">*</span>
                    </Label>
                    <Textarea
                      id="description"
                      value={formData.description}
                      onChange={(e) => handleInputChange('description', e.target.value)}
                      placeholder="Please describe your issue in detail..."
                      rows={6}
                      maxLength={1000}
                      required
                      className="border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20 resize-none placeholder:text-gray-400 transition-all duration-200 hover:border-gray-400"
                    />
                    <p className="text-xs text-gray-500">
                      {formData.description.length}/1000 characters
                    </p>
                  </div>

                  <div className="pt-4 border-t border-gray-300">
                    <Button 
                      type="submit" 
                      disabled={isLoading}
                      className="bg-gradient-to-r from-palette-gold to-yellow-400 hover:from-palette-gold/90 hover:to-yellow-400/90 text-palette-navy font-semibold h-11 px-8 shadow-md transition-all duration-200 hover:shadow-lg hover:-translate-y-0.5 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0"
                    >
                      {isLoading ? (
                        <span className="flex items-center gap-2">
                          <span className="h-4 w-4 border-2 border-palette-navy border-t-transparent rounded-full animate-spin" />
                          Submitting...
                        </span>
                      ) : 'Submit Support Request'}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>

          {/* Sidebar Information */}
          <div className="lg:col-span-1 space-y-6">
            {/* Response Time */}
            <Card className="bg-white border-gray-300 shadow-lg hover:shadow-xl transition-all duration-300 hover:-translate-y-1 overflow-hidden">
              <CardHeader className="pb-4 pt-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-green-100 to-green-50">
                    <CheckCircle2 className="w-5 h-5 text-green-600" />
                  </div>
                  <CardTitle className="text-lg font-semibold text-palette-navy">Response Time</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-gray-600 leading-relaxed">
                  We typically respond to support tickets within <span className="font-semibold text-palette-navy">24-48 hours</span> during business days.
                </p>
              </CardContent>
            </Card>

            {/* Tips for Better Support */}
            <Card className="bg-white border-gray-300 shadow-lg hover:shadow-xl transition-all duration-300 hover:-translate-y-1 overflow-hidden">
              <CardHeader className="pb-4 pt-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-blue-100 to-purple-50">
                    <Lightbulb className="w-5 h-5 text-blue-600" />
                  </div>
                  <CardTitle className="text-lg font-semibold text-palette-navy">Tips for Better Support</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="text-sm text-gray-600 space-y-3">
                  <li className="flex items-start gap-3">
                    <div className="mt-1 w-1.5 h-1.5 rounded-full bg-palette-navy flex-shrink-0" />
                    <span>Be specific about your issue</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="mt-1 w-1.5 h-1.5 rounded-full bg-palette-navy flex-shrink-0" />
                    <span>Include error messages if any</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="mt-1 w-1.5 h-1.5 rounded-full bg-palette-navy flex-shrink-0" />
                    <span>Mention steps to reproduce the issue</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <div className="mt-1 w-1.5 h-1.5 rounded-full bg-palette-navy flex-shrink-0" />
                    <span>Choose the correct category</span>
                  </li>
                </ul>
              </CardContent>
            </Card>

            {/* Common Categories */}
            <Card className="bg-white border-gray-300 shadow-lg hover:shadow-xl transition-all duration-300 hover:-translate-y-1 overflow-hidden">
              <CardHeader className="pb-4 pt-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-gradient-to-br from-orange-100 to-pink-50">
                    <BookOpen className="w-5 h-5 text-orange-600" />
                  </div>
                  <CardTitle className="text-lg font-semibold text-palette-navy">Common Categories</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="text-sm text-gray-600 space-y-3">
                  <li className="flex items-start gap-3">
                    <span className="font-semibold text-palette-navy min-w-[80px]">Account:</span>
                    <span className="text-gray-600">Login, profile, settings</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-semibold text-palette-navy min-w-[80px]">Technical:</span>
                    <span className="text-gray-600">Bugs, errors, performance</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-semibold text-palette-navy min-w-[80px]">Features:</span>
                    <span className="text-gray-600">How-to, functionality questions</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <span className="font-semibold text-palette-navy min-w-[80px]">Billing:</span>
                    <span className="text-gray-600">Payments, subscriptions, invoices</span>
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

