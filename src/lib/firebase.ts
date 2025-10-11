// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

// Your web app's Firebase configuration
const firebaseConfig = {
  apiKey: "AIzaSyDivtzl7axF9euaGp9M-X4ZkCXlhI2diXQ",
  authDomain: "antwork-app-dev-01.firebaseapp.com",
  projectId: "antwork-app-dev-01",
  storageBucket: "antwork-app-dev-01.firebasestorage.app",
  messagingSenderId: "560462232595",
  appId: "1:560462232595:web:a6cfb89cadfe0ac30453e6"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase Authentication and get a reference to the service
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Initialize Cloud Firestore and get a reference to the service
export const db = getFirestore(app);

// Initialize Firebase Storage and get a reference to the service
export const storage = getStorage(app);

export default app; 