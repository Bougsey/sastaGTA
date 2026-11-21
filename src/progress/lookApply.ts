import type { Appearance, CharacterVisual } from '../character/CharacterRig';
import type { Look } from './lookLogic';

/** Writes a creator look into a procedural-rig appearance (the player's base colours). */
export function applyLookToAppearance(app: Appearance, look: Look): void {
  app.skin = look.skin;
  app.hair = look.hair;
  app.hairStyle = look.body === 'woman' && look.hairStyle === 0 ? 1 : look.hairStyle;
  app.shirt = look.shirt;
  app.sleeve = look.longSleeves ? look.shirt : look.skin;
  app.pants = look.pants;
  app.shoes = look.shoes;
}

/** Live update of an existing model (pause menu). Body type / hair style need a reload. */
export function recolorModel(m: CharacterVisual, look: Look): void {
  m.recolor?.('skin', look.skin);
  m.recolor?.('hair', look.hair);
  m.recolor?.('shirt', look.shirt);
  m.recolor?.('sleeve', look.longSleeves ? look.shirt : look.skin);
  m.recolor?.('pants', look.pants);
  m.recolor?.('shoes', look.shoes);
  m.setAccessories?.(look);
}
