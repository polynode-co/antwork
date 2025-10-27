'use client';

import { useState } from 'react';
import { useAuth } from '@/components/auth/auth-context';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { User, Building, Trash2, AlertTriangle, CreditCard, ExternalLink, Download, Bell, Mail, Smartphone, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { useRouter, useParams } from 'next/navigation';

export default function ConsolidatedSettings() {
  const { user, userProfile, updateUserProfile, logout } = useAuth();
  const router = useRouter();
  const params = useParams();
  const workspaceId = params.workspaceId as string;
  const [isLoading, setIsLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [formData, setFormData] = useState({
    displayName: userProfile?.displayName || user?.displayName || '',
    firstName: userProfile?.firstName || '',
    lastName: userProfile?.lastName || '',
    company: userProfile?.company || '',
    role: userProfile?.role || '',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    try {
      await updateUserProfile(formData);
      toast.success('Profile updated successfully!');
    } catch (error) {
      console.error('Error updating profile:', error);
      toast.error('Failed to update profile. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData(prev => ({ ...prev, [field]: value }));
  };

  const handleDeleteAccount = async () => {
    if (!user?.uid) {
      toast.error('Unable to delete account. Please try again.');
      return;
    }

    setIsDeleting(true);
    try {
      const response = await fetch('/api/user/delete-account', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ userId: user.uid }),
      });

      if (!response.ok) {
        throw new Error('Failed to delete account');
      }

      toast.success('Account deleted successfully');
      await logout();
    } catch (error) {
      console.error('Error deleting account:', error);
      toast.error('Failed to delete account. Please try again.');
    } finally {
      setIsDeleting(false);
    }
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
              <User className="w-8 h-8 text-palette-navy" />
            </div>
            <div>
              <h1 className="text-4xl font-bold text-palette-navy tracking-tight">Settings</h1>
              <p className="text-palette-navy/60 text-lg">
                Manage your account, privacy, billing, and notification preferences
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-8">
          {/* Account Settings */}
          <Card className="bg-white border-gray-300 shadow-sm">
            <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5">
                  <User className="w-6 h-6 text-palette-navy" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy">Account Settings</CardTitle>
                  <CardDescription className="text-base mt-1">
                    Manage your personal information and account details
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <form onSubmit={handleSubmit} className="space-y-8">
                {/* Basic Information Section */}
                <div className="space-y-5">
                  <div className="flex items-center gap-2.5 pb-3">
                    <div className="p-1.5 rounded-md bg-palette-navy/5">
                      <User className="w-4 h-4 text-palette-navy" />
                    </div>
                    <h3 className="text-lg font-semibold text-palette-navy">Basic Information</h3>
                  </div>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                    <div className="space-y-2.5">
                      <Label htmlFor="firstName" className="text-sm font-medium text-palette-navy">First Name</Label>
                      <Input
                        id="firstName"
                        type="text"
                        value={formData.firstName}
                        onChange={(e) => handleInputChange('firstName', e.target.value)}
                        placeholder="Enter your first name"
                        className="h-11 border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20"
                      />
                    </div>
                    <div className="space-y-2.5">
                      <Label htmlFor="lastName" className="text-sm font-medium text-palette-navy">Last Name</Label>
                      <Input
                        id="lastName"
                        type="text"
                        value={formData.lastName}
                        onChange={(e) => handleInputChange('lastName', e.target.value)}
                        placeholder="Enter your last name"
                        className="h-11 border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20"
                      />
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <Label htmlFor="displayName" className="text-sm font-medium text-palette-navy">Display Name</Label>
                    <Input
                      id="displayName"
                      type="text"
                      value={formData.displayName}
                      onChange={(e) => handleInputChange('displayName', e.target.value)}
                      placeholder="How you'd like to be displayed"
                      className="h-11 border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20"
                    />
                  </div>

                  <div className="space-y-2.5">
                    <Label htmlFor="email" className="text-sm font-medium text-palette-navy">Email Address</Label>
                    <Input
                      id="email"
                      type="email"
                      value={user?.email || ''}
                      disabled
                      className="h-11 bg-gray-50 border-gray-300 text-gray-600 cursor-not-allowed"
                    />
                    <p className="text-xs text-gray-500 flex items-center gap-1.5">
                      <span className="inline-block w-1 h-1 rounded-full bg-gray-400"></span>
                      Email cannot be changed. Contact support if you need assistance.
                    </p>
                  </div>
                </div>

                {/* Professional Information Section */}
                <div className="space-y-5 pt-2">
                  <div className="flex items-center gap-2.5 pb-3">
                    <div className="p-1.5 rounded-md bg-palette-navy/5">
                      <Building className="w-4 h-4 text-palette-navy" />
                    </div>
                    <h3 className="text-lg font-semibold text-palette-navy">Professional Information</h3>
                  </div>
                  
                  <div className="space-y-2.5">
                    <Label htmlFor="company" className="text-sm font-medium text-palette-navy">Company</Label>
                    <Input
                      id="company"
                      type="text"
                      value={formData.company}
                      onChange={(e) => handleInputChange('company', e.target.value)}
                      placeholder="Your company or organization"
                      className="h-11 border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20"
                    />
                  </div>

                  <div className="space-y-2.5">
                    <Label htmlFor="role" className="text-sm font-medium text-palette-navy">Role/Title</Label>
                    <Input
                      id="role"
                      type="text"
                      value={formData.role}
                      onChange={(e) => handleInputChange('role', e.target.value)}
                      placeholder="Your job title or role"
                      className="h-11 border-gray-300 focus:border-palette-navy focus:ring-palette-navy/20"
                    />
                  </div>
                </div>

                <div className="pt-6 border-t border-gray-200">
                  <Button 
                    type="submit" 
                    disabled={isLoading}
                    className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold h-11 px-8 shadow-sm transition-all duration-200 hover:shadow-md"
                  >
                    {isLoading ? 'Saving Changes...' : 'Save Changes'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          {/* Billing & Subscription */}
          <Card className="bg-white border-gray-300 shadow-sm">
            <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5">
                  <CreditCard className="w-6 h-6 text-palette-navy" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy">Billing & Subscription</CardTitle>
                  <CardDescription className="text-base mt-1">
                    Manage your subscription, billing information, and payment methods
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <div className="space-y-5">
                <p className="text-sm text-gray-600 leading-relaxed">
                  Manage your subscription plan, update payment methods, view invoices, and access your complete billing history through our secure customer portal.
                </p>
                <Button 
                  onClick={() => router.push('/billing')}
                  className="bg-palette-gold hover:bg-palette-gold/90 text-palette-navy font-semibold h-11 px-6 shadow-sm transition-all duration-200 hover:shadow-md"
                >
                  <ExternalLink className="w-4 h-4 mr-2" />
                  Go to Billing Dashboard
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Privacy & Data */}
          <Card className="bg-white border-gray-300 shadow-sm">
            <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5">
                  <Download className="w-6 h-6 text-palette-navy" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy">Privacy & Data</CardTitle>
                  <CardDescription className="text-base mt-1">
                    Control your data, privacy settings, and account management
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <div className="space-y-6">
                <p className="text-sm text-gray-600 leading-relaxed">
                  Request a complete export of your account data, including posts, workspaces, campaigns, and settings.
                </p>
                <div className="bg-blue-50 border-l-4 border-blue-500 rounded-r-lg p-5">
                  <h4 className="font-semibold text-blue-900 mb-3 text-base">What&apos;s included in the export:</h4>
                  <ul className="text-sm text-blue-800 space-y-2">
                    <li className="flex items-start gap-2">
                      <span className="text-blue-600 mt-0.5">•</span>
                      <span>Your profile information and settings</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-blue-600 mt-0.5">•</span>
                      <span>All workspaces and campaigns</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-blue-600 mt-0.5">•</span>
                      <span>All posts and scheduled content</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-blue-600 mt-0.5">•</span>
                      <span>Social media connection history</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-blue-600 mt-0.5">•</span>
                      <span>Billing and subscription data</span>
                    </li>
                  </ul>
                </div>
                <Button 
                  variant="outline" 
                  className="border-gray-300 hover:bg-gray-50 h-11 px-6 font-medium shadow-sm transition-all duration-200 hover:shadow-md"
                >
                  <Download className="w-4 h-4 mr-2" />
                  Request Data Export
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Notifications */}
          <Card className="bg-white border-gray-300 shadow-sm">
            <CardHeader className="border-b border-gray-200 bg-gradient-to-r from-palette-cream/30 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-palette-navy/5">
                  <Bell className="w-6 h-6 text-palette-navy" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-palette-navy">Notifications</CardTitle>
                  <CardDescription className="text-base mt-1">
                    Choose how you want to be notified about important updates
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <div className="space-y-8">
                {/* Email Notifications */}
                <div className="space-y-5">
                  <div className="flex items-center gap-2.5 pb-3">
                    <div className="p-1.5 rounded-md bg-palette-navy/5">
                      <Mail className="w-4 h-4 text-palette-navy" />
                    </div>
                    <h3 className="text-lg font-semibold text-palette-navy">Email Notifications</h3>
                  </div>
                  <p className="text-sm text-gray-600 leading-relaxed">
                    Email notification settings will be available soon. You&apos;ll be able to control:
                  </p>
                  <ul className="text-sm text-gray-600 space-y-2">
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy mt-0.5">•</span>
                      <span>Post publishing confirmations</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy mt-0.5">•</span>
                      <span>Campaign performance updates</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy mt-0.5">•</span>
                      <span>Account security alerts</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy mt-0.5">•</span>
                      <span>Product updates and announcements</span>
                    </li>
                  </ul>
                </div>

                {/* Push Notifications */}
                <div className="space-y-5 pt-4 border-t border-gray-200">
                  <div className="flex items-center gap-2.5 pb-3">
                    <div className="p-1.5 rounded-md bg-palette-navy/5">
                      <Smartphone className="w-4 h-4 text-palette-navy" />
                    </div>
                    <h3 className="text-lg font-semibold text-palette-navy">Push Notifications</h3>
                  </div>
                  <p className="text-sm text-gray-600 leading-relaxed">
                    Push notification settings will be available soon. You&apos;ll be able to control:
                  </p>
                  <ul className="text-sm text-gray-600 space-y-2">
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy mt-0.5">•</span>
                      <span>Real-time post publishing alerts</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy mt-0.5">•</span>
                      <span>Campaign milestone notifications</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy mt-0.5">•</span>
                      <span>System maintenance alerts</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="text-palette-navy mt-0.5">•</span>
                      <span>New feature announcements</span>
                    </li>
                  </ul>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Delete Account Section */}
          <Card className="bg-white border-red-200 shadow-sm border-2">
            <CardHeader className="border-b border-red-100 bg-gradient-to-r from-red-50/50 to-transparent pb-6">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-red-100">
                  <Trash2 className="w-6 h-6 text-red-600" />
                </div>
                <div>
                  <CardTitle className="text-2xl text-red-600">Delete Account</CardTitle>
                  <CardDescription className="text-base mt-1 text-red-800/70">
                    Permanently delete your account and all associated data
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-8 pb-8">
              <div className="space-y-6">
                <div className="flex items-start gap-4 p-5 bg-red-50 border-l-4 border-red-500 rounded-r-lg">
                  <AlertTriangle className="w-6 h-6 text-red-600 flex-shrink-0 mt-1" />
                  <div className="space-y-3">
                    <p className="text-sm font-semibold text-red-900">
                      Warning: This action cannot be undone
                    </p>
                    <p className="text-sm text-red-800 leading-relaxed">
                      This will permanently delete your account and remove all of your data from our servers. 
                      This includes all your workspaces, campaigns, posts, and settings. You will not be able to recover any of this information.
                    </p>
                  </div>
                </div>

                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button 
                      variant="destructive" 
                      className="bg-red-600 hover:bg-red-700 text-white font-semibold h-11 px-8 shadow-sm transition-all duration-200 hover:shadow-md"
                      disabled={isDeleting}
                    >
                      <Trash2 className="w-4 h-4 mr-2" />
                      {isDeleting ? 'Deleting Account...' : 'Delete Account'}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="bg-white border-gray-300 shadow-xl max-w-lg">
                    <AlertDialogHeader className="space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="p-2.5 rounded-lg bg-red-100">
                          <AlertTriangle className="w-6 h-6 text-red-600" />
                        </div>
                        <AlertDialogTitle className="text-2xl text-red-600">Delete Account</AlertDialogTitle>
                      </div>
                      <AlertDialogDescription className="space-y-4 text-left">
                        <p className="text-base text-gray-700 leading-relaxed">
                          Are you absolutely sure you want to delete your account?
                        </p>
                        <div className="bg-red-50 border border-red-200 rounded-lg p-4">
                          <p className="font-semibold text-sm text-red-900 mb-3">This action will permanently:</p>
                          <ul className="space-y-2 text-sm text-red-800">
                            <li className="flex items-start gap-2">
                              <span className="text-red-600 mt-0.5">•</span>
                              <span>Delete your account and all personal information</span>
                            </li>
                            <li className="flex items-start gap-2">
                              <span className="text-red-600 mt-0.5">•</span>
                              <span>Remove all your workspaces, campaigns, and posts</span>
                            </li>
                            <li className="flex items-start gap-2">
                              <span className="text-red-600 mt-0.5">•</span>
                              <span>Cancel any active subscriptions</span>
                            </li>
                            <li className="flex items-start gap-2">
                              <span className="text-red-600 mt-0.5">•</span>
                              <span>Delete all your settings and preferences</span>
                            </li>
                          </ul>
                        </div>
                        <p className="font-semibold text-red-600 text-center py-2 bg-red-50 rounded-md border border-red-200">
                          ⚠️ This action cannot be undone
                        </p>
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-3 mt-6">
                      <AlertDialogCancel className="bg-palette-cream border-gray-300 text-palette-navy hover:bg-palette-cream/80 font-medium h-11 px-6">
                        Cancel
                      </AlertDialogCancel>
                      <AlertDialogAction 
                        onClick={handleDeleteAccount}
                        className="bg-red-600 text-white hover:bg-red-700 font-semibold h-11 px-6 shadow-sm"
                        disabled={isDeleting}
                      >
                        {isDeleting ? 'Deleting...' : 'Yes, Delete My Account'}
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
