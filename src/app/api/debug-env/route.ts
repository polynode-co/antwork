import { NextResponse } from 'next/server';

export async function GET() {
  // Return environment variables relevant to Firebase initialization
  // masking sensitive parts
  const debugInfo = {
    NEXT_PUBLIC_ENV: process.env.NEXT_PUBLIC_ENV,
    NEXT_PUBLIC_PROJECT_ID: process.env.NEXT_PUBLIC_PROJECT_ID,
    NEXT_PUBLIC_LOCATION: process.env.NEXT_PUBLIC_LOCATION,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    // Show first few chars of API key to verify it's there without exposing full key
    NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY 
      ? `${process.env.NEXT_PUBLIC_FIREBASE_API_KEY.substring(0, 5)}...` 
      : 'MISSING',
    NODE_ENV: process.env.NODE_ENV,
  };

  return NextResponse.json(debugInfo);
}


