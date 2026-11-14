import type { Vector3 } from 'three';
import type { CrimeType } from '../ai/wanted';
import type { StatId } from '../progress/progressLogic';

/** All cross-system events. Payload objects may be pooled, so don't keep references after the handler returns. */
export interface GameEvents {
  hit: { point: Vector3; target: 'ped' | 'vehicle' | 'world' | 'player'; damage: number; byPlayer: boolean; headshot?: boolean };
  shot: { origin: Vector3; byPlayer: boolean; weapon: string };
  explosion: { position: Vector3; radius: number; damage: number; byPlayer: boolean };
  crime: { type: CrimeType; position: Vector3 };
  noise: { position: Vector3; radius: number; byPlayer: boolean };
  pedKilled: { position: Vector3; cop: boolean; byPlayer: boolean; armed?: boolean };
  /** progression stats (XP, achievements); see progress/progressLogic.ts */
  stat: { id: StatId; value?: number };
  /** skill XP with a label for the popup */
  xp: { amount: number; label: string };
  stashFound: { index: number };
  /** fromX/fromZ: where the hit came from (a shooter), for the HUD direction arc */
  playerDamaged: { amount: number; fromX?: number; fromZ?: number };
  playerDied: Record<string, never>;
  toast: { text: string; kind?: 'info' | 'district' | 'warn' };
  wantedChanged: { stars: number };
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers = new Map<keyof GameEvents, Set<Handler<never>>>();

  on<K extends keyof GameEvents>(type: K, handler: Handler<GameEvents[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<never>);
    return () => set!.delete(handler as Handler<never>);
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const h of set) (h as Handler<GameEvents[K]>)(payload);
  }

  dispose(): void {
    this.handlers.clear();
  }
}
