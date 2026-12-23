/**
 * Optional clothing / detail parts on top of the procedural rig (pure data, no three.js).
 * Each extra rides on one rig part's matrix (pelvis, chest or head), so pedestrians can
 * draw them as one InstancedMesh per kind.
 */
export type ExtraKind =
  // garments
  | 'skirtLong' // saree / burqa / lehenga: flared, ankle length
  | 'wrapLong' // lungi / mundu: straight wrap, ankle length
  | 'tunic' // kurta / kameez: knee-length shirt tail
  | 'pallu' // the saree's end, draped over the left shoulder
  | 'dupatta' // scarf worn with salwar kameez
  // head coverings
  | 'turban' // Sikh dastar
  | 'hijab'
  | 'skullcap'
  // hair and face
  | 'beard'
  | 'moustache'
  | 'bun'
  | 'braid'
  | 'bindi'
  | 'tilak'
  | 'sindoor'
  // jewellery
  | 'pendant' // small cross on a chain
  // street style
  | 'sunglasses'
  | 'skirtShort' // above-the-knee skirt
  | 'jacket' // open jacket / blazer
  | 'quiff' // styled, swept-up hair
  | 'chain' // gold chain
  | 'balaclava' // ski mask with an eye slit
  | 'bandana';

export const EXTRA_KINDS: ExtraKind[] = [
  'skirtLong', 'wrapLong', 'tunic', 'pallu', 'dupatta', 'turban', 'hijab', 'skullcap',
  'beard', 'moustache', 'bun', 'braid', 'bindi', 'tilak', 'sindoor', 'pendant',
  'sunglasses', 'skirtShort', 'jacket', 'quiff', 'chain', 'balaclava', 'bandana',
];

/** which rig part each extra follows */
export const EXTRA_PART: Record<ExtraKind, 'pelvis' | 'chest' | 'head'> = {
  skirtLong: 'pelvis', wrapLong: 'pelvis', tunic: 'pelvis',
  pallu: 'chest', dupatta: 'chest', pendant: 'chest', jacket: 'chest', chain: 'chest', skirtShort: 'pelvis', sunglasses: 'head', quiff: 'head', balaclava: 'head', bandana: 'head',
  turban: 'head', hijab: 'head', skullcap: 'head', beard: 'head', moustache: 'head',
  bun: 'head', braid: 'head', bindi: 'head', tilak: 'head', sindoor: 'head',
};

export interface Extra {
  kind: ExtraKind;
  color: number;
}
