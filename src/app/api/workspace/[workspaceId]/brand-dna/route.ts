import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/lib/firebase-admin';
import type { BrandDNA } from '@/types/database';

/**
 * GET /api/workspace/[workspaceId]/brand-dna
 * Get Brand DNA for a workspace
 */
export async function GET(
  request: NextRequest,
  { params }: { params: { workspaceId: string } }
) {
  try {
    const { workspaceId } = params;

    // Get Brand DNA
    const brandDnaRef = adminDb.collection('brand_dna').doc(workspaceId);
    const brandDnaDoc = await brandDnaRef.get();

    if (!brandDnaDoc.exists) {
      return NextResponse.json(
        { error: 'Brand DNA not found' },
        { status: 404 }
      );
    }

    const brandDna = brandDnaDoc.data() as BrandDNA;

    return NextResponse.json(brandDna);
  } catch (error) {
    console.error('[Brand DNA API] Error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { error: `Failed to get brand DNA: ${errorMessage}` },
      { status: 500 }
    );
  }
}






