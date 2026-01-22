'use client'

import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/routing';
import Image from 'next/image';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import { ArrowLeft, Mail, Lock, User, Loader2 } from 'lucide-react';
import { useAuth } from '@/components/auth/auth-context';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useTranslations } from 'next-intl';
import { cn } from '@/lib/utils';
import { Link } from '@/i18n/routing';
import { toast } from 'sonner';
import { getAuth, applyActionCode } from 'firebase/auth';

// Helper function to convert Firebase auth error codes to user-friendly messages
function getAuthErrorMessage(errorCode: string, t: ReturnType<typeof useTranslations<'login.errors'>>): string {
  switch (errorCode) {
    case 'auth/user-disabled':
      return t('userDisabled');
    case 'auth/user-not-found':
      return t('userNotFound');
    case 'auth/wrong-password':
      return t('wrongPassword');
    case 'auth/invalid-credential':
      return t('invalidCredential');
    case 'auth/email-already-in-use':
      return t('emailAlreadyInUse');
    case 'auth/weak-password':
      return t('weakPassword');
    case 'auth/invalid-email':
      return t('invalidEmail');
    case 'auth/operation-not-allowed':
      return t('operationNotAllowed');
    case 'auth/popup-closed-by-user':
      return t('popupClosed');
    case 'auth/popup-blocked':
      return t('popupBlocked');
    case 'auth/cancelled-popup-request':
      return t('cancelledPopup');
    case 'auth/network-request-failed':
      return t('networkError');
    case 'auth/too-many-requests':
      return t('tooManyRequests');
    default:
      return t('default');
  }
}

interface AuthFormProps {
  onSignupSuccess: (email: string) => void;
  initialShowBanner?: boolean;
  initialEmail?: string;
}

function AuthForm({ onSignupSuccess, initialShowBanner = false, initialEmail = '' }: AuthFormProps) {
  const t = useTranslations('login');
  const tErrors = useTranslations('login.errors');
  const tResetPassword = useTranslations('login.resetPassword');
  const tVerifyEmail = useTranslations('login.verifyEmail');
  const [isSignUp, setIsSignUp] = useState(false);
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    confirmPassword: '',
    displayName: '',
  });
  const [loading, setLoading] = useState(false);
  const [showPasswordReset, setShowPasswordReset] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);
  const [showVerificationBanner, setShowVerificationBanner] = useState(initialShowBanner);
  const [verificationEmail, setVerificationEmail] = useState(initialEmail);
  const [verificationSent, setVerificationSent] = useState(false);
  const [sendingVerification, setSendingVerification] = useState(false);

  const { signIn, signUp, signInWithGoogle, resetPassword, sendVerificationEmail } = useAuth();
  const searchParams = useSearchParams();
  
  // Get the website from URL params
  const websiteParam = searchParams?.get('website');

  // Track if verification has been attempted to prevent duplicate calls
  const verificationAttemptedRef = useRef(false);
  
  // Handle email verification from Firebase redirect
  const handleEmailVerificationFromURL = async (oobCode: string) => {
    // Prevent multiple verification attempts with the same code
    if (verificationAttemptedRef.current) {
      console.log('Verification already attempted, skipping');
      return;
    }
    
    verificationAttemptedRef.current = true;
    
    // #region agent log
    fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:VERIFY-HANDLER',message:'Starting email verification from URL - ONCE',data:{oobCode:oobCode.substring(0,10)+'...'},timestamp:Date.now(),sessionId:'debug-session',runId:'verify-fix',hypothesisId:'N'})}).catch(()=>{});
    // #endregion
    
    try {
      const auth = getAuth();
      await applyActionCode(auth, oobCode);
      
      // #region agent log
      fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:VERIFY-SUCCESS',message:'Email verification completed successfully',data:{},timestamp:Date.now(),sessionId:'debug-session',runId:'verify-fix',hypothesisId:'N'})}).catch(()=>{});
      // #endregion
      
      toast.success('✓ Email verified! You can now sign in.');
      
      // Clean up URL parameters
      const newUrl = window.location.pathname;
      window.history.replaceState({}, '', newUrl);
      
    } catch (error) {
      // #region agent log
      fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:VERIFY-ERROR',message:'Email verification failed',data:{error:error instanceof Error?error.message:String(error)},timestamp:Date.now(),sessionId:'debug-session',runId:'verify-fix',hypothesisId:'N'})}).catch(()=>{});
      // #endregion
      
      console.error('Email verification failed:', error);
      
      // Only show error if it's not "invalid-action-code" (which means already verified)
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (!errorMessage.includes('invalid-action-code')) {
        toast.error('Failed to verify email. The link may have expired.');
      }
    }
  };
  
  // Check for error or success in URL params
  useEffect(() => {
    const errorParam = searchParams?.get('error');
    const resetParam = searchParams?.get('reset');
    const mode = searchParams?.get('mode');
    const oobCode = searchParams?.get('oobCode');
    
    // #region agent log
    fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:URL-PARAMS',message:'Checking URL params',data:{errorParam,resetParam,mode,hasOobCode:!!oobCode,attemptedAlready:verificationAttemptedRef.current},timestamp:Date.now(),sessionId:'debug-session',runId:'verify-fix',hypothesisId:'N'})}).catch(()=>{});
    // #endregion
    
    if (errorParam === 'not-authorized') {
      toast.error(tErrors('notAuthorized'));
    }
    
    if (resetParam === 'success') {
      toast.success(tResetPassword('successMessage'));
    }
    
    // Handle email verification from Firebase redirect (only once)
    if (mode === 'verifyEmail' && oobCode && !verificationAttemptedRef.current) {
      handleEmailVerificationFromURL(oobCode);
    }
  }, [searchParams, tErrors, tResetPassword]);

  // Handle signup success - call parent callback
  const handleSignupSuccess = (email: string) => {
    toast.success('Account created! Check your email to verify your account.');
    onSignupSuccess(email);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (isSignUp) {
      // Validation for sign up
      if (formData.password !== formData.confirmPassword) {
        toast.error(tErrors('passwordsDoNotMatch'));
        return;
      }
      
      if (formData.password.length < 6) {
        toast.error(tErrors('passwordTooShort'));
        return;
      }

      try {
        setLoading(true);
        await signUp(formData.email, formData.password, formData.displayName || undefined);
        // Signup successful - user has been signed out and must verify email
        // #region agent log
        fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:125',message:'Signup successful - showing verification notice',data:{email:formData.email},timestamp:Date.now(),sessionId:'debug-session',runId:'post-fix',hypothesisId:'C'})}).catch(()=>{});
        // #endregion
        handleSignupSuccess(formData.email);
        // Switch to sign-in view automatically after successful sign-up
        setIsSignUp(false);
        // Clear form data except email (so user can sign in)
        setFormData(prev => ({
          email: prev.email,
          password: '',
          confirmPassword: '',
          displayName: '',
        }));
      } catch (error: unknown) {
        // Extract error message - prioritize Firebase error code over message
        let errorMessage: string;
        const firebaseError = error as { code?: string; message?: string };
        
        // Check if it's a Firebase error with a code property
        if (firebaseError.code) {
          errorMessage = getAuthErrorMessage(firebaseError.code, tErrors);
        } else if (error instanceof Error && error.message) {
          // Check if the error message contains a Firebase error code pattern
          const codeMatch = error.message.match(/\(auth\/([^)]+)\)/);
          if (codeMatch) {
            errorMessage = getAuthErrorMessage(`auth/${codeMatch[1]}`, tErrors);
          } else {
            // Use the custom error message (from email whitelist check, etc.)
            errorMessage = error.message;
          }
        } else {
          errorMessage = getAuthErrorMessage('unknown-error', tErrors);
        }
        toast.error(errorMessage);
      } finally {
        setLoading(false);
      }
    } else {
      // Sign in
      try {
        setLoading(true);
        // #region agent log
        fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:167',message:'SIGNIN BUTTON CLICKED',data:{email:formData.email,showVerificationBanner,verificationSent},timestamp:Date.now(),sessionId:'debug-session',runId:'stale-state',hypothesisId:'I'})}).catch(()=>{});
        // #endregion
        await signIn(formData.email, formData.password);
        // #region agent log
        fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:172',message:'After signIn - SUCCESS',data:{email:formData.email},timestamp:Date.now(),sessionId:'debug-session',runId:'stale-state',hypothesisId:'I'})}).catch(()=>{});
        // #endregion
        // Success will be handled by the useEffect in the parent component
      } catch (error: unknown) {
        // #region agent log
        fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:178',message:'signIn ERROR caught',data:{error:error instanceof Error?error.message:String(error),errorCode:error&&typeof error==='object'&&'code' in error?error.code:undefined,showVerificationBanner,verificationSent},timestamp:Date.now(),sessionId:'debug-session',runId:'stale-state',hypothesisId:'I'})}).catch(()=>{});
        // #endregion
        // Extract error message - prioritize Firebase error code over message
        let errorMessage: string;
        const firebaseError = error as { code?: string; message?: string };
        
        // Check if it's a Firebase error with a code property
        if (firebaseError.code) {
          errorMessage = getAuthErrorMessage(firebaseError.code, tErrors);
        } else if (error instanceof Error && error.message) {
          // Check if the error message contains a Firebase error code pattern
          const codeMatch = error.message.match(/\(auth\/([^)]+)\)/);
          if (codeMatch) {
            errorMessage = getAuthErrorMessage(`auth/${codeMatch[1]}`, tErrors);
          } else {
            // Check if it's an email verification error
            if (error.message.includes('verify your email')) {
              // #region agent log
              fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:199',message:'VERIFICATION ERROR - showing banner',data:{email:formData.email},timestamp:Date.now(),sessionId:'debug-session',runId:'stale-state',hypothesisId:'I'})}).catch(()=>{});
              // #endregion
              // Show banner for email verification and reset sent state
              setVerificationEmail(formData.email);
              setShowVerificationBanner(true);
              setVerificationSent(false); // Reset sent state on new sign-in attempt
            }
            // Use the custom error message (from email whitelist check, etc.)
            errorMessage = error.message;
          }
        } else {
          errorMessage = getAuthErrorMessage('unknown-error', tErrors);
        }
        toast.error(errorMessage);
      } finally {
        setLoading(false);
      }
    }
  };

  const handleGoogleAuth = async () => {
    try {
      setLoading(true);
      await signInWithGoogle();
      // Success will be handled by the useEffect in the parent component
    } catch (error: unknown) {
      // Extract error message - prioritize Firebase error code over message
      let errorMessage: string;
      const firebaseError = error as { code?: string; message?: string };
      
      // Check if it's a Firebase error with a code property
      if (firebaseError.code) {
        errorMessage = getAuthErrorMessage(firebaseError.code, tErrors);
      } else if (error instanceof Error && error.message) {
        // Check if the error message contains a Firebase error code pattern
        const codeMatch = error.message.match(/\(auth\/([^)]+)\)/);
        if (codeMatch) {
          errorMessage = getAuthErrorMessage(`auth/${codeMatch[1]}`, tErrors);
        } else {
          // Use the custom error message (from email whitelist check, etc.)
          errorMessage = error.message;
        }
      } else {
        errorMessage = getAuthErrorMessage('unknown-error', tErrors);
      }
      toast.error(errorMessage);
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
    // Hide verification banner and reset sent state when switching modes
    setShowVerificationBanner(false);
    setVerificationSent(false);
  };

  // Handle resend verification email from banner
  const handleResendVerification = async () => {
    if (!verificationEmail || verificationSent) return;
    
    try {
      setSendingVerification(true);
      await sendVerificationEmail();
      setVerificationSent(true);
      // Don't show toast - the banner will show success state
    } catch (error) {
      console.error('Error resending verification email:', error);
      toast.error(tErrors('failedToSendVerification'));
      setSendingVerification(false);
    }
  };


  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetEmail) {
      toast.error(tErrors('emailRequired'));
      return;
    }

    try {
      setResetLoading(true);
      await resetPassword(resetEmail);
      setResetSuccess(true);
      toast.success(tResetPassword('successMessage'));
    } catch (error: unknown) {
      // Extract error message - prioritize Firebase error code over message
      let errorMessage: string;
      const firebaseError = error as { code?: string; message?: string };
      
      // Check if it's a Firebase error with a code property
      if (firebaseError.code) {
        errorMessage = getAuthErrorMessage(firebaseError.code, tErrors);
      } else if (error instanceof Error && error.message) {
        // Check if the error message contains a Firebase error code pattern
        const codeMatch = error.message.match(/\(auth\/([^)]+)\)/);
        if (codeMatch) {
          errorMessage = getAuthErrorMessage(`auth/${codeMatch[1]}`, tErrors);
        } else {
          // Use the custom error message
          errorMessage = error.message;
        }
      } else {
        errorMessage = getAuthErrorMessage('unknown-error', tErrors);
      }
      toast.error(errorMessage);
    } finally {
      setResetLoading(false);
    }
  };

  const handleClosePasswordReset = () => {
    setShowPasswordReset(false);
    setResetEmail('');
    setResetSuccess(false);
  };

  return (
    <div className="flex-1 flex items-center justify-center p-4 relative bg-[#222222] min-h-screen">
        {/* Scattered Ants Decoration - Hidden on mobile */}
        <div className="hidden md:block absolute inset-0 pointer-events-none overflow-hidden">
          <Image src="/logo.svg" alt="" width={40} height={40} className="absolute top-[10%] left-[15%] opacity-10 transform -rotate-12 brightness-0 invert" />
          <Image src="/logo.svg" alt="" width={30} height={30} className="absolute top-[25%] right-[20%] opacity-8 transform rotate-45 brightness-0 invert" />
          <Image src="/logo.svg" alt="" width={35} height={35} className="absolute bottom-[30%] left-[10%] opacity-12 transform rotate-12 brightness-0 invert" />
          <Image src="/logo.svg" alt="" width={25} height={25} className="absolute top-[40%] right-[15%] opacity-10 transform -rotate-30 brightness-0 invert" />
          <Image src="/logo.svg" alt="" width={45} height={45} className="absolute bottom-[15%] right-[25%] opacity-8 transform rotate-20 brightness-0 invert" />
          <Image src="/logo.svg" alt="" width={28} height={28} className="absolute top-[60%] left-[25%] opacity-10 transform -rotate-15 brightness-0 invert" />
          <Image src="/logo.svg" alt="" width={32} height={32} className="absolute top-[15%] left-[8%] opacity-8 transform rotate-60 brightness-0 invert" />
          <Image src="/logo.svg" alt="" width={38} height={38} className="absolute bottom-[40%] right-[10%] opacity-12 transform -rotate-25 brightness-0 invert" />
        </div>
        <div className="w-full max-w-md space-y-8 relative z-10">
        {/* Back Button */}
        <Link
          href="/"
          className={cn(
            buttonVariants({ variant: "ghost" }),
            "text-palette-cream hover:bg-palette-cream/10 hover:text-palette-cream transition-colors"
          )}
        >
          <ArrowLeft className="w-4 h-4 mr-2" />
          {t('backToHome')}
        </Link>

        {/* Branding */}
        <div className="text-center space-y-4">
          <div className="flex justify-center">
            <div className="h-20 w-20 flex items-center justify-center">
              <Image 
                src="/logo.svg" 
                alt="antwork" 
                width={80}
                height={80}
                className="h-20 w-auto"
                style={{ filter: 'brightness(0) saturate(100%) invert(95%) sepia(5%) saturate(2000%) hue-rotate(330deg) brightness(105%) contrast(92%)' }}
              />
            </div>
          </div>
          <div>
            <h1 className="sr-only">
              {isSignUp 
                ? t('createAccountTitle')
                : t('signInTitle')
              }
            </h1>
            <h2 className="text-3xl font-bold text-[#f3e7d0]">antwork</h2>
            <p className="text-palette-cream/70 mt-2">
              {websiteParam ? (
                // Dynamic message with website and favicon
                <span className="flex items-center justify-center gap-2 flex-wrap">
                  <span>{t('boostWebsitePrefix')}</span>
                  <span className="inline-flex items-center gap-1.5 bg-[#2a2a2a] px-3 py-1 rounded-lg border border-palette-cream/10">
                    <Image
                      src={`https://www.google.com/s2/favicons?domain=${websiteParam}&sz=32`}
                      alt=""
                      width={16}
                      height={16}
                      className="flex-shrink-0"
                      unoptimized
                    />
                    <span className="font-medium text-palette-cream">{websiteParam}</span>
                  </span>
                  <span>{t('boostWebsiteSuffix')}</span>
                </span>
              ) : (
                // Default message
                isSignUp 
                  ? t('createAccount')
                  : t('signIn')
              )}
            </p>
          </div>
        </div>

        <Card className="w-full border-palette-cream/10 bg-[#2a2a2a] shadow-xl">
          <CardHeader className="space-y-3 pb-6">
            <CardTitle className="text-2xl font-bold text-center text-palette-cream">
              {isSignUp ? t('createAccountTitle') : t('signInTitle')}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {showVerificationBanner && (
              <Alert className={verificationSent ? "border-green-500 bg-green-500/10" : "border-[#ff6d1f] bg-[#ff6d1f]/10"}>
                {verificationSent ? (
                  <>
                    <div className="flex items-center gap-2 text-green-500">
                      <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                      </svg>
                    </div>
                    <AlertDescription className="text-palette-cream">
                      <p className="font-medium mb-1 text-green-500">Verification Email Sent!</p>
                      <p className="text-sm text-palette-cream/80">
                        We&apos;ve sent a new verification email to <strong>{verificationEmail}</strong>. Please check your inbox and click the verification link.
                      </p>
                      <p className="text-xs text-palette-cream/60 mt-2">
                        To resend again, please sign in with your email and password.
                      </p>
                    </AlertDescription>
                  </>
                ) : (
                  <>
                    <Mail className="h-4 w-4 text-[#ff6d1f]" />
                    <AlertDescription className="text-palette-cream flex items-start justify-between gap-3">
                      <div className="flex-1">
                        <p className="font-medium mb-1">{tVerifyEmail('title')}</p>
                        <p className="text-sm text-palette-cream/80">
                          {tVerifyEmail('content1')} <strong>{verificationEmail}</strong>. {tVerifyEmail('content2')}
                        </p>
                      </div>
                      <div className="flex gap-2 flex-shrink-0">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={handleResendVerification}
                          disabled={sendingVerification || verificationSent}
                          className="border-[#ff6d1f] text-[#ff6d1f] hover:bg-[#ff6d1f] hover:text-white h-8 text-xs"
                        >
                          {sendingVerification && <Loader2 className="w-3 h-3 mr-1 animate-spin" />}
                          {tVerifyEmail('resendEmail')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setShowVerificationBanner(false)}
                          className="h-8 w-8 p-0 text-palette-cream/60 hover:text-palette-cream hover:bg-palette-cream/10"
                        >
                          ×
                        </Button>
                      </div>
                    </AlertDescription>
                  </>
                )}
              </Alert>
            )}

            <form onSubmit={handleSubmit} className="space-y-5">
              {isSignUp && (
                <div className="space-y-2">
                  <Label htmlFor="displayName" className="flex items-center gap-2 text-palette-cream font-medium">
                    <User className="w-4 h-4 text-palette-cream" />
                    {t('fullName')}
                  </Label>
                  <Input
                    id="displayName"
                    name="displayName"
                    type="text"
                    placeholder={t('fullNamePlaceholder')}
                    value={formData.displayName}
                    onChange={handleInputChange}
                    disabled={loading}
                    className="border-palette-cream/10 bg-[#222222] text-palette-cream focus:border-[#ff6d1f] focus:ring-[#ff6d1f]/20 h-11 transition-colors placeholder:text-gray-500"
                  />
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="email" className="flex items-center gap-2 text-palette-cream font-medium">
                  <Mail className="w-4 h-4 text-palette-cream" />
                  {t('email')}
                </Label>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  autoComplete={isSignUp ? "email" : "username"}
                  placeholder={t('emailPlaceholder')}
                  value={formData.email}
                  onChange={handleInputChange}
                  required
                  disabled={loading}
                  className="border-palette-cream/10 bg-[#222222] text-palette-cream focus:border-[#ff6d1f] focus:ring-[#ff6d1f]/20 h-11 transition-colors placeholder:text-gray-500"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label htmlFor="password" className="flex items-center gap-2 text-palette-cream font-medium">
                    <Lock className="w-4 h-4 text-palette-cream" />
                    {t('password')}
                  </Label>
                  {!isSignUp && (
                    <Button
                      type="button"
                      variant="link"
                      onClick={() => setShowPasswordReset(true)}
                      disabled={loading}
                      className="p-0 h-auto text-sm text-palette-cream hover:text-palette-cream/80 font-medium"
                    >
                      {t('forgotPassword')}
                    </Button>
                  )}
                </div>
                <Input
                  id="password"
                  name="password"
                  type="password"
                  autoComplete={isSignUp ? "new-password" : "current-password"}
                  placeholder={t('passwordPlaceholder')}
                  value={formData.password}
                  onChange={handleInputChange}
                  required
                  disabled={loading}
                  minLength={6}
                  className="border-palette-cream/10 bg-[#222222] text-palette-cream focus:border-[#ff6d1f] focus:ring-[#ff6d1f]/20 h-11 transition-colors placeholder:text-gray-500"
                />
              </div>

              {isSignUp && (
                <div className="space-y-2">
                  <Label htmlFor="confirmPassword" className="flex items-center gap-2 text-palette-cream font-medium">
                    <Lock className="w-4 h-4 text-palette-cream" />
                    {t('confirmPassword')}
                  </Label>
                  <Input
                    id="confirmPassword"
                    name="confirmPassword"
                    type="password"
                    autoComplete="new-password"
                    placeholder={t('confirmPasswordPlaceholder')}
                    value={formData.confirmPassword}
                    onChange={handleInputChange}
                    required
                    disabled={loading}
                    minLength={6}
                    className="border-palette-cream/10 bg-[#222222] text-palette-cream focus:border-[#ff6d1f] focus:ring-[#ff6d1f]/20 h-11 transition-colors placeholder:text-gray-500"
                  />
                  {formData.password && formData.confirmPassword && 
                   formData.password !== formData.confirmPassword && (
                    <p className="text-sm text-red-500 flex items-center gap-1 mt-1">
                      <span>⚠</span> {t('passwordsDoNotMatch')}
                    </p>
                  )}
                </div>
              )}

              <Button
                type="submit"
                className="w-full bg-[#ff6d1f] text-white hover:bg-[#ff6d1f]/90 font-semibold h-11 shadow-md hover:shadow-lg transition-all mt-6"
                disabled={loading || (isSignUp && formData.password !== formData.confirmPassword)}
              >
                {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                {isSignUp ? t('createAccountButton') : t('signInButton')}
              </Button>
            </form>

            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <Separator className="w-full bg-palette-cream/10" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-[#2a2a2a] px-3 text-palette-cream/60 font-medium">
                  {t('orContinueWith')}
                </span>
              </div>
            </div>

            <Button
              variant="outline"
              onClick={handleGoogleAuth}
              disabled={loading}
              className="w-full border-palette-cream/10 bg-[#2a2a2a] text-palette-cream hover:bg-[#2a2a2a]/80 hover:text-palette-cream h-11 shadow-sm hover:shadow transition-all"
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
              {t('continueWithGoogle')}
            </Button>

            <div className="text-center text-sm pt-4">
              <span className="text-palette-cream/60">
                {isSignUp ? t('alreadyHaveAccount') : t('dontHaveAccount')}
              </span>{' '}
              <Button
                variant="link"
                onClick={toggleMode}
                disabled={loading}
                className="p-0 h-auto text-palette-cream hover:text-palette-cream/80 font-semibold"
              >
                {isSignUp ? t('signInLink') : t('signUpLink')}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Password Reset Dialog */}
        <Dialog open={showPasswordReset} onOpenChange={setShowPasswordReset}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{tResetPassword('title')}</DialogTitle>
              <DialogDescription>
                {resetSuccess
                  ? tResetPassword('successDescription')
                  : tResetPassword('description')}
              </DialogDescription>
            </DialogHeader>
            {resetSuccess ? (
              <div className="space-y-4">
                <p className="text-palette-cream/70 text-center">
                  {tResetPassword('successDescription')}
                </p>
                <Button
                  onClick={handleClosePasswordReset}
                  className="w-full bg-[#ff6d1f] text-white hover:bg-[#ff6d1f]/90"
                >
                  {tResetPassword('close')}
                </Button>
              </div>
            ) : (
              <form onSubmit={handlePasswordReset} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="resetEmail" className="flex items-center gap-2 text-palette-cream font-medium">
                    <Mail className="w-4 h-4 text-palette-cream" />
                    {t('email')}
                  </Label>
                  <Input
                    id="resetEmail"
                    type="email"
                    placeholder={tResetPassword('emailPlaceholder')}
                    value={resetEmail}
                    onChange={(e) => {
                      setResetEmail(e.target.value);
                    }}
                    required
                    disabled={resetLoading}
                    className="border-palette-cream/10 bg-[#222222] text-palette-cream focus:border-[#ff6d1f] focus:ring-[#ff6d1f]/20 h-11 placeholder:text-gray-500"
                  />
                </div>
                <div className="flex gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleClosePasswordReset}
                    disabled={resetLoading}
                    className="flex-1 border-palette-cream/10 text-palette-cream hover:bg-[#2a2a2a] hover:text-palette-cream"
                  >
                    {tResetPassword('cancel')}
                  </Button>
                  <Button
                    type="submit"
                    disabled={resetLoading}
                    className="flex-1 bg-[#ff6d1f] text-white hover:bg-[#ff6d1f]/90"
                  >
                    {resetLoading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                    {tResetPassword('sendResetLink')}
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
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [justSignedUp, setJustSignedUp] = useState(false);
  const [signupEmail, setSignupEmail] = useState('');
  const [showVerificationBanner, setShowVerificationBanner] = useState(false);
  const tVerifyEmail = useTranslations('login.verifyEmail');
  const toastShownRef = useRef(false);
  
  // #region agent log
  useEffect(() => {
    fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:PARENT-MOUNT',message:'AuthPageContent MOUNTED',data:{hasUser:!!user,userEmail:user?.email,userVerified:user?.emailVerified,loading,showVerificationBanner},timestamp:Date.now(),sessionId:'debug-session',runId:'stale-state',hypothesisId:'J'})}).catch(()=>{});
  }, [user, loading, showVerificationBanner]);
  // #endregion
  
  // Refresh auth state when tab becomes visible (handles stale state from other tabs)
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible' && user) {
        // #region agent log
        fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:730',message:'Tab became visible - refreshing auth state',data:{userEmail:user.email,emailVerified:user.emailVerified},timestamp:Date.now(),sessionId:'debug-session',runId:'stale-state',hypothesisId:'K'})}).catch(()=>{});
        // #endregion
        
        // Reload the user to get fresh emailVerified status
        try {
          await user.reload();
          
          // #region agent log
          fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:738',message:'After user.reload()',data:{emailVerified:user.emailVerified},timestamp:Date.now(),sessionId:'debug-session',runId:'stale-state',hypothesisId:'K'})}).catch(()=>{});
          // #endregion
          
          // If user is now verified, hide the banner
          if (user.emailVerified && showVerificationBanner) {
            setShowVerificationBanner(false);
          }
        } catch (error) {
          console.error('Failed to reload user:', error);
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [user, showVerificationBanner]);

  useEffect(() => {
    // Wait for auth to finish loading before redirecting
    if (loading) {
      console.log('[Login] Auth loading...');
      return;
    }
    
    console.log('[Login] Auth state:', { 
      hasUser: !!user, 
      hasUserProfile: !!userProfile, 
      userProfileUndefined: userProfile === undefined,
      emailVerified: user?.emailVerified,
      paymentMethodCollected: userProfile?.paymentMethodCollected
    });
    
    // Handle email verification success callback
    const verified = searchParams.get('verified');
    if (verified === 'true' && user) {
      // Reload user to get latest emailVerified status
      user.reload().then(() => {
        console.log('✅ Email verification confirmed');
      });
    }
    
    // #region agent log
    fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:734',message:'useEffect triggered - checking user',data:{hasUser:!!user,userEmail:user?.email,userEmailVerified:user?.emailVerified,userProfileStatus:userProfile===undefined?'undefined':userProfile===null?'null':'exists',loading},timestamp:Date.now(),sessionId:'debug-session',runId:'verify-test2',hypothesisId:'G'})}).catch(()=>{});
    // #endregion
    
    if (user) {
      // #region agent log
      fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:588',message:'User exists - checking verification',data:{email:user.email,emailVerified:user.emailVerified,providerData:user.providerData.map(p=>p.providerId)},timestamp:Date.now(),sessionId:'debug-session',runId:'verify-test2',hypothesisId:'F'})}).catch(()=>{});
      // #endregion
      // For email/password signups, require email verification before redirecting
      // Google OAuth emails are automatically verified by Firebase
      const isEmailPasswordUser = user.providerData.some(
        provider => provider.providerId === 'password'
      );
      // #region agent log
      fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:595',message:'Checked provider type',data:{isEmailPasswordUser:isEmailPasswordUser,emailVerified:user.emailVerified},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'A'})}).catch(()=>{});
      // #endregion
      
      if (isEmailPasswordUser && !user.emailVerified) {
        // #region agent log
        fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:598',message:'Email NOT verified - blocking redirect',data:{email:user.email},timestamp:Date.now(),sessionId:'debug-session',runId:'verify-test',hypothesisId:'A'})}).catch(()=>{});
        // #endregion
        console.log('[Login] Email not verified, showing verification screen');
        // Show verification banner
        setShowVerificationBanner(true);
        // Don't redirect - show verification notice instead
        return;
      }
      
      // #region agent log
      fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:603',message:'Email IS VERIFIED - checking userProfile',data:{userProfileStatus:userProfile===undefined?'undefined':userProfile===null?'null':'exists',email:user.email,emailVerified:user.emailVerified},timestamp:Date.now(),sessionId:'debug-session',runId:'verify-test',hypothesisId:'C'})}).catch(()=>{});
      // #endregion
      // Wait for userProfile to load before redirecting
      // This prevents redirect loops when userProfile is still undefined
      if (userProfile === undefined) {
        // #region agent log
        fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:735',message:'Waiting for userProfile - STUCK HERE?',data:{email:user.email,emailVerified:user.emailVerified},timestamp:Date.now(),sessionId:'debug-session',runId:'verify-test',hypothesisId:'C'})}).catch(()=>{});
        // #endregion
        console.log('[Login] Waiting for userProfile to load...');
        return;
      }
      
      // #region agent log
      fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:743',message:'UserProfile loaded - deciding redirect',data:{hasProfile:!!userProfile,paymentMethodCollected:userProfile?.paymentMethodCollected,email:user.email},timestamp:Date.now(),sessionId:'debug-session',runId:'verify-test',hypothesisId:'B'})}).catch(()=>{});
      // #endregion
      
      // Check if there's a return URL from the search params
      const returnUrl = searchParams.get('returnUrl');
      const websiteParam = searchParams.get('website');
      
      if (returnUrl) {
        console.log('[Login] Redirecting to return URL:', returnUrl);
        // Decode and redirect to the return URL, preserving website param if present
        const decodedUrl = decodeURIComponent(returnUrl);
        if (websiteParam) {
          const separator = decodedUrl.includes('?') ? '&' : '?';
          router.push(`${decodedUrl}${separator}website=${encodeURIComponent(websiteParam)}`);
        } else {
          router.push(decodedUrl);
        }
      } else {
        // #region agent log
        fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:623',message:'No returnUrl - checking onboarding status',data:{paymentMethodCollected:userProfile?.paymentMethodCollected},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'D'})}).catch(()=>{});
        // #endregion
        // Check if onboarding is completed
        // Onboarding is considered complete when paymentMethodCollected is true
        // (This is consistent with OnboardingGuard and PaymentGuard)
        if (!userProfile?.paymentMethodCollected) {
          // #region agent log
          fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:627',message:'Redirecting to onboarding',data:{email:user.email,emailVerified:user.emailVerified},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'D'})}).catch(()=>{});
          // #endregion
          console.log('[Login] Redirecting to onboarding');
          // User hasn't completed onboarding, redirect there with website param if present
          if (websiteParam) {
            router.push(`/onboarding?website=${encodeURIComponent(websiteParam)}`);
          } else {
            router.push('/onboarding');
          }
        } else {
          // #region agent log
          fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:635',message:'Redirecting to home',data:{email:user.email,emailVerified:user.emailVerified,paymentMethodCollected:userProfile?.paymentMethodCollected},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'D'})}).catch(()=>{});
          // #endregion
          console.log('[Login] Redirecting to home');
          // User has completed onboarding, go to home (no subscription check in dev)
          router.push('/home');
        }
      }
    } else {
      // #region agent log
      fetch('http://127.0.0.1:7245/ingest/14c0cf76-0e51-4c4b-85eb-8b13b4273ff7',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'login/page.tsx:640',message:'User not verified or not logged in',data:{hasUser:false,emailVerified:null,loading:loading},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'A'})}).catch(()=>{});
      // #endregion
      console.log('[Login] No user, showing login form');
    }
  }, [user, userProfile, loading, router, searchParams]);

  // Show toast notification when user just signed up
  useEffect(() => {
    if (justSignedUp && signupEmail && !toastShownRef.current) {
      toast.success(`Account created! Check ${signupEmail} to verify your account.`);
      toastShownRef.current = true;
    }
    
    // Reset toast flag when user is no longer in signup state
    if (!justSignedUp) {
      toastShownRef.current = false;
    }
  }, [justSignedUp, signupEmail]);

  // Show loading while auth is initializing
  // Only show redirecting if we have both user and userProfile loaded
  if (loading) {
    return <BrandedLoading message={tVerifyEmail('redirecting')} />;
  }
  
  // Show redirecting only if user is verified AND we have userProfile loaded
  // This prevents showing "Redirecting..." when userProfile is still loading
  if (user && user.emailVerified && userProfile !== undefined) {
    // The useEffect will handle the redirect, just show loading state
    return <BrandedLoading message={tVerifyEmail('redirecting')} />;
  }

  // If user is logged in but email is not verified, show login form with toast
  // (The toast will be shown by the useEffect above)
  // For justSignedUp case, we also show the login form (user was signed out after signup)

  return <AuthForm 
    onSignupSuccess={(email: string) => {
      setJustSignedUp(true);
      setSignupEmail(email);
    }} 
    initialShowBanner={showVerificationBanner}
    initialEmail={user?.email || ''}
  />;
}

export default function AuthPage() {
  return (
    <Suspense fallback={<BrandedLoading />}>
      <AuthPageContent />
    </Suspense>
  );
} 