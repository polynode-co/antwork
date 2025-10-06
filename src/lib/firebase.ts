// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

// Your web app's Firebase configuration
//TODO: Update this to the corresponding configuration for the environment/application
const firebaseConfig = {
  apiKey: "insert_api_key_here" ,
  authDomain: "insert_gcp_project_id_here.firebaseapp.com",
  projectId: "insert_gcp_project_id_here",
  storageBucket: "insert_gcp_project_id_here.firebasestorage.app",
  messagingSenderId: "insert_messaging_sender_id_here",
  appId: "insert_app_id_here:web:insert_app_id_here",
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize Firebase Authentication and get a reference to the service
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Initialize Cloud Firestore and get a reference to the service
export const db = getFirestore(app);

export default app; 