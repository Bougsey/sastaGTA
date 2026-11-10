---
name: ad-slot
description: Add or change an ad placement point (interstitial, rewarded, continue screen). Use when deciding where ads appear.
---
1. Add a named slot in `src/ads/slots.ts` with its trigger, cooldown and reward type.
2. Gameplay calls ads only through `AdManager.request(slotName)`. Never call an SDK directly from gameplay.
3. Providers: the placeholder (default, resolves immediately) and AdSense H5 Games Ads (`AdSenseProvider.ts`, only when `VITE_ADSENSE_CLIENT` is set). Map new slots to an H5 break type in `src/ads/h5Logic.ts` (`next`, `start`, `reward`...). Premium players skip interstitials and get rewards without an ad (AdManager handles it).
4. Test that cooldowns and the "skip if recently shown" logic work (`tests/ads.test.ts`).
