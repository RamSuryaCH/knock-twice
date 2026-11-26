import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useLocation } from '../lib/router';
import { useFlashLit } from '../output/player';
import NightSky, { type SkyMode } from '../visuals/NightSky';
import Sigil from './Sigil';
import '../styles/shell.css';

/**
 * Ordered by what a new visitor needs: see it, use it, learn it. The two
 * practice extras and settings sit in their own groups, after a divider.
 */
const REPO = 'https://github.com/RamSuryaCH/knock-twice';

/** Footer links. All point at GitHub, so each says so to screen readers. */
const FOOTER_LINKS: ReadonlyArray<{ href: string; label: string }> = [
  { href: REPO, label: 'Source on GitHub' },
  { href: `${REPO}/blob/main/KIRO_USAGE.md`, label: 'How it was built with Kiro' },
  { href: `${REPO}#accessibility-statement`, label: 'Accessibility statement' },
  { href: `${REPO}/issues`, label: 'Report a problem' },
];

/** "KNOCK / TWICE", one group per word so the line only wraps between words. */
const FOOTER_MORSE: ReadonlyArray<string> = ['-.- -. --- -.-. -.-', '/', '- .-- .. -.-. .'];

const NAV: ReadonlyArray<{ to: string; label: string; group?: 'extra' | 'settings' }> = [
  { to: '/tour', label: 'Quick tour' },
  { to: '/face', label: 'Talk here' },
  { to: '/pair', label: 'Pair phones' },
  { to: '/tutorial', label: 'Learn' },
  { to: '/hunt', label: 'Ghost hunt', group: 'extra' },
  { to: '/telegram', label: 'Telegram', group: 'extra' },
  { to: '/settings', label: 'Settings', group: 'settings' },
];

export default function Layout({
  title,
  children,
  bare = false,
  sky = 'night',
}: {
  title: string;
  children: ReactNode;
  bare?: boolean;
  /** `moon` on the landing page, `still` (no motion) on screens with a tap pad. */
  sky?: SkyMode;
}) {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement | null>(null);
  const first = useRef(true);
  const lit = useFlashLit();

  useEffect(() => {
    // On phones the nav row scrolls sideways; keep the current page in view.
    const current = document.querySelector('.nav-link[aria-current="page"]');
    const nav = current?.closest('nav');
    if (current instanceof HTMLElement && nav instanceof HTMLElement && nav.scrollWidth > nav.clientWidth) {
      nav.scrollLeft = Math.max(0, current.offsetLeft - nav.clientWidth / 2 + current.offsetWidth / 2);
    }
  }, [pathname]);

  useEffect(() => {
    document.title = title === 'Knock Twice' ? 'Knock Twice: talk in touch' : `${title} | Knock Twice`;
    // Move focus to the page on client-side navigation (not on first load).
    if (first.current) {
      first.current = false;
      return;
    }
    const h1 = main.current?.querySelector('h1');
    if (h1 instanceof HTMLElement) {
      h1.setAttribute('tabindex', '-1');
      h1.focus({ preventScroll: true });
    }
  }, [pathname, title]);

  return (
    <div className={`shell${bare ? ' shell-bare' : ''}`}>
      <NightSky mode={sky} />
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <Link to="/" className="brand" aria-label="Knock Twice, home">
          <Sigil size={34} />
          <span className="brand-word">
            Knock <em>Twice</em>
          </span>
        </Link>
        <nav aria-label="Main">
          <ul className="nav-list">
            {NAV.map((item, i) => {
              const current = pathname === item.to || (item.to === '/pair' && (pathname.startsWith('/join') || pathname.startsWith('/room')));
              const startsGroup = item.group !== undefined && NAV[i - 1]?.group !== item.group;
              return (
                <li key={item.to} className={startsGroup ? 'nav-group-start' : undefined}>
                  <Link to={item.to} className="nav-link" aria-current={current ? 'page' : undefined}>
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>
      <main id="main" ref={main} tabIndex={-1}>
        {children}
      </main>
      {!bare && (
        <footer className="site-footer">
          <div className="footer-inner">
            <div className="footer-top">
              <p className="footer-mark">
                <Sigil size={22} /> <span>Knock Twice</span>
              </p>
              <nav aria-label="Footer">
                <ul className="footer-links">
                  {FOOTER_LINKS.map((link) => (
                    <li key={link.href}>
                      <a className="footer-link" href={link.href} rel="noopener noreferrer">
                        {link.label}
                        <span className="sr-only"> (opens GitHub)</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
            <p className="footer-credits">
              Made in India by Ram Surya Chelluboyina for Kiroween 2026. MIT licensed, fonts under the SIL Open Font License.
            </p>
            <p className="footer-morse" aria-hidden="true">
              {FOOTER_MORSE.map((word, i) => (
                <span key={i} className="footer-morse-word">
                  {word}
                </span>
              ))}
            </p>
            <p className="footer-farewell">Happy Kiroween. Knock twice if you can hear us.</p>
          </div>
        </footer>
      )}
      <div className={`flash-overlay${lit ? ' is-lit' : ''}`} aria-hidden="true" />
    </div>
  );
}
