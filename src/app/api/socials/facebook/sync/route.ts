import { NextRequest, NextResponse } from 'next/server';
import { getAdminDb, admin } from '@/lib/firebase-admin';

const adminDb = getAdminDb();

/**
 * Sync Facebook pages for an existing connection
 * This endpoint re-fetches pages from Facebook and updates the database
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
  const { userId, workspaceId } = body;

  if (!userId || !workspaceId) {
    return NextResponse.json(
      { error: 'Missing userId or workspaceId' },
      { status: 400 }
    );
  }

    // Get any Facebook page account to get the main access token
    const pageAccountQuery = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('platform', '==', 'facebook')
      .where('accountType', '==', 'page')
      .where('isActive', '==', true)
      .limit(1)
      .get();

    if (pageAccountQuery.empty) {
      return NextResponse.json(
        { error: 'No Facebook pages found. Please connect Facebook first.' },
        { status: 404 }
      );
    }

    const pageAccount = pageAccountQuery.docs[0].data();
    const accessToken = pageAccount.mainAccessToken;

    if (!accessToken) {
      return NextResponse.json(
        { error: 'No access token found. Please reconnect your Facebook account.' },
        { status: 401 }
      );
    }

    // Fetch user's pages from Facebook
    // Request picture field to get page logo
    const pagesResponse = await fetch(
      `https://graph.facebook.com/v18.0/me/accounts?fields=id,name,access_token,picture{url}&access_token=${accessToken}`
    );

    if (!pagesResponse.ok) {
      const errorData = await pagesResponse.text();
      console.error('Failed to fetch Facebook pages:', errorData);
      return NextResponse.json(
        { error: 'Failed to fetch pages from Facebook. Your access token may have expired.' },
        { status: pagesResponse.status }
      );
    }

    const pagesData = await pagesResponse.json();
    const pages = pagesData.data || [];

    // Calculate expiration time (default 60 days)
    const expiresAt = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);

    // Sync page accounts (always check for new/updated pages)
    const currentPageIds = pages.map((p: { id: string }) => p.id);
    
    for (const page of pages) {
      // Check if page account already exists
      const existingPageQuery = await adminDb
        .collection('social_accounts')
        .where('ownerId', '==', userId)
        .where('platform', '==', 'facebook')
        .where('accountId', '==', page.id)
        .limit(1)
        .get();

      const pageAccountData: Record<string, unknown> = {
        workspaceId: workspaceId,
        accountName: page.name,
        accountHandle: page.name,
        accountType: 'page',
        isActive: true,
        lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        accessToken: page.access_token,
        expiresAt,
        // Store the main user access token for future API calls
        mainAccessToken: accessToken,
      };

      // Only add profileImageUrl if it exists
      // Handle different picture response formats from Facebook Graph API
      if (page.picture?.data?.url) {
        pageAccountData.profileImageUrl = page.picture.data.url;
      } else if (page.picture?.url) {
        // Fallback for direct url structure
        pageAccountData.profileImageUrl = page.picture.url;
      }

      if (!existingPageQuery.empty) {
        // Update existing page account
        const existingPage = existingPageQuery.docs[0];
        await existingPage.ref.update(pageAccountData);
      } else {
        // Create new page account
        await adminDb.collection('social_accounts').add({
          ...pageAccountData,
          ownerId: userId,
          platform: 'facebook',
          accountId: page.id,
          connectedAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    // Deactivate pages that are no longer managed by this user
    const allPagesQuery = await adminDb
      .collection('social_accounts')
      .where('ownerId', '==', userId)
      .where('platform', '==', 'facebook')
      .where('accountType', '==', 'page')
      .get();

    for (const pageDoc of allPagesQuery.docs) {
      const pageData = pageDoc.data();
      if (!currentPageIds.includes(pageData.accountId)) {
        // Page no longer managed - mark as inactive
        await pageDoc.ref.update({
          isActive: false,
          lastSyncAt: admin.firestore.FieldValue.serverTimestamp(),
        });
      }
    }

    return NextResponse.json({
      message: 'Facebook pages synced successfully',
      pagesCount: pages.length,
      deactivatedCount: allPagesQuery.docs.filter(
        doc => !currentPageIds.includes(doc.data().accountId)
      ).length
    });

  } catch (error) {
    console.error('Error syncing Facebook pages:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

