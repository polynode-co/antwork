import admin from 'firebase-admin';
import { getConfig } from './config';

/**
 * Initialize Firebase Admin SDK
 * Safe to call multiple times - returns the existing app if already initialized
 */
export function initializeAdmin() {
  if (admin.apps.length > 0) {
    return admin.apps[0]!;
  }

  const config = getConfig();

  // In production (Cloud Run), use Application Default Credentials
  // In local dev, explicitly set projectId from environment config
  if (process.env.NODE_ENV === 'production') {
    return admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: config.projectId,
      storageBucket: config.firebase.storageBucket,
    });
  } else {
    // Local development: use projectId from environment config
    return admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: config.projectId,
      storageBucket: config.firebase.storageBucket,
    });
  }
}

/**
 * Get Admin Firestore instance
 */
export function getAdminDb() {
  initializeAdmin();
  return admin.firestore();
}

/**
 * Get Admin Auth instance
 */
export function getAdminAuth() {
  initializeAdmin();
  return admin.auth();
}

/**
 * Verify Firebase ID token
 */
export async function verifyIdToken(token: string) {
  initializeAdmin();
  return await admin.auth().verifyIdToken(token);
}

// Export convenience instances
export const adminAuth = getAdminAuth();
export const adminDb = getAdminDb();

export { admin };

