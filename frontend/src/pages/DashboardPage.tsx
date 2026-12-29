import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Calendar, Disc, Download, Flame, Layers, RotateCcw, Shield, Trophy, Users } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchDashboard } from '../services/api';
import type { DashboardResponse } from '../types';
import type { RouteId } from '../components/Navbar';
import { StatCard } from '../components/StatCard';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { ErrorMessage } from '../components/ErrorMessage';
import { exportChartContainerToPng } from '../utils/export';

export const DashboardPage: React.FC<{ onNavigate?: (route: RouteId) => void }> = ({ onNavigate }) => {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedSeason, setSelectedSeason] = useState('All');
  const [selectedTeam, setSelectedTeam] = useState('All');
  const trendChartRef = useRef<HTMLDivElement>(null);
  const reqIdRef = useRef(0);

  const loadData = useCallback(async (signal?: AbortSignal) => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchDashboard(selectedSeason, selectedTeam, signal);
      if (reqId === reqIdRef.current) setData(res);
    } catch (err: any) {
      if (err?.name !== 'AbortError' && reqId === reqIdRef.current) {
        setError(err.message || 'Failed to load dashboard statistics');
      }
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [selectedSeason, selectedTeam]);

  useEffect(() => {
    const controller = new AbortController();
    loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  const handleReset = () => {
    setSelectedSeason('All');
    setSelectedTeam('All');
  };

  if (loading && !data) return <LoadingSpinner message="Loading dashboard statistics..." />;
  if (error && !data) return <ErrorMessage message={error} onRetry={() => loadData()} />;

  const summary = data?.summary;
  const charts = data?.charts;
  const isFiltered = selectedSeason !== 'All' || selectedTeam !== 'All';

  const TOSS_COLORS = ['#FB542B', '#434FCF'];
  const OUTCOME_COLORS = ['#3B82F6', '#10B981', '#F59E0B', '#64748B', '#EC4899'];
  const BOUNDARY_COLORS = ['#FB542B', '#434FCF', '#10B981', '#F59E0B'];

  return (
    <div className="space-y-6">
      {/* Header & Filter Controls */}
      <div className="brave-card p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#FB542B]" />
              IPL Master Overview &amp; Analytics
            </h1>
            {summary && (
              <span className="text-[10px] bg-[#FB542B]/10 text-[#FB542B] font-bold px-2 py-0.5 rounded-full border border-[#FB542B]/30">
                {summary.total_seasons} Seasons
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
            {summary
              ? `${summary.total_matches.toLocaleString()} matches and ${summary.total_deliveries.toLocaleString()} regular-innings deliveries${isFiltered ? ' (filtered)' : ''}`
              : 'Empirically verified historical IPL metrics'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center space-x-2 bg-slate-50 dark:bg-slate-800/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700">
            <Calendar className="w-4 h-4 text-slate-400" />
            <label htmlFor="dash-season" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Season:
            </label>
            <select
              id="dash-season"
              value={selectedSeason}
              onChange={(e) => setSelectedSeason(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer"
            >
              <option value="All" className="dark:bg-[#121624]">All Seasons</option>
              {summary?.available_seasons.map((s) => (
                <option key={s} value={s} className="dark:bg-[#121624]">{s}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center space-x-2 bg-slate-50 dark:bg-slate-800/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700">
            <Shield className="w-4 h-4 text-slate-400" />
            <label htmlFor="dash-team" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Team:
            </label>
            <select
              id="dash-team"
              value={selectedTeam}
              onChange={(e) => setSelectedTeam(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer max-w-[160px]"
            >
              <option value="All" className="dark:bg-[#121624]">All Teams</option>
              {(summary?.available_teams || []).map((t) => (
                <option key={t} value={t} className="dark:bg-[#121624]">{t}</option>
              ))}
            </select>
          </div>

          {isFiltered && (
            <button
              type="button"
              onClick={handleReset}
              className="flex items-center space-x-1 text-xs font-semibold text-[#FB542B] bg-[#FB542B]/10 hover:bg-[#FB542B]/20 px-3 py-1.5 rounded-xl border border-[#FB542B]/30 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {error && <ErrorMessage message={error} onRetry={() => loadData()} />}

      {/* Summary Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <StatCard
          title="Matches"
          value={summary?.total_matches || 0}
          subtitle={isFiltered ? 'Matching active filters' : 'Clean match records'}
          icon={Trophy}
          color="blue"
        />
        <StatCard
          title={isFiltered ? 'Active Players' : 'Total Players'}
          value={summary?.total_players || 0}
          subtitle={
            isFiltered
              ? `Out of ${(summary?.global_total_players || 0).toLocaleString()} in registry`
              : 'Master player registry'
          }
          icon={Users}
          color="indigo"
        />
        <StatCard
          title="Deliveries"
          value={summary?.total_deliveries || 0}
          subtitle="Regular innings (excl. Super Over)"
          icon={Layers}
          color="purple"
        />
        <StatCard
          title="Seasons (Global)"
          value={summary?.total_seasons || 0}
          subtitle="All available seasons"
          icon={Calendar}
          color="emerald"
        />
        <StatCard
          title={selectedTeam !== 'All' ? 'Team Wins' : 'Recorded Wins'}
          value={summary?.total_wins || 0}
          subtitle="Decisive match results"
          icon={Activity}
          color="rose"
        />
      </div>

      {/* Pie Charts Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="brave-card p-5">
          <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white flex items-center space-x-1.5">
            <Disc className="w-4 h-4 text-[#FB542B]" />
            <span>Toss Decision Share</span>
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2">Bat vs Field preference {isFiltered ? '(filtered)' : '(global)'}</p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={charts?.toss_decision_pie || []} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={45} outerRadius={75} paddingAngle={3}>
                  {(charts?.toss_decision_pie || []).map((_, index) => (
                    <Cell key={`toss-${index}`} fill={TOSS_COLORS[index % TOSS_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(val: any) => [`${val} Matches`, 'Decisions']} contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="brave-card p-5">
          <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white flex items-center space-x-1.5">
            <Trophy className="w-4 h-4 text-emerald-500" />
            <span>Win Condition Breakdown</span>
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2">Chasing vs Defending vs Ties {isFiltered ? '(filtered)' : '(global)'}</p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={charts?.match_outcome_pie || []} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={45} outerRadius={75} paddingAngle={3}>
                  {(charts?.match_outcome_pie || []).map((_, index) => (
                    <Cell key={`out-${index}`} fill={OUTCOME_COLORS[index % OUTCOME_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(val: any) => [`${val} Matches`, 'Outcomes']} contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="brave-card p-5">
          <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white flex items-center space-x-1.5">
            <Flame className="w-4 h-4 text-[#FB542B]" />
            <span>Boundary &amp; Run Share</span>
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-2">
            {selectedTeam !== 'All' ? `${selectedTeam} batting` : 'All teams'} {selectedSeason !== 'All' ? `• ${selectedSeason}` : ''}
          </p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={charts?.boundary_share_pie || []} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={45} outerRadius={75} paddingAngle={3}>
                  {(charts?.boundary_share_pie || []).map((entry, index) => (
                    <Cell key={`bnd-${index}`} fill={entry.color || BOUNDARY_COLORS[index % BOUNDARY_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip formatter={(val: any) => [`${Number(val).toLocaleString()} Runs`, 'Contribution']} contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Main Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="brave-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white">Matches Per Season</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Global match volume across all seasons (unfiltered)</p>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 px-2.5 py-1 rounded-full">
              Global
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.season_matches || []}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="season" tick={{ fontSize: 10, fill: '#94a3b8' }} interval={0} angle={-30} textAnchor="end" height={42} />
                <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '12px' }} />
                <Bar dataKey="matches" fill="#434FCF" radius={[4, 4, 0, 0]} name="Total Matches" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="brave-card p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white">Team Victories Leaderboard</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {selectedSeason !== 'All' ? `Top winners in ${selectedSeason}` : 'All-time decisive match wins'}
              </p>
            </div>
            <span className="text-[10px] font-bold uppercase tracking-wider bg-emerald-500/10 text-emerald-500 px-2.5 py-1 rounded-full">
              {selectedSeason !== 'All' ? selectedSeason : 'Global'}
            </span>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts?.team_wins || []} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <YAxis dataKey="team" type="category" width={145} tick={{ fontSize: 10, fill: '#94a3b8' }} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '12px' }} />
                <Bar dataKey="wins" fill="#10b981" radius={[0, 4, 4, 0]} name="Total Wins" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="brave-card p-5 lg:col-span-2" ref={trendChartRef}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white">Season Run Scoring &amp; Extra Trends</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {selectedTeam !== 'All' ? `${selectedTeam} batting totals per season (regular innings)` : 'Aggregate regular-innings runs and extras per season'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => exportChartContainerToPng(trendChartRef.current, `ipl-season-trends-${selectedTeam.replace(/\s+/g, '_')}`)}
              className="brave-btn-secondary px-3 py-1.5 text-xs gap-1.5 no-print"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export PNG</span>
            </button>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={charts?.season_trends || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                <XAxis dataKey="season" tick={{ fontSize: 10, fill: '#94a3b8' }} interval={0} angle={-30} textAnchor="end" height={42} />
                <YAxis yAxisId="left" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '12px' }} />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Line yAxisId="left" type="monotone" dataKey="total_runs" stroke="#FB542B" strokeWidth={2.5} name="Total Runs" dot={false} />
                <Line yAxisId="right" type="monotone" dataKey="extra_runs" stroke="#F59E0B" strokeWidth={2} name="Extra Runs" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Quick Navigation Links */}
      {onNavigate && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { id: 'compare' as RouteId, label: 'Compare Players', desc: '2–4 player trends' },
            { id: 'venues' as RouteId, label: 'Venue Analytics', desc: 'Stadium scoring & bias' },
            { id: 'auction' as RouteId, label: 'Auction War Room', desc: 'Simulate bids & XI' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className="brave-card p-4 text-left hover:border-[#FB542B]/50 transition-colors cursor-pointer"
            >
              <div className="font-bold font-heading text-sm text-slate-900 dark:text-white">{item.label}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.desc}</div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
