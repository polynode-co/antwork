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
  let app: admin.app.App;
  if (process.env.NODE_ENV === 'production') {
    app = admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: config.projectId,
      storageBucket: config.firebase.storageBucket,
    });
  } else {
    // Local development: use projectId from environment config
    app = admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: config.projectId,
      storageBucket: config.firebase.storageBucket,
    });
  }

  // Tolerate undefined fields on writes — e.g. social-account callbacks that
  // construct documents from third-party OAuth responses where optional
  // fields like profileImageUrl or appScopedUserId may be missing. With the
  // default `ignoreUndefinedProperties: false`, the entire write would be
  // rejected. Must be set
  // before any Firestore operation runs on this app — settings() is locked
  // after the first read or write.
  admin.firestore(app).settings({ ignoreUndefinedProperties: true });

  return app;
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

/**
 * Check if we have credentials that support URL signing
 * In local dev without service account credentials, this will return false
 * 
 * URL signing requires a service account key with client_email.
 * In production (Cloud Run), Application Default Credentials work with proper IAM roles.
 * In local dev, we need GOOGLE_APPLICATION_CREDENTIALS pointing to a service account key.
 */
export function canSignUrls(): boolean {
  // In production, assume we have proper credentials (Cloud Run provides ADC)
  if (process.env.NODE_ENV === 'production') {
    return true;
  }
  
  // In local dev, check if we have a service account key file
  // This is the most reliable indicator that we can sign URLs
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    return true;
  }
  
  // If neither condition is met, we likely can't sign URLs
  // (local dev without service account credentials)
  return false;
}

// Export convenience instances
export const adminAuth = getAdminAuth();
export const adminDb = getAdminDb();

export { admin };

