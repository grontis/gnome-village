export type AssetLookup = (name: string) => string | null;

/** themes/<id>/manifest.json */
interface Manifest {
  /** Asset names, such as "lantern.lit", to files in the same folder. */
  assets: Readonly<Record<string, string>>;
}

const manifests = import.meta.glob<Manifest>('/themes/*/manifest.json', { eager: true, import: 'default' });
const urls = import.meta.glob<string>('/themes/*/**/*.{svg,png,webp,jpg}', {
  eager: true,
  query: '?url',
  import: 'default',
});

/** Looks up a theme's art by name. null when the theme has no such asset. */
export function loadTheme(themeId: string): AssetLookup {
  const folder = `/themes/${themeId}`;
  const assets = manifests[`${folder}/manifest.json`]?.assets ?? {};
  return (name) => {
    const file = Object.hasOwn(assets, name) ? assets[name] : undefined;
    return (file && urls[`${folder}/${file}`]) || null;
  };
}

/** The only theme so far. */
export const assetUrl = loadTheme('gnome-village');
