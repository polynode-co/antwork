'use client'

import React, { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { ArrowLeft, Mail, Lock, User, Loader2 } from 'lucide-react';
import { useAuth } from '@/components/auth/auth-context';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';



// Helper function to convert Firebase auth error codes to user-friendly messages
function getAuthErrorMessage(errorCode: string): string {
  switch (errorCode) {
    case 'auth/user-disabled':
      return 'This account has been disabled.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Invalid email or password.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists.';
    case 'auth/weak-password':
      return 'Password should be at least 6 characters.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completion.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by the browser.';
    case 'auth/cancelled-popup-request':
      return 'Another authentication request is already in progress.';
    case 'auth/network-request-failed':
      return 'Network error. Please check your internet connection.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please try again later.';
    default:
      return 'An unexpected error occurred. Please try again.';
  }
}

function AuthForm() {
  const [isSignUp, setIsSignUp] = useState(false);
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    confirmPassword: '',
    displayName: '',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPasswordReset, setShowPasswordReset] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const { signIn, signUp, signInWithGoogle, resetPassword } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();

  // Check for error or success in URL params
  useEffect(() => {
    const errorParam = searchParams?.get('error');
    const resetParam = searchParams?.get('reset');
    
    if (errorParam === 'not-authorized') {
      setError('This email is not authorized for beta access. Please contact support if you believe this is an error.');
    }
    
    if (resetParam === 'success') {
      // Show success message for password reset
      setError(null);
      // You could add a success state here if needed
    }
  }, [searchParams]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
    // Clear errors when user starts typing
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (isSignUp) {
      // Validation for sign up
      if (formData.password !== formData.confirmPassword) {
        setError('Passwords do not match');
        return;
      }
      
      if (formData.password.length < 6) {
        setError('Password should be at least 6 characters');
        return;
      }

      try {
        setLoading(true);
        setError(null);
        await signUp(formData.email, formData.password, formData.displayName || undefined);
        // Success will be handled by the useEffect in the parent component
      } catch (error: unknown) {
        // Check if it's a custom error message (from email whitelist check)
        if (error instanceof Error && error.message) {
          setError(error.message);
        } else {
          const firebaseError = error as { code?: string };
          const errorMessage = getAuthErrorMessage(firebaseError.code || 'unknown-error');
          setError(errorMessage);
        }
      } finally {
        setLoading(false);
      }
    } else {
      // Sign in
      try {
        setLoading(true);
        setError(null);
        await signIn(formData.email, formData.password);
        // Success will be handled by the useEffect in the parent component
      } catch (error: unknown) {
        // Check if it's a custom error message (from email whitelist check)
        if (error instanceof Error && error.message) {
          setError(error.message);
        } else {
          const firebaseError = error as { code?: string };
          const errorMessage = getAuthErrorMessage(firebaseError.code || 'unknown-error');
          setError(errorMessage);
        }
      } finally {
        setLoading(false);
      }
    }
  };

  const handleGoogleAuth = async () => {
    try {
      setLoading(true);
      setError(null);
      await signInWithGoogle();
      // Success will be handled by the useEffect in the parent component
    } catch (error: unknown) {
      // Check if it's a custom error message (from email whitelist check)
      if (error instanceof Error && error.message) {
        setError(error.message);
      } else {
        const firebaseError = error as { code?: string };
        const errorMessage = getAuthErrorMessage(firebaseError.code || 'unknown-error');
        setError(errorMessage);
      }
    } finally {
      setLoading(false);
    }
  };

  const toggleMode = () => {
    setIsSignUp(!isSignUp);
    setFormData({
      email: '',
      password: '',
      confirmPassword: '',
      displayName: '',
    });
    setError(null);
  };

  const handleBackToLanding = () => {
    router.push('/');
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail) {
      setResetError('Please enter your email address');
      return;
    }

    try {
      setResetLoading(true);
      setResetError(null);
      await resetPassword(resetEmail);
      setResetSuccess(true);
    } catch (error: unknown) {
      if (error instanceof Error && error.message) {
        setResetError(error.message);
      } else {
        const firebaseError = error as { code?: string };
        const errorMessage = getAuthErrorMessage(firebaseError.code || 'unknown-error');
        setResetError(errorMessage);
      }
    } finally {
      setResetLoading(false);
    }
  };

  const handleClosePasswordReset = () => {
    setShowPasswordReset(false);
    setResetEmail('');
    setResetError(null);
    setResetSuccess(false);
  };

  return (
    <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4 relative">
      {/* Scattered Ants Decoration - Hidden on mobile */}
      <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
        <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-20 transform -rotate-12" />
        <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-15 transform rotate-45" />
        <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-25 transform rotate-12" />
        <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-20 transform -rotate-30" />
        <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-15 transform rotate-20" />
        <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-20 transform -rotate-15" />
        <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-15 transform rotate-60" />
        <Image src="/logo.svg" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-25 transform -rotate-25" />
      </div>
      <div className="w-full max-w-md space-y-8 relative z-10">
        {/* Back Button */}
        <Button
          variant="ghost"
          onClick={handleBackToLanding}
          className="text-palette-navy hover:bg-black/5 transition-colors"
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          Back to Home
        </Button>

        {/* Branding */}
        <div className="text-center space-y-4">
          <div className="flex justify-center">
            <Image 
              src="/logo.svg" 
              alt="antwork" 
              width={80}
              height={80}
              className="h-20 w-auto"
            />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-palette-navy">antwork</h1>
            <p className="text-palette-navy/70 mt-2">
              {isSignUp 
                ? 'Create your account to get started'
                : 'Sign in to access your account'
              }
            </p>
          </div>
        </div>

        <Card className="w-full border-gray-200 bg-white shadow-xl">
          <CardHeader className="space-y-3 pb-6">
            <CardTitle className="text-2xl font-bold text-center text-palette-navy">
              {isSignUp ? 'Create Account' : 'Sign In'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              {isSignUp && (
                <div className="space-y-2">
                  <Label htmlFor="displayName" className="flex items-center gap-2 text-palette-navy font-medium">
                    <User className="w-4 h-4 text-palette-navy" />
                    Full Name
                  </Label>
                  <Input
                    id="displayName"
                    name="displayName"
                    type="text"
                    placeholder="Enter your full name"
                    value={formData.displayName}
                    onChange={handleInputChange}
                    disabled={loading}
                    className="border-gray-200 focus:border-palette-navy focus:ring-palette-navy/20 h-11 transition-colors placeholder:text-gray-500"
                  />
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="email" className="flex items-center gap-2 text-palette-navy font-medium">
                  <Mail className="w-4 h-4 text-palette-navy" />
                  Email
                </Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete={isSignUp ? "email" : "username"}
                  placeholder="Enter your email"
                  value={formData.email}
                  onChange={handleInputChange}
                  required
                  disabled={loading}
                  className="border-gray-200 focus:border-palette-navy focus:ring-palette-navy/20 h-11 transition-colors placeholder:text-gray-500"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password" className="flex items-center gap-2 text-palette-navy font-medium">
                    <Lock className="w-4 h-4 text-palette-navy" />
                    Password
                  </Label>
                  {!isSignUp && (
                    <Button
                      type="button"
                      variant="link"
                      onClick={() => setShowPasswordReset(true)}
                      disabled={loading}
                      className="p-0 h-auto text-sm text-palette-navy hover:text-palette-navy/80 font-medium"
                    >
                      Forgot password?
                    </Button>
                  )}
                </div>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete={isSignUp ? "new-password" : "current-password"}
                  placeholder="Enter your password"
                  value={formData.password}
                  onChange={handleInputChange}
                  required
                  disabled={loading}
                  minLength={6}
                  className="border-gray-200 focus:border-palette-navy focus:ring-palette-navy/20 h-11 transition-colors placeholder:text-gray-500"
                />
              </div>

              {isSignUp && (
                <div className="space-y-2">
                  <Label htmlFor="confirmPassword" className="flex items-center gap-2 text-palette-navy font-medium">
                    <Lock className="w-4 h-4 text-palette-navy" />
                    Confirm Password
                  </Label>
                  <Input
                    id="confirmPassword"
                    name="confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    placeholder="Confirm your password"
                    value={formData.confirmPassword}
                    onChange={handleInputChange}
                    required
                    disabled={loading}
                    minLength={6}
                    className="border-gray-200 focus:border-palette-navy focus:ring-palette-navy/20 h-11 transition-colors placeholder:text-gray-500"
                  />
                  {formData.password && formData.confirmPassword && 
                   formData.password !== formData.confirmPassword && (
                    <p className="text-sm text-red-500 flex items-center gap-1 mt-1">
                      <span>⚠</span> Passwords do not match
                    </p>
                  )}
                </div>
              )}

              <Button
                type="submit"
                className="w-full bg-palette-dark text-white hover:bg-palette-dark/90 font-semibold h-11 shadow-md hover:shadow-lg transition-all mt-6"
                disabled={loading || (isSignUp && formData.password !== formData.confirmPassword)}
              >
                {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                {isSignUp ? 'Create Account' : 'Sign In'}
              </Button>
            </form>

            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <Separator className="w-full bg-gray-200" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-white px-3 text-palette-navy/60 font-medium">
                  Or continue with
                </span>
              </div>
            </div>

            <Button
              variant="outline"
              onClick={handleGoogleAuth}
              disabled={loading}
              className="w-full border-gray-200 bg-white text-palette-navy hover:bg-gray-50 h-11 shadow-sm hover:shadow transition-all"
            >
              {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              <svg className="w-5 h-5 mr-3" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              Continue with Google
            </Button>

            <div className="text-center text-sm pt-4">
              <span className="text-palette-navy/60">
                {isSignUp ? 'Already have an account?' : "Don't have an account?"}
              </span>{' '}
              <Button
                variant="link"
                onClick={toggleMode}
                disabled={loading}
                className="p-0 h-auto text-palette-navy hover:text-palette-navy/80 font-semibold"
              >
                {isSignUp ? 'Sign in' : 'Sign up'}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Password Reset Dialog */}
        <Dialog open={showPasswordReset} onOpenChange={setShowPasswordReset}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Reset Password</DialogTitle>
              <DialogDescription>
                {resetSuccess
                  ? 'Check your email for a password reset link. If you don&apos;t see it, check your spam folder.'
                  : 'Enter your email address and we&apos;ll send you a link to reset your password.'}
              </DialogDescription>
            </DialogHeader>
            {resetSuccess ? (
              <div className="space-y-4">
                <Alert>
                  <AlertDescription className="text-green-600">
                    Password reset email sent successfully! Please check your inbox.
                  </AlertDescription>
                </Alert>
                <Button
                  onClick={handleClosePasswordReset}
                  className="w-full bg-palette-dark text-white hover:bg-palette-dark/90"
                >
                  Close
                </Button>
              </div>
            ) : (
              <form onSubmit={handlePasswordReset} className="space-y-4">
                {resetError && (
                  <Alert variant="destructive">
                    <AlertDescription>{resetError}</AlertDescription>
                  </Alert>
                )}
                <div className="space-y-2">
                  <Label htmlFor="resetEmail" className="flex items-center gap-2 text-palette-navy font-medium">
                    <Mail className="w-4 h-4 text-palette-navy" />
                    Email
                  </Label>
                  <Input
                    id="resetEmail"
                    type="email"
                    placeholder="Enter your email"
                    value={resetEmail}
                    onChange={(e) => {
                      setResetEmail(e.target.value);
                      setResetError(null);
                    }}
                    required
                    disabled={resetLoading}
                    className="border-gray-200 focus:border-palette-navy focus:ring-palette-navy/20 h-11 placeholder:text-gray-500"
                  />
                </div>
                <div className="flex gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleClosePasswordReset}
                    disabled={resetLoading}
                    className="flex-1 border-gray-200"
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={resetLoading}
                    className="flex-1 bg-palette-navy text-white hover:bg-palette-navy/90"
                  >
                    {resetLoading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                    Send Reset Link
                  </Button>
                </div>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
}

function AuthPageContent() {
  const { user, userProfile, loading, sendVerificationEmail, logout } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [verificationSent, setVerificationSent] = useState(false);
  const [verificationError, setVerificationError] = useState<string | null>(null);
  const [sendingVerification, setSendingVerification] = useState(false);

  useEffect(() => {
    // Wait for auth to finish loading before redirecting
    if (loading) return;
    
    // Handle email verification success callback
    const verified = searchParams.get('verified');
    if (verified === 'true' && user) {
      // Reload user to get latest emailVerified status
      user.reload().then(() => {
        console.log('✅ Email verification confirmed');
      });
    }
    
    if (user) {
      // For email/password signups, require email verification before redirecting
      // Google OAuth emails are automatically verified by Firebase
      const isEmailPasswordUser = user.providerData.some(
        provider => provider.providerId === 'password'
      );
      
      if (isEmailPasswordUser && !user.emailVerified) {
        // Don't redirect - show verification notice instead
        return;
      }
      
      // Check if there's a return URL from the search params
      const returnUrl = searchParams.get('returnUrl');
      
      if (returnUrl) {
        // Decode and redirect to the return URL
        const decodedUrl = decodeURIComponent(returnUrl);
        router.push(decodedUrl);
      } else {
        // Check if onboarding is completed
        // Onboarding is considered complete when paymentMethodCollected is true
        // (This is consistent with OnboardingGuard and PaymentGuard)
        if (!userProfile?.paymentMethodCollected) {
          // User hasn't completed onboarding, redirect there
          router.push('/onboarding');
        } else {
          // User has completed onboarding, go to home (no subscription check in dev)
          router.push('/home');
        }
      }
    }
  }, [user, userProfile, loading, router, searchParams]);

  const handleResendVerification = async () => {
    try {
      setSendingVerification(true);
      setVerificationError(null);
      await sendVerificationEmail();
      setVerificationSent(true);
    } catch (error: unknown) {
      if (error instanceof Error && error.message) {
        setVerificationError(error.message);
      } else {
        setVerificationError('Failed to send verification email. Please try again.');
      }
    } finally {
      setSendingVerification(false);
    }
  };

  // Show loading while auth is initializing or redirecting
  if (loading || (user && user.emailVerified)) {
    return <BrandedLoading message="Redirecting..." />;
  }

  // Show email verification notice if user is logged in but email is not verified
  // (Google OAuth emails are automatically verified, so this mainly affects email/password signups)
  if (user && !user.emailVerified) {
    return (
      <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-gray-200 bg-white shadow-xl">
          <CardHeader className="space-y-3 pb-6">
            <CardTitle className="text-2xl font-bold text-center text-palette-navy">
              Verify Your Email
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {verificationSent && (
              <Alert>
                <AlertDescription className="text-green-600">
                  Verification email sent! Please check your inbox and click the verification link.
                </AlertDescription>
              </Alert>
            )}
            {verificationError && (
              <Alert variant="destructive">
                <AlertDescription>{verificationError}</AlertDescription>
              </Alert>
            )}
            <div className="text-center space-y-4">
              <p className="text-palette-navy/70">
                We&apos;ve sent a verification email to <strong>{user.email}</strong>. 
                Please check your inbox and click the verification link to continue.
              </p>
              <p className="text-sm text-palette-navy/60">
                Didn&apos;t receive the email? Check your spam folder or click below to resend.
              </p>
              <div className="flex gap-3">
                <Button
                  variant="outline"
                  onClick={async () => {
                    await logout();
                    router.push('/login');
                  }}
                  className="flex-1 border-gray-200"
                >
                  Sign Out
                </Button>
                <Button
                  onClick={handleResendVerification}
                  disabled={sendingVerification || verificationSent}
                  className="flex-1 bg-palette-navy text-white hover:bg-palette-navy/90"
                >
                  {sendingVerification && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  Resend Email
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  return <AuthForm />;
}

export default function AuthPage() {
  return (
    <Suspense fallback={<BrandedLoading />}>
      <AuthPageContent />
    </Suspense>
  );
} 