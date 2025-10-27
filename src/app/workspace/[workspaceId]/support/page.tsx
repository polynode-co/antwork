'use client';

import { useState } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { HelpCircle, MessageSquare, CheckCircle2, AlertCircle, ArrowLeft } from 'lucide-react';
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
    <div className="flex-1 overflow-auto bg-palette-cream">
      <div className="max-w-7xl mx-auto p-6 md:p-8">
        {/* Header */}
        <div className="mb-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/workspace/${workspaceId}/dashboard`)}
            className="mb-4 text-palette-navy hover:bg-palette-gold/10"
          >
            <ArrowLeft className="h-4 w-4 mr-2" />
            Back to Dashboard
          </Button>

          <div className="flex items-center gap-3">
            <div className="p-2 rounded-lg bg-palette-navy/5">
              <HelpCircle className="w-8 h-8 text-palette-navy" />
            </div>
            <div>
              <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Support</h1>
              <p className="text-palette-navy/60 text-lg">
                Need help? Submit a support ticket and our team will get back to you as soon as possible.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Main Support Form */}
          <div className="lg:col-span-2">
            <Card className="bg-white border-gray-300 shadow-sm">
              <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-palette-navy/5">
                    <MessageSquare className="w-6 h-6 text-palette-navy" />
                  </div>
                  <div>
                    <CardTitle className="text-2xl text-palette-navy">Submit Support Ticket</CardTitle>
                    <CardDescription className="text-base mt-1">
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
                      className="h-11 border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20 placeholder:text-gray-400"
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
                      <SelectTrigger className="h-11 border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20 placeholder:text-gray-400">
                        <SelectValue placeholder="Select category" />
                      </SelectTrigger>
                      <SelectContent className="bg-white border-gray-300">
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
                      <SelectTrigger className="h-11 border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20 placeholder:text-gray-400">
                        <SelectValue placeholder="Select priority" />
                      </SelectTrigger>
                      <SelectContent className="bg-white border-gray-300">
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
                      className="border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20 resize-none placeholder:text-gray-400"
                    />
                    <p className="text-xs text-gray-500">
                      {formData.description.length}/1000 characters
                    </p>
                  </div>

                  <div className="pt-4 border-t border-gray-200">
                    <Button 
                      type="submit" 
                      disabled={isLoading}
                      className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold h-11 px-8 shadow-sm transition-all duration-200 hover:shadow-md"
                    >
                      {isLoading ? 'Submitting...' : 'Submit Support Request'}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          </div>

          {/* Sidebar Information */}
          <div className="lg:col-span-1 space-y-6">
            {/* Response Time */}
            <Card className="bg-white border-gray-300 shadow-sm">
              <CardHeader className="pb-4">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-5 h-5 text-green-600" />
                  <CardTitle className="text-lg text-palette-navy">Response Time</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <p className="text-sm text-gray-600 leading-relaxed">
                  We typically respond to support tickets within 24-48 hours during business days.
                </p>
              </CardContent>
            </Card>

            {/* Tips for Better Support */}
            <Card className="bg-white border-gray-300 shadow-sm">
              <CardHeader className="pb-4">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-5 h-5 text-blue-600" />
                  <CardTitle className="text-lg text-palette-navy">Tips for Better Support</CardTitle>
                </div>
              </CardHeader>
              <CardContent>
                <ul className="text-sm text-gray-600 space-y-2.5">
                  <li className="flex items-start gap-2">
                    <span className="text-palette-navy mt-0.5">•</span>
                    <span>Be specific about your issue</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-palette-navy mt-0.5">•</span>
                    <span>Include error messages if any</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-palette-navy mt-0.5">•</span>
                    <span>Mention steps to reproduce the issue</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-palette-navy mt-0.5">•</span>
                    <span>Choose the correct category</span>
                  </li>
                </ul>
              </CardContent>
            </Card>

            {/* Common Categories */}
            <Card className="bg-white border-gray-300 shadow-sm">
              <CardHeader className="pb-4">
                <CardTitle className="text-lg text-palette-navy">Common Categories</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="text-sm text-gray-600 space-y-2.5">
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-palette-navy">Account:</span>
                    <span>Login, profile, settings</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-palette-navy">Technical:</span>
                    <span>Bugs, errors, performance</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-palette-navy">Features:</span>
                    <span>How-to, functionality questions</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-semibold text-palette-navy">Billing:</span>
                    <span>Payments, subscriptions, invoices</span>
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

