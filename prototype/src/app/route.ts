import { useSyncExternalStore } from 'react';

export type Route = 'start' | 'settings' | 'sessions';

export const ROUTES: Record<Route, { href: string; name: string }> = {
  start: { href: '#/', name: 'Start' },
  settings: { href: '#/settings', name: 'Settings' },
  sessions: { href: '#/sessions', name: 'Sessions' },
};

function subscribe(listener: () => void) {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

function currentRoute(): Route {
  const { hash } = window.location;
  if (hash === ROUTES.settings.href) return 'settings';
  if (hash === ROUTES.sessions.href) return 'sessions';
  return 'start';
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, currentRoute);
}
