import { NextRequest, NextResponse } from 'next/server';
import { getAdminAuth } from './firebase-admin';
import type { DecodedIdToken } from 'firebase-admin/auth';

export interface AuthResult {
  userId: string;
  decodedToken: DecodedIdToken;
}

/**
 * Verify Firebase authentication token from request
 * Extracts token from Authorization header and verifies it
 * 
 * @param request - Next.js request object
 * @returns AuthResult with userId and decodedToken
 * @throws Returns NextResponse with 401 status if authentication fails
 */
export async function verifyAuth(request: NextRequest): Promise<AuthResult> {
  // Get the authorization header
  const authHeader = request.headers.get('Authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('UNAUTHORIZED_NO_TOKEN');
  }

  const token = authHeader.split('Bearer ')[1];
  
  // Verify the Firebase token
  try {
    const adminAuth = getAdminAuth();
    const decodedToken = await adminAuth.verifyIdToken(token);
    
    return {
      userId: decodedToken.uid,
      decodedToken,
    };
  } catch (error) {
    console.error('Token verification error:', error);
    throw new Error('UNAUTHORIZED_INVALID_TOKEN');
  }
}

/**
 * Verify authentication and return error response if failed
 * Helper function that wraps verifyAuth and returns proper NextResponse on error
 * 
 * @param request - Next.js request object
 * @returns AuthResult if successful, or NextResponse with error if failed
 */
export async function verifyAuthOrRespond(
  request: NextRequest
): Promise<AuthResult | NextResponse> {
  try {
    return await verifyAuth(request);
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'UNAUTHORIZED_NO_TOKEN') {
        return NextResponse.json(
          { error: 'Unauthorized - No token provided' },
          { status: 401 }
        );
      }
      if (error.message === 'UNAUTHORIZED_INVALID_TOKEN') {
        return NextResponse.json(
          { error: 'Unauthorized - Invalid token' },
          { status: 401 }
        );
      }
    }
    
    return NextResponse.json(
      { error: 'Unauthorized - Authentication failed' },
      { status: 401 }
    );
  }
}



































