import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Swords, Target, Zap } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fetchHeadToHead, fetchTeams } from '../services/api';
import type { HeadToHeadResponse } from '../types';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { ErrorMessage } from '../components/ErrorMessage';
import { TeamLogo } from '../components/TeamLogo';

export const HeadToHeadPage: React.FC = () => {
  const [teamsList, setTeamsList] = useState<string[]>([]);
  const [team1, setTeam1] = useState('Chennai Super Kings');
  const [team2, setTeam2] = useState('Mumbai Indians');
  const [data, setData] = useState<HeadToHeadResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqIdRef = useRef(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchTeams(controller.signal)
      .then((res) => setTeamsList(res.teams))
      .catch((err) => {
        if (err?.name !== 'AbortError') console.error(err);
      });
    return () => controller.abort();
  }, []);

  const loadH2H = useCallback(async (signal?: AbortSignal) => {
    if (!team1 || !team2 || team1 === team2) {
      setError('Please select two different teams for comparison.');
      setData(null);
      return;
    }
    const reqId = ++reqIdRef.current;
    setError(null);
    setLoading(true);
    try {
      const res = await fetchHeadToHead(team1, team2, signal);
      if (reqId === reqIdRef.current) setData(res);
    } catch (err: any) {
      if (err?.name !== 'AbortError' && reqId === reqIdRef.current) {
        setError(err.message || 'Failed to load head-to-head data');
      }
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [team1, team2]);

  useEffect(() => {
    const controller = new AbortController();
    loadH2H(controller.signal);
    return () => controller.abort();
  }, [loadH2H]);

  const handleSwap = () => {
    const prev1 = team1;
    setTeam1(team2);
    setTeam2(prev1);
  };

  return (
    <div className="space-y-6">
      <div className="brave-card p-5 sm:p-6 space-y-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <Swords className="w-5 h-5 text-[#FB542B]" />
            Head-to-Head Rivalry Intelligence
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            Historical outcomes, ties/no-results, individual highs (regular innings), and season-by-season dominance
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-slate-50 dark:bg-slate-800/60 p-4 rounded-2xl border border-slate-200 dark:border-white/[0.08]">
          <div className="flex-1 w-full">
            <label htmlFor="h2h-t1" className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Franchise 1</label>
            <div className="flex items-center space-x-2 bg-white dark:bg-[#0d111c] border border-slate-300 dark:border-slate-700 p-2 rounded-2xl">
              <TeamLogo teamName={team1} size="md" />
              <select
                id="h2h-t1"
                value={team1}
                onChange={(e) => setTeam1(e.target.value)}
                className="w-full bg-transparent text-sm font-bold font-heading text-slate-900 dark:text-white focus:outline-hidden cursor-pointer"
              >
                {teamsList.map((t) => (
                  <option key={t} value={t} disabled={t === team2} className="dark:bg-[#121624]">{t}</option>
                ))}
              </select>
            </div>
          </div>

          <button type="button" onClick={handleSwap} className="p-3 rounded-2xl brave-btn-secondary text-xs font-black" title="Swap teams">
            VS ⇄
          </button>

          <div className="flex-1 w-full">
            <label htmlFor="h2h-t2" className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Franchise 2</label>
            <div className="flex items-center space-x-2 bg-white dark:bg-[#0d111c] border border-slate-300 dark:border-slate-700 p-2 rounded-2xl">
              <TeamLogo teamName={team2} size="md" />
              <select
                id="h2h-t2"
                value={team2}
                onChange={(e) => setTeam2(e.target.value)}
                className="w-full bg-transparent text-sm font-bold font-heading text-slate-900 dark:text-white focus:outline-hidden cursor-pointer"
              >
                {teamsList.map((t) => (
                  <option key={t} value={t} disabled={t === team1} className="dark:bg-[#121624]">{t}</option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {error && <ErrorMessage message={error} onRetry={() => loadH2H()} />}

      {loading ? (
        <LoadingSpinner message="Calculating head-to-head statistics..." />
      ) : data && (
        <div className="space-y-6">
          <div className="brave-card bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-6 sm:p-8 rounded-3xl shadow-lg border-indigo-500/20">
            <div className="text-center text-xs font-bold uppercase tracking-wider text-indigo-300 mb-6">Historical Rivalry Totals</div>
            <div className="flex flex-col sm:flex-row items-center justify-around gap-6">
              <div className="flex flex-col items-center text-center">
                <TeamLogo teamName={data.team1} size="xl" className="mb-3" />
                <div className="text-3xl sm:text-4xl font-black font-heading text-[#FB542B]">{data.summary.team1_wins}</div>
                <div className="text-sm font-bold font-heading text-slate-200 mt-1">{data.team1}</div>
              </div>
              <div className="px-6 py-4 rounded-3xl bg-slate-800/80 border border-slate-700 text-center">
                <div className="text-xs text-slate-400 font-semibold uppercase">Encounters</div>
                <div className="text-3xl font-black font-heading text-white mt-0.5">{data.summary.total_matches}</div>
                <div className="text-[10px] text-slate-400 mt-1 space-x-2">
                  {(data.summary.ties ?? 0) > 0 && <span>{data.summary.ties} Tied</span>}
                  {(data.summary.pure_no_results ?? 0) > 0 && <span>{data.summary.pure_no_results} No Result</span>}
                </div>
              </div>
              <div className="flex flex-col items-center text-center">
                <TeamLogo teamName={data.team2} size="xl" className="mb-3" />
                <div className="text-3xl sm:text-4xl font-black font-heading text-[#5B67E8]">{data.summary.team2_wins}</div>
                <div className="text-sm font-bold font-heading text-slate-200 mt-1">{data.team2}</div>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="brave-card p-5 flex items-center space-x-4">
              {data.highest_individual_score ? (
                <TeamLogo teamName={data.highest_individual_score.batting_team} size="lg" />
              ) : (
                <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-2xl text-amber-500"><Zap className="w-6 h-6" /></div>
              )}
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Highest Individual Score</span>
                {data.highest_individual_score ? (
                  <>
                    <div className="text-lg font-black font-heading text-slate-900 dark:text-white">
                      {data.highest_individual_score.runs} <span className="text-xs font-normal text-slate-400">({data.highest_individual_score.balls} balls)</span>
                    </div>
                    <div className="text-xs font-semibold text-[#FB542B]">{data.highest_individual_score.batter} ({data.highest_individual_score.batting_team})</div>
                  </>
                ) : (
                  <div className="text-xs text-slate-400 italic">No batting records</div>
                )}
              </div>
            </div>

            <div className="brave-card p-5 flex items-center space-x-4">
              <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl text-emerald-500"><Target className="w-6 h-6" /></div>
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Best Bowling Figures</span>
                {data.best_bowling_figures ? (
                  <>
                    <div className="text-lg font-black font-heading text-slate-900 dark:text-white">
                      {data.best_bowling_figures.wickets}/{data.best_bowling_figures.runs}{' '}
                      {data.best_bowling_figures.overs && (
                        <span className="text-xs font-normal text-slate-400">({data.best_bowling_figures.overs} ov)</span>
                      )}
                    </div>
                    <div className="text-xs font-semibold text-emerald-500">{data.best_bowling_figures.bowler}</div>
                  </>
                ) : (
                  <div className="text-xs text-slate-400 italic">No bowling records</div>
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {data.season_breakdown.length > 0 && (
              <div className="brave-card p-5 lg:col-span-2">
                <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white mb-3">Season-by-Season H2H Wins</h3>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.season_breakdown}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 163, 184, 0.15)" />
                      <XAxis dataKey="season" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                      <YAxis tick={{ fontSize: 11, fill: '#94a3b8' }} />
                      <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '12px' }} />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar dataKey="team1_wins" fill="#FB542B" radius={[4, 4, 0, 0]} name={data.team1} />
                      <Bar dataKey="team2_wins" fill="#434FCF" radius={[4, 4, 0, 0]} name={data.team2} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <div className="brave-card p-5">
              <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white mb-1">Win Share</h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={[
                        { name: data.team1, value: data.summary.team1_wins, color: '#FB542B' },
                        { name: data.team2, value: data.summary.team2_wins, color: '#434FCF' },
                        ...((data.summary.ties ?? 0) > 0 ? [{ name: 'Tie / Super Over', value: data.summary.ties!, color: '#F59E0B' }] : []),
                        ...((data.summary.pure_no_results ?? 0) > 0 ? [{ name: 'No Result', value: data.summary.pure_no_results!, color: '#64748B' }] : []),
                      ]}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={45}
                      outerRadius={75}
                      paddingAngle={3}
                    >
                      {[
                        '#FB542B',
                        '#434FCF',
                        ...((data.summary.ties ?? 0) > 0 ? ['#F59E0B'] : []),
                        ...((data.summary.pure_no_results ?? 0) > 0 ? ['#64748B'] : []),
                      ].map((color, idx) => <Cell key={idx} fill={color} />)}
                    </Pie>
                    <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }} />
                    <Legend wrapperStyle={{ fontSize: '11px' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          <div className="brave-card overflow-hidden">
            <div className="p-4 border-b border-slate-200 dark:border-white/[0.08]">
              <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white uppercase tracking-wider">
                Direct Encounters ({data.matches.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 font-bold border-b border-slate-200 dark:border-white/[0.08]">
                  <tr>
                    <th className="p-3">Date</th>
                    <th className="p-3">Season</th>
                    <th className="p-3">Venue</th>
                    <th className="p-3">Winner</th>
                    <th className="p-3">Result</th>
                    <th className="p-3">Player of Match</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                  {data.matches.map((m) => (
                    <tr key={m.match_id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="p-3 font-mono">{m.date}</td>
                      <td className="p-3 font-bold">{m.season}</td>
                      <td className="p-3 text-slate-500 dark:text-slate-400 truncate max-w-xs">{m.venue}</td>
                      <td className="p-3 font-bold text-slate-900 dark:text-white">
                        {m.winner ? (
                          <div className="flex items-center space-x-1.5">
                            <TeamLogo teamName={m.winner} size="sm" />
                            <span>{m.winner}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">—</span>
                        )}
                      </td>
                      <td className="p-3 text-slate-600 dark:text-slate-300">{m.result_label || m.result || '—'}</td>
                      <td className="p-3 font-semibold text-[#FB542B]">{m.player_of_match || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
