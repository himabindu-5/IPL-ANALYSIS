import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Calendar, Download, MapPin, RotateCcw, Shield } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { fetchVenuesAnalytics } from '../services/api';
import type { VenuesResponse } from '../types';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { ErrorMessage } from '../components/ErrorMessage';
import { EmptyState } from '../components/EmptyState';
import { formatDecimal } from '../utils/formatters';
import { exportRowsToCsv } from '../utils/export';

export const VenuesPage: React.FC = () => {
  const [data, setData] = useState<VenuesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedSeason, setSelectedSeason] = useState('All');
  const [selectedTeam, setSelectedTeam] = useState('All');
  const [selectedVenue, setSelectedVenue] = useState('All');
  const reqIdRef = useRef(0);

  const loadVenues = useCallback(async (signal?: AbortSignal) => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchVenuesAnalytics(selectedSeason, selectedTeam, selectedVenue, signal);
      if (reqId === reqIdRef.current) setData(res);
    } catch (err: any) {
      if (err?.name !== 'AbortError' && reqId === reqIdRef.current) {
        setError(err.message || 'Failed to load venue analytics');
      }
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [selectedSeason, selectedTeam, selectedVenue]);

  useEffect(() => {
    const controller = new AbortController();
    loadVenues(controller.signal);
    return () => controller.abort();
  }, [loadVenues]);

  const resetFilters = () => {
    setSelectedSeason('All');
    setSelectedTeam('All');
    setSelectedVenue('All');
  };

  const handleExportCsv = () => {
    if (!data?.venues.length) return;
    exportRowsToCsv(
      `ipl-venues-${selectedSeason}-${selectedVenue === 'All' ? 'all' : 'selected'}.csv`,
      ['Venue', 'City', 'Matches', 'Avg 1st Innings', 'Highest Score', 'Lowest Score', 'Bat First Wins', 'Chasing Wins', 'Ties', 'No Results'],
      data.venues.map((v) => [
        v.venue, v.city, v.matches, v.avg_first_innings, v.highest_score, v.lowest_score,
        v.bat_first_wins, v.chasing_wins, v.ties, v.no_results,
      ])
    );
  };

  const isFiltered = selectedSeason !== 'All' || selectedTeam !== 'All' || selectedVenue !== 'All';

  return (
    <div className="space-y-6">
      <div className="brave-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <MapPin className="w-5 h-5 text-[#FB542B]" />
              Venue Analytics &amp; Ground Intelligence
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Canonical stadium mapping preserves distinct grounds in the same city; regular innings (1 &amp; 2) totals only
            </p>
          </div>

          <button type="button" onClick={handleExportCsv} disabled={!data?.venues.length} className="brave-btn-secondary px-3.5 py-2 text-xs gap-1.5 self-start">
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-white/[0.08]">
          <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700">
            <MapPin className="w-4 h-4 text-slate-400" />
            <select
              aria-label="Filter by venue"
              value={selectedVenue}
              onChange={(e) => setSelectedVenue(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer max-w-[260px]"
            >
              <option value="All" className="dark:bg-[#121624]">All Venues ({data?.available_venues.length || 0})</option>
              {(data?.available_venues || []).map((v) => (
                <option key={v} value={v} className="dark:bg-[#121624]">{v}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700">
            <Calendar className="w-4 h-4 text-slate-400" />
            <select
              aria-label="Filter venues by season"
              value={selectedSeason}
              onChange={(e) => setSelectedSeason(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer"
            >
              <option value="All" className="dark:bg-[#121624]">All Seasons</option>
              {(data?.available_seasons || []).map((s) => (
                <option key={s} value={s} className="dark:bg-[#121624]">{s}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800/80 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700">
            <Shield className="w-4 h-4 text-slate-400" />
            <select
              aria-label="Filter venues by team"
              value={selectedTeam}
              onChange={(e) => setSelectedTeam(e.target.value)}
              className="bg-transparent text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer max-w-[180px]"
            >
              <option value="All" className="dark:bg-[#121624]">All Teams</option>
              {(data?.available_teams || []).map((t) => (
                <option key={t} value={t} className="dark:bg-[#121624]">{t}</option>
              ))}
            </select>
          </div>

          {isFiltered && (
            <button
              type="button"
              onClick={resetFilters}
              className="flex items-center gap-1 text-xs font-semibold text-[#FB542B] bg-[#FB542B]/10 hover:bg-[#FB542B]/20 px-3 py-1.5 rounded-xl border border-[#FB542B]/30 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {error ? (
        <ErrorMessage message={error} onRetry={() => loadVenues()} />
      ) : loading ? (
        <LoadingSpinner message="Aggregating stadium scoring trends..." />
      ) : !data || data.venues.length === 0 ? (
        <EmptyState title="No matches for this filter" onReset={resetFilters} />
      ) : (
        <div className="space-y-6">
          {/* Charts Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="brave-card p-5">
              <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white mb-3">
                Average 1st Innings Score by Season
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.scoring_trends}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                    <XAxis dataKey="season" tick={{ fontSize: 10, fill: '#94a3b8' }} interval={0} angle={-30} textAnchor="end" height={42} />
                    <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} domain={['auto', 'auto']} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }} />
                    <Line type="monotone" dataKey="avg_first_innings" stroke="#FB542B" strokeWidth={2.5} name="Avg 1st Innings" connectNulls />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="brave-card p-5">
              <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white mb-3">
                Bat-First vs Chasing Wins (Top Venues)
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.venues.slice(0, 8)}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 163, 184, 0.15)" />
                    <XAxis dataKey="venue" tick={{ fontSize: 9, fill: '#94a3b8' }} tickFormatter={(v: string) => v.split(',')[0].slice(0, 14)} />
                    <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    <Bar dataKey="bat_first_wins" fill="#434FCF" name="Defending (Bat 1st)" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="chasing_wins" fill="#10B981" name="Chasing (Bat 2nd)" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Venues Table */}
          <div className="brave-card overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-white/[0.08] text-xs font-bold uppercase tracking-wider text-slate-500">
              Stadium Records ({data.venues.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 font-bold border-b border-slate-200 dark:border-white/[0.08]">
                  <tr>
                    <th className="p-3">Venue</th>
                    <th className="p-3">City</th>
                    <th className="p-3 text-right">Matches</th>
                    <th className="p-3 text-right">Avg 1st Inn</th>
                    <th className="p-3 text-right">High / Low</th>
                    <th className="p-3 text-right">Bat 1st W</th>
                    <th className="p-3 text-right">Chase W</th>
                    <th className="p-3 text-right">Tie / NR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {data.venues.map((v) => (
                    <tr
                      key={v.venue}
                      onClick={() => setSelectedVenue(v.venue === selectedVenue ? 'All' : v.venue)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                    >
                      <td className="p-3">
                        <div className="font-bold text-slate-900 dark:text-white">{v.venue}</div>
                        {v.raw_names.length > 1 && (
                          <div className="text-[10px] text-slate-400">Merged exact labels: {v.raw_names.length}</div>
                        )}
                      </td>
                      <td className="p-3 text-slate-500 dark:text-slate-400">{v.city || '—'}</td>
                      <td className="p-3 text-right font-mono font-bold">{v.matches}</td>
                      <td className="p-3 text-right font-mono font-bold text-[#FB542B]">{formatDecimal(v.avg_first_innings, 1)}</td>
                      <td className="p-3 text-right font-mono">{v.highest_score ?? '—'} / {v.lowest_score ?? '—'}</td>
                      <td className="p-3 text-right font-mono text-indigo-400">{v.bat_first_wins}</td>
                      <td className="p-3 text-right font-mono text-emerald-500">{v.chasing_wins}</td>
                      <td className="p-3 text-right font-mono text-slate-400">{v.ties} / {v.no_results}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Team Performance Table for Current Filter */}
          {data.team_performance.length > 0 && (
            <div className="brave-card overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 dark:border-white/[0.08] text-xs font-bold uppercase tracking-wider text-slate-500">
                Team Performance {selectedVenue !== 'All' ? `at ${selectedVenue}` : '(Filtered Scope)'}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 font-bold border-b border-slate-200 dark:border-white/[0.08]">
                    <tr>
                      <th className="p-3">Team</th>
                      <th className="p-3 text-right">Matches</th>
                      <th className="p-3 text-right">Wins</th>
                      <th className="p-3 text-right">Losses</th>
                      <th className="p-3 text-right">NR / Tie</th>
                      <th className="p-3 text-right">Win %</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                    {data.team_performance.map((t) => (
                      <tr key={t.team}>
                        <td className="p-3 font-bold text-slate-900 dark:text-white">{t.team}</td>
                        <td className="p-3 text-right font-mono">{t.matches}</td>
                        <td className="p-3 text-right font-mono font-bold text-emerald-500">{t.wins}</td>
                        <td className="p-3 text-right font-mono text-rose-500">{t.losses}</td>
                        <td className="p-3 text-right font-mono text-slate-400">{t.no_result_or_tie}</td>
                        <td className="p-3 text-right font-mono font-bold">{t.win_pct != null ? `${t.win_pct}%` : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
