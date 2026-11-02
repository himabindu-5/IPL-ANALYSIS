import React, { useEffect, useState } from 'react';
import { Trophy, Search, MapPin, Award, X, ChevronRight, Calendar } from 'lucide-react';
import { fetchMatches, fetchMatchDetail, fetchSeasons, fetchTeams } from '../services/api';
import type { MatchesListResponse, MatchDetailResponse, SeasonInfo } from '../types';
import { Pagination } from '../components/Pagination';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { EmptyState } from '../components/EmptyState';

export const MatchesPage: React.FC = () => {
  const [matchesRes, setMatchesRes] = useState<MatchesListResponse | null>(null);
  const [seasons, setSeasons] = useState<SeasonInfo[]>([]);
  const [teamsList, setTeamsList] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [selectedSeason, setSelectedSeason] = useState('All');
  const [selectedTeam, setSelectedTeam] = useState('All');
  const [page, setPage] = useState(1);

  // Match detail modal state
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [matchDetail, setMatchDetail] = useState<MatchDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadFilterOptions = async () => {
    try {
      const [sRes, tRes] = await Promise.all([fetchSeasons(), fetchTeams()]);
      setSeasons(sRes);
      setTeamsList(tRes.teams);
    } catch (err) {
      console.error(err);
    }
  };

  const loadMatches = async () => {
    setLoading(true);
    try {
      const res = await fetchMatches(selectedSeason, selectedTeam, search, page, 20);
      setMatchesRes(res);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadFilterOptions();
  }, []);

  useEffect(() => {
    loadMatches();
  }, [selectedSeason, selectedTeam, page]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    loadMatches();
  };

  const openMatchDetail = async (matchId: string) => {
    setSelectedMatchId(matchId);
    setDetailLoading(true);
    try {
      const detail = await fetchMatchDetail(matchId);
      setMatchDetail(detail);
    } catch (err) {
      console.error(err);
    } finally {
      setDetailLoading(false);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setSelectedSeason('All');
    setSelectedTeam('All');
    setPage(1);
    fetchMatches('All', 'All', '', 1, 20).then(setMatchesRes);
  };

  return (
    <div className="space-y-6">
      
      {/* Header & Filter Controls */}
      <div className="brave-card p-5 sm:p-6 space-y-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
            <Trophy className="w-5 h-5 text-[#FB542B]" />
            Match Archives & Scorecard Explorer
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            1,243 official IPL matches spanning 2008 to 2026 with ball-by-ball delivery breakdowns
          </p>
        </div>

        {/* Filter Toolbar */}
        <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 dark:border-white/[0.08]">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search by venue, team, or player of match..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-white/[0.08] rounded-2xl text-xs text-slate-900 dark:text-white focus:outline-hidden focus:border-[#FB542B]"
            />
          </div>

          <div className="flex items-center space-x-2 bg-slate-50 dark:bg-slate-800/80 px-3 py-1.5 rounded-2xl border border-slate-200 dark:border-white/[0.08]">
            <Calendar className="w-4 h-4 text-slate-400" />
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Season:</span>
            <select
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
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">Team:</span>
            <select
              value={selectedTeam}
              onChange={(e) => { setSelectedTeam(e.target.value); setPage(1); }}
              className="bg-transparent text-xs font-bold font-heading text-slate-800 dark:text-slate-100 focus:outline-hidden cursor-pointer max-w-[140px] truncate"
            >
              <option value="All" className="dark:bg-[#121624]">All Franchises</option>
              {teamsList.map((t) => (
                <option key={t} value={t} className="dark:bg-[#121624]">{t}</option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            className="brave-btn-primary px-4 py-2 text-xs font-bold"
          >
            Filter
          </button>

          {(search || selectedSeason !== 'All' || selectedTeam !== 'All') && (
            <button
              type="button"
              onClick={resetFilters}
              className="text-xs font-semibold text-[#FB542B] bg-[#FB542B]/10 hover:bg-[#FB542B]/20 px-3 py-2 rounded-2xl border border-[#FB542B]/30 transition-colors"
            >
              Reset
            </button>
          )}
        </form>
      </div>

      {/* Matches Grid / Table */}
      {loading ? (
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
                  <th className="py-3 px-4">Venue & City</th>
                  <th className="py-3 px-4">Toss Decision</th>
                  <th className="py-3 px-4">Winner & Result</th>
                  <th className="py-3 px-4">Player of Match</th>
                  <th className="py-3 px-4 text-right">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] text-xs text-slate-700 dark:text-slate-300">
                {matchesRes.data.map((m) => {
                  const isWinner1 = m.winner === m.team1;
                  const isWinner2 = m.winner === m.team2;
                  return (
                    <tr
                      key={m.match_id}
                      onClick={() => openMatchDetail(m.match_id)}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 font-medium">
                        <div className="text-slate-900 dark:text-white font-bold">{m.date || 'N/A'}</div>
                        <span className="text-[10px] font-semibold text-indigo-500 bg-indigo-500/10 px-2 py-0.5 rounded-full border border-indigo-500/20">
                          {m.season}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        <div className="space-y-1">
                          <div className={`font-semibold ${isWinner1 ? 'text-slate-900 dark:text-white font-extrabold' : 'text-slate-500'}`}>
                            {m.team1} {isWinner1 && '🏆'}
                          </div>
                          <div className="text-[10px] text-slate-400 uppercase font-bold">vs</div>
                          <div className={`font-semibold ${isWinner2 ? 'text-slate-900 dark:text-white font-extrabold' : 'text-slate-500'}`}>
                            {m.team2} {isWinner2 && '🏆'}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-start space-x-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 mt-0.5 shrink-0" />
                          <div>
                            <div className="font-semibold text-slate-800 dark:text-slate-200 line-clamp-1">{m.venue || 'Unknown Venue'}</div>
                            <div className="text-slate-500 text-[11px]">{m.city || 'N/A'}</div>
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
                          <span className="text-slate-400 italic">No Toss Data</span>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {m.winner ? (
                          <div>
                            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
                              {m.winner}
                            </span>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              Won by {m.result_margin} {m.result} {m.method ? `(${m.method})` : ''}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic font-semibold">No Result / Tied</span>
                        )}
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
                        <button className="text-slate-400 hover:text-slate-600 dark:hover:text-white p-1 rounded-lg">
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="p-4 border-t border-slate-100 dark:border-white/[0.08]">
            <Pagination
              page={matchesRes.page}
              pages={matchesRes.pages}
              total={matchesRes.total}
              limit={matchesRes.limit}
              onPageChange={(p) => setPage(p)}
            />
          </div>
        </div>
      )}

      {/* Match Detail Modal */}
      {selectedMatchId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs overflow-y-auto">
          <div className="brave-card max-w-3xl w-full shadow-2xl overflow-hidden my-8">
            <div className="bg-gradient-to-r from-slate-900 via-[#101428] to-[#0A0D18] text-white p-6 flex items-start justify-between relative border-b border-slate-800">
              <div>
                <span className="text-xs text-orange-400 font-bold uppercase tracking-wider block">Match Scorecard</span>
                <h3 className="text-xl sm:text-2xl font-black font-heading mt-0.5">
                  {matchDetail?.match.team1} vs {matchDetail?.match.team2}
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  {matchDetail?.match.date} • {matchDetail?.match.venue}, {matchDetail?.match.city}
                </p>
              </div>

              <button
                onClick={() => setSelectedMatchId(null)}
                className="p-2 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {detailLoading || !matchDetail ? (
              <LoadingSpinner message="Loading match deliveries and scorecard..." />
            ) : (
              <div className="p-6 space-y-6 max-h-[75vh] overflow-y-auto">
                
                {/* Result Highlight */}
                <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-center">
                  <span className="text-xs text-emerald-500 font-bold uppercase tracking-wider">Official Result</span>
                  <div className="text-lg font-black font-heading text-emerald-500 mt-0.5">
                    {matchDetail.match.winner} won by {matchDetail.match.result_margin} {matchDetail.match.result}
                  </div>
                  {matchDetail.match.player_of_match && (
                    <div className="text-xs text-slate-400 mt-1 flex items-center justify-center space-x-1">
                      <Award className="w-3.5 h-3.5 text-[#FB542B]" />
                      <span>Player of the Match: <strong>{matchDetail.match.player_of_match}</strong></span>
                    </div>
                  )}
                </div>

                {/* Innings Totals */}
                <div>
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Innings Summary</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {matchDetail.innings.map((inn) => (
                      <div key={inn.innings_no} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-white/[0.08]">
                        <div className="text-xs font-bold text-slate-400 uppercase">Innings {inn.innings_no}</div>
                        <div className="text-base font-black font-heading text-slate-900 dark:text-white mt-1">{inn.batting_team}</div>
                        <div className="text-2xl font-black font-heading text-indigo-500 mt-1 font-mono">
                          {inn.total_runs} <span className="text-xs font-normal text-slate-400">({(inn.total_deliveries / 6).toFixed(1)} ov)</span>
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 flex justify-between">
                          <span>Batter Runs: {inn.batter_runs}</span>
                          <span>Extras: {inn.extra_runs}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Top Batting Performers */}
                <div>
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Top Batting Performers</h4>
                  <div className="brave-card overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 font-bold border-b border-slate-200 dark:border-white/[0.08]">
                        <tr>
                          <th className="p-3">Batter</th>
                          <th className="p-3">Team</th>
                          <th className="p-3 text-right">Runs</th>
                          <th className="p-3 text-right">Balls</th>
                          <th className="p-3 text-right">4s / 6s</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] font-medium text-slate-700 dark:text-slate-300">
                        {matchDetail.top_batters.map((b, idx) => (
                          <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="p-3 font-bold text-slate-900 dark:text-white">{b.batter}</td>
                            <td className="p-3 text-slate-500">{b.batting_team}</td>
                            <td className="p-3 text-right font-extrabold text-[#FB542B] font-mono">{b.runs}</td>
                            <td className="p-3 text-right text-slate-400 font-mono">{b.balls}</td>
                            <td className="p-3 text-right text-slate-500 font-mono">{b.fours} / {b.sixes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Top Bowling Performers */}
                <div>
                  <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">Top Bowling Performers</h4>
                  <div className="brave-card overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 font-bold border-b border-slate-200 dark:border-white/[0.08]">
                        <tr>
                          <th className="p-3">Bowler</th>
                          <th className="p-3 text-right">Wickets</th>
                          <th className="p-3 text-right">Runs Conceded</th>
                          <th className="p-3 text-right">Legal Balls</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] font-medium text-slate-700 dark:text-slate-300">
                        {matchDetail.top_bowlers.map((bw, idx) => (
                          <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="p-3 font-bold text-slate-900 dark:text-white">{bw.bowler}</td>
                            <td className="p-3 text-right font-extrabold text-emerald-500 font-mono">{bw.wickets}</td>
                            <td className="p-3 text-right text-slate-500 font-mono">{bw.runs_conceded}</td>
                            <td className="p-3 text-right text-slate-400 font-mono">{bw.legal_balls}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
};
