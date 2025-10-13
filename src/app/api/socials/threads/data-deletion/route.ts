import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { FacebookDataDeletionService } from '@/services/facebook-data-deletion-service';

interface ParsedSignedRequest {
  algorithm: string;
  expires: number;
  issued_at: number;
  user_id: string;
}

/**
 * Threads Data Deletion Request Callback
 * Required by Meta's Platform Terms for apps that access user data
 * 
 * This endpoint handles requests when users remove the app or revoke data access
 * in their Threads account settings.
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

    // Generate unique confirmation code for tracking
    const confirmationCode = generateConfirmationCode(user_id);
    
    // Initiate data deletion process
    await FacebookDataDeletionService.deleteUserData(user_id, confirmationCode, 'threads');

    // Return required response format
    const response = {
      url: `${process.env.NEXT_PUBLIC_SITE_URL || 'https://antwork.io'}/data-deletion-status?id=${confirmationCode}`,
      confirmation_code: confirmationCode
    };

    return NextResponse.json(response);

  } catch (error) {
    console.error('Threads data deletion callback error:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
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

/**
 * Generate unique confirmation code for tracking deletion requests
 */
function generateConfirmationCode(userId: string): string {
  const timestamp = Date.now().toString(36);
  const random = Math.random().toString(36).substring(2, 8);
  return `threads_${userId}_${timestamp}_${random}`;
}
