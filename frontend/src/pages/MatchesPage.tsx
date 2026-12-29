import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Award, Calendar, ChevronRight, Download, FileText, MapPin, Search, Trophy } from 'lucide-react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fetchMatchDetail, fetchMatches, fetchSeasons, fetchTeams } from '../services/api';
import type { MatchDetailResponse, MatchesListResponse, SeasonInfo } from '../types';
import { Pagination } from '../components/Pagination';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { EmptyState } from '../components/EmptyState';
import { ErrorMessage } from '../components/ErrorMessage';
import { Modal } from '../components/Modal';
import { formatDecimal } from '../utils/formatters';
import { exportPrintablePdf, exportRowsToCsv } from '../utils/export';

export const MatchesPage: React.FC = () => {
  const [matchesRes, setMatchesRes] = useState<MatchesListResponse | null>(null);
  const [seasons, setSeasons] = useState<SeasonInfo[]>([]);
  const [teamsList, setTeamsList] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [selectedSeason, setSelectedSeason] = useState('All');
  const [selectedTeam, setSelectedTeam] = useState('All');
  const [page, setPage] = useState(1);

  // Match detail modal state
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [matchDetail, setMatchDetail] = useState<MatchDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [activeInningsTab, setActiveInningsTab] = useState<number>(1);

  const listReqId = useRef(0);
  const detailAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([fetchSeasons(controller.signal), fetchTeams(controller.signal)])
      .then(([sRes, tRes]) => {
        setSeasons(sRes);
        setTeamsList(tRes.teams);
      })
      .catch((err) => {
        if (err?.name !== 'AbortError') console.error(err);
      });
    return () => controller.abort();
  }, []);

  const loadMatches = useCallback(async (signal?: AbortSignal) => {
    const reqId = ++listReqId.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMatches(selectedSeason, selectedTeam, appliedSearch, page, 20, undefined, signal);
      if (reqId === listReqId.current) setMatchesRes(res);
    } catch (err: any) {
      if (err?.name !== 'AbortError' && reqId === listReqId.current) {
        setError(err.message || 'Failed to load matches');
      }
    } finally {
      if (reqId === listReqId.current) setLoading(false);
    }
  }, [selectedSeason, selectedTeam, appliedSearch, page]);

  useEffect(() => {
    const controller = new AbortController();
    loadMatches(controller.signal);
    return () => controller.abort();
  }, [loadMatches]);

  useEffect(() => {
    return () => detailAbortRef.current?.abort();
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
    setPage(1);
  };

  const openMatchDetail = async (matchId: string) => {
    detailAbortRef.current?.abort();
    const controller = new AbortController();
    detailAbortRef.current = controller;

    setSelectedMatchId(matchId);
    setMatchDetail(null); // Clear stale data immediately
    setDetailError(null);
    setDetailLoading(true);
    setActiveInningsTab(1);
    try {
      const detail = await fetchMatchDetail(matchId, controller.signal);
      if (!controller.signal.aborted) {
        setMatchDetail(detail);
        if (detail.scorecard && detail.scorecard.length > 0) {
          setActiveInningsTab(detail.scorecard[0].innings_no);
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setDetailError(err.message || 'Failed to load match scorecard');
      }
    } finally {
      if (!controller.signal.aborted) setDetailLoading(false);
    }
  };

  const closeModal = () => {
    detailAbortRef.current?.abort();
    setSelectedMatchId(null);
    setMatchDetail(null);
    setDetailError(null);
  };

  const resetFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setSelectedSeason('All');
    setSelectedTeam('All');
    setPage(1);
  };

  const handleExportCsv = () => {
    if (!matchesRes?.data.length) return;
    exportRowsToCsv(
      `ipl-matches-${selectedSeason}-${selectedTeam}.csv`,
      ['Match ID', 'Date', 'Season', 'Team 1', 'Team 2', 'Venue', 'City', 'Winner', 'Result', 'Method', 'Player of Match'],
      matchesRes.data.map((m) => [
        m.match_id, m.date, m.season, m.team1, m.team2,
        m.canonical_venue || m.venue, m.city, m.winner, m.result_label || m.result, m.method, m.player_of_match,
      ])
    );
  };

  const handleExportScorecardPdf = () => {
    if (!matchDetail) return;
    const m = matchDetail.match;
    const sections = (matchDetail.scorecard || [])
      .map((inn) => {
        const batRows = inn.batting
          .map(
            (b) =>
              `<tr><td>${b.batter}</td><td>${b.dismissal}</td><td class="num"><b>${b.runs}</b></td><td class="num">${b.balls}</td><td class="num">${b.fours}</td><td class="num">${b.sixes}</td><td class="num">${b.strike_rate ?? '—'}</td></tr>`
          )
          .join('');
        const bowlRows = inn.bowling
          .map(
            (bw) =>
              `<tr><td>${bw.bowler}</td><td class="num">${bw.overs}</td><td class="num">${bw.runs_conceded}</td><td class="num"><b>${bw.wickets}</b></td><td class="num">${bw.economy ?? '—'}</td><td class="num">${bw.wides}</td><td class="num">${bw.noballs}</td></tr>`
          )
          .join('');
        const fow = inn.fall_of_wickets
          .map((f) => `${f.wicket_no}-${f.score} (${f.player_out}, ${f.over} ov)`)
          .join(' • ');
        return `
          <h2>${inn.is_super_over ? 'Super Over ' : ''}Innings ${inn.innings_no}: ${inn.batting_team} — ${inn.total_runs}/${inn.wickets} (${inn.overs} ov, RR ${inn.run_rate ?? '—'})</h2>
          <table><thead><tr><th>Batter</th><th>Dismissal</th><th class="num">R</th><th class="num">B</th><th class="num">4s</th><th class="num">6s</th><th class="num">SR</th></tr></thead><tbody>${batRows}</tbody></table>
          <table><thead><tr><th>Bowler</th><th class="num">O</th><th class="num">R</th><th class="num">W</th><th class="num">Econ</th><th class="num">Wd</th><th class="num">Nb</th></tr></thead><tbody>${bowlRows}</tbody></table>
          ${fow ? `<p style="font-size:11px;color:#475569"><b>Fall of Wickets:</b> ${fow}</p>` : ''}
        `;
      })
      .join('');

    exportPrintablePdf(
      `${m.team1} vs ${m.team2}`,
      `${m.date} • ${m.canonical_venue || m.venue} • ${m.result_label || 'Official Scorecard'}`,
      sections
    );
  };

  const activeScorecard = matchDetail?.scorecard?.find((s) => s.innings_no === activeInningsTab) || matchDetail?.scorecard?.[0];

  return (
    <div className="space-y-6">
      <div className="brave-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h1 className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
              <Trophy className="w-5 h-5 text-[#FB542B]" />
              Match Archives &amp; Full Scorecards
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
              {matchesRes ? `${matchesRes.total.toLocaleString()} matching records` : 'Search IPL matches'} with full ball-by-ball batting, bowling, fall of wickets &amp; progression charts
            </p>
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!matchesRes?.data.length}
            className="brave-btn-secondary px-3 py-1.5 text-xs gap-1.5 self-start"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>
        </div>

        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-white/[0.08]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="Search matches"
              placeholder="Search venue, team, city, or player of match..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-white/[0.08] rounded-2xl text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-[#FB542B]"
            />
          </div>

          <div className="flex items-center space-x-2 bg-slate-50 dark:bg-slate-800/80 px-3 py-1.5 rounded-2xl border border-slate-200 dark:border-white/[0.08]">
            <Calendar className="w-4 h-4 text-slate-400" />
            <select
              aria-label="Filter matches by season"
              value={selectedSeason}
              onChange={(e) => { setSelectedSeason(e.target.value); setPage(1); }}
              className="bg-transparent text-xs font-bold font-heading text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer"
            >
              <option value="All" className="dark:bg-[#121624]">All Seasons</option>
              {seasons.map((s) => (
                <option key={s.season} value={s.season} className="dark:bg-[#121624]">{s.season}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center space-x-2 bg-slate-50 dark:bg-slate-800/80 px-3 py-1.5 rounded-2xl border border-slate-200 dark:border-white/[0.08]">
            <select
              aria-label="Filter matches by team"
              value={selectedTeam}
              onChange={(e) => { setSelectedTeam(e.target.value); setPage(1); }}
              className="bg-transparent text-xs font-bold font-heading text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer max-w-[160px]"
            >
              <option value="All" className="dark:bg-[#121624]">All Franchises</option>
              {teamsList.map((t) => (
                <option key={t} value={t} className="dark:bg-[#121624]">{t}</option>
              ))}
            </select>
          </div>

          <button type="submit" className="brave-btn-primary px-4 py-2 text-xs font-bold">
            Filter
          </button>

          {(appliedSearch || searchInput || selectedSeason !== 'All' || selectedTeam !== 'All') && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-[#FB542B] bg-[#FB542B]/10 hover:bg-[#FB542B]/20 px-3 py-2 rounded-2xl border border-[#FB542B]/30 cursor-pointer"
            >
              Reset
            </button>
          )}
        </form>
      </div>

      {error ? (
        <ErrorMessage message={error} onRetry={() => loadMatches()} />
      ) : loading ? (
        <LoadingSpinner message="Fetching match records..." />
      ) : !matchesRes || matchesRes.data.length === 0 ? (
        <EmptyState onReset={resetFilters} />
      ) : (
        <div className="brave-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-white/[0.08] text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                  <th className="py-3 px-4">Date / Season</th>
                  <th className="py-3 px-4">Matchup</th>
                  <th className="py-3 px-4">Venue &amp; City</th>
                  <th className="py-3 px-4">Toss</th>
                  <th className="py-3 px-4">Result</th>
                  <th className="py-3 px-4">Player of Match</th>
                  <th className="py-3 px-4 text-right">Scorecard</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs text-slate-700 dark:text-slate-300">
                {matchesRes.data.map((m) => {
                  const isTie = m.result_category === 'tie' || m.result_category === 'super_over';
                  const isNR = m.result_category === 'no_result';
                  return (
                    <tr
                      key={m.match_id}
                      onClick={() => openMatchDetail(m.match_id)}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-medium">
                        <div className="text-slate-900 dark:text-white font-bold">{m.date || 'N/A'}</div>
                        <span className="text-[10px] font-semibold text-[#434FCF] dark:text-indigo-300 bg-[#434FCF]/10 px-2 py-0.5 rounded-full border border-[#434FCF]/20">
                          {m.season}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className={m.winner === m.team1 ? 'font-extrabold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}>
                          {m.team1}
                        </div>
                        <div className="text-[10px] text-slate-400 uppercase font-bold">vs</div>
                        <div className={m.winner === m.team2 ? 'font-extrabold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'}>
                          {m.team2}
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-start space-x-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                          <div>
                            <div className="font-semibold text-slate-800 dark:text-slate-200 line-clamp-1">{m.venue || 'Unknown'}</div>
                            <div className="text-slate-500 text-[11px]">{m.city || '—'}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {m.toss_winner ? (
                          <div>
                            <span className="font-semibold text-slate-900 dark:text-white">{m.toss_winner}</span>
                            <div className="text-[11px] text-slate-500 capitalize">Elected to {m.toss_decision}</div>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                            isNR
                              ? 'bg-slate-500/10 text-slate-500 border-slate-500/20'
                              : isTie
                                ? 'bg-amber-500/10 text-amber-500 border-amber-500/20'
                                : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                          }`}
                        >
                          {m.result_label || 'Result unavailable'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        {m.player_of_match ? (
                          <div className="flex items-center space-x-1.5 font-bold text-[#FB542B]">
                            <Award className="w-3.5 h-3.5 shrink-0" />
                            <span>{m.player_of_match}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); openMatchDetail(m.match_id); }}
                          aria-label={`Open scorecard for ${m.team1} vs ${m.team2}`}
                          className="text-slate-400 hover:text-[#FB542B] p-1 rounded-lg cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pagination page={matchesRes.page} pages={matchesRes.pages} total={matchesRes.total} limit={matchesRes.limit} onPageChange={setPage} />
        </div>
      )}

      {/* Full Match Scorecard Modal */}
      <Modal
        open={Boolean(selectedMatchId)}
        onClose={closeModal}
        maxWidthClass="max-w-5xl"
        headerBadge={
          <span className="text-[11px] text-orange-400 font-bold uppercase tracking-wider block mb-0.5">
            Official Match Scorecard • ID {selectedMatchId}
          </span>
        }
        title={matchDetail ? `${matchDetail.match.team1} vs ${matchDetail.match.team2}` : 'Loading match...'}
        subtitle={
          matchDetail ? (
            <>
              <span>{matchDetail.match.date}</span>
              <span>•</span>
              <span>{matchDetail.match.canonical_venue || matchDetail.match.venue}</span>
              {matchDetail.match.city && <span>({matchDetail.match.city})</span>}
            </>
          ) : undefined
        }
      >
        {detailLoading ? (
          <LoadingSpinner message="Parsing ball-by-ball scorecard..." />
        ) : detailError ? (
          <ErrorMessage message={detailError} onRetry={() => selectedMatchId && openMatchDetail(selectedMatchId)} />
        ) : matchDetail ? (
          <div className="space-y-6">
            {/* Result Banner + PDF Export */}
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-500">Official Result</div>
                <div className="text-lg font-black font-heading text-slate-900 dark:text-white">
                  {matchDetail.match.result_label}
                </div>
                {matchDetail.match.player_of_match && (
                  <div className="text-xs text-slate-500 dark:text-slate-300 mt-0.5 flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5 text-[#FB542B]" />
                    <span>Player of the Match: <strong>{matchDetail.match.player_of_match}</strong></span>
                  </div>
                )}
              </div>
              <button type="button" onClick={handleExportScorecardPdf} className="brave-btn-secondary px-4 py-2 text-xs gap-1.5 shrink-0">
                <FileText className="w-3.5 h-3.5" />
                <span>Export PDF</span>
              </button>
            </div>

            {/* Innings Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {matchDetail.innings.map((inn) => (
                <button
                  key={inn.innings_no}
                  type="button"
                  onClick={() => setActiveInningsTab(inn.innings_no)}
                  className={`p-4 rounded-2xl text-left border transition-all cursor-pointer ${
                    activeInningsTab === inn.innings_no
                      ? 'bg-[#FB542B]/10 border-[#FB542B]'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-white/[0.08] hover:border-[#FB542B]/40'
                  }`}
                >
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {inn.is_super_over ? `Super Over (Inn ${inn.innings_no})` : `Innings ${inn.innings_no}`}
                  </div>
                  <div className="text-sm font-black font-heading text-slate-900 dark:text-white mt-0.5 truncate">
                    {inn.batting_team}
                  </div>
                  <div className="text-xl font-black font-mono text-[#FB542B] mt-1">
                    {inn.total_runs}/{inn.wickets ?? 0}{' '}
                    <span className="text-xs font-normal text-slate-400">({inn.overs || '0.0'} ov)</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex justify-between">
                    <span>RR: {formatDecimal(inn.run_rate)}</span>
                    <span>Extras: {inn.extra_runs}</span>
                  </div>
                </button>
              ))}
            </div>

            {/* Match Progression Chart */}
            {matchDetail.progression_chart && matchDetail.progression_chart.length > 0 && (
              <div className="brave-card p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
                  Run Progression (Regular Innings)
                </h3>
                <div className="h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={matchDetail.progression_chart}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148, 163, 184, 0.15)" />
                      <XAxis dataKey="over" tick={{ fontSize: 10, fill: '#94a3b8' }} label={{ value: 'Over', position: 'insideBottomRight', offset: -4, fontSize: 10, fill: '#94a3b8' }} />
                      <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} />
                      <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Line type="monotone" dataKey="inn1_runs" stroke="#FB542B" strokeWidth={2.5} name={matchDetail.innings[0]?.batting_team || 'Innings 1'} dot={false} />
                      <Line type="monotone" dataKey="inn2_runs" stroke="#434FCF" strokeWidth={2.5} name={matchDetail.innings[1]?.batting_team || 'Innings 2'} dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Full Selected Innings Scorecard */}
            {activeScorecard && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-black font-heading text-slate-900 dark:text-white">
                    {activeScorecard.is_super_over ? 'Super Over ' : ''}Innings {activeScorecard.innings_no}: {activeScorecard.batting_team}
                  </h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    Extras: Wd {activeScorecard.extras_breakdown.wides || 0}, Nb {activeScorecard.extras_breakdown.noballs || 0}, B {activeScorecard.extras_breakdown.byes || 0}, Lb {activeScorecard.extras_breakdown.legbyes || 0}, Pen {activeScorecard.extras_breakdown.penalty || 0}
                  </div>
                </div>

                {/* Batting Table */}
                <div className="brave-card overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-white/[0.08] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Batting Scorecard
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="text-[11px] text-slate-400 border-b border-slate-200 dark:border-white/[0.06]">
                        <tr>
                          <th className="p-3">Batter</th>
                          <th className="p-3">Dismissal</th>
                          <th className="p-3 text-right">R</th>
                          <th className="p-3 text-right">B</th>
                          <th className="p-3 text-right">4s</th>
                          <th className="p-3 text-right">6s</th>
                          <th className="p-3 text-right">SR</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                        {activeScorecard.batting.map((b, i) => (
                          <tr key={`${b.batter}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="p-3 font-bold text-slate-900 dark:text-white">{b.batter}</td>
                            <td className="p-3 text-slate-500 dark:text-slate-400">{b.dismissal}</td>
                            <td className="p-3 text-right font-black text-[#FB542B] font-mono">{b.runs}</td>
                            <td className="p-3 text-right font-mono">{b.balls}</td>
                            <td className="p-3 text-right font-mono">{b.fours}</td>
                            <td className="p-3 text-right font-mono">{b.sixes}</td>
                            <td className="p-3 text-right font-mono">{formatDecimal(b.strike_rate, 1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Bowling Table */}
                <div className="brave-card overflow-hidden">
                  <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-white/[0.08] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Bowling Scorecard
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="text-[11px] text-slate-400 border-b border-slate-200 dark:border-white/[0.06]">
                        <tr>
                          <th className="p-3">Bowler</th>
                          <th className="p-3 text-right">O</th>
                          <th className="p-3 text-right">R</th>
                          <th className="p-3 text-right">W</th>
                          <th className="p-3 text-right">Econ</th>
                          <th className="p-3 text-right">Dots</th>
                          <th className="p-3 text-right">Wd / Nb</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                        {activeScorecard.bowling.map((bw, i) => (
                          <tr key={`${bw.bowler}-${i}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="p-3 font-bold text-slate-900 dark:text-white">{bw.bowler}</td>
                            <td className="p-3 text-right font-mono">{bw.overs}</td>
                            <td className="p-3 text-right font-mono">{bw.runs_conceded}</td>
                            <td className="p-3 text-right font-black text-emerald-500 font-mono">{bw.wickets}</td>
                            <td className="p-3 text-right font-mono">{formatDecimal(bw.economy)}</td>
                            <td className="p-3 text-right font-mono text-slate-500">{bw.dots}</td>
                            <td className="p-3 text-right font-mono text-slate-500">{bw.wides} / {bw.noballs}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Fall of Wickets */}
                {activeScorecard.fall_of_wickets.length > 0 && (
                  <div className="brave-card p-4">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                      Fall of Wickets
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs">
                      {activeScorecard.fall_of_wickets.map((f) => (
                        <span
                          key={f.wicket_no}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-white/[0.08] font-mono text-slate-700 dark:text-slate-300"
                        >
                          <strong className="text-[#FB542B]">{f.wicket_no}-{f.score}</strong> ({f.player_out}, {f.over} ov)
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
};
