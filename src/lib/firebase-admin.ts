import admin from 'firebase-admin';

/**
 * Initialize Firebase Admin SDK
 * Safe to call multiple times - returns the existing app if already initialized
 */
export function initializeAdmin() {
  if (admin.apps.length > 0) {
    return admin.apps[0]!;
  }

  // In production (Cloud Run), use Application Default Credentials
  // In local dev, explicitly set projectId from client config
  if (process.env.NODE_ENV === 'production') {
    return admin.initializeApp({
      credential: admin.credential.applicationDefault(),
    });
  } else {
    // Local development: use projectId from client Firebase config
    return admin.initializeApp({
      credential: admin.credential.applicationDefault(),
      projectId: 'insert_gcp_project_id_here', // Match your Firebase project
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

export { admin };

