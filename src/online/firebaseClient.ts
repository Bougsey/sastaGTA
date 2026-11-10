/**
 * Firebase (modular SDK) for accounts + cloud saves. This module and the SDK are a lazy
 * chunk: they load only when the player opens the account panel or was signed in last time.
 * Config comes from public `VITE_FIREBASE_*` env vars (src/online/config.ts).
 */
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence, browserPopupRedirectResolver, createUserWithEmailAndPassword, GoogleAuthProvider, initializeAuth,
  onAuthStateChanged, sendPasswordResetEmail, signInWithEmailAndPassword, signInWithPopup, signInWithRedirect, signOut,
  updateProfile, type Auth, type User,
} from 'firebase/auth';
import { doc, getDoc, getFirestore, onSnapshot, serverTimestamp, setDoc, updateDoc, type Firestore } from 'firebase/firestore';
import type { FirebaseWebConfig } from './config';
import type { Backend, OnlineUser, UserDoc } from './types';
import { cleanDisplayName, defaultAvatarColor } from './cloudSaveLogic';

function toUser(u: User): OnlineUser {
  const created = u.metadata.creationTime ? Date.parse(u.metadata.creationTime) : NaN;
  return {
    uid: u.uid,
    displayName: u.displayName,
    email: u.email,
    photoURL: u.photoURL,
    createdAt: Number.isFinite(created) ? created : null,
    providers: u.providerData.map((p) => p.providerId),
    emailVerified: u.emailVerified,
  };
}

export async function createBackend(cfg: FirebaseWebConfig): Promise<Backend> {
  const app: FirebaseApp = getApps()[0] ?? initializeApp(cfg);
  // initializeAuth with explicit deps keeps the bundle smaller than getAuth()
  const auth: Auth = initializeAuth(app, { persistence: browserLocalPersistence, popupRedirectResolver: browserPopupRedirectResolver });
  const db: Firestore = getFirestore(app);

  return {
    onUser(cb) {
      return onAuthStateChanged(auth, (u) => cb(u ? toUser(u) : null));
    },
    async signInGoogle() {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      try {
        await signInWithPopup(auth, provider);
      } catch (e) {
        const code = (e as { code?: string }).code;
        // popups blocked (some mobile browsers): fall back to a full-page redirect
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') await signInWithRedirect(auth, provider);
        else throw e;
      }
    },
    async signInEmail(email, password) {
      await signInWithEmailAndPassword(auth, email, password);
    },
    async signUpEmail(email, password, displayName) {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      const name = cleanDisplayName(displayName);
      if (name) await updateProfile(cred.user, { displayName: name });
    },
    async resetPassword(email) {
      await sendPasswordResetEmail(auth, email);
    },
    async signOut() {
      await signOut(auth);
    },
    async getIdToken() {
      return auth.currentUser ? auth.currentUser.getIdToken() : null;
    },
    watchUserDoc(uid, cb) {
      return onSnapshot(
        doc(db, 'users', uid),
        (snap) => cb(snap.exists() ? (snap.data() as UserDoc) : null),
        () => cb(null),
      );
    },
    async ensureUserDoc(u) {
      const ref = doc(db, 'users', u.uid);
      const snap = await getDoc(ref);
      const d = snap.exists() ? (snap.data() as UserDoc) : null;
      const patch: Record<string, unknown> = {};
      if (!d?.displayName) patch.displayName = cleanDisplayName(u.displayName) ?? cleanDisplayName(u.email?.split('@')[0]) ?? 'Player';
      if (!d?.avatarColor) patch.avatarColor = defaultAvatarColor(u.uid);
      if (!d?.createdAt) patch.createdAt = u.createdAt ?? Date.now();
      if (!Object.keys(patch).length) return;
      patch.updatedAt = serverTimestamp();
      if (snap.exists()) await updateDoc(ref, patch);
      else await setDoc(ref, patch);
    },
    async updateUserDoc(uid, patch) {
      await updateDoc(doc(db, 'users', uid), { ...patch, updatedAt: serverTimestamp() });
    },
    async getCloudSave(uid) {
      const snap = await getDoc(doc(db, 'saves', uid));
      return snap.exists() ? snap.data() : null;
    },
    async putCloudSave(uid, data) {
      await setDoc(doc(db, 'saves', uid), { ...data, updatedAt: serverTimestamp() });
    },
  };
}
