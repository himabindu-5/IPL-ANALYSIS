import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUpDown, Download, Search, Target } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fetchBowlingAnalytics, fetchSeasons } from '../services/api';
import type { BowlingAnalyticsResponse, SeasonInfo } from '../types';
import { Pagination } from '../components/Pagination';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { EmptyState } from '../components/EmptyState';
import { ErrorMessage } from '../components/ErrorMessage';
import { formatCricketOvers, formatDecimal, formatInt } from '../utils/formatters';
import { exportChartContainerToPng, exportRowsToCsv } from '../utils/export';

export const BowlingPage: React.FC = () => {
  const [data, setData] = useState<BowlingAnalyticsResponse | null>(null);
  const [seasons, setSeasons] = useState<SeasonInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [selectedSeason, setSelectedSeason] = useState('All');
  const [sortBy, setSortBy] = useState('wickets');
  const [order, setOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const chartRef = useRef<HTMLDivElement>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchSeasons(controller.signal)
      .then(setSeasons)
      .catch((err) => {
        if (err?.name !== 'AbortError') console.error(err);
      });
    return () => controller.abort();
  }, []);

  const loadBowling = useCallback(async (signal?: AbortSignal) => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchBowlingAnalytics(selectedSeason, appliedSearch, sortBy, order, page, 25, signal);
      if (reqId === reqIdRef.current) setData(res);
    } catch (err: any) {
      if (err?.name !== 'AbortError' && reqId === reqIdRef.current) {
        setError(err.message || 'Failed to load bowling analytics');
      }
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [selectedSeason, appliedSearch, sortBy, order, page]);

  useEffect(() => {
    const controller = new AbortController();
    loadBowling(controller.signal);
    return () => controller.abort();
  }, [loadBowling]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
    setPage(1);
  };

  const handleQuickChip = (name: string) => {
    setSearchInput(name);
    setAppliedSearch(name);
    setPage(1);
  };

  const handleSort = (col: string) => {
    if (sortBy === col) {
      setOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setOrder(col === 'economy' || col === 'bowling_average' || col === 'bowling_strike_rate' ? 'asc' : 'desc');
    }
    setPage(1);
  };

  const resetFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setSelectedSeason('All');
    setSortBy('wickets');
    setOrder('desc');
    setPage(1);
  };

  const handleExportCsv = () => {
    if (!data?.data.length) return;
    exportRowsToCsv(
      `ipl-bowling-${selectedSeason}-${sortBy}.csv`,
      ['Player ID', 'Full Name', 'Display Name', 'Season', 'Matches', 'Innings', 'Wickets', 'Overs', 'Legal Balls', 'Runs Conceded', 'Economy', 'Average', 'Strike Rate'],
      data.data.map((r) => [
        r.player_id, r.full_name || r.display_name, r.display_name, r.season,
        r.matches, r.innings, r.wickets, r.overs_display || formatCricketOvers(r.legal_balls),
        r.legal_balls, r.runs_conceded, r.economy, r.bowling_average, r.bowling_strike_rate,
      ])
    );
  };

  const sortHeaderClass = (col: string) =>
    `py-3 px-4 text-right cursor-pointer select-none transition-colors ${
      sortBy === col ? 'text-emerald-500' : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
    }`;

  return (
    <div className="space-y-6">
      <div className="brave-card p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <Target className="w-5 h-5 text-emerald-500" />
            Bowling Analytics &amp; Leaderboard
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            True cricket overs notation, bowler-credited wickets, economy (legal balls / 6), average &amp; strike rate
          </p>
        </div>

        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              aria-label="Search bowlers"
              placeholder="Search 'Bumrah', 'Chahal', 'Rashid'..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full pl-9 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#FB542B]"
            />
          </div>

          <select
            aria-label="Filter bowling by season"
            value={selectedSeason}
            onChange={(e) => { setSelectedSeason(e.target.value); setPage(1); }}
            className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-hidden cursor-pointer"
          >
            <option value="All" className="dark:bg-[#121624]">All Seasons</option>
            {seasons.map((s) => (
              <option key={s.season} value={s.season} className="dark:bg-[#121624]">{s.season}</option>
            ))}
          </select>

          <button type="submit" className="brave-btn-primary px-4 py-1.5 text-xs font-bold">
            Search
          </button>

          <button type="button" onClick={handleExportCsv} disabled={!data?.data.length} className="brave-btn-secondary px-3 py-1.5 text-xs gap-1.5">
            <Download className="w-3.5 h-3.5" />
            <span>CSV</span>
          </button>

          {(appliedSearch || searchInput || selectedSeason !== 'All') && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-[#FB542B] bg-[#FB542B]/10 hover:bg-[#FB542B]/20 px-3 py-1.5 rounded-xl border border-[#FB542B]/30 cursor-pointer"
            >
              Reset
            </button>
          )}
        </form>
      </div>

      {/* Quick Bowler Chips */}
      <div className="flex items-center space-x-2 overflow-x-auto no-scrollbar py-1">
        <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0">Bowlers:</span>
        {['Jasprit Bumrah', 'YS Chahal', 'Rashid Khan', 'Mohammed Shami', 'Sunil Narine', 'Bhuvneshwar Kumar'].map((name) => (
          <button
            key={name}
            type="button"
            onClick={() => handleQuickChip(name)}
            className={`px-2.5 py-1 rounded-full text-xs font-medium border whitespace-nowrap transition-all cursor-pointer ${
              appliedSearch === name
                ? 'bg-emerald-500 text-white border-emerald-500'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-emerald-500/50 hover:text-emerald-500'
            }`}
          >
            {name}
          </button>
        ))}
      </div>

      {error ? (
        <ErrorMessage message={error} onRetry={() => loadBowling()} />
      ) : (
        <>
          {data?.top_chart && data.top_chart.length > 0 && (
            <div className="brave-card p-5" ref={chartRef}>
              <div className="flex items-center justify-between gap-2 mb-3">
                <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white">
                  Top 10 Wicket Takers {selectedSeason !== 'All' ? `(${selectedSeason})` : '(Career Aggregate)'}
                </h3>
                <button
                  type="button"
                  onClick={() => exportChartContainerToPng(chartRef.current, `ipl-top-bowlers-${selectedSeason}`)}
                  className="brave-btn-secondary px-2.5 py-1 text-[11px] gap-1 no-print"
                >
                  <Download className="w-3 h-3" />
                  <span>PNG</span>
                </button>
              </div>
              <div className="h-60">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.top_chart}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 163, 184, 0.15)" />
                    <XAxis dataKey="display_name" tick={{ fontSize: 10, fill: '#94a3b8' }} interval={0} angle={-25} textAnchor="end" height={48} />
                    <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '12px' }} />
                    <Bar dataKey="total_wickets" fill="#10b981" radius={[4, 4, 0, 0]} name="Wickets Taken" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {loading ? (
            <LoadingSpinner message="Calculating bowling analytics..." />
          ) : !data || data.data.length === 0 ? (
            <EmptyState onReset={resetFilters} />
          ) : (
            <div className="brave-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-white/[0.08] text-[11px] font-bold uppercase tracking-wider">
                      <th className="py-3 px-4 text-slate-500 dark:text-slate-400">Player</th>
                      <th className="py-3 px-4 text-slate-500 dark:text-slate-400">Season</th>
                      {[
                        ['matches', 'Matches'],
                        ['innings', 'Innings'],
                        ['wickets', 'Wickets'],
                        ['overs', 'Overs'],
                        ['runs_conceded', 'Runs Conceded'],
                        ['economy', 'Economy'],
                        ['bowling_average', 'Average'],
                        ['bowling_strike_rate', 'Strike Rate'],
                      ].map(([col, label]) => (
                        <th key={col} className={sortHeaderClass(col)} onClick={() => handleSort(col)}>
                          <div className="flex items-center justify-end space-x-1">
                            <span>{label}</span>
                            <ArrowUpDown className="w-3 h-3" />
                          </div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] font-medium text-slate-700 dark:text-slate-300">
                    {data.data.map((row) => (
                      <tr key={`${row.player_id}-${row.season}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-extrabold text-slate-900 dark:text-white">{row.full_name || row.display_name}</div>
                          {row.full_name && row.full_name !== row.display_name && (
                            <div className="text-[11px] text-slate-400 font-mono">({row.display_name})</div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span className="text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 rounded-full border border-emerald-500/20">
                            {row.season}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">{formatInt(row.matches)}</td>
                        <td className="py-3 px-4 text-right">{formatInt(row.innings)}</td>
                        <td className="py-3 px-4 text-right font-black text-emerald-500 text-sm">{formatInt(row.wickets)}</td>
                        <td className="py-3 px-4 text-right text-slate-500 dark:text-slate-400 font-mono">
                          {row.overs_display || formatCricketOvers(row.legal_balls)}
                        </td>
                        <td className="py-3 px-4 text-right">{formatInt(row.runs_conceded)}</td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 dark:text-white">{formatDecimal(row.economy)}</td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 dark:text-white">{formatDecimal(row.bowling_average)}</td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 dark:text-white">{formatDecimal(row.bowling_strike_rate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <Pagination page={data.page} pages={data.pages} total={data.total} limit={data.limit} onPageChange={setPage} />
            </div>
          )}
        </>
      )}
    </div>
  );
};
