import { Component, useEffect, type ErrorInfo, type ReactNode } from 'react';
import type { Role } from '@knock-twice/protocol';
import { useReducedMotion } from './lib/motion';
import { matchPath, useLocation } from './lib/router';
import { useSettings } from './lib/settings';
import FaceToFace from './screens/FaceToFace';
import GhostHunt from './screens/GhostHunt';
import Landing from './screens/Landing';
import NotFound from './screens/NotFound';
import Pair, { Join } from './screens/Pair';
import Room from './screens/Room';
import Settings from './screens/Settings';
import Telegram from './screens/Telegram';
import Tour from './screens/Tour';
import Tutorial from './screens/Tutorial';

function Routes() {
  const { pathname, search } = useLocation();
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  if (path === '/') return <Landing />;
  if (path === '/tutorial') return <Tutorial />;
  if (path === '/tour') return <Tour />;
  if (path === '/face') return <FaceToFace />;
  if (path === '/pair' || path === '/join') return <Pair />;
  if (path === '/settings') return <Settings />;
  if (path === '/telegram') return <Telegram />;
  if (path === '/hunt') return <GhostHunt />;
  const join = matchPath('/join/:code', path);
  if (join !== null) return <Join code={join.code as string} />;
  const room = matchPath('/room/:code', path);
  if (room !== null) {
    const role: Role = search.get('role') === 'tapper' ? 'tapper' : 'speaker';
    return <Room key={`${room.code as string}-${role}`} code={room.code as string} role={role} />;
  }
  return <NotFound />;
}

/** Mirrors theme, motion and text-size preferences onto <html> for CSS. */
function DocumentPrefs() {
  const s = useSettings();
  const reduced = useReducedMotion();
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = s.theme;
    root.dataset.motion = reduced ? 'reduce' : 'full';
    root.dataset.text = s.largeText ? 'large' : 'normal';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', s.theme === 'contrast' ? '#000000' : '#08060d');
  }, [s.theme, s.largeText, reduced]);
  return null;
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Knock Twice crashed', error, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.error !== null) {
      return (
        <div className="crash" role="alert">
          <h1 className="h2">The candle went out</h1>
          <p>Something broke on this screen. Your settings are safe.</p>
          <button type="button" className="btn btn-primary" onClick={() => window.location.assign('/')}>
            Light it again
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <DocumentPrefs />
      <Routes />
    </ErrorBoundary>
  );
}
