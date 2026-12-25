import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  connectAuthEmulator,
  GoogleAuthProvider,
  type Auth,
} from 'firebase/auth';
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  connectFirestoreEmulator,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
};

export const useEmulators = import.meta.env.VITE_USE_EMULATORS === 'true';

export const isFirebaseConfigured = Boolean(
  useEmulators ||
    (firebaseConfig.apiKey &&
      firebaseConfig.authDomain &&
      firebaseConfig.projectId &&
      firebaseConfig.appId)
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let googleProvider: GoogleAuthProvider | null = null;

if (isFirebaseConfigured) {
  const effectiveConfig = useEmulators
    ? {
        apiKey: firebaseConfig.apiKey || 'demo-api-key',
        authDomain: firebaseConfig.authDomain || 'demo-road-erp.firebaseapp.com',
        projectId: firebaseConfig.projectId || 'demo-road-erp',
        appId: firebaseConfig.appId || '1:000000000000:web:demo',
      }
    : firebaseConfig;

  const existing = getApps();
  if (existing.length === 0) {
    app = initializeApp(effectiveConfig);
    // Offline-first multi-tab persistent cache (zero online-only transactions required)
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
    auth = getAuth(app);
    if (useEmulators) {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      connectFirestoreEmulator(db, '127.0.0.1', 8080);
    }
  } else {
    app = existing[0];
    db = getFirestore(app);
    auth = getAuth(app);
  }
  googleProvider = new GoogleAuthProvider();
}

export { app, auth, db, googleProvider };
