import React, { useState } from 'react';
import {
  Activity,
  Flame,
  GitCompareArrows,
  MapPin,
  Menu,
  Moon,
  Shield,
  Sparkles,
  Sun,
  Swords,
  Target,
  Trophy,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

export type RouteId =
  | 'dashboard'
  | 'matches'
  | 'players'
  | 'teams'
  | 'venues'
  | 'batting'
  | 'bowling'
  | 'h2h'
  | 'compare'
  | 'auction';

interface NavGroup {
  label: string;
  items: Array<{
    id: RouteId;
    label: string;
    icon: React.FC<{ className?: string }>;
    highlight?: boolean;
  }>;
}

export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: Activity }],
  },
  {
    label: 'Explore',
    items: [
      { id: 'matches', label: 'Matches', icon: Trophy },
      { id: 'players', label: 'Players', icon: Users },
      { id: 'teams', label: 'Teams', icon: Shield },
      { id: 'venues', label: 'Venues', icon: MapPin },
    ],
  },
  {
    label: 'Analytics',
    items: [
      { id: 'batting', label: 'Batting', icon: Zap },
      { id: 'bowling', label: 'Bowling', icon: Target },
      { id: 'h2h', label: 'Head-to-Head', icon: Swords },
      { id: 'compare', label: 'Compare', icon: GitCompareArrows },
    ],
  },
  {
    label: 'Intelligence',
    items: [{ id: 'auction', label: 'Auction War Room', icon: Sparkles, highlight: true }],
  },
];

interface NavbarProps {
  activeTab: RouteId;
  onNavigate: (tab: RouteId) => void;
}

export const Navbar: React.FC<NavbarProps> = ({ activeTab, onNavigate }) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const { theme, setTheme } = useTheme();

  const handleNav = (id: RouteId) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-40 backdrop-blur-md bg-white/90 dark:bg-[#0a0d17]/90 border-b border-slate-200/80 dark:border-slate-800/80 transition-colors duration-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Brand */}
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="flex items-center space-x-3 text-left group select-none cursor-pointer"
          >
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-[#FB542B] to-[#434FCF] p-[2px] shadow-md shadow-orange-500/20 group-hover:scale-105 transition-transform">
              <div className="w-full h-full bg-[#0a0d17] rounded-[14px] flex items-center justify-center text-white">
                <Trophy className="w-5 h-5 text-[#FB542B]" />
              </div>
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <span className="font-extrabold font-heading text-xl tracking-tight text-slate-900 dark:text-white">
                  IPL<span className="text-[#FB542B]">.</span>Analytics
                </span>
                <span className="bg-[#FB542B]/10 text-[#FB542B] text-[11px] font-bold px-2 py-0.5 rounded-full border border-[#FB542B]/30">
                  2008–2026
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium hidden sm:block">
                Empirical Cricket Intelligence &amp; Auction War Room
              </p>
            </div>
          </button>

          {/* Theme Switcher & Mobile Menu (No DB status pill per user rule) */}
          <div className="flex items-center space-x-2 sm:space-x-3">
            <div
              role="group"
              aria-label="Theme mode"
              className="flex items-center bg-slate-100 dark:bg-slate-800/80 p-1 rounded-full border border-slate-200 dark:border-slate-700/60"
            >
              <button
                type="button"
                onClick={() => setTheme('light')}
                title="Light Mode"
                aria-label="Switch to light mode"
                aria-pressed={theme === 'light'}
                className={`p-1.5 rounded-full text-xs transition-all cursor-pointer ${
                  theme === 'light'
                    ? 'bg-white text-amber-500 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                title="Dark Mode"
                aria-label="Switch to dark mode"
                aria-pressed={theme === 'dark'}
                className={`p-1.5 rounded-full text-xs transition-all cursor-pointer ${
                  theme === 'dark'
                    ? 'bg-slate-700 text-indigo-300 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTheme('brave')}
                title="Brave Theme"
                aria-label="Switch to Brave theme"
                aria-pressed={theme === 'brave'}
                className={`flex items-center space-x-1 px-2 py-1 rounded-full text-[11px] font-bold transition-all cursor-pointer ${
                  theme === 'brave'
                    ? 'bg-gradient-to-r from-[#FB542B] to-[#434FCF] text-white shadow-md shadow-orange-500/20'
                    : 'text-slate-500 hover:text-[#FB542B] dark:text-slate-400'
                }`}
              >
                <Flame className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Brave</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Toggle navigation menu"
              aria-expanded={mobileMenuOpen}
            >
              {mobileMenuOpen ? <X className="w-6 h-6 text-[#FB542B]" /> : <Menu className="w-6 h-6" />}
            </button>
          </div>
        </div>

        {/* Desktop Navigation */}
        <nav
          aria-label="Primary navigation"
          className="hidden lg:flex items-center space-x-1 overflow-x-auto no-scrollbar py-2 border-t border-slate-100 dark:border-slate-800/60"
        >
          {NAV_GROUPS.flatMap((g, gIdx) => [
            ...(gIdx > 0
              ? [
                  <span
                    key={`sep-${g.label}`}
                    aria-hidden="true"
                    className="h-4 w-px bg-slate-200 dark:bg-slate-800 mx-1 shrink-0"
                  />,
                ]
              : []),
            ...g.items.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleNav(tab.id)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-all duration-150 cursor-pointer ${
                    isActive
                      ? tab.highlight
                        ? 'bg-gradient-to-r from-[#FB542B] to-[#E0350B] text-white shadow-md shadow-orange-500/25'
                        : 'bg-[#434FCF] text-white shadow-sm'
                      : tab.highlight
                        ? 'text-[#FB542B] bg-[#FB542B]/10 hover:bg-[#FB542B]/20 border border-[#FB542B]/30'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800/70'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 ${
                      isActive ? 'text-white' : tab.highlight ? 'text-[#FB542B]' : 'text-slate-400'
                    }`}
                  />
                  <span>{tab.label}</span>
                </button>
              );
            }),
          ])}
        </nav>
      </div>

      {/* Mobile Grouped Drawer */}
      {mobileMenuOpen && (
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0d111c] px-4 pt-3 pb-6 space-y-4 shadow-2xl max-h-[80vh] overflow-y-auto"
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-3 mb-1.5">
                {group.label}
              </div>
              <div className="grid grid-cols-1 gap-1">
                {group.items.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => handleNav(tab.id)}
                      aria-current={isActive ? 'page' : undefined}
                      className={`flex items-center space-x-3 w-full px-3.5 py-2.5 rounded-xl text-sm font-semibold transition-all ${
                        isActive
                          ? tab.highlight
                            ? 'bg-gradient-to-r from-[#FB542B] to-[#E0350B] text-white shadow-md'
                            : 'bg-[#434FCF] text-white'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 ${
                          isActive ? 'text-white' : tab.highlight ? 'text-[#FB542B]' : 'text-slate-400'
                        }`}
                      />
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      )}
    </header>
  );
};
