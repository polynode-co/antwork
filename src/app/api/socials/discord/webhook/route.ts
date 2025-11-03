import { NextRequest, NextResponse } from 'next/server'
import { getAdminDb, admin } from '@/lib/firebase-admin'

const adminDb = getAdminDb()

/**
 * Update Discord webhook URL for a social account
 * POST /api/socials/discord/webhook
 * Body: { accountId: string, webhookUrl: string }
 */
export async function POST(request: NextRequest) {
  try {
    const { accountId, webhookUrl } = await request.json()

    if (!accountId) {
      return NextResponse.json({ error: 'Missing accountId' }, { status: 400 })
    }

    if (!webhookUrl) {
      return NextResponse.json({ error: 'Missing webhookUrl' }, { status: 400 })
    }

    // Validate webhook URL format
    const webhookUrlPattern = /^https:\/\/discord\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/
    if (!webhookUrlPattern.test(webhookUrl)) {
      return NextResponse.json(
        { error: 'Invalid webhook URL format. Must be: https://discord.com/api/webhooks/{id}/{token}' },
        { status: 400 }
      )
    }

    // Get the account to verify it exists and is a Discord account
    const accountRef = adminDb.collection('social_accounts').doc(accountId)
    const accountDoc = await accountRef.get()

    if (!accountDoc.exists) {
      return NextResponse.json({ error: 'Account not found' }, { status: 404 })
    }

    const accountData = accountDoc.data()
    if (accountData?.platform !== 'discord') {
      return NextResponse.json({ error: 'Account is not a Discord account' }, { status: 400 })
    }

    // Update the webhook URL
    await accountRef.update({
      webhookUrl: webhookUrl,
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })

    return NextResponse.json({ success: true, message: 'Webhook URL updated successfully' })
  } catch (error) {
    console.error('Error updating Discord webhook URL:', error)
    return NextResponse.json(
      { error: 'Failed to update webhook URL' },
      { status: 500 }
    )
  }
}

