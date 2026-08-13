'use client';

import { useState, useEffect, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { useRouter } from '@/i18n/routing';
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Loader2, Lock, Eye, EyeOff } from 'lucide-react';
import { BrandedLoading } from '@/components/ui/branded-loading';
import { useTranslations } from 'next-intl';

function ResetPasswordPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const t = useTranslations('common');
  const [code, setCode] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const verificationAttemptedRef = useRef(false);

  useEffect(() => {
    // Prevent multiple verification attempts
    if (verificationAttemptedRef.current) {
      return;
    }
    
    // Extract action code from URL
    const actionCode = searchParams?.get('oobCode');
    const mode = searchParams?.get('mode');

    if (!actionCode || mode !== 'resetPassword') {
      setError('Invalid or missing reset link. Please request a new password reset.');
      setLoading(false);
      return;
    }
    
    // Mark that we're attempting verification
    verificationAttemptedRef.current = true;

    // Verify the password reset code and get the email
    verifyPasswordResetCode(auth, actionCode)
      .then((email) => {
        setCode(actionCode);
        setEmail(email);
        setLoading(false);
      })
      // error-reporting: log-only — an expired or reused reset link is an expected
      // outcome, shown to the user
      .catch((error) => {
        console.error('Error verifying password reset code:', error);
        setError('This password reset link is invalid or has expired. Please request a new one.');
        setLoading(false);
      });
  }, [searchParams]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    // Validation
    if (!newPassword) {
      setError('Please enter a new password');
      return;
    }

    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters long');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    if (!code) {
      setError('Invalid reset code');
      return;
    }

    try {
      setResetting(true);
      await confirmPasswordReset(auth, code, newPassword);
      setSuccess(true);
      
      // Redirect to login after 2 seconds
      setTimeout(() => {
        router.push('/login?reset=success');
      }, 2000);
    } catch (error: unknown) {
      // error-reporting: log-only — the branches below map Firebase codes
      // (expired-action-code, weak-password) to specific messages. An expired
      // or reused reset link is a user-facing outcome, not a defect.
      console.error('Error resetting password:', error);
      if (error && typeof error === 'object' && 'code' in error) {
        const firebaseError = error as { code: string };
        if (firebaseError.code === 'auth/expired-action-code') {
          setError('This password reset link has expired. Please request a new one.');
        } else if (firebaseError.code === 'auth/invalid-action-code') {
          setError('This password reset link is invalid. Please request a new one.');
        } else if (firebaseError.code === 'auth/weak-password') {
          setError('Password is too weak. Please choose a stronger password.');
        } else {
          setError('Failed to reset password. Please try again.');
        }
      } else {
        setError('Failed to reset password. Please try again.');
      }
    } finally {
      setResetting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center">
        <BrandedLoading message={t('verifyingResetLink')} />
      </div>
    );
  }

  if (error && !code) {
    return (
      <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-[#E5E2DC] bg-[#FAF7F1] shadow-xl">
          <CardHeader className="space-y-3 pb-6">
            <CardTitle className="text-2xl font-bold text-center text-[#1A1A1A]">
              Invalid Reset Link
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <Alert variant="destructive">
              <AlertDescription className="text-[#1A1A1A]">{error}</AlertDescription>
            </Alert>
            <Button
              onClick={() => router.push('/login')}
              className="w-full bg-palette-orange text-white hover:bg-palette-orange/90"
            >
              Back to Login
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (success) {
    return (
      <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-[#E5E2DC] bg-[#FAF7F1] shadow-xl">
          <CardHeader className="space-y-3 pb-6">
            <CardTitle className="text-2xl font-bold text-center text-[#1A1A1A]">
              Password Reset Successful! ✅
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <Alert>
              <AlertDescription className="text-green-400">
                Your password has been reset successfully. Redirecting to login...
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FDFCF9] flex items-center justify-center p-4">
      <Card className="w-full max-w-md border-[#E5E2DC] bg-[#FAF7F1] shadow-xl">
        <CardHeader className="space-y-3 pb-6">
          <div className="flex justify-center mb-4">
            <div className="w-16 h-16 bg-palette-orange/20 rounded-full flex items-center justify-center">
              <Lock className="w-8 h-8 text-palette-orange" />
            </div>
          </div>
          <CardTitle className="text-2xl font-bold text-center text-[#1A1A1A]">
            Reset Your Password
          </CardTitle>
          {email && (
            <p className="text-center text-[#1A1A1A]/70 text-sm">
              Enter a new password for <strong>{email}</strong>
            </p>
          )}
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription className="text-[#1A1A1A]">{error}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-2">
              <Label htmlFor="newPassword" className="flex items-center gap-2 text-[#1A1A1A] font-medium">
                <Lock className="w-4 h-4 text-palette-orange" />
                New Password
              </Label>
              <div className="relative">
                <Input
                  id="newPassword"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Enter new password"
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setError(null);
                  }}
                  required
                  disabled={resetting}
                  className="border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] focus:border-palette-orange focus:ring-palette-orange/20 h-11 pr-10 transition-colors placeholder:text-gray-500"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#1A1A1A]/60 hover:text-[#1A1A1A]"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="confirmPassword" className="flex items-center gap-2 text-[#1A1A1A] font-medium">
                <Lock className="w-4 h-4 text-palette-orange" />
                Confirm Password
              </Label>
              <div className="relative">
                <Input
                  id="confirmPassword"
                  type={showConfirmPassword ? 'text' : 'password'}
                  placeholder="Confirm new password"
                  value={confirmPassword}
                  onChange={(e) => {
                    setConfirmPassword(e.target.value);
                    setError(null);
                  }}
                  required
                  disabled={resetting}
                  className="border-[#E5E2DC] bg-[#FDFCF9] text-[#1A1A1A] focus:border-palette-orange focus:ring-palette-orange/20 h-11 pr-10 transition-colors placeholder:text-gray-500"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#1A1A1A]/60 hover:text-[#1A1A1A]"
                >
                  {showConfirmPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <Button
              type="submit"
              disabled={resetting}
              className="w-full bg-palette-orange text-white hover:bg-palette-orange/90 h-11"
            >
              {resetting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Reset Password
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => router.push('/login')}
              disabled={resetting}
              className="w-full border-[#E5E2DC] bg-[#FAF7F1] text-[#1A1A1A] hover:bg-[#FAF7F1]/80 hover:text-[#1A1A1A]"
            >
              Back to Login
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function ResetPasswordPageFallback() {
  const t = useTranslations('common');
  return <BrandedLoading message={t('loading')} />;
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<ResetPasswordPageFallback />}>
      <ResetPasswordPageContent />
    </Suspense>
  );
}

