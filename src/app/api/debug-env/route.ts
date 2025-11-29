import { NextResponse } from 'next/server';

export async function GET() {
  // Return environment variables for debugging
  const debugInfo = {
    NEXT_PUBLIC_ENV: process.env.NEXT_PUBLIC_ENV,
    NEXT_PUBLIC_PROJECT_ID: process.env.NEXT_PUBLIC_PROJECT_ID,
    NEXT_PUBLIC_LOCATION: process.env.NEXT_PUBLIC_LOCATION,
    NODE_ENV: process.env.NODE_ENV,
    note: 'Firebase configuration is now hardcoded in src/lib/config.ts',
  };

  return NextResponse.json(debugInfo);
}


