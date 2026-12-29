import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileText, GitCompareArrows, Plus, Search, X } from 'lucide-react';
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
import { comparePlayers, fetchPlayers } from '../services/api';
import type { Player, PlayerComparisonResponse } from '../types';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { ErrorMessage } from '../components/ErrorMessage';
import { formatCricketOvers, formatDecimal, formatInt } from '../utils/formatters';
import { exportChartContainerToPng, exportPrintablePdf } from '../utils/export';

const LINE_COLORS = ['#FB542B', '#434FCF', '#10B981', '#F59E0B'];

// Default well-known pair by verified player_id (Kohli, Rohit)
const DEFAULT_IDS = ['ba607b88', '740742ef'];

export const PlayerComparisonPage: React.FC = () => {
  const [selectedIds, setSelectedIds] = useState<string[]>(DEFAULT_IDS);
  const [comparison, setComparison] = useState<PlayerComparisonResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<Player[]>([]);
  const [searching, setSearching] = useState(false);

  const batChartRef = useRef<HTMLDivElement>(null);
  const bowlChartRef = useRef<HTMLDivElement>(null);
  const reqIdRef = useRef(0);

  const loadComparison = useCallback(async (ids: string[], signal?: AbortSignal) => {
    if (ids.length < 2) {
      setComparison(null);
      setLoading(false);
      setError('Select at least 2 players to compare.');
      return;
    }
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await comparePlayers(ids, signal);
      if (reqId === reqIdRef.current) setComparison(res);
    } catch (err: any) {
      if (err?.name !== 'AbortError' && reqId === reqIdRef.current) {
        setError(err.message || 'Failed to compare players');
      }
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadComparison(selectedIds, controller.signal);
    return () => controller.abort();
  }, [selectedIds, loadComparison]);

  // Debounced player search
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetchPlayers(trimmed, 'All', 'All', 1, 8, controller.signal);
        if (!controller.signal.aborted) {
          setSuggestions(res.data.filter((p) => !selectedIds.includes(p.player_id)));
        }
      } catch (err: any) {
        if (err?.name !== 'AbortError') console.error(err);
      } finally {
        if (!controller.signal.aborted) setSearching(false);
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, selectedIds]);

  const addPlayer = (player: Player) => {
    if (selectedIds.length >= 4 || selectedIds.includes(player.player_id)) return;
    setSelectedIds((prev) => [...prev, player.player_id]);
    setQuery('');
    setSuggestions([]);
  };

  const removePlayer = (pid: string) => {
    setSelectedIds((prev) => prev.filter((id) => id !== pid));
  };

  const handleExportPdf = () => {
    if (!comparison) return;
    const headers = comparison.players.map((p) => `<th>${p.player.full_name || p.player.display_name} (${p.player.player_id})</th>`).join('');
    const row = (label: string, fn: (p: PlayerComparisonResponse['players'][number]) => string) =>
      `<tr><td><b>${label}</b></td>${comparison.players.map((p) => `<td class="num">${fn(p)}</td>`).join('')}</tr>`;

    exportPrintablePdf(
      'IPL Player Comparison Report',
      comparison.players.map((p) => p.player.full_name || p.player.display_name).join(' vs '),
      `<h2>Batting Career</h2>
       <table><thead><tr><th>Metric</th>${headers}</tr></thead><tbody>
       ${row('Matches', (p) => String(p.career_batting.matches))}
       ${row('Innings', (p) => String(p.career_batting.innings))}
       ${row('Runs', (p) => formatInt(p.career_batting.runs))}
       ${row('Average', (p) => formatDecimal(p.career_batting.career_average))}
       ${row('Strike Rate', (p) => formatDecimal(p.career_batting.career_strike_rate))}
       ${row('4s / 6s', (p) => `${p.career_batting.fours} / ${p.career_batting.sixes}`)}
       ${row('50s / 100s', (p) => `${p.career_batting.fifties} / ${p.career_batting.hundreds}`)}
       </tbody></table>
       <h2>Bowling Career</h2>
       <table><thead><tr><th>Metric</th>${headers}</tr></thead><tbody>
       ${row('Wickets', (p) => String(p.career_bowling.wickets))}
       ${row('Economy', (p) => formatDecimal(p.career_bowling.career_economy))}
       ${row('Average', (p) => formatDecimal(p.career_bowling.career_average))}
       ${row('Strike Rate', (p) => formatDecimal(p.career_bowling.career_strike_rate))}
       ${row('Overs (Legal Balls)', (p) => `${p.career_bowling.overs_display || formatCricketOvers(p.career_bowling.legal_balls)} (${p.career_bowling.legal_balls})`)}
       </tbody></table>`
    );
  };

  return (
    <div className="space-y-6">
      <div className="brave-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <GitCompareArrows className="w-5 h-5 text-[#FB542B]" />
              Player Comparison Studio (2–4 Players)
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Compare verified <code className="font-mono">player_id</code> records side by side across career aggregates &amp; season trends
            </p>
          </div>
          <button type="button" onClick={handleExportPdf} disabled={!comparison} className="brave-btn-secondary px-3.5 py-2 text-xs gap-1.5 self-start">
            <FileText className="w-3.5 h-3.5" />
            <span>Export PDF</span>
          </button>
        </div>

        {/* Selected Chips */}
        <div className="flex flex-wrap items-center gap-2">
          {comparison?.players.map((p, idx) => (
            <span
              key={p.player.player_id}
              className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold text-white"
              style={{ backgroundColor: LINE_COLORS[idx % LINE_COLORS.length] }}
            >
              <span>{p.player.full_name || p.player.display_name}</span>
              <span className="font-mono text-[10px] opacity-80">{p.player.player_id}</span>
              <button
                type="button"
                onClick={() => removePlayer(p.player.player_id)}
                aria-label={`Remove ${p.player.full_name || p.player.display_name}`}
                className="hover:bg-black/20 rounded-full p-0.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ))}
        </div>

        {/* Add Player Search */}
        {selectedIds.length < 4 && (
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              aria-label="Add player to comparison"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Add player (${4 - selectedIds.length} slot${4 - selectedIds.length === 1 ? '' : 's'} left)...`}
              className="w-full pl-9 pr-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#FB542B]"
            />
            {(suggestions.length > 0 || searching) && (
              <div className="absolute left-0 right-0 mt-1 z-20 rounded-2xl bg-white dark:bg-[#131828] border border-slate-200 dark:border-white/[0.1] shadow-xl max-h-60 overflow-y-auto">
                {searching ? (
                  <div className="p-3 text-xs text-slate-400">Searching...</div>
                ) : (
                  suggestions.map((s) => (
                    <button
                      key={s.player_id}
                      type="button"
                      onClick={() => addPlayer(s)}
                      className="w-full px-3.5 py-2.5 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                    >
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">{s.full_name || s.display_name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          {s.display_name} • {s.player_id} • {s.matches_seen} matches
                        </div>
                      </div>
                      <Plus className="w-4 h-4 text-[#FB542B]" />
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {error && <ErrorMessage message={error} onRetry={() => loadComparison(selectedIds)} />}
      {loading && <LoadingSpinner message="Building side-by-side player comparison..." />}

      {comparison && !loading && (
        <div className="space-y-6">
          {/* Batting Comparison Table */}
          <div className="brave-card overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-white/[0.08] text-xs font-bold uppercase tracking-wider text-slate-500">
              Career Batting Comparison
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 font-bold border-b border-slate-200 dark:border-white/[0.08]">
                  <tr>
                    <th className="p-3">Player</th>
                    <th className="p-3 text-right">M</th>
                    <th className="p-3 text-right">Inn</th>
                    <th className="p-3 text-right">Runs</th>
                    <th className="p-3 text-right">Avg</th>
                    <th className="p-3 text-right">SR</th>
                    <th className="p-3 text-right">4s</th>
                    <th className="p-3 text-right">6s</th>
                    <th className="p-3 text-right">50s / 100s</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {comparison.players.map((p, idx) => (
                    <tr key={p.player.player_id}>
                      <td className="p-3 font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: LINE_COLORS[idx % LINE_COLORS.length] }} />
                        <div>
                          <div>{p.player.full_name || p.player.display_name}</div>
                          <div className="text-[10px] text-slate-400 font-mono">{p.forte}</div>
                        </div>
                      </td>
                      <td className="p-3 text-right font-mono">{formatInt(p.career_batting.matches)}</td>
                      <td className="p-3 text-right font-mono">{formatInt(p.career_batting.innings)}</td>
                      <td className="p-3 text-right font-mono font-black text-[#FB542B]">{formatInt(p.career_batting.runs)}</td>
                      <td className="p-3 text-right font-mono">{formatDecimal(p.career_batting.career_average)}</td>
                      <td className="p-3 text-right font-mono">{formatDecimal(p.career_batting.career_strike_rate)}</td>
                      <td className="p-3 text-right font-mono">{formatInt(p.career_batting.fours)}</td>
                      <td className="p-3 text-right font-mono">{formatInt(p.career_batting.sixes)}</td>
                      <td className="p-3 text-right font-mono">{p.career_batting.fifties} / {p.career_batting.hundreds}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bowling Comparison Table */}
          <div className="brave-card overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 dark:border-white/[0.08] text-xs font-bold uppercase tracking-wider text-slate-500">
              Career Bowling Comparison
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 font-bold border-b border-slate-200 dark:border-white/[0.08]">
                  <tr>
                    <th className="p-3">Player</th>
                    <th className="p-3 text-right">Wickets</th>
                    <th className="p-3 text-right">Economy</th>
                    <th className="p-3 text-right">Average</th>
                    <th className="p-3 text-right">Strike Rate</th>
                    <th className="p-3 text-right">Overs</th>
                    <th className="p-3 text-right">Legal Balls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {comparison.players.map((p, idx) => (
                    <tr key={p.player.player_id}>
                      <td className="p-3 font-bold text-slate-900 dark:text-white flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: LINE_COLORS[idx % LINE_COLORS.length] }} />
                        <span>{p.player.full_name || p.player.display_name}</span>
                      </td>
                      <td className="p-3 text-right font-mono font-black text-emerald-500">{formatInt(p.career_bowling.wickets)}</td>
                      <td className="p-3 text-right font-mono">{formatDecimal(p.career_bowling.career_economy)}</td>
                      <td className="p-3 text-right font-mono">{formatDecimal(p.career_bowling.career_average)}</td>
                      <td className="p-3 text-right font-mono">{formatDecimal(p.career_bowling.career_strike_rate)}</td>
                      <td className="p-3 text-right font-mono">{p.career_bowling.overs_display || formatCricketOvers(p.career_bowling.legal_balls)}</td>
                      <td className="p-3 text-right font-mono text-slate-500">{formatInt(p.career_bowling.legal_balls)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Season-wise Trend Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="brave-card p-5" ref={batChartRef}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white">Season-wise Runs Trend</h3>
                <button type="button" onClick={() => exportChartContainerToPng(batChartRef.current, 'ipl-compare-runs.png')} className="brave-btn-secondary px-2.5 py-1 text-[11px] gap-1 no-print">
                  <Download className="w-3 h-3" />
                  <span>PNG</span>
                </button>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={comparison.batting_trend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                    <XAxis dataKey="season" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    {comparison.players.map((p, idx) => (
                      <Line
                        key={p.player.player_id}
                        type="monotone"
                        dataKey={p.player.player_id}
                        name={p.player.full_name || p.player.display_name}
                        stroke={LINE_COLORS[idx % LINE_COLORS.length]}
                        strokeWidth={2.5}
                        connectNulls
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="brave-card p-5" ref={bowlChartRef}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white">Season-wise Wickets Trend</h3>
                <button type="button" onClick={() => exportChartContainerToPng(bowlChartRef.current, 'ipl-compare-wickets.png')} className="brave-btn-secondary px-2.5 py-1 text-[11px] gap-1 no-print">
                  <Download className="w-3 h-3" />
                  <span>PNG</span>
                </button>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={comparison.bowling_trend}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                    <XAxis dataKey="season" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} />
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                    {comparison.players.map((p, idx) => (
                      <Bar
                        key={p.player.player_id}
                        dataKey={p.player.player_id}
                        name={p.player.full_name || p.player.display_name}
                        fill={LINE_COLORS[idx % LINE_COLORS.length]}
                        radius={[3, 3, 0, 0]}
                      />
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
