import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth, getAdminDb } from '@/lib/firebase-admin';

export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json();

    if (!email || typeof email !== 'string') {
      return NextResponse.json(
        { error: 'Email is required' },
        { status: 400 }
      );
    }

    const adminAuth = getAdminAuth();
    const adminDb = getAdminDb();

    // Look up the user by email
    let userRecord;
    try {
      userRecord = await adminAuth.getUserByEmail(email);
    } catch {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    // Verify that the email is actually verified
    if (!userRecord.emailVerified) {
      return NextResponse.json(
        { error: 'Email not verified' },
        { status: 403 }
      );
    }

    // One-time gate: only allow token creation if user has no Firestore profile yet
    // Profile is created on first authenticated sign-in by onAuthStateChanged in auth-context
    const userDoc = await adminDb.collection('users').doc(userRecord.uid).get();
    if (userDoc.exists) {
      return NextResponse.json(
        { error: 'Token generation not available for this user' },
        { status: 403 }
      );
    }

    // Create a custom token for the user
    const customToken = await adminAuth.createCustomToken(userRecord.uid);

    return NextResponse.json({ customToken });
  } catch (error) {
    console.error('Error creating custom token:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
