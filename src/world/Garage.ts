import type { GameContext } from '../core/GameContext';
import { garageSpot, type GarageSpot, type StoredCar } from './garageLogic';

/**
 * The old one-car safehouse garage, now the Safehouse property's single garage slot (see
 * world/Properties.ts, which draws the bay and stores the car). This stays as a thin shim so
 * the minimap / map / debug panel can keep reading `ctx.garage.spot`; old v1 saves' garage
 * car is migrated into the properties state by validateSave.
 */
export class Garage {
  readonly spot: GarageSpot | null;

  constructor(ctx: GameContext) {
    this.spot = garageSpot(ctx.layout);
  }

  update(_dt: number): void {}

  render(_dt: number): void {}

  /** always null: the car lives in `properties` now */
  serialize(): StoredCar | null {
    return null;
  }

  load(_o: unknown): void {}

  dispose(): void {}
}
