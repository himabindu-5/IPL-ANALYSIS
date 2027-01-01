import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Clock, Download, ExternalLink, Flame, GitCompareArrows, Info, Search, Target, Users, Zap } from 'lucide-react';
import { fetchPlayerProfile, fetchPlayers, fetchSeasons } from '../services/api';
import type { PlayerProfile, PlayersListResponse, SeasonInfo } from '../types';
import { Pagination } from '../components/Pagination';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { EmptyState } from '../components/EmptyState';
import { ErrorMessage } from '../components/ErrorMessage';
import { Modal } from '../components/Modal';
import { PlayerAvatar, getPlayerImageEntry } from '../components/PlayerAvatar';
import { formatCricketOvers, formatDecimal, formatPercent } from '../utils/formatters';
import { exportRowsToCsv } from '../utils/export';

const QUICK_SUGGESTIONS = [
  { label: 'Virat Kohli', query: 'Virat Kohli' },
  { label: 'Rohit Sharma', query: 'Rohit Sharma' },
  { label: 'MS Dhoni', query: 'MS Dhoni' },
  { label: 'Jasprit Bumrah', query: 'Jasprit Bumrah' },
  { label: 'Hardik Pandya', query: 'Hardik Pandya' },
  { label: 'Suryakumar Yadav', query: 'SKY' },
  { label: 'Rashid Khan', query: 'Rashid Khan' },
  { label: 'Harmeet Singh (x2)', query: 'Harmeet Singh' },
];

export const PlayersPage: React.FC<{ onCompare?: () => void }> = ({ onCompare }) => {
  const [playersRes, setPlayersRes] = useState<PlayersListResponse | null>(null);
  const [seasons, setSeasons] = useState<SeasonInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [selectedSeason, setSelectedSeason] = useState('All');
  const [selectedRole, setSelectedRole] = useState('All');
  const [page, setPage] = useState(1);

  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [showPhotoCredit, setShowPhotoCredit] = useState(false);

  const listReqId = useRef(0);
  const profileAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetchSeasons(controller.signal)
      .then(setSeasons)
      .catch((err) => {
        if (err?.name !== 'AbortError') console.error(err);
      });
    return () => controller.abort();
  }, []);

  const loadPlayers = useCallback(async (signal?: AbortSignal) => {
    const reqId = ++listReqId.current;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchPlayers(appliedSearch, selectedSeason, selectedRole, page, 24, signal);
      if (reqId === listReqId.current) setPlayersRes(res);
    } catch (err: any) {
      if (err?.name !== 'AbortError' && reqId === listReqId.current) {
        setError(err.message || 'Failed to load players');
      }
    } finally {
      if (reqId === listReqId.current) setLoading(false);
    }
  }, [appliedSearch, selectedSeason, selectedRole, page]);

  useEffect(() => {
    const controller = new AbortController();
    loadPlayers(controller.signal);
    return () => controller.abort();
  }, [loadPlayers]);

  useEffect(() => {
    return () => profileAbortRef.current?.abort();
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
    setPage(1);
  };

  const handleQuickSearch = (query: string) => {
    setSearchInput(query);
    setAppliedSearch(query);
    setPage(1);
  };

  const openPlayerProfile = async (playerId: string) => {
    profileAbortRef.current?.abort();
    const controller = new AbortController();
    profileAbortRef.current = controller;

    setSelectedPlayerId(playerId);
    setProfile(null); // Clear stale profile immediately
    setProfileError(null);
    setShowPhotoCredit(false);
    setProfileLoading(true);
    try {
      const res = await fetchPlayerProfile(playerId, controller.signal);
      if (!controller.signal.aborted) setProfile(res);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setProfileError(err.message || 'Failed to load player profile');
      }
    } finally {
      if (!controller.signal.aborted) setProfileLoading(false);
    }
  };

  const closeModal = () => {
    profileAbortRef.current?.abort();
    setSelectedPlayerId(null);
    setProfile(null);
    setProfileError(null);
    setShowPhotoCredit(false);
  };

  const resetFilters = () => {
    setSearchInput('');
    setAppliedSearch('');
    setSelectedSeason('All');
    setSelectedRole('All');
    setPage(1);
  };

  const handleExportCsv = () => {
    if (!playersRes?.data.length) return;
    exportRowsToCsv(
      `ipl-players-page-${playersRes.page}.csv`,
      ['Player ID', 'Full Name', 'Display Name', 'Identity Status', 'Matches Seen', 'Career Runs', 'Career Wickets'],
      playersRes.data.map((p) => [
        p.player_id, p.full_name || p.display_name, p.display_name,
        p.identity_status || '', p.matches_seen, p.total_runs, p.total_wickets,
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="brave-card p-5 sm:p-6 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
                <Users className="w-5 h-5 text-[#FB542B]" />
                IPL Player Directory &amp; Forte Intelligence
              </h1>
              {playersRes && (
                <span className="text-[10px] bg-[#FB542B]/10 text-[#FB542B] font-bold px-2 py-0.5 rounded-full border border-[#FB542B]/30">
                  {playersRes.total.toLocaleString()} Matching
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
              Scoped by unique <code className="font-mono">player_id</code> — duplicate names are never merged
            </p>
          </div>

          <form onSubmit={handleSearchSubmit} className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                aria-label="Search players"
                placeholder="Name, alias, or player_id..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-medium text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-[#FB542B]"
              />
            </div>

            <select
              aria-label="Filter players by role"
              value={selectedRole}
              onChange={(e) => { setSelectedRole(e.target.value); setPage(1); }}
              className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-hidden cursor-pointer"
            >
              <option value="All" className="dark:bg-[#121624]">All Roles</option>
              <option value="batter" className="dark:bg-[#121624]">Batters</option>
              <option value="bowler" className="dark:bg-[#121624]">Bowlers</option>
            </select>

            <select
              aria-label="Filter players by season"
              value={selectedSeason}
              onChange={(e) => { setSelectedSeason(e.target.value); setPage(1); }}
              className="bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-hidden cursor-pointer"
            >
              <option value="All" className="dark:bg-[#121624]">All Seasons</option>
              {seasons.map((s) => (
                <option key={s.season} value={s.season} className="dark:bg-[#121624]">{s.season}</option>
              ))}
            </select>

            <button type="submit" className="brave-btn-primary px-4 py-1.5 text-xs font-bold">
              Search
            </button>

            <button type="button" onClick={handleExportCsv} disabled={!playersRes?.data.length} className="brave-btn-secondary px-3 py-1.5 text-xs gap-1.5">
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>

            {onCompare && (
              <button type="button" onClick={onCompare} className="brave-btn-secondary px-3 py-1.5 text-xs gap-1.5">
                <GitCompareArrows className="w-3.5 h-3.5 text-[#FB542B]" />
                <span>Compare</span>
              </button>
            )}

            {(appliedSearch || searchInput || selectedSeason !== 'All' || selectedRole !== 'All') && (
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

        <div className="flex items-center space-x-2 overflow-x-auto no-scrollbar pt-2 border-t border-slate-100 dark:border-slate-800">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider shrink-0">Popular:</span>
          {QUICK_SUGGESTIONS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => handleQuickSearch(chip.query)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium border whitespace-nowrap transition-all cursor-pointer ${
                appliedSearch === chip.query
                  ? 'bg-[#FB542B] text-white border-[#FB542B]'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#FB542B]/40 hover:text-[#FB542B]'
              }`}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <ErrorMessage message={error} onRetry={() => loadPlayers()} />
      ) : loading ? (
        <LoadingSpinner message="Searching player master registry..." />
      ) : !playersRes || playersRes.data.length === 0 ? (
        <EmptyState onReset={resetFilters} />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
            {playersRes.data.map((p) => (
              <button
                key={p.player_id}
                type="button"
                onClick={() => openPlayerProfile(p.player_id)}
                className="brave-card p-5 text-left cursor-pointer group hover:border-[#FB542B]/40 transition-all"
              >
                <div className="flex items-start justify-between">
                  <PlayerAvatar playerId={p.player_id} name={p.full_name || p.display_name} size="card" />
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full">
                    {p.matches_seen} Matches
                  </span>
                </div>

                <h3 className="mt-3 text-base font-bold font-heading text-slate-900 dark:text-white group-hover:text-[#FB542B] transition-colors line-clamp-1">
                  {p.full_name || p.display_name}
                </h3>
                <p className="text-[11px] text-slate-400 font-mono">
                  {p.full_name && p.full_name !== p.display_name ? `${p.display_name} • ` : ''}ID: {p.player_id}
                </p>

                <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[10px] text-slate-400 font-semibold block uppercase">Runs</span>
                    <span className="font-extrabold text-slate-800 dark:text-slate-200">{p.total_runs != null ? p.total_runs.toLocaleString() : '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 font-semibold block uppercase">Wickets</span>
                    <span className="font-extrabold text-slate-800 dark:text-slate-200">{p.total_wickets != null ? p.total_wickets.toLocaleString() : '—'}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>

          <Pagination page={playersRes.page} pages={playersRes.pages} total={playersRes.total} limit={playersRes.limit} onPageChange={setPage} />
        </>
      )}

      {/* Accessible Player Profile Modal */}
      <Modal
        open={Boolean(selectedPlayerId)}
        onClose={closeModal}
        title={profile?.player.full_name || profile?.player.display_name || 'Loading player...'}
        subtitle={
          profile ? (
            <>
              {profile.player.full_name && profile.player.full_name !== profile.player.display_name && (
                <span className="font-mono">({profile.player.display_name})</span>
              )}
              <span className="font-mono">ID: {profile.player.player_id}</span>
              {profile.player.identity_status && (
                <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] font-mono">
                  {profile.player.identity_status}
                </span>
              )}
              {profile.forte && (
                <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full bg-orange-500/20 text-[#FB542B] border border-orange-500/30 text-[11px] font-bold">
                  <Flame className="w-3 h-3" />
                  <span>{profile.forte}</span>
                </span>
              )}
            </>
          ) : undefined
        }
      >
        {profileLoading ? (
          <LoadingSpinner message="Fetching player profile and phase metrics..." />
        ) : profileError ? (
          <ErrorMessage message={profileError} onRetry={() => selectedPlayerId && openPlayerProfile(selectedPlayerId)} />
        ) : profile ? (
          <div className="space-y-6">
            {/* Larger Verified Player Photo (credits accessible via discreet toggle) */}
            {(() => {
              const imgMeta = getPlayerImageEntry(profile.player.player_id);
              const hasVerifiedPhoto = imgMeta?.verification_status === 'verified' && Boolean(imgMeta.image_url);
              const photoCreditsId = `player-photo-credits-${profile.player.player_id}`;
              return (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-white/[0.08]">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4">
                    <PlayerAvatar
                      playerId={profile.player.player_id}
                      name={profile.player.full_name || profile.player.display_name}
                      size="modal"
                    />
                    <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                      <div className="text-sm font-bold font-heading text-slate-900 dark:text-white truncate">
                        {profile.player.full_name || profile.player.display_name}
                      </div>
                      {hasVerifiedPhoto && (
                        <button
                          type="button"
                          onClick={() => setShowPhotoCredit((prev) => !prev)}
                          aria-label="Image credits"
                          aria-expanded={showPhotoCredit}
                          aria-controls={photoCreditsId}
                          title="Image credits"
                          className="p-1.5 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700/60 transition-colors shrink-0 cursor-pointer"
                        >
                          <Info className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  {hasVerifiedPhoto && imgMeta && showPhotoCredit && (
                    <div
                      id={photoCreditsId}
                      className="mt-3 pt-3 border-t border-slate-200/80 dark:border-white/[0.08] text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1"
                    >
                      <span>Photo: {imgMeta.photographer || 'Wikimedia Commons contributor'}</span>
                      {imgMeta.license && (
                        imgMeta.license_url ? (
                          <a
                            href={imgMeta.license_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline hover:text-[#FB542B]"
                          >
                            {imgMeta.license}
                          </a>
                        ) : (
                          <span>({imgMeta.license})</span>
                        )
                      )}
                      {imgMeta.source_file_url && (
                        <a
                          href={imgMeta.source_file_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#434FCF] dark:text-indigo-300 hover:underline"
                        >
                          <span>Wikimedia</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                      {imgMeta.wikipedia_url && (
                        <a
                          href={imgMeta.wikipedia_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[#434FCF] dark:text-indigo-300 hover:underline"
                        >
                          <span>Wikipedia</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {profile.identity_warning && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs font-medium flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{profile.identity_warning}</span>
              </div>
            )}

            {/* Phase & Efficiency Metrics */}
            {profile.phase_analysis && (
              <div className="p-4 rounded-2xl bg-gradient-to-r from-orange-500/10 via-indigo-500/10 to-blue-500/10 border border-orange-500/20 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-[#FB542B]" />
                    <span>Ball-by-Ball Phase &amp; Efficiency Analysis (Regular Innings)</span>
                  </h3>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-800/70 border border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-[10px] text-slate-400 block font-semibold uppercase">Powerplay (1-6)</span>
                    <span className="text-base font-extrabold text-slate-900 dark:text-white">{profile.phase_analysis.powerplay_runs.toLocaleString()}</span>
                    <span className="text-[10px] text-slate-500 block">SR: {formatDecimal(profile.phase_analysis.powerplay_sr, 1)}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-800/70 border border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-[10px] text-slate-400 block font-semibold uppercase">Middle (7-15)</span>
                    <span className="text-base font-extrabold text-slate-900 dark:text-white">{(profile.phase_analysis.middle_runs ?? 0).toLocaleString()}</span>
                    <span className="text-[10px] text-slate-500 block">SR: {formatDecimal(profile.phase_analysis.middle_sr, 1)}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-800/70 border border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-[10px] text-slate-400 block font-semibold uppercase">Death (16-20)</span>
                    <span className="text-base font-extrabold text-[#FB542B]">{profile.phase_analysis.death_runs.toLocaleString()}</span>
                    <span className="text-[10px] text-slate-500 block">SR: {formatDecimal(profile.phase_analysis.death_sr, 1)}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-800/70 border border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-[10px] text-slate-400 block font-semibold uppercase">Dot / Boundary %</span>
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white block">{formatPercent(profile.phase_analysis.dot_ball_pct, 1)}</span>
                    <span className="text-[10px] text-slate-500 block">Bnd: {formatPercent(profile.phase_analysis.boundary_pct, 1)}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-800/70 border border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-[10px] text-slate-400 block font-semibold uppercase">Consistency</span>
                    <span className="text-base font-extrabold text-emerald-500">{formatDecimal(profile.phase_analysis.batting_consistency, 1)}</span>
                    <span className="text-[10px] text-slate-500 block">0–100 (≥5 inn)</span>
                  </div>
                  <div className="p-3 rounded-xl bg-white/70 dark:bg-slate-800/70 border border-slate-200/60 dark:border-slate-700/60">
                    <span className="text-[10px] text-slate-400 block font-semibold uppercase">Death Bowling</span>
                    <span className="text-base font-extrabold text-indigo-400">{profile.phase_analysis.death_wickets} wkts</span>
                    <span className="text-[10px] text-slate-500 block">Econ: {formatDecimal(profile.phase_analysis.death_economy)}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Career Summaries */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="brave-card p-5 border border-indigo-500/20">
                <div className="flex items-center space-x-2 text-indigo-500 font-bold text-sm mb-3">
                  <Zap className="w-4 h-4" />
                  <span>Batting Career Aggregate</span>
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">Runs</span><div className="text-lg font-black text-slate-900 dark:text-white">{profile.career_batting.runs.toLocaleString()}</div></div>
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">Average</span><div className="text-lg font-black text-slate-900 dark:text-white">{formatDecimal(profile.career_batting.career_average)}</div></div>
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">Strike Rate</span><div className="text-lg font-black text-slate-900 dark:text-white">{formatDecimal(profile.career_batting.career_strike_rate)}</div></div>
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">50s / 100s</span><div className="text-base font-bold text-slate-800 dark:text-slate-200">{profile.career_batting.fifties} / {profile.career_batting.hundreds}</div></div>
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">4s / 6s</span><div className="text-base font-bold text-slate-800 dark:text-slate-200">{profile.career_batting.fours} / {profile.career_batting.sixes}</div></div>
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">Not Outs</span><div className="text-base font-bold text-slate-800 dark:text-slate-200">{profile.career_batting.not_outs}</div></div>
                </div>
              </div>

              <div className="brave-card p-5 border border-emerald-500/20">
                <div className="flex items-center space-x-2 text-emerald-500 font-bold text-sm mb-3">
                  <Target className="w-4 h-4" />
                  <span>Bowling Career Aggregate</span>
                </div>
                <div className="grid grid-cols-3 gap-3 text-xs">
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">Wickets</span><div className="text-lg font-black text-slate-900 dark:text-white">{profile.career_bowling.wickets}</div></div>
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">Economy</span><div className="text-lg font-black text-slate-900 dark:text-white">{formatDecimal(profile.career_bowling.career_economy)}</div></div>
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">Average</span><div className="text-lg font-black text-slate-900 dark:text-white">{formatDecimal(profile.career_bowling.career_average)}</div></div>
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">Overs</span><div className="text-base font-bold font-mono text-slate-800 dark:text-slate-200">{profile.career_bowling.overs_display || formatCricketOvers(profile.career_bowling.legal_balls)}</div></div>
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">Strike Rate</span><div className="text-base font-bold text-slate-800 dark:text-slate-200">{formatDecimal(profile.career_bowling.career_strike_rate)}</div></div>
                  <div><span className="text-[10px] font-semibold text-slate-400 uppercase block">Runs Conceded</span><div className="text-base font-bold text-slate-800 dark:text-slate-200">{profile.career_bowling.runs_conceded.toLocaleString()}</div></div>
                </div>
              </div>
            </div>

            {/* Opponent-Specific Performance */}
            {profile.opponent_splits && profile.opponent_splits.length > 0 && (
              <div className="brave-card overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-white/[0.08] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Performance vs Opponents (Regular Innings)
                </div>
                <div className="overflow-x-auto max-h-60">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[11px] text-slate-400 border-b border-slate-200 dark:border-white/[0.06] sticky top-0 bg-white dark:bg-[#131828]">
                      <tr>
                        <th className="p-2.5">Opponent</th>
                        <th className="p-2.5 text-right">M</th>
                        <th className="p-2.5 text-right">Runs</th>
                        <th className="p-2.5 text-right">SR</th>
                        <th className="p-2.5 text-right">Wkts</th>
                        <th className="p-2.5 text-right">Overs</th>
                        <th className="p-2.5 text-right">Econ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {profile.opponent_splits.slice(0, 12).map((o) => (
                        <tr key={o.opponent}>
                          <td className="p-2.5 font-semibold text-slate-900 dark:text-white">{o.opponent}</td>
                          <td className="p-2.5 text-right font-mono">{o.matches}</td>
                          <td className="p-2.5 text-right font-mono font-bold text-[#FB542B]">{o.runs}</td>
                          <td className="p-2.5 text-right font-mono">{formatDecimal(o.strike_rate, 1)}</td>
                          <td className="p-2.5 text-right font-mono font-bold text-emerald-500">{o.wickets}</td>
                          <td className="p-2.5 text-right font-mono">{o.overs}</td>
                          <td className="p-2.5 text-right font-mono">{formatDecimal(o.economy)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Season Batting Table */}
            {profile.batting_seasons.length > 0 && (
              <div className="brave-card overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-white/[0.08] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Season-wise Batting Breakdown
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-[11px] text-slate-400 border-b border-slate-200 dark:border-white/[0.06]">
                      <tr>
                        <th className="p-3">Season</th>
                        <th className="p-3 text-right">M</th>
                        <th className="p-3 text-right">Inn</th>
                        <th className="p-3 text-right">Runs</th>
                        <th className="p-3 text-right">Avg</th>
                        <th className="p-3 text-right">SR</th>
                        <th className="p-3 text-right">50s / 100s</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {profile.batting_seasons.map((b) => (
                        <tr key={b.season}>
                          <td className="p-3 font-bold text-slate-900 dark:text-white">{b.season}</td>
                          <td className="p-3 text-right">{b.matches}</td>
                          <td className="p-3 text-right">{b.innings}</td>
                          <td className="p-3 text-right font-extrabold text-[#FB542B]">{b.runs}</td>
                          <td className="p-3 text-right">{formatDecimal(b.batting_average)}</td>
                          <td className="p-3 text-right">{formatDecimal(b.strike_rate)}</td>
                          <td className="p-3 text-right">{b.fifties} / {b.hundreds}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {profile.aliases.length > 0 && (
              <div className="brave-card p-4">
                <span className="text-xs font-bold text-slate-400 uppercase tracking-wider block mb-2">Verified Match Identity Aliases</span>
                <div className="flex flex-wrap gap-1.5">
                  {profile.aliases.map((alias) => (
                    <span key={alias} className="bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-300">
                      {alias}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : null}
      </Modal>
    </div>
  );
};
