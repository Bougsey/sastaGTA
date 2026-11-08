---
name: ad-slot
description: Add or change an ad placement point (interstitial, rewarded, continue screen). Use when deciding where ads appear.
---
1. Add a named slot in `src/ads/slots.ts` with its trigger, cooldown and reward type.
2. Gameplay calls ads only through `AdManager.request(slotName)`. Never call an SDK directly from gameplay.
3. The placeholder provider resolves immediately with a mock result. Keep it that way until a network is chosen.
4. Test that cooldowns and the "skip if recently shown" logic work (`tests/ads.test.ts`).
