import { initializeApp } from "firebase/app";
import {
  getFirestore,
  collection,
  getDocs,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteField,
  onSnapshot,
  query,
  orderBy,
  limit,
  startAfter,
  arrayUnion,
  runTransaction,
} from "firebase/firestore";
import { getAuth } from "firebase/auth";
import {
  getDatabase,
  ref as databaseRef,
  push,
  set,
  get,
  update,
  onValue,
  serverTimestamp,
  runTransaction as runDatabaseTransaction,
  onDisconnect,
  off,
  remove,
} from "firebase/database";
import {
  getStorage,
  ref as storageRef,
  listAll,
  getDownloadURL,
} from "firebase/storage";

const firebaseConfig = {
  apiKey: process.env.REACT_APP_FIREBASE_API_KEY || "",
  authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN || "",
  projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID || "",
  storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET || "",
  messagingSenderId: process.env.REACT_APP_FIREBASE_MESSAGING_SENDER_ID || "",
  appId: process.env.REACT_APP_FIREBASE_APP_ID || "",
  measurementId: process.env.REACT_APP_FIREBASE_MEASUREMENT_ID || "",
  databaseURL: process.env.REACT_APP_FIREBASE_DATABASE_URL || "",
};

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  console.warn(
    "Firebase env vars are not configured. Add values to your .env before connecting this build to a backend."
  );
}

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);
const database = getDatabase(app);
const storage = getStorage(app);

const retryRequest = async (func, retries = 10, delay = 5000) => {
  let attempts = 0;
  while (attempts < retries) {
    try {
      return await func();
    } catch (error) {
      attempts++;
      if (attempts >= retries) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
};

export {
  db,
  auth,
  database,
  storage,
  databaseRef,
  push,
  set,
  get,
  update,
  onValue,
  serverTimestamp,
  runDatabaseTransaction,
  onDisconnect,
  off,
  remove,
  storageRef,
  listAll,
  getDownloadURL,
  collection,
  getDocs,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteField,
  onSnapshot,
  query,
  orderBy,
  limit,
  startAfter,
  arrayUnion,
  runTransaction,
  retryRequest,
};
