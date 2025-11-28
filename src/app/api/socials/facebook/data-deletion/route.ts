import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { FacebookDataDeletionService } from '@/services/facebook-data-deletion-service';

/**
 * Meta Data Deletion Request Callback
 * 
 * Implements Meta's Platform Terms requirement for data deletion callbacks.
 * This endpoint handles deletion requests for Facebook, Instagram, and Threads
 * when they're part of the same Meta app.
 * 
 * When users remove the app from their Facebook/Instagram/Threads account, Meta
 * sends a POST request with a signed_request containing the user's app-scoped ID.
 * 
 * The same callback URL is used for all Meta platforms (Facebook, Instagram, Threads)
 * as they're part of the same Meta app.
 * 
 * Reference: https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback
 */
export async function POST(request: NextRequest) {
  try {
    // Facebook sends data as form-encoded POST
    const formData = await request.formData();
    const signedRequest = formData.get('signed_request') as string;

    if (!signedRequest) {
      console.error('Missing signed_request parameter');
      return NextResponse.json(
        { error: 'Missing signed_request parameter' },
        { status: 400 }
      );
    }

    // Use Facebook/Instagram client secret (they're the same for Meta apps)
    const appSecret = process.env.INSTAGRAM_CLIENT_SECRET || process.env.FACEBOOK_CLIENT_SECRET;
    if (!appSecret) {
      console.error('FACEBOOK_CLIENT_SECRET or INSTAGRAM_CLIENT_SECRET not configured');
      return NextResponse.json(
        { error: 'Server configuration error' },
        { status: 500 }
      );
    }

    // Parse and validate the signed request
    const parsedData = parseSignedRequest(signedRequest, appSecret);
    
    if (!parsedData) {
      console.error('Invalid signed request signature');
      return NextResponse.json(
        { error: 'Invalid request signature' },
        { status: 400 }
      );
    }

    const userId = parsedData.user_id;
    if (!userId) {
      console.error('Missing user_id in signed request');
      return NextResponse.json(
        { error: 'Invalid request data' },
        { status: 400 }
      );
    }

    // Generate a unique confirmation code
    const confirmationCode = generateConfirmationCode(userId);

    // Note: Meta's user_id is platform-specific:
    // - Instagram removal → Instagram app-scoped user_id
    // - Facebook removal → Facebook app-scoped user_id  
    // - Threads removal → Threads app-scoped user_id
    // The service will search all platforms and delete only the one matching this user_id
    console.log(`Received deletion request for user_id: ${userId} (platform will be auto-detected)`);

    // Initiate data deletion asynchronously
    // We don't await this to return quickly to Meta
    // Platform is not specified, so it will check all Meta platforms and delete only the matching one
    FacebookDataDeletionService.deleteUserData(userId, confirmationCode)
      .catch(error => {
        console.error('Error processing data deletion:', error);
      });

    // Return the required JSON response with status URL and confirmation code
    const statusUrl = `${process.env.NEXT_PUBLIC_APP_URL}/data-deletion-status?id=${confirmationCode}`;

    return NextResponse.json({
      url: statusUrl,
      confirmation_code: confirmationCode
    });

  } catch (error) {
    console.error('Error in Facebook data deletion callback:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

/**
 * Parse and validate Facebook signed request
 * 
 * Signed request format: <encoded_signature>.<payload>
 * Signature is HMAC-SHA256 of payload using app secret
 * 
 * Reference: https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback
 */
function parseSignedRequest(signedRequest: string, appSecret: string): { user_id: string } | null {
  try {
    const parts = signedRequest.split('.');
    if (parts.length !== 2) {
      console.error('Invalid signed request format');
      return null;
    }

    const [encodedSig, payload] = parts;

    // Decode the signature (binary) and payload (JSON string)
    const sig = base64UrlDecodeToBuffer(encodedSig);
    const data = JSON.parse(base64UrlDecodeToString(payload));

    // Verify the algorithm is HMAC-SHA256 as expected
    if (data.algorithm && data.algorithm.toUpperCase() !== 'HMAC-SHA256') {
      console.error(`Unexpected algorithm: ${data.algorithm}`);
      return null;
    }

    // Compute expected signature using HMAC-SHA256
    // Note: The signature is computed on the raw payload (base64url encoded), not the decoded payload
    const expectedSig = crypto
      .createHmac('sha256', appSecret)
      .update(payload)
      .digest();

    // Compare signatures using constant-time comparison to prevent timing attacks
    if (sig.length !== expectedSig.length || !crypto.timingSafeEqual(sig, expectedSig)) {
      console.error('Signed request signature verification failed');
      console.error('Debug info:', {
        sigLength: sig.length,
        expectedSigLength: expectedSig.length,
        payloadLength: payload.length,
        payloadPreview: payload.substring(0, 50) + '...',
        algorithm: data.algorithm,
        userId: data.user_id,
        appSecretLength: appSecret.length,
        appSecretPreview: appSecret.length > 12 
          ? `${appSecret.substring(0, 8)}...${appSecret.substring(appSecret.length - 4)}`
          : '***'
      });
      
      // Additional debug: try to see if signatures match when hex-encoded
      const sigHex = sig.toString('hex');
      const expectedSigHex = expectedSig.toString('hex');
      console.error('Signature comparison (first 32 chars):');
      console.error(`  Received: ${sigHex.substring(0, 32)}...`);
      console.error(`  Expected: ${expectedSigHex.substring(0, 32)}...`);
      
      return null;
    }

    return data;
  } catch (error) {
    console.error('Error parsing signed request:', error);
    return null;
  }
}

/**
 * Decode base64url-encoded string to Buffer (for binary data like signatures)
 * Base64url uses - and _ instead of + and /
 */
function base64UrlDecodeToBuffer(input: string): Buffer {
  // Replace URL-safe characters with standard base64 characters
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  
  // Add padding if needed
  const padding = base64.length % 4;
  const paddedBase64 = padding 
    ? base64 + '='.repeat(4 - padding)
    : base64;
  
  return Buffer.from(paddedBase64, 'base64');
}

/**
 * Decode base64url-encoded string to UTF-8 string (for JSON data)
 */
function base64UrlDecodeToString(input: string): string {
  return base64UrlDecodeToBuffer(input).toString('utf-8');
}

/**
 * Generate a unique confirmation code for the deletion request
 */
function generateConfirmationCode(userId: string): string {
  const timestamp = Date.now();
  const random = crypto.randomBytes(8).toString('hex');
  return `fb_${userId}_${timestamp}_${random}`;
}

