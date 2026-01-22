// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import { getConfig } from "./config";

// Get environment-specific Firebase configuration with error handling
let app;
let authInstance;
let dbInstance;
let storageInstance;

try {
  const config = getConfig();
  const firebaseConfig = config.firebase;
  
  // Validate Firebase config before initializing
  const requiredFields = ['apiKey', 'authDomain', 'projectId', 'storageBucket', 'messagingSenderId', 'appId'];
  const missingFields = requiredFields.filter(field => !firebaseConfig[field as keyof typeof firebaseConfig]);
  
  if (missingFields.length > 0) {
    throw new Error(
      `Missing required Firebase configuration fields: ${missingFields.join(', ')}. ` +
      `Please check that Firebase configuration is properly set in src/lib/config.ts.`
    );
  }
  
  app = initializeApp(firebaseConfig);
  authInstance = getAuth(app);
  dbInstance = getFirestore(app);
  storageInstance = getStorage(app);
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/7eb5266f-79e0-4e17-b185-e3b4cefd293e',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'firebase.ts:32',message:'Firebase initialized',data:{authDomain:firebaseConfig.authDomain,projectId:firebaseConfig.projectId,hasApiKey:!!firebaseConfig.apiKey},timestamp:Date.now(),sessionId:'debug-session',runId:'run1',hypothesisId:'B'})}).catch(()=>{});
  // #endregion
} catch (error) {
  // Log the error for debugging
  console.error('Firebase initialization error:', error);
  
  // Re-throw with a more helpful message
  const errorMessage = error instanceof Error ? error.message : String(error);
  throw new Error(
    `Failed to initialize Firebase: ${errorMessage}. ` +
    `Please check that Firebase configuration is properly set in src/lib/config.ts.`
  );
}

// Initialize Firebase Authentication and get a reference to the service
export const auth = authInstance;
export const googleProvider = new GoogleAuthProvider();
// Force account selection prompt every time
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

// Initialize Cloud Firestore and get a reference to the service
export const db = dbInstance;

// Initialize Firebase Storage and get a reference to the service
export const storage = storageInstance;

export default app; 