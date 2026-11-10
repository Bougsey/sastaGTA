/**
 * Firebase Admin (server only). Credentials come from `FIREBASE_SERVICE_ACCOUNT`: the
 * service-account JSON key, base64-encoded (raw JSON is accepted too). Admin access
 * bypasses Firestore security rules, which is how the server (and only the server) can
 * write premium / coin fields.
 */
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { env } from './http.js';

let app: App | null = null;

export function adminConfigured(): boolean {
  return !!env('FIREBASE_SERVICE_ACCOUNT');
}

function parseServiceAccount(raw: string): Record<string, string> {
  const text = raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  const sa = JSON.parse(text) as Record<string, string>;
  if (!sa.project_id || !sa.client_email || !sa.private_key) throw new Error('FIREBASE_SERVICE_ACCOUNT is missing fields');
  return sa;
}

export function adminApp(): App {
  if (app) return app;
  const existing = getApps()[0];
  if (existing) return (app = existing);
  const sa = parseServiceAccount(env('FIREBASE_SERVICE_ACCOUNT'));
  app = initializeApp({
    credential: cert({ projectId: sa.project_id, clientEmail: sa.client_email, privateKey: sa.private_key.replace(/\\n/g, '\n') }),
    projectId: sa.project_id,
  });
  return app;
}

export function db(): Firestore {
  return getFirestore(adminApp());
}

/** Verifies a Firebase ID token (from the client's `Authorization: Bearer`). */
export async function verifyUser(idToken: string | null): Promise<{ uid: string; email?: string } | null> {
  if (!idToken) return null;
  try {
    const t = await getAuth(adminApp()).verifyIdToken(idToken);
    return { uid: t.uid, email: t.email };
  } catch {
    return null;
  }
}
