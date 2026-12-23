/** Shared online types (no runtime code). */
import type { SaveData } from '../save/SaveSystem';
import type { PlanId } from './shared/plans';
import type { StatsSummary } from './cloudSaveLogic';

export interface OnlineUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  /** ms epoch the account was created (Firebase Auth metadata) */
  createdAt: number | null;
  providers: string[];
  emailVerified: boolean;
}

/** users/{uid} as the client sees it. premium / premiumUntil / coinsPurchased are server-written. */
export interface UserDoc {
  displayName?: string;
  avatarColor?: string;
  createdAt?: number;
  premium?: boolean;
  premiumUntil?: number | null;
  plan?: string;
  coinsPurchased?: number;
  coinsClaimed?: number;
  stats?: StatsSummary;
}

/** The lazily loaded Firebase side (src/online/firebaseClient.ts). */
export interface Backend {
  onUser(cb: (u: OnlineUser | null) => void): () => void;
  signInGoogle(): Promise<void>;
  signInEmail(email: string, password: string): Promise<void>;
  signUpEmail(email: string, password: string, displayName: string): Promise<void>;
  resetPassword(email: string): Promise<void>;
  signOut(): Promise<void>;
  getIdToken(): Promise<string | null>;
  watchUserDoc(uid: string, cb: (d: UserDoc | null) => void): () => void;
  /** creates users/{uid} with the profile fields if it's missing them */
  ensureUserDoc(u: OnlineUser): Promise<void>;
  updateUserDoc(uid: string, patch: Partial<Pick<UserDoc, 'displayName' | 'avatarColor' | 'stats' | 'coinsClaimed'>>): Promise<void>;
  getCloudSave(uid: string): Promise<unknown | null>;
  putCloudSave(uid: string, doc: Record<string, unknown>): Promise<void>;
}

/** What the game (GameContext.online) and the title screen use. */
export interface OnlineServices {
  /** Firebase env vars present in this build */
  readonly configured: boolean;
  readonly user: OnlineUser | null;
  readonly doc: UserDoc | null;
  /** Sasta Pass active (or faked from the debug panel) */
  readonly premium: boolean;
  /** dev / ?debug=1 only */
  fakePremium: boolean;
  /** Razorpay key id present */
  readonly paymentsEnabled: boolean;
  onChange(fn: () => void): () => void;
  getIdToken(): Promise<string | null>;
  /** schedule a (debounced) cloud upload of this save */
  saved(data: SaveData): void;
  /** coins bought with a coin pack that aren't in the save yet; claim() marks them taken */
  readonly unclaimedCoins: number;
  claimCoins(): Promise<number>;
  openPanel(): void;
  /** Sasta Pass and coin packs */
  openPass(): void;
  renderProfile(panel: HTMLElement): void;
  buy(plan: PlanId): Promise<string>;
}
