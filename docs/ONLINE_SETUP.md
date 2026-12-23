# Online setup: accounts, cloud saves, ads, payments, AI chat

Everything here is **off until you set its environment variables in Vercel**. With no env vars the game is exactly the offline game: no account button, placeholder ads, scripted chat only. You can turn the features on one at a time.

All services below are on free tiers: Firebase **Spark**, Vercel **Hobby**, Gemini API **free tier**, Razorpay **test mode** (live mode only charges a fee per real payment).

Public vs secret:
- `VITE_*` vars are **public**. They are baked into the JavaScript every player downloads. Only put public identifiers there (Firebase web config, Razorpay `key_id`, AdSense client id).
- Everything else is **secret**. It is only read by the serverless functions in `/api`. Never give a secret a `VITE_` prefix.

After changing env vars, **redeploy** (Vercel only applies them to new builds).

---

## 1. Firebase project (accounts + cloud saves)

1. Go to <https://console.firebase.google.com> → **Add project** → name it e.g. `sasta-city`. Google Analytics is optional (you can skip it). The project starts on the free **Spark** plan; don't upgrade.
2. **Build → Authentication → Get started → Sign-in method**:
   - Enable **Google** (pick a support email) → Save.
   - Enable **Email/Password** (the first toggle only; leave "Email link" off) → Save.
3. **Authentication → Settings → Authorized domains → Add domain**: `sasta-city.vercel.app` (and any custom domain). `localhost` is already there for `npm run dev`.
4. **Build → Firestore Database → Create database** → *Production mode* → pick a location near your players (e.g. `asia-south1` Mumbai). The location can't be changed later.
5. **Firestore → Rules**: replace everything with the contents of [`firestore.rules`](../firestore.rules) from this repo → **Publish**.
6. **Project settings (gear) → General → Your apps → Web (`</>`)** → register an app (no Hosting needed). Copy the `firebaseConfig` values:
   - `apiKey` → `VITE_FIREBASE_API_KEY`
   - `authDomain` → `VITE_FIREBASE_AUTH_DOMAIN`
   - `projectId` → `VITE_FIREBASE_PROJECT_ID`
   - `appId` → `VITE_FIREBASE_APP_ID`
   - optional: `storageBucket`, `messagingSenderId` → `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`

   (The Firebase web `apiKey` is a public identifier, not a secret. The security rules protect the data.)
7. **Service account (for the server)**: Project settings → **Service accounts** → *Firebase Admin SDK* → **Generate new private key**. A JSON file downloads. Keep it private, never commit it. Base64-encode it:
   - PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\path\to\key.json")) | Set-Clipboard`
   - macOS/Linux: `base64 -w0 key.json` (macOS: `base64 -i key.json`)

   Put the result in the secret `FIREBASE_SERVICE_ACCOUNT`. Delete the downloaded file afterwards (you can always generate a new key and revoke the old one).

What players get: an **Account** button on the title screen and a **Profile** tab in the pause menu (sign in with Google or email, sign up, reset password, sign out, display name, avatar colour, "playing since", stats). When signed in, saves upload about 15 s after you save. The title screen shows **Continue (cloud)** when the cloud save is newer than this device's. The newest `savedAt` wins, and the loser is kept as a backup (`backupJson` in the cloud, `sastacity.save.backup.v1` locally).

## 2. Vercel Web Analytics + Speed Insights

The code is already in (`@vercel/analytics`, `@vercel/speed-insights`, production builds only). In the Vercel dashboard → project **sasta-city**:
- **Analytics** tab → **Enable**.
- **Speed Insights** tab → **Enable**.

Both are free on Hobby (with monthly event limits). To switch them off from code, set `VITE_DISABLE_ANALYTICS=1`.

## 3. Ads: AdSense H5 Games Ads (Ad Placement API)

1. Apply for AdSense at <https://adsense.google.com> with your site (`sasta-city.vercel.app`; a custom domain is approved more easily). Wait for site approval.
2. Ask for **H5 Games Ads** (AdSense for games) access: <https://support.google.com/adsense/answer/9959170>. The game uses `adBreak()` / `adConfig()`. Eligibility is decided by Google.
3. Your publisher id looks like `ca-pub-1234567890123456` → `VITE_ADSENSE_CLIENT`.
4. While testing, set `VITE_ADSENSE_TEST=1`. This adds `data-adbreak-test="on"` so Google serves test ads. Remove it (or set it to 0) for real ads.
5. Optional: `VITE_ADSENSE_FREQUENCY=120s` is the minimum gap between interstitials (`data-ad-frequency-hint`, default `120s`).
6. **ads.txt**: generated automatically into the build (`/ads.txt`) from `VITE_ADSENSE_CLIENT`:
   `google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0`. After deploying, check that `https://sasta-city.vercel.app/ads.txt` shows your id. To write it by hand instead, put that line in `public/ads.txt`.

Where ads appear (see `src/ads/slots.ts`): an interstitial on respawn, after a job and when continuing a session (with cooldowns), and rewarded ads for "keep your weapons" and "refill ammo". Game audio pauses while an ad plays. Sasta Pass holders never see ads, and their rewards are free.

## 4. Payments: Razorpay ("Sasta Pass" + coin packs)

Accounts (section 1) are optional. Without them a purchase stays on the player's device as a signed receipt, and a pass can be moved to another device with its Razorpay payment id ("Already paid?" in the Sasta Pass window). Signed-in players get it on their account.

1. Sign up at <https://dashboard.razorpay.com>. You start in **Test mode** (no KYC needed for test).
2. **Account & Settings → API Keys → Generate Test Key**. You get:
   - Key Id `rzp_test_…` → **both** `VITE_RAZORPAY_KEY_ID` (public) and `RAZORPAY_KEY_ID` (server)
   - Key Secret → `RAZORPAY_KEY_SECRET` (**secret**)
3. **Account & Settings → Webhooks → Add New Webhook**:
   - URL: `https://sasta-city.vercel.app/api/razorpay/webhook`
   - Secret: make up a long random string → `RAZORPAY_WEBHOOK_SECRET`
   - Active events: `order.paid` and `payment.captured`
4. Test with Razorpay's test cards / UPI (`success@razorpay`) from their docs.
5. Going live later: complete KYC, generate **Live** keys (`rzp_live_…`), replace the three Razorpay vars, add the webhook again in live mode, redeploy.

Plans and default prices (`src/online/shared/plans.ts`), all overridable in paise (₹1 = 100):

| Plan | Default | Override env var |
|---|---|---|
| Sasta Pass, 30 days | ₹99 | `PRICE_PASS_MONTH_PAISE` |
| Sasta Pass, 1 year | ₹799 | `PRICE_PASS_YEAR_PAISE` |
| Sasta Pass, lifetime | ₹1,999 | `PRICE_PASS_LIFE_PAISE` |
| 500 coins | ₹49 | `PRICE_COINS_500_PAISE` |
| 1500 coins | ₹99 | `PRICE_COINS_1500_PAISE` |

On Vercel the buy buttons stay hidden until `RAZORPAY_KEY_SECRET` is set (checked at build time, see `vite.config.ts`), so redeploy after adding it. The `/pass` page with the prices shows as soon as the key id is set.

Hide plans with `DISABLED_PLANS=pass-year,coins-1500`. The server sets the price when it creates the order. The buttons in the game show the default prices, so if you override a price, update the defaults in `plans.ts` too so the labels match.

Flow: the client calls `/api/razorpay/order` (with the player's Firebase ID token), opens Razorpay Checkout, then calls `/api/razorpay/verify`. The server checks the HMAC-SHA256 signature, re-fetches the order and writes `premium` / `premiumUntil` / `coinsPurchased` to `users/{uid}` with Firebase Admin. The webhook does the same thing as a backup, and a payment is never counted twice (`payments/{paymentId}`). The client can't write those fields: `firestore.rules` blocks it.

Without an account: `/verify` answers with a receipt signed by the server (`shared/receipt.ts`), kept in `localStorage`. `/api/razorpay/restore` looks a payment id up at Razorpay and signs a new one (passes only, never refunded ones). The game asks again about once a week, so a refunded pass stops. The webhook has nothing to do for these and answers `200 ignored`. Changing `RAZORPAY_KEY_SECRET` is safe: devices keep their receipts.

Sasta Pass perks: no ads (free rewards), AI conversations, the **Sasta Pass Gold** paint in the Shop, and a ★ badge on the profile.

## 5. AI conversations: Google Gemini API (free tier)

1. Go to <https://aistudio.google.com/apikey> → **Create API key** (a free-tier project is fine; don't enable billing).
2. Key → `GEMINI_API_KEY` (**secret**).
3. Optional: `GEMINI_MODEL` (default `gemini-2.5-flash-lite`; use any free-tier text model listed in AI Studio) and `NPC_CHAT_PER_HOUR` (default 30 messages per player per hour).

In game: walk up to someone and press **T**. Free players get scripted replies (English / Hinglish / Kannada-English by city). Sasta Pass players get Gemini replies through `/api/npc-chat`. That endpoint checks the Firebase ID token and premium status, applies a rate limit (in memory plus `chatUsage/{uid}` in Firestore), caps replies at 120 tokens, and uses a fixed PG-13, stay-in-the-game system prompt with Gemini safety filters. If the AI is unavailable, the game falls back to the script.

Note: on the Gemini free tier, Google may use prompts to improve its products. Don't send personal data. The game only sends the persona ids and the chat lines.

---

## 6. All Vercel env vars

| Name | Where to get it | Public / secret | Needed for |
|---|---|---|---|
| `VITE_FIREBASE_API_KEY` | Firebase → Project settings → Web app config | public | accounts |
| `VITE_FIREBASE_AUTH_DOMAIN` | same (`<project>.firebaseapp.com`) | public | accounts |
| `VITE_FIREBASE_PROJECT_ID` | same | public | accounts |
| `VITE_FIREBASE_APP_ID` | same | public | accounts |
| `VITE_FIREBASE_STORAGE_BUCKET` | same (optional) | public | — |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | same (optional) | public | — |
| `FIREBASE_SERVICE_ACCOUNT` | Firebase → Service accounts → private key JSON, **base64** | **secret** | purchases on accounts, AI chat |
| `VITE_SUPPORT_EMAIL` | an address you're happy to show in public | public | /contact and /advertise pages, house ads |
| `VITE_GA_ID` | Google Analytics → Admin → Data streams → `G-…` | public | Google Analytics |
| `VITE_ADSENSE_CLIENT` | AdSense → Account → publisher id `ca-pub-…` | public | ads, ads.txt |
| `VITE_ADSENSE_TEST` | `1` while testing | public | ads |
| `VITE_ADSENSE_FREQUENCY` | optional, e.g. `120s` | public | ads |
| `VITE_RAZORPAY_KEY_ID` | Razorpay → API Keys → Key Id | public | payments |
| `RAZORPAY_KEY_ID` | same Key Id | secret (server copy) | payments |
| `RAZORPAY_KEY_SECRET` | Razorpay → API Keys → Key Secret | **secret** | payments |
| `RAZORPAY_WEBHOOK_SECRET` | the secret you typed when adding the webhook | **secret** | payments |
| `GEMINI_API_KEY` | Google AI Studio → API keys | **secret** | AI chat |
| `GEMINI_MODEL` | optional | secret | AI chat |
| `NPC_CHAT_PER_HOUR` | optional, default 30 | secret | AI chat |
| `PRICE_*_PAISE`, `DISABLED_PLANS` | optional, see section 4 | secret | payments |
| `VITE_AI_CHAT` | optional, `0` hides AI chat | public | — |
| `VITE_DISABLE_ANALYTICS` | optional, `1` turns analytics off | public | — |

### Adding them with the Vercel CLI (you run these yourself)

```sh
npm i -g vercel          # once
vercel login             # once
vercel link              # in the repo folder, pick the sasta-city project

# each command asks for the value; pick the environments (Production, Preview, Development)
vercel env add VITE_FIREBASE_API_KEY
vercel env add VITE_FIREBASE_AUTH_DOMAIN
vercel env add VITE_FIREBASE_PROJECT_ID
vercel env add VITE_FIREBASE_APP_ID
vercel env add FIREBASE_SERVICE_ACCOUNT
vercel env add VITE_ADSENSE_CLIENT
vercel env add VITE_ADSENSE_TEST
vercel env add VITE_RAZORPAY_KEY_ID
vercel env add RAZORPAY_KEY_ID
vercel env add RAZORPAY_KEY_SECRET
vercel env add RAZORPAY_WEBHOOK_SECRET
vercel env add GEMINI_API_KEY

vercel env ls            # check
vercel --prod            # redeploy so the new values apply (or push to main)
```

Or use the dashboard: Project → **Settings → Environment Variables**. Mark the secrets as **Sensitive**.

### Local development

Copy `.env.example` to `.env.local` and fill in what you need (it's git-ignored). `npm run dev` only serves the client. To run the `/api` functions locally, use `vercel dev` (after `vercel env pull .env.local`).

## 7. Checklist after the first deploy

- `/guide`, `/about`, `/privacy`, `/terms`, `/refunds` (and `/contact`, `/advertise` once `VITE_SUPPORT_EMAIL` is set) open. AdSense and Razorpay reviewers look for them. They are written in `site/pages.ts`: read the refund rules and change them if you'd rather promise something else.
- Title screen shows **Account**. Sign in with Google and with email works. If you see "unauthorized domain", repeat step 1.3.
- Save in game, wait about 20 s, and check that Firestore → `saves/{uid}` exists.
- Debug panel (`?debug=1` or F3): **test ad break** / **test rewarded ad** shows Google test ads when `VITE_ADSENSE_TEST=1`. **Fake premium** (dev server only) previews premium UI without paying (the server still refuses AI chat).
- Buy the 30-day pass with a Razorpay test payment. The profile then shows ★ SASTA PASS, and pressing T near someone gives AI replies.
- Razorpay → Webhooks shows `200` responses.
