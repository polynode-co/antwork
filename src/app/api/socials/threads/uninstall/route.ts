import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getAdminDb } from '@/lib/firebase-admin';

interface ParsedSignedRequest {
  algorithm: string;
  expires: number;
  issued_at: number;
  user_id: string;
}

/**
 * Threads Uninstall Callback
 * Handles when users uninstall the app from their Threads account
 * This is different from data deletion - it's for app uninstallation
 */
export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const signedRequest = formData.get('signed_request') as string;

    if (!signedRequest) {
      return NextResponse.json(
        { error: 'Missing signed_request parameter' },
        { status: 400 }
      );
    }

    // Parse and validate the signed request
    const parsedData = parseSignedRequest(signedRequest);
    
    if (!parsedData) {
      return NextResponse.json(
        { error: 'Invalid signed request' },
        { status: 400 }
      );
    }

    const { user_id } = parsedData;

    console.log(`Threads app uninstalled by user: ${user_id}`);

    // Handle app uninstallation
    await handleAppUninstall(user_id);

    // Return success response
    return NextResponse.json({ success: true });

  } catch (error) {
    console.error('Threads uninstall callback error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

/**
 * Handle app uninstallation
 * This is different from data deletion - we might want to keep some data
 * but mark the app as uninstalled for analytics purposes
 */
async function handleAppUninstall(threadsUserId: string): Promise<void> {
  const db = getAdminDb();
  
  try {
    // Find the Threads social account
    const socialAccountQuery = await db.collection('social_accounts')
      .where('accountId', '==', threadsUserId)
      .where('platform', '==', 'threads')
      .limit(1)
      .get();

    if (socialAccountQuery.empty) {
      console.log(`No Threads social account found for uninstall: ${threadsUserId}`);
      return;
    }

    const socialAccountDoc = socialAccountQuery.docs[0];
    const ownerId = socialAccountDoc.data().ownerId;

    // Mark the social account as uninstalled (but don't delete it)
    await socialAccountDoc.ref.update({
      isActive: false,
      uninstalledAt: new Date(),
      lastSyncAt: new Date(),
    });

    // Log the uninstall event for analytics
    await db.collection('appEvents').add({
      type: 'app_uninstall',
      platform: 'threads',
      userId: ownerId,
      platformUserId: threadsUserId,
      timestamp: new Date(),
    });

    console.log(`Successfully handled Threads app uninstall for user: ${ownerId} (Threads ID: ${threadsUserId})`);

  } catch (error) {
    console.error(`Error handling Threads app uninstall for user ${threadsUserId}:`, error);
    throw error;
  }
}

/**
 * Parse Meta signed request (same format for Facebook and Threads)
 * Based on Meta's documentation: https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback
 */
function parseSignedRequest(signedRequest: string): ParsedSignedRequest | null {
  try {
    const [encodedSig, payload] = signedRequest.split('.', 2);
    
    if (!encodedSig || !payload) {
      throw new Error('Invalid signed request format');
    }

    const appSecret = process.env.THREADS_CLIENT_SECRET;
    if (!appSecret) {
      throw new Error('Threads app secret not configured');
    }

    // Decode the signature and payload
    const sig = base64UrlDecode(encodedSig);
    const data = JSON.parse(base64UrlDecode(payload).toString());

    // Verify the signature
    const expectedSig = crypto
      .createHmac('sha256', appSecret)
      .update(payload)
      .digest();

    if (!crypto.timingSafeEqual(sig, expectedSig)) {
      console.error('Bad Signed JSON signature!');
      return null;
    }

    return data as ParsedSignedRequest;

  } catch (error) {
    console.error('Error parsing signed request:', error);
    return null;
  }
}

/**
 * Decode base64 URL-safe encoded string
 */
function base64UrlDecode(input: string): Buffer {
  // Convert URL-safe base64 to standard base64
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  
  // Add padding if needed
  const padded = base64 + '='.repeat((4 - base64.length % 4) % 4);
  
  return Buffer.from(padded, 'base64');
}
