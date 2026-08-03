// ── FIREBASE SETUP ────────────────────────────────────────────────────────────
// This connects the Client Manager to your private cloud database so your data
// is backed up and synced to every device.
//
// HOW TO FILL THIS IN (one time, ~5 minutes):
//   1. Go to https://console.firebase.google.com and click "Create a project".
//   2. Once it's made: click the </> (Web) icon to "Add app to get started".
//   3. Firebase shows you a `firebaseConfig = { ... }` block — copy those values
//      into the object below (or send them to me and I'll paste them in).
//   4. In the left menu: Build → Authentication → Get started → enable "Google".
//   5. Build → Firestore Database → Create database → Start in production mode.
//   6. In Firestore → Rules, paste the rules shown in the setup notes, so only
//      you can read/write your own data.
//
// NOTE: These values are NOT secret. They are safe to ship in the app — your
// data is protected by the Google login + the Firestore security rules.
import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";

const firebaseConfig = {
  apiKey:            import.meta.env.VITE_FB_API_KEY            || "PASTE_API_KEY",
  authDomain:        import.meta.env.VITE_FB_AUTH_DOMAIN        || "PASTE_AUTH_DOMAIN",
  projectId:         import.meta.env.VITE_FB_PROJECT_ID         || "PASTE_PROJECT_ID",
  storageBucket:     import.meta.env.VITE_FB_STORAGE_BUCKET     || "PASTE_STORAGE_BUCKET",
  messagingSenderId: import.meta.env.VITE_FB_SENDER_ID          || "PASTE_SENDER_ID",
  appId:             import.meta.env.VITE_FB_APP_ID             || "PASTE_APP_ID",
};

// True once the placeholders above have been replaced with real values.
export const firebaseReady = !Object.values(firebaseConfig).some(v =>
  String(v).startsWith("PASTE_")
);

export const googleProvider = new GoogleAuthProvider();

let auth = null;
let db = null;

if (firebaseReady) {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  // Offline-capable local cache: the app keeps working with no signal and
  // syncs automatically when it's back online.
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
}

export { auth, db };
