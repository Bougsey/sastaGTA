/**
 * Near-camera detail for pedestrians on Low / Medium (pure, unit tested in tests/pedLod.test.ts):
 * the closest few people get the full skinned 3D model, the crowd beyond stays cheap instanced
 * humans. Whoever already has a model keeps a few metres' head start, so two people at nearly
 * the same distance don't flicker between the two looks.
 */

/** how many people near the camera get the full model, per quality */
export const NEAR_SKINNED: Record<'low' | 'medium' | 'high', number> = { low: 6, medium: 10, high: 0 };
/** within this distance (m) */
export const NEAR_RANGE = 32;
/** head start (m) for people who already have a model */
export const NEAR_HOLD = 4;

/**
 * Pick up to `k` candidates. `dist[i]` is the distance of candidate i (Infinity = not eligible),
 * `holding[i]` whether it has a model now. Writes the chosen candidate indices into `out` and
 * returns how many.
 */
export function pickNear(dist: ArrayLike<number>, holding: ArrayLike<boolean>, n: number, k: number, out: number[]): number {
  let m = 0;
  if (k <= 0) return 0;
  // small k: repeated selection of the best remaining score (no allocation, no sort)
  for (let pass = 0; pass < k; pass++) {
    let best = -1, bestScore = Infinity;
    for (let i = 0; i < n; i++) {
      const d = dist[i];
      if (!(d < Infinity)) continue;
      const score = holding[i] ? d - NEAR_HOLD : d;
      if (score > NEAR_RANGE) continue;
      let taken = false;
      for (let j = 0; j < m; j++) if (out[j] === i) { taken = true; break; }
      if (taken) continue;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    if (best < 0) break;
    out[m++] = best;
  }
  return m;
}

/**
 * High: every person has their own 3D body, kept from whoever had slot `i` before. Which slot's body
 * should the new person wear? Their own if it fits, else a fitting one from a slot nobody is
 * using, else -1 (make a new one).
 */
export function pickBody(i: number, slots: readonly { active: boolean; visual: { female: boolean } | null }[], female: boolean): number {
  if (slots[i]?.visual?.female === female) return i;
  for (let k = 0; k < slots.length; k++) if (k !== i && !slots[k].active && slots[k].visual?.female === female) return k;
  return -1;
}
