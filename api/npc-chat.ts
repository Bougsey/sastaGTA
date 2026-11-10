/**
 * POST /api/npc-chat  { persona, history, message }  (Authorization: Bearer <Firebase ID token>)
 * Premium (Sasta Pass) only. Replies in character via the Google Gemini API (free tier),
 * with a fixed safe system prompt, small output cap, and a per-user rate limit
 * (in-memory per instance + a Firestore counter `chatUsage/{uid}` shared by all instances).
 */
import { isPremiumActive } from '../src/online/shared/plans.js';
import { rateLimitStep, type RateWindow } from '../src/online/shared/rateLimit.js';
import { buildSystemPrompt, cleanReply, MAX_OUTPUT_TOKENS, sanitizeChatRequest } from '../src/online/shared/npcPrompt.js';
import { adminConfigured, db, verifyUser } from './_lib/firebaseAdmin.js';
import { bearer, env, onlyPost, readJson, send, type Req, type Res } from './_lib/http.js';

const WINDOW_MS = 3_600_000;
const limitPerHour = () => {
  const n = Number(env('NPC_CHAT_PER_HOUR'));
  return Number.isInteger(n) && n > 0 && n <= 500 ? n : 30;
};
/** per-instance counters (a warm function keeps them; Firestore is the shared truth) */
const memory = new Map<string, RateWindow>();

async function firestoreLimit(uid: string, now: number, limit: number): Promise<boolean> {
  const ref = db().collection('chatUsage').doc(uid);
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const r = rateLimitStep(snap.exists ? (snap.data() as RateWindow) : null, now, limit, WINDOW_MS);
    if (r.allowed) tx.set(ref, r.next);
    return r.allowed;
  });
}

export default async function handler(req: Req, res: Res): Promise<void> {
  if (!onlyPost(req, res)) return;
  const key = env('GEMINI_API_KEY');
  if (!key || !adminConfigured()) return send(res, 503, { error: 'AI chat is not set up on this server.' });
  const user = await verifyUser(bearer(req));
  if (!user) return send(res, 401, { error: 'Please sign in again.' });

  const chat = sanitizeChatRequest(await readJson(req));
  if (!chat) return send(res, 400, { error: 'Bad request.' });

  const now = Date.now();
  const limit = limitPerHour();
  const mem = rateLimitStep(memory.get(user.uid), now, limit, WINDOW_MS);
  if (!mem.allowed) return send(res, 429, { error: 'Chat limit reached. Try again later.', retryInMs: mem.retryInMs });
  memory.set(user.uid, mem.next);
  if (memory.size > 5000) memory.clear();

  try {
    const u = await db().collection('users').doc(user.uid).get();
    if (!isPremiumActive(u.exists ? u.data() : null, now)) return send(res, 403, { error: 'AI conversations are a Sasta Pass perk.' });
    if (!(await firestoreLimit(user.uid, now, limit))) return send(res, 429, { error: 'Chat limit reached. Try again later.' });
  } catch (e) {
    console.error('[npc-chat] firestore', e);
    return send(res, 500, { error: 'Server error.' });
  }

  const model = env('GEMINI_MODEL') || 'gemini-2.5-flash-lite';
  const contents = [
    ...chat.history.map((t) => ({ role: t.role === 'npc' ? 'model' : 'user', parts: [{ text: t.text }] })),
    { role: 'user', parts: [{ text: chat.message }] },
  ];
  // Gemini wants the first turn to be the user's
  while (contents.length && contents[0].role === 'model') contents.shift();
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: buildSystemPrompt(chat.persona) }] },
        contents,
        generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: 0.9, thinkingConfig: { thinkingBudget: 0 } },
        safetySettings: [
          { category: 'HARM_CATEGORY_HARASSMENT', threshold: 'BLOCK_MEDIUM_AND_ABOVE' },
          { category: 'HARM_CATEGORY_HATE_SPEECH', threshold: 'BLOCK_LOW_AND_ABOVE' },
          { category: 'HARM_CATEGORY_SEXUALLY_EXPLICIT', threshold: 'BLOCK_LOW_AND_ABOVE' },
          { category: 'HARM_CATEGORY_DANGEROUS_CONTENT', threshold: 'BLOCK_LOW_AND_ABOVE' },
        ],
      }),
    });
    const data = (await r.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string }[] } }[] };
    if (!r.ok) {
      console.error('[npc-chat] gemini', r.status, JSON.stringify(data).slice(0, 300));
      return send(res, r.status === 429 ? 429 : 502, { error: 'The AI is busy. Try again in a bit.' });
    }
    const text = cleanReply(data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '');
    // blocked by safety filters / empty: a neutral in-character brush-off
    send(res, 200, { reply: text || 'Hmm, let\'s talk about something else.', remaining: mem.remaining });
  } catch (e) {
    console.error('[npc-chat]', e);
    send(res, 502, { error: 'The AI is unavailable right now.' });
  }
}
