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
      `Please check that all NEXT_PUBLIC_FIREBASE_* environment variables are set at build time.`
    );
  }
  
  app = initializeApp(firebaseConfig);
  authInstance = getAuth(app);
  dbInstance = getFirestore(app);
  storageInstance = getStorage(app);
} catch (error) {
  // Log the error for debugging
  console.error('Firebase initialization error:', error);
  
  // Re-throw with a more helpful message
  const errorMessage = error instanceof Error ? error.message : String(error);
  throw new Error(
    `Failed to initialize Firebase: ${errorMessage}. ` +
    `This usually means required NEXT_PUBLIC_* environment variables are missing at build time. ` +
    `Check your Cloud Build configuration and ensure all variables are passed as --build-arg.`
  );
}

// Initialize Firebase Authentication and get a reference to the service
export const auth = authInstance;
export const googleProvider = new GoogleAuthProvider();

// Initialize Cloud Firestore and get a reference to the service
export const db = dbInstance;

// Initialize Firebase Storage and get a reference to the service
export const storage = storageInstance;

export default app; 