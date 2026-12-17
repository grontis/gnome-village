import styles from './Header.module.css';
import { ROUTES, type Route } from './route';

const NAV: readonly Route[] = ['start', 'settings', 'sessions'];
const LANTERNS = [[760, 82], [880, 72], [1000, 69], [1115, 76]] as const;

/** Hills at dusk with a few lanterns. Decoration only. */
function Hills() {
  return (
    <svg className={styles.hills} viewBox="0 0 1200 120" preserveAspectRatio="xMaxYMax slice" aria-hidden="true">
      <path d="M0 82 C180 30 330 62 520 70 S880 18 1200 58 V120 H0Z" fill="#2b5341" />
      <path d="M0 104 C220 66 420 108 640 92 S1010 56 1200 90 V120 H0Z" fill="#37674f" />
      {LANTERNS.map(([x, y]) => (
        <g key={x} className={styles.lantern} transform={`translate(${x} ${y})`}>
          <path d="M0 22 V-14 q0 -8 10 -8" fill="none" stroke="#15291f" strokeWidth="3" strokeLinecap="round" />
          <circle cx="11" cy="-10" r="17" fill="#f2a93b" opacity="0.22" />
          <rect x="5" y="-18" width="12" height="15" rx="4" fill="#f7c877" stroke="#15291f" strokeWidth="2" />
        </g>
      ))}
    </svg>
  );
}

export function Header({ current }: { current: Route }) {
  return (
    <header className={styles.header}>
      <Hills />
      <div className={styles.inner}>
        <p className={styles.brand}>Gnome Village</p>
        <nav aria-label="Main">
          <ul className={styles.nav}>
            {NAV.map((route) => (
              <li key={route}>
                <a href={ROUTES[route].href} aria-current={route === current ? 'page' : undefined}>
                  {ROUTES[route].name}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
