import { NextRequest, NextResponse } from 'next/server';
import { adminDb, adminAuth } from '@/lib/firebase-admin';

export const dynamic = 'force-dynamic';

// User data type
interface UserData {
  id: string;
  displayName: string;
  email: string;
  photoURL: string | null;
}

// Simple in-memory cache to prevent duplicate requests
const userCache = new Map<string, { data: UserData; timestamp: number }>();
const CACHE_TTL = 60000; // 1 minute cache

// Track pending requests to prevent duplicate fetches
const pendingRequests = new Map<string, Promise<UserData | { error: string }>>();

export async function GET(
  req: NextRequest,
  { params }: { params: { userId: string } }
) {
  try {
    const userId = params.userId;

    if (!userId) {
      return NextResponse.json({ error: 'User ID is required' }, { status: 400 });
    }

    // Check cache first
    const cached = userCache.get(userId);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
      return NextResponse.json(cached.data, {
        headers: {
          'Cache-Control': 'public, max-age=60',
        },
      });
    }

    // Check if there's already a pending request for this user
    const pendingRequest = pendingRequests.get(userId);
    if (pendingRequest) {
      const result = await pendingRequest;
      return NextResponse.json(result, {
        headers: {
          'Cache-Control': 'public, max-age=60',
        },
      });
    }

    // Create new request promise
    const requestPromise = (async () => {
      try {
        // Verify authentication (optional - allow internal calls)
        const authHeader = req.headers.get('authorization');
        if (authHeader?.startsWith('Bearer ')) {
          try {
            const token = authHeader.split('Bearer ')[1];
            await adminAuth.verifyIdToken(token);
          } catch (authError) {
            // If auth fails, still allow the request but log it
            console.warn('Auth verification failed for user fetch:', authError);
          }
        }

        // Get user data from Firestore
        const userDoc = await adminDb.collection('users').doc(userId).get();
        
        if (!userDoc.exists) {
          const errorResponse = { error: 'User not found' };
          pendingRequests.delete(userId);
          return errorResponse;
        }

        const userData = userDoc.data();
        const responseData = {
          id: userId,
          displayName: userData?.displayName || userData?.name || userData?.email?.split('@')[0] || 'Unknown User',
          email: userData?.email || '',
          photoURL: userData?.photoURL || null,
        };

        // Cache the result
        userCache.set(userId, {
          data: responseData,
          timestamp: Date.now(),
        });

        // Clean up pending request
        pendingRequests.delete(userId);

        return responseData;
      } catch (error) {
        pendingRequests.delete(userId);
        throw error;
      }
    })();

    // Store pending request
    pendingRequests.set(userId, requestPromise);

    const result = await requestPromise;

    if ('error' in result) {
      return NextResponse.json(result, { status: 404 });
    }

    return NextResponse.json(result, {
      headers: {
        'Cache-Control': 'public, max-age=60',
      },
    });
  } catch (error) {
    console.error('Error fetching user:', error);
    return NextResponse.json(
      { error: 'Failed to fetch user' },
      { status: 500 }
    );
  }
}

