import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { DashboardPage } from './components/DashboardPage';
import { WatchRoomPage } from './components/WatchRoomPage';
import { AuthModal, AuthMode } from './components/AuthModal';

type RouteState =
  | { view: 'landing' }
  | { view: 'dashboard'; modal?: 'create' | 'join' | null }
  | { view: 'room'; roomId: string; inviteCode?: string };

const BASE_PREFIX = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');

function parseLocation(): RouteState {
  let path = window.location.pathname;
  if (BASE_PREFIX && path.startsWith(BASE_PREFIX)) {
    path = path.slice(BASE_PREFIX.length) || '/';
  }
  const params = new URLSearchParams(window.location.search);
  const roomMatch = path.match(/^\/room\/([a-zA-Z0-9_-]+)\/?$/);
  if (roomMatch) {
    return {
      view: 'room',
      roomId: roomMatch[1],
      inviteCode: params.get('invite') || undefined,
    };
  }
  if (path.startsWith('/dashboard')) {
    return { view: 'dashboard', modal: null };
  }
  return { view: 'landing' };
}

function WatchTogetherRouter() {
  const { firebaseUser, authReady } = useAuth();
  const [route, setRoute] = useState<RouteState>(() => parseLocation());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [pendingRoute, setPendingRoute] = useState<RouteState | null>(null);

  const navigate = useCallback((next: RouteState) => {
    setRoute(next);
    let subUrl = '/';
    if (next.view === 'dashboard') subUrl = '/dashboard';
    if (next.view === 'room') {
      subUrl = `/room/${next.roomId}${next.inviteCode ? `?invite=${encodeURIComponent(next.inviteCode)}` : ''}`;
    }
    const url = `${BASE_PREFIX}${subUrl}`;
    if (window.location.pathname + window.location.search !== url) {
      window.history.pushState({}, '', url);
    }
  }, []);

  useEffect(() => {
    const onPop = () => setRoute(parseLocation());
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Route protection: redirect unauthenticated access cleanly to auth modal
  useEffect(() => {
    if (!authReady) return;
    if (!firebaseUser && (route.view === 'dashboard' || route.view === 'room')) {
      setPendingRoute(route);
      setAuthMode('signin');
      setAuthModalOpen(true);
    }
  }, [authReady, firebaseUser, route]);

  const handleRequireAuth = (target: RouteState, mode: AuthMode = 'signin') => {
    if (firebaseUser) {
      navigate(target);
      return;
    }
    setPendingRoute(target);
    setAuthMode(mode);
    setAuthModalOpen(true);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#09090b] flex items-center justify-center">
        <Loader2 className="w-6 h-6 animate-spin text-violet-500" />
      </div>
    );
  }

  return (
    <>
      {route.view === 'room' && firebaseUser ? (
        <WatchRoomPage
          roomId={route.roomId}
          inviteCode={route.inviteCode}
          onLeave={() => navigate({ view: 'dashboard', modal: null })}
        />
      ) : route.view === 'dashboard' && firebaseUser ? (
        <DashboardPage
          initialModal={route.modal}
          onEnterRoom={(roomId, inviteCode) => navigate({ view: 'room', roomId, inviteCode })}
          onGoHome={() => navigate({ view: 'landing' })}
        />
      ) : (
        <LandingPage
          isAuthenticated={Boolean(firebaseUser)}
          onOpenAuth={(mode) => {
            setAuthMode(mode);
            setPendingRoute({ view: 'dashboard', modal: null });
            setAuthModalOpen(true);
          }}
          onGoDashboard={() => navigate({ view: 'dashboard', modal: null })}
          onCreateRoomClick={() => handleRequireAuth({ view: 'dashboard', modal: 'create' }, 'signup')}
          onJoinRoomClick={() => handleRequireAuth({ view: 'dashboard', modal: 'join' }, 'signin')}
        />
      )}

      <AuthModal
        open={authModalOpen}
        initialMode={authMode}
        onClose={() => {
          setAuthModalOpen(false);
          if (!firebaseUser && (route.view === 'dashboard' || route.view === 'room')) {
            navigate({ view: 'landing' });
          }
        }}
        onSuccess={() => {
          if (pendingRoute) {
            navigate(pendingRoute);
            setPendingRoute(null);
          }
        }}
        contextNote={
          pendingRoute?.view === 'room'
            ? 'Sign in to join this private WatchTogether room.'
            : undefined
        }
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <WatchTogetherRouter />
      </AuthProvider>
    </ErrorBoundary>
  );
}
