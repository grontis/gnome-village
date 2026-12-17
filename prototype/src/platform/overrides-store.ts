const STORAGE_KEY = 'gnome-village:overrides';

/** Settings-panel values, kept in localStorage. The caller validates what comes back. */
export function loadOverrides(): unknown {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return saved === null ? null : JSON.parse(saved);
  } catch {
    return null;
  }
}

/** Returns false if the browser refused to save. */
export function saveOverrides(overrides: object): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
    return true;
  } catch {
    return false;
  }
}
