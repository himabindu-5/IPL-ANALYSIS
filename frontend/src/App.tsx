import { useCallback, useEffect, useState } from 'react';
import { Navbar, type RouteId } from './components/Navbar';
import { DashboardPage } from './pages/DashboardPage';
import { MatchesPage } from './pages/MatchesPage';
import { PlayersPage } from './pages/PlayersPage';
import { TeamsPage } from './pages/TeamsPage';
import { VenuesPage } from './pages/VenuesPage';
import { BattingPage } from './pages/BattingPage';
import { BowlingPage } from './pages/BowlingPage';
import { HeadToHeadPage } from './pages/HeadToHeadPage';
import { PlayerComparisonPage } from './pages/PlayerComparisonPage';
import { AuctionPage } from './pages/AuctionPage';
import { fetchStatus } from './services/api';
import type { StatusResponse } from './types';
import { ThemeProvider } from './context/ThemeContext';

const ROUTE_PATHS: Record<RouteId, string> = {
  dashboard: '/',
  matches: '/matches',
  players: '/players',
  teams: '/teams',
  venues: '/venues',
  batting: '/batting',
  bowling: '/bowling',
  h2h: '/head-to-head',
  compare: '/compare',
  auction: '/auction',
};

function pathToRoute(pathname: string): RouteId {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const match = (Object.entries(ROUTE_PATHS) as Array<[RouteId, string]>).find(([, p]) => p === clean);
  if (match) return match[0];
  if (clean === '/h2h') return 'h2h';
  return 'dashboard';
}

export function AppContent() {
  const [activeTab, setActiveTab] = useState<RouteId>(() => pathToRoute(window.location.pathname));
  const [status, setStatus] = useState<StatusResponse | null>(null);

  const navigate = useCallback((route: RouteId) => {
    setActiveTab(route);
    const targetPath = ROUTE_PATHS[route];
    if (window.location.pathname !== targetPath) {
      window.history.pushState({ route }, '', targetPath);
    }
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setActiveTab(pathToRoute(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchStatus(controller.signal)
      .then((res) => setStatus(res))
      .catch((err) => {
        if (err?.name !== 'AbortError') console.error(err);
      });
    return () => controller.abort();
  }, []);

  const counts = status?.row_counts;

  return (
    <div className="min-h-screen bg-[var(--bg-page)] flex flex-col font-sans text-[var(--text-primary)] transition-colors duration-200">
      <Navbar activeTab={activeTab} onNavigate={navigate} />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {activeTab === 'dashboard' && <DashboardPage onNavigate={navigate} />}
        {activeTab === 'matches' && <MatchesPage />}
        {activeTab === 'players' && <PlayersPage onCompare={() => navigate('compare')} />}
        {activeTab === 'teams' && <TeamsPage />}
        {activeTab === 'venues' && <VenuesPage />}
        {activeTab === 'batting' && <BattingPage />}
        {activeTab === 'bowling' && <BowlingPage />}
        {activeTab === 'h2h' && <HeadToHeadPage />}
        {activeTab === 'compare' && <PlayerComparisonPage />}
        {activeTab === 'auction' && <AuctionPage />}
      </main>

      <footer className="bg-white dark:bg-[#0a0d17] border-t border-slate-200 dark:border-slate-800 py-8 mt-12 text-center text-xs text-slate-500 dark:text-slate-400 transition-colors duration-200">
        <div className="max-w-7xl mx-auto px-4 space-y-1.5">
          <div className="flex items-center justify-center space-x-2">
            <span className="font-extrabold font-heading text-sm text-slate-800 dark:text-white">
              IPL<span className="text-[#FB542B]">.</span>Analytics
            </span>
            <span className="text-[10px] bg-[#FB542B]/10 text-[#FB542B] px-2 py-0.5 rounded-full font-bold border border-[#FB542B]/30">
              Auction War Room
            </span>
          </div>
          <p className="font-semibold text-slate-700 dark:text-slate-300">
            Empirical IPL Analytics &amp; Valuation Platform (2008–2026)
          </p>
          {counts ? (
            <p className="text-slate-400 dark:text-slate-500 font-mono text-[11px]">
              {counts.matches?.toLocaleString()} matches • {counts.deliveries?.toLocaleString()} deliveries •{' '}
              {counts.players?.toLocaleString()} players • {counts.team_season_stats?.toLocaleString()} team-seasons
            </p>
          ) : (
            <p className="text-slate-400 dark:text-slate-500 font-mono text-[11px]">
              Historical ball-by-ball cricket dataset • Cricsheet &amp; verified identity registry
            </p>
          )}
        </div>
      </footer>
    </div>
  );
}

export function App() {
  return (
    <ThemeProvider>
      <AppContent />
    </ThemeProvider>
  );
}

export default App;
