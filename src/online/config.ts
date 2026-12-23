/**
 * Online feature configuration from PUBLIC build-time env vars (`VITE_*`, set in Vercel).
 * Pure (unit tested). Every feature is off unless its vars are present, so a build with no
 * env vars behaves exactly like the offline game. Secrets never go here: they live only in
 * the serverless functions under `/api` (see docs/ONLINE_SETUP.md).
 */

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket?: string;
  messagingSenderId?: string;
}

export interface OnlineConfig {
  firebase: FirebaseWebConfig | null;
  adsense: { client: string; test: boolean; frequencyHint: string } | null;
  razorpay: { keyId: string } | null;
  /** premium AI chat endpoint is expected at /api/npc-chat (needs Firebase for identity) */
  aiChat: boolean;
  analytics: boolean;
}

type Env = Record<string, string | boolean | undefined>;

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

export function parseOnlineConfig(env: Env): OnlineConfig {
  const apiKey = str(env.VITE_FIREBASE_API_KEY);
  const projectId = str(env.VITE_FIREBASE_PROJECT_ID);
  const appId = str(env.VITE_FIREBASE_APP_ID);
  const authDomain = str(env.VITE_FIREBASE_AUTH_DOMAIN) || (projectId ? `${projectId}.firebaseapp.com` : '');
  const firebase: FirebaseWebConfig | null = apiKey && projectId && appId
    ? {
        apiKey, authDomain, projectId, appId,
        ...(str(env.VITE_FIREBASE_STORAGE_BUCKET) ? { storageBucket: str(env.VITE_FIREBASE_STORAGE_BUCKET) } : {}),
        ...(str(env.VITE_FIREBASE_MESSAGING_SENDER_ID) ? { messagingSenderId: str(env.VITE_FIREBASE_MESSAGING_SENDER_ID) } : {}),
      }
    : null;

  // AdSense publisher id: "ca-pub-1234567890123456" (accept "pub-…" too)
  let client = str(env.VITE_ADSENSE_CLIENT);
  if (/^pub-\d{10,20}$/.test(client)) client = `ca-${client}`;
  const freq = str(env.VITE_ADSENSE_FREQUENCY);
  const adsense = /^ca-pub-\d{10,20}$/.test(client)
    ? { client, test: str(env.VITE_ADSENSE_TEST) === '1', frequencyHint: /^\d{2,4}s$/.test(freq) ? freq : '120s' }
    : null;

  const keyId = str(env.VITE_RAZORPAY_KEY_ID);
  // with accounts a purchase goes to the account, without them it stays on the device
  const razorpay = /^rzp_(test|live)_[A-Za-z0-9]{6,}$/.test(keyId) ? { keyId } : null;

  return {
    firebase,
    adsense,
    razorpay,
    aiChat: !!firebase && str(env.VITE_AI_CHAT) !== '0',
    analytics: str(env.VITE_DISABLE_ANALYTICS) !== '1',
  };
}

let cached: OnlineConfig | null = null;
/** The config of this build. */
export function onlineConfig(): OnlineConfig {
  return (cached ??= parseOnlineConfig(import.meta.env as unknown as Env));
}
