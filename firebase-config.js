// Firebase Configuration for Ask ABraz
// Values can be overridden with Vite env vars (VITE_FIREBASE_*).
// The apiKey below is a public Firebase web key (not a secret); security is
// enforced by Firebase rules + Authorized domains.
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const env = import.meta.env || {};

const firebaseConfig = {
    apiKey: env.VITE_FIREBASE_API_KEY || "AIzaSyDnILWYOgobal0Xji_cYpe5qlYGW2b3wgw",
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || "ask-abraz.firebaseapp.com",
    projectId: env.VITE_FIREBASE_PROJECT_ID || "ask-abraz",
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || "ask-abraz.appspot.com",
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
    appId: env.VITE_FIREBASE_APP_ID || ""
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();

googleProvider.setCustomParameters({ prompt: "select_account" });
googleProvider.addScope("profile");
googleProvider.addScope("email");
