/** Long enough for a page that is just closing or reloading to let go. */
const WAIT_MS = 1000;

/**
 * Claims the app for this tab until it closes. Returns false if another tab has it: two tabs could
 * run the same session, and the log refuses to mix them. Never rejects.
 */
export async function claimOnlyTab(): Promise<boolean> {
  const locks = navigator.locks as LockManager | undefined;
  // Only on a page that the browser does not treat as secure. There is no way to tell there.
  if (!locks) return true;
  return new Promise((resolve) => {
    const holdForever = () => {
      resolve(true);
      return new Promise<never>(() => undefined);
    };
    locks
      .request('gnome-village', { signal: AbortSignal.timeout(WAIT_MS) }, holdForever)
      .catch(() => resolve(false));
  });
}
