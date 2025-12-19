'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Loader2, Lock, Eye, EyeOff } from 'lucide-react';
import { BrandedLoading } from '@/components/ui/branded-loading';

function ResetPasswordPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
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

  useEffect(() => {
    // Extract action code from URL
    const actionCode = searchParams?.get('oobCode');
    const mode = searchParams?.get('mode');

    if (!actionCode || mode !== 'resetPassword') {
      setError('Invalid or missing reset link. Please request a new password reset.');
      setLoading(false);
      return;
    }

    // Verify the password reset code and get the email
    verifyPasswordResetCode(auth, actionCode)
      .then((email) => {
        setCode(actionCode);
        setEmail(email);
        setLoading(false);
      })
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
      <div className="min-h-screen bg-palette-cream flex items-center justify-center">
        <BrandedLoading message="Verifying reset link..." />
      </div>
    );
  }

  if (error && !code) {
    return (
      <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-gray-200 bg-white shadow-xl">
          <CardHeader className="space-y-3 pb-6">
            <CardTitle className="text-2xl font-bold text-center text-palette-navy">
              Invalid Reset Link
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
            <Button
              onClick={() => router.push('/login')}
              className="w-full bg-palette-navy text-white hover:bg-palette-navy/90"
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
      <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4">
        <Card className="w-full max-w-md border-gray-200 bg-white shadow-xl">
          <CardHeader className="space-y-3 pb-6">
            <CardTitle className="text-2xl font-bold text-center text-palette-navy">
              Password Reset Successful! ✅
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            <Alert>
              <AlertDescription className="text-green-600">
                Your password has been reset successfully. Redirecting to login...
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-palette-cream flex items-center justify-center p-4">
      <Card className="w-full max-w-md border-gray-200 bg-white shadow-xl">
        <CardHeader className="space-y-3 pb-6">
          <div className="flex justify-center mb-4">
            <div className="w-16 h-16 bg-palette-gold/20 rounded-full flex items-center justify-center">
              <Lock className="w-8 h-8 text-palette-gold" />
            </div>
          </div>
          <CardTitle className="text-2xl font-bold text-center text-palette-navy">
            Reset Your Password
          </CardTitle>
          {email && (
            <p className="text-center text-palette-navy/70 text-sm">
              Enter a new password for <strong>{email}</strong>
            </p>
          )}
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-2">
              <Label htmlFor="newPassword" className="flex items-center gap-2 text-palette-navy font-medium">
                <Lock className="w-4 h-4 text-palette-gold" />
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
                  className="border-gray-200 focus:border-palette-gold focus:ring-palette-gold/20 h-11 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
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
              <Label htmlFor="confirmPassword" className="flex items-center gap-2 text-palette-navy font-medium">
                <Lock className="w-4 h-4 text-palette-gold" />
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
                  className="border-gray-200 focus:border-palette-gold focus:ring-palette-gold/20 h-11 pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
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
              className="w-full bg-palette-navy text-white hover:bg-palette-navy/90 h-11"
            >
              {resetting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Reset Password
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => router.push('/login')}
              disabled={resetting}
              className="w-full border-gray-200 hover:text-foreground"
            >
              Back to Login
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<BrandedLoading message="Loading..." />}>
      <ResetPasswordPageContent />
    </Suspense>
  );
}

