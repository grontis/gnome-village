/** Every piece of art this game asks a theme for. */
export const ASSET_NAMES = [
  'background',
  'fog',
  'gnome.happy',
  'gnome.resting',
  'ground',
  'house.large',
  'house.small',
  'lantern.fog',
  'lantern.lit',
  'lantern.unlit',
  'tree.near',
] as const;

export type AssetName = (typeof ASSET_NAMES)[number];
