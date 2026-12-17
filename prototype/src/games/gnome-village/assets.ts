/** Every piece of art this game asks a theme for. */
export const ASSET_NAMES = [
  'background',
  'beam',
  'creature.pushed',
  'creature.sleepy',
  'fog',
  'gnome.casting',
  'gnome.happy',
  'gnome.resting',
  'ground',
  'house.large',
  'house.lit',
  'house.small',
  'lantern.fog',
  'lantern.lit',
  'lantern.unlit',
  'spark.empty',
  'spark.full',
  'tree.near',
] as const;

export type AssetName = (typeof ASSET_NAMES)[number];
