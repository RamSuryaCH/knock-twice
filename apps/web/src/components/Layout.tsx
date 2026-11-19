import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useLocation } from '../lib/router';
import { useFlashLit } from '../output/player';
import Sigil from './Sigil';

const NAV: ReadonlyArray<{ to: string; label: string }> = [
  { to: '/tutorial', label: 'Learn' },
  { to: '/tour', label: 'Judge tour' },
  { to: '/face', label: 'Face to face' },
  { to: '/pair', label: 'Pair devices' },
  { to: '/settings', label: 'Settings' },
];

export default function Layout({ title, children, bare = false }: { title: string; children: ReactNode; bare?: boolean }) {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement | null>(null);
  const first = useRef(true);
  const lit = useFlashLit();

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
            {NAV.map((item) => {
              const current = pathname === item.to || (item.to === '/pair' && (pathname.startsWith('/join') || pathname.startsWith('/room')));
              return (
                <li key={item.to}>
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
            <p className="footer-mark">
              <Sigil size={22} /> <span>Knock Twice</span>
            </p>
            <p>
              Made in India by Ram Surya Chelluboyina for Kiroween 2026. Open source under the MIT license. Fonts under the SIL Open Font
              License. Every sound is synthesized and every drawing is hand-made SVG.
            </p>
            <p className="footer-morse" aria-hidden="true">
              -.- -. --- -.-. -.- / - .-- .. -.-. .
            </p>
          </div>
        </footer>
      )}
      <div className={`flash-overlay${lit ? ' is-lit' : ''}`} aria-hidden="true" />
    </div>
  );
}
