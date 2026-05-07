'use client'

import React, { useState, useEffect, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter, Link } from '@/i18n/routing';
import Image from 'next/image';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Mail, Loader2, ExternalLink, ArrowRight } from 'lucide-react';
import { AntworkLogo } from '@/components/ui/antwork-logo';
import { useAuth } from '@/components/auth/auth-context';
import { BrandedLoading } from '@/components/ui/branded-loading';

/**
 * Detect if the user is in an in-app browser (WebView) where Google OAuth is blocked.
 * Returns the name of the host app if detected, or null if in a normal browser.
 */
function getInAppBrowser(): string | null {
  if (typeof navigator === 'undefined') return null;
  const ua = navigator.userAgent || '';
  // Instagram, Facebook, Threads, TikTok, WhatsApp, LinkedIn, Twitter, Snapchat, Pinterest, Line, WeChat
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook';
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/Threads/i.test(ua)) return 'Threads';
  if (/Musical_ly|TikTok|BytedanceWebview/i.test(ua)) return 'TikTok';
  if (/LinkedIn/i.test(ua)) return 'LinkedIn';
  if (/Twitter|X-Twitter/i.test(ua)) return 'X';
  if (/Snapchat/i.test(ua)) return 'Snapchat';
  if (/Pinterest/i.test(ua)) return 'Pinterest';
  if (/Line\//i.test(ua)) return 'LINE';
  if (/MicroMessenger/i.test(ua)) return 'WeChat';
  // Generic WebView detection (Android WebView or iOS WKWebView without Safari)
  if (/wv\)|WebView/i.test(ua)) return 'app';
  // WhatsApp doesn't always set a custom UA but uses an embedded Safari/Chrome
  // Detect via missing "Safari" in iOS UA (most in-app browsers strip it)
  if (/iPhone|iPad/.test(ua) && !/Safari/i.test(ua)) return 'app';
  return null;
}

function getDefaultBrowser(): string {
  if (typeof navigator === 'undefined') return 'browser';
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'Safari';
  return 'Chrome';
}
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useTranslations } from 'next-intl';
import { toast } from 'sonner';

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
    case 'auth/account-exists-with-different-credential':
      return t('accountExistsWithDifferentCredential');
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

  const { signIn, signUp, signInWithGoogle, signInWithGithub, resetPassword, sendVerificationEmail } = useAuth();
  const searchParams = useSearchParams();
  const router = useRouter();

  // Detect in-app browser (WebView) where Google OAuth is blocked
  const [inAppBrowser, setInAppBrowser] = useState<string | null>(null);
  // Track last used auth provider
  const [lastProvider, setLastProvider] = useState<string | null>(null);
  useEffect(() => {
    setInAppBrowser(getInAppBrowser());
    setLastProvider(localStorage.getItem('antwork_last_auth_provider'));
  }, []);

  // Get the website from URL params
  const websiteParam = searchParams?.get('website');

  // Check for error or success in URL params
  useEffect(() => {
    const errorParam = searchParams?.get('error');
    const resetParam = searchParams?.get('reset');
    const mode = searchParams?.get('mode');
    const oobCode = searchParams?.get('oobCode');

    if (errorParam === 'not-authorized') {
      toast.error(tErrors('notAuthorized'));
    }

    if (resetParam === 'success') {
      toast.success(tResetPassword('successMessage'));
    }

    // Handle password reset from Firebase redirect - redirect to dedicated reset page
    if (mode === 'resetPassword' && oobCode) {
      // Preserve all query params and redirect to reset-password page
      const params = new URLSearchParams(window.location.search);
      const targetUrl = `/reset-password?${params.toString()}`;
      router.push(targetUrl);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Handle signup success - call parent callback
  const handleSignupSuccess = (email: string) => {
    toast.success(t('hardcoded.accountCreated'));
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
        await signIn(formData.email, formData.password);
        localStorage.setItem('antwork_last_auth_provider', 'email');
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
            // Check if it's an email verification error
            if (error.message.includes('verify your email')) {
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
      localStorage.setItem('antwork_last_auth_provider', 'google');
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

  const handleGithubAuth = async () => {
    try {
      setLoading(true);
      await signInWithGithub();
      localStorage.setItem('antwork_last_auth_provider', 'github');
    } catch (error: unknown) {
      let errorMessage: string;
      const firebaseError = error as { code?: string; message?: string };
      if (firebaseError.code) {
        errorMessage = getAuthErrorMessage(firebaseError.code, tErrors);
      } else if (error instanceof Error && error.message) {
        const codeMatch = error.message.match(/\(auth\/([^)]+)\)/);
        if (codeMatch) {
          errorMessage = getAuthErrorMessage(`auth/${codeMatch[1]}`, tErrors);
        } else {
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
    <div className="min-h-svh bg-[#FDFCF9] flex flex-col items-center justify-center px-4 py-10 overflow-auto">
      <div className="w-full max-w-md space-y-8">
        {/* Header */}
        <div className="flex flex-col items-center gap-5">
          <Link href="/" aria-label="Antwork home" className="hover:opacity-80 transition-opacity">
            <AntworkLogo size="lg" />
          </Link>
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="flex items-center justify-center gap-2.5">
              <span className="w-6 h-px bg-[#FF6D1F]" />
              <span className="font-sans text-[11px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
                {isSignUp ? t('createAccount') : t('signIn')}
              </span>
              <span className="w-6 h-px bg-[#FF6D1F]" />
            </div>
            <h1 className="font-playfair text-[32px] md:text-[36px] font-semibold text-[#1A1A1A] tracking-[-0.02em] leading-[1.1]">
              {isSignUp ? t('createAccountTitle') : t('signInTitle')}
            </h1>
            <p className="font-sans text-[13px] text-[#777777] leading-[1.55]">
              {websiteParam ? (
                <span className="flex items-center justify-center gap-2 flex-wrap">
                  <span>{t('boostWebsitePrefix')}</span>
                  <span className="inline-flex items-center gap-1.5 bg-[#FAF7F1] px-3 py-1 border border-[#E5E2DC]">
                    <Image
                      src={`https://www.google.com/s2/favicons?domain=${websiteParam}&sz=32`}
                      alt=""
                      width={16}
                      height={16}
                      className="flex-shrink-0"
                      unoptimized
                    />
                    <span className="font-medium text-[#1A1A1A]">{websiteParam}</span>
                  </span>
                  <span>{t('boostWebsiteSuffix')}</span>
                </span>
              ) : (
                isSignUp ? t('createAccount') : t('signIn')
              )}
            </p>
          </div>
        </div>

        {/* Form Card */}
        <div className="border border-[#E5E2DC] bg-[#FAF7F1] p-6 space-y-6">
          {/* Verification Banner */}
          {showVerificationBanner && (
            verificationSent ? (
              <div className="border border-[#BBE3C9] bg-[#F1F8F4] p-4 flex items-start gap-3">
                <svg className="h-4 w-4 text-[#16A34A] mt-0.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <div className="flex-1">
                  <p className="font-sans text-[13px] font-semibold text-[#16A34A] mb-1">{t('hardcoded.verificationSent')}</p>
                  <p className="font-sans text-[12.5px] text-[#1A1A1A] leading-[1.55]">
                    {t('hardcoded.verificationDesc')} <strong>{verificationEmail}</strong>.
                  </p>
                  <p className="font-sans text-[11.5px] text-[#777777] mt-2 leading-[1.5]">
                    {t('hardcoded.verificationResend')}
                  </p>
                </div>
              </div>
            ) : (
              <div className="border border-[#F7D6C1] bg-[#FFF7F2] p-4 flex items-start gap-3">
                <Mail className="h-4 w-4 text-[#FF6D1F] mt-0.5 shrink-0" />
                <div className="flex-1 flex flex-col sm:flex-row sm:items-start gap-3">
                  <div className="flex-1">
                    <p className="font-sans text-[13px] font-semibold text-[#1A1A1A] mb-1">{tVerifyEmail('title')}</p>
                    <p className="font-sans text-[12.5px] text-[#555555] leading-[1.55]">
                      {tVerifyEmail('content1')} <strong className="text-[#1A1A1A]">{verificationEmail}</strong>. {tVerifyEmail('content2')}
                    </p>
                  </div>
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleResendVerification}
                      disabled={sendingVerification || verificationSent}
                      className="inline-flex items-center justify-center gap-1.5 px-3 h-8 border border-[#FF6D1F] text-[#FF6D1F] hover:bg-[#FF6D1F] hover:text-[#FDFCF9] font-sans text-[11.5px] font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {sendingVerification && <Loader2 className="w-3 h-3 animate-spin" />}
                      {tVerifyEmail('resendEmail')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowVerificationBanner(false)}
                      className="h-8 w-8 inline-flex items-center justify-center text-[#777777] hover:text-[#1A1A1A] hover:bg-[#FAF7F1] transition-colors"
                      aria-label="Dismiss"
                    >
                      ×
                    </button>
                  </div>
                </div>
              </div>
            )
          )}

          {/* OAuth Buttons */}
          {inAppBrowser ? (
            <div className="border border-[#F7D6C1] bg-[#FFF7F2] p-4 space-y-3">
              <p className="font-sans text-[13px] text-[#1A1A1A] leading-[1.55]">
                {t('inAppBrowserDescription', { browser: getDefaultBrowser() })}
              </p>
              <button
                type="button"
                onClick={() => {
                  const url = window.location.href;
                  const opened = window.open(url, '_system');
                  if (!opened) {
                    window.open(url, '_blank');
                  }
                }}
                className="w-full inline-flex items-center justify-center gap-2 h-11 bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] font-sans text-[14px] font-semibold transition-colors"
              >
                <ExternalLink className="w-4 h-4" />
                {t('openInBrowser', { browser: getDefaultBrowser() })}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative">
                <Button
                  variant="outline"
                  onClick={handleGoogleAuth}
                  disabled={loading}
                  className="w-full h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] hover:!bg-[#FAF7F1] hover:!border-[#1A1A1A] !rounded-none font-sans !text-sm"
                >
                  {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : (
                    <svg className="w-5 h-5 mr-3" viewBox="0 0 24 24">
                      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
                      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
                    </svg>
                  )}
                  {t('continueWithGoogle')}
                </Button>
                {lastProvider === 'google' && (
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 font-sans text-[9px] text-[#FF6D1F]">{t('lastUsed')}</span>
                )}
              </div>
              <div className="relative">
                <Button
                  variant="outline"
                  onClick={handleGithubAuth}
                  disabled={loading}
                  className="w-full h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] hover:!bg-[#FAF7F1] hover:!border-[#1A1A1A] !rounded-none font-sans !text-sm"
                >
                  <svg className="w-5 h-5 mr-3" viewBox="0 0 24 24" fill="white">
                    <path d="M12 0c-6.626 0-12 5.373-12 12 0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23.957-.266 1.983-.399 3.003-.404 1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576 4.765-1.589 8.199-6.086 8.199-11.386 0-6.627-5.373-12-12-12z"/>
                  </svg>
                  {t('hardcoded.continueWithGithub')}
                </Button>
                {lastProvider === 'github' && (
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 font-sans text-[9px] text-[#FF6D1F]">{t('lastUsed')}</span>
                )}
              </div>
            </div>
          )}

          {/* Divider */}
          <div className="flex items-center gap-4">
            <div className="flex-1 h-px bg-[#E5E2DC]" />
            <span className="font-sans text-[10px] text-[#999999] tracking-[0.18em] uppercase">{t('orContinueWith')}</span>
            <div className="flex-1 h-px bg-[#E5E2DC]" />
          </div>

          {/* Email/Password Form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            {isSignUp && (
              <div className="space-y-1.5">
                <Label htmlFor="displayName" className="text-xs font-medium text-[#777777] font-sans">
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
                  className="h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] !rounded-none focus:!border-[#FF6D1F] focus:!ring-1 focus:!ring-[#FF6D1F] !placeholder-[#999999] font-sans !text-sm"
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="email" className="text-xs font-medium text-[#777777] font-sans">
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
                className="h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] !rounded-none focus:!border-[#FF6D1F] focus:!ring-1 focus:!ring-[#FF6D1F] !placeholder-[#999999] font-sans !text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="password" className="text-xs font-medium text-[#777777] font-sans">
                  {t('password')}
                </Label>
                {!isSignUp && (
                  <button
                    type="button"
                    onClick={() => setShowPasswordReset(true)}
                    disabled={loading}
                    className="font-sans text-[11.5px] text-[#FF6D1F] hover:text-[#FF6D1F]/80 font-semibold transition-colors disabled:opacity-50"
                  >
                    {t('forgotPassword')}
                  </button>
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
                className="h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] !rounded-none focus:!border-[#FF6D1F] focus:!ring-1 focus:!ring-[#FF6D1F] !placeholder-[#999999] font-sans !text-sm"
              />
            </div>

            {isSignUp && (
              <div className="space-y-1.5">
                <Label htmlFor="confirmPassword" className="text-xs font-medium text-[#777777] font-sans">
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
                  className="h-11 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] !rounded-none focus:!border-[#FF6D1F] focus:!ring-1 focus:!ring-[#FF6D1F] !placeholder-[#999999] font-sans !text-sm"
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
              className="w-full h-11 bg-[#FF6D1F] text-[#1A1A1A] hover:bg-[#FF6D1F]/90 font-semibold !rounded-none font-sans text-sm transition-colors mt-2"
              disabled={loading || (isSignUp && formData.password !== formData.confirmPassword)}
            >
              {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <ArrowRight className="w-[18px] h-[18px] mr-2" />}
              {isSignUp ? t('createAccountButton') : t('signInButton')}
            </Button>
          </form>

          {/* Toggle sign-in / sign-up */}
          <div className="text-center text-xs font-sans">
            <span className="text-[#999999]">
              {isSignUp ? t('alreadyHaveAccount') : t('dontHaveAccount')}
            </span>{' '}
            <Button
              variant="link"
              onClick={toggleMode}
              disabled={loading}
              className="p-0 h-auto text-xs text-[#FF6D1F] hover:text-[#FF6D1F]/80 font-semibold font-sans"
            >
              {isSignUp ? t('signInLink') : t('signUpLink')}
            </Button>
          </div>
        </div>
      </div>

      {/* Password Reset Dialog */}
      <Dialog open={showPasswordReset} onOpenChange={setShowPasswordReset}>
        <DialogContent className="sm:max-w-md rounded-none border border-[#E5E2DC] bg-[#FDFCF9] dark:bg-[#FDFCF9] dark:border-[#E5E2DC] text-[#1A1A1A] dark:text-[#1A1A1A] p-0">
          <div className="flex flex-col gap-5 p-6">
            <DialogHeader className="space-y-3 text-left">
              <div className="flex items-center gap-2.5">
                <span className="w-5 h-px bg-[#FF6D1F]" />
                <span className="font-sans text-[10px] font-bold tracking-[0.25em] text-[#FF6D1F] uppercase">
                  {tResetPassword('title')}
                </span>
              </div>
              <DialogTitle className="font-playfair text-[22px] font-semibold text-[#1A1A1A] tracking-[-0.012em] leading-[1.2]">
                {tResetPassword('title')}
              </DialogTitle>
              {!resetSuccess && (
                <DialogDescription className="font-sans text-[13px] text-[#555555] leading-[1.55]">
                  {tResetPassword('description')}
                </DialogDescription>
              )}
            </DialogHeader>
            {resetSuccess ? (
              <div className="flex flex-col gap-4">
                <p className="font-sans text-[13.5px] text-[#1A1A1A] leading-[1.6]">
                  {tResetPassword('successDescription')}
                </p>
                <button
                  type="button"
                  onClick={handleClosePasswordReset}
                  className="w-full h-11 inline-flex items-center justify-center bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] font-sans text-[14px] font-semibold transition-colors"
                >
                  {tResetPassword('close')}
                </button>
              </div>
            ) : (
              <form onSubmit={handlePasswordReset} className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="resetEmail" className="font-sans text-[10px] font-bold tracking-[0.22em] text-[#777777] uppercase">
                    {t('email')}
                  </Label>
                  <div className="relative">
                    <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#777777] pointer-events-none" />
                    <Input
                      id="resetEmail"
                      type="email"
                      placeholder={tResetPassword('emailPlaceholder')}
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      required
                      disabled={resetLoading}
                      className="h-11 pl-10 !border-[#E5E2DC] !bg-[#FDFCF9] !text-[#1A1A1A] !rounded-none focus:!border-[#FF6D1F] focus:!ring-1 focus:!ring-[#FF6D1F] !placeholder-[#999999] font-sans !text-sm"
                    />
                  </div>
                </div>
                <div className="flex gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleClosePasswordReset}
                    disabled={resetLoading}
                    className="flex-1 h-11 inline-flex items-center justify-center border border-[#1A1A1A] text-[#1A1A1A] hover:bg-[#1A1A1A] hover:text-[#FDFCF9] font-sans text-[14px] font-semibold transition-colors disabled:opacity-50"
                  >
                    {tResetPassword('cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={resetLoading}
                    className="flex-1 h-11 inline-flex items-center justify-center gap-2 bg-[#1A1A1A] text-[#FDFCF9] hover:bg-[#FF6D1F] font-sans text-[14px] font-semibold transition-colors disabled:opacity-50"
                  >
                    {resetLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    {tResetPassword('sendResetLink')}
                  </button>
                </div>
              </form>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function AuthPageContent() {
  const { user, userProfile, loading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [showVerificationBanner, setShowVerificationBanner] = useState(false);
  const tVerifyEmail = useTranslations('login.verifyEmail');
  
  // Refresh auth state when tab becomes visible (handles stale state from other tabs)
  useEffect(() => {
    const handleVisibilityChange = async () => {
      if (document.visibilityState === 'visible' && user) {
        // Reload the user to get fresh emailVerified status
        try {
          await user.reload();
          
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
      emailVerified: user?.emailVerified
    });
    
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
        console.log('[Login] Email not verified, showing verification screen');
        // Show verification banner
        setShowVerificationBanner(true);
        // Don't redirect - show verification notice instead
        return;
      }
      
      // Wait for userProfile to load before redirecting
      // This prevents redirect loops when userProfile is still undefined
      if (userProfile === undefined) {
        console.log('[Login] Waiting for userProfile to load...');
        return;
      }
      
      // Check if there's a return URL from the search params
      const returnUrl = searchParams.get('returnUrl');
      const websiteParam = searchParams.get('website');
      
      if (returnUrl) {
        console.log('[Login] Redirecting to return URL:', returnUrl);
        const decodedUrl = decodeURIComponent(returnUrl);
        // Use window.location for absolute URLs (e.g. OAuth consent redirects)
        // router.push only works with relative paths
        if (decodedUrl.startsWith('http://') || decodedUrl.startsWith('https://')) {
          if (websiteParam) {
            const separator = decodedUrl.includes('?') ? '&' : '?';
            window.location.href = `${decodedUrl}${separator}website=${encodeURIComponent(websiteParam)}`;
          } else {
            window.location.href = decodedUrl;
          }
        } else {
          if (websiteParam) {
            const separator = decodedUrl.includes('?') ? '&' : '?';
            router.push(`${decodedUrl}${separator}website=${encodeURIComponent(websiteParam)}`);
          } else {
            router.push(decodedUrl);
          }
        }
      } else {
        // Redirect to /home - the auth guard will handle routing based on subscription status
        // If user has no subscription, auth guard will redirect to onboarding
        console.log('[Login] Redirecting to home (auth guard will handle subscription check)');
        if (websiteParam) {
          router.push(`/home?website=${encodeURIComponent(websiteParam)}`);
        } else {
          router.push('/home');
        }
      }
    } else {
      console.log('[Login] No user, showing login form');
    }
  }, [user, userProfile, loading, router, searchParams]);

  // Note: Toast notification for signup success is handled in AuthForm component
  // No need to show it here to avoid duplicates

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
    onSignupSuccess={() => {
      // Signup success handled in AuthForm component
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