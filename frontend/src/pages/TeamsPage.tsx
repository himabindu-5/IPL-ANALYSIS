import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronRight, Download, FileText, Shield } from 'lucide-react';
import { fetchTeamProfile, fetchTeams } from '../services/api';
import type { TeamProfile, TeamsListResponse } from '../types';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { ErrorMessage } from '../components/ErrorMessage';
import { TeamLogo } from '../components/TeamLogo';
import { exportPrintablePdf, exportRowsToCsv } from '../utils/export';

export const TeamsPage: React.FC = () => {
  const [data, setData] = useState<TeamsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedTeam, setSelectedTeam] = useState<string | null>(null);
  const [teamProfile, setTeamProfile] = useState<TeamProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const profileAbortRef = useRef<AbortController | null>(null);

  const openTeamProfile = useCallback(async (teamName: string) => {
    profileAbortRef.current?.abort();
    const controller = new AbortController();
    profileAbortRef.current = controller;

    setSelectedTeam(teamName);
    setTeamProfile(null); // clear stale profile
    setProfileError(null);
    setProfileLoading(true);
    try {
      const profile = await fetchTeamProfile(teamName, controller.signal);
      if (!controller.signal.aborted) setTeamProfile(profile);
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setProfileError(err.message || 'Failed to load team profile');
      }
    } finally {
      if (!controller.signal.aborted) setProfileLoading(false);
    }
  }, []);

  const loadTeams = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTeams(signal);
      setData(res);
      if (res.overview.length > 0) {
        openTeamProfile(res.overview[0].team);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setError(err.message || 'Failed to load franchises');
      }
    } finally {
      setLoading(false);
    }
  }, [openTeamProfile]);

  useEffect(() => {
    const controller = new AbortController();
    loadTeams(controller.signal);
    return () => {
      controller.abort();
      profileAbortRef.current?.abort();
    };
  }, [loadTeams]);

  const handleExportCsv = () => {
    if (!teamProfile) return;
    exportRowsToCsv(
      `ipl-team-${teamProfile.team_name.replace(/\s+/g, '_')}.csv`,
      ['Season', 'Matches', 'Wins', 'Losses', 'NR/Tie', 'Runs For', 'Runs Against'],
      teamProfile.seasons.map((s) => [s.season, s.matches, s.wins, s.losses, s.no_result_or_tie, s.runs_for, s.runs_against])
    );
  };

  const handleExportPdf = () => {
    if (!teamProfile) return;
    const rows = teamProfile.seasons
      .map((s) => `<tr><td>${s.season}</td><td class="num">${s.matches}</td><td class="num">${s.wins}</td><td class="num">${s.losses}</td><td class="num">${s.no_result_or_tie}</td><td class="num">${s.matches > 0 ? ((s.wins / s.matches) * 100).toFixed(1) + '%' : '—'}</td></tr>`)
      .join('');
    const batters = teamProfile.top_batters
      .map((b) => `<tr><td>${b.full_name || b.batter}</td><td class="num">${b.matches}</td><td class="num"><b>${b.total_runs}</b></td></tr>`)
      .join('');
    exportPrintablePdf(
      `${teamProfile.team_name} — Historical Franchise Report`,
      `${teamProfile.overall.matches} matches • ${teamProfile.overall.wins} wins • ${teamProfile.seasons.length} seasons`,
      `<h2>Season-by-Season Record</h2><table><thead><tr><th>Season</th><th class="num">M</th><th class="num">W</th><th class="num">L</th><th class="num">NR/T</th><th class="num">Win %</th></tr></thead><tbody>${rows}</tbody></table>
       <h2>All-Time Top Batters</h2><table><thead><tr><th>Batter</th><th class="num">Matches</th><th class="num">Runs</th></tr></thead><tbody>${batters}</tbody></table>`
    );
  };

  if (loading) return <LoadingSpinner message="Loading franchise statistics..." />;
  if (error || !data) return <ErrorMessage message={error || 'Failed to load franchises'} onRetry={() => loadTeams()} />;

  return (
    <div className="space-y-6">
      <div className="brave-card p-5 sm:p-6">
        <h1 className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
          <Shield className="w-5 h-5 text-[#FB542B]" />
          Franchise &amp; Team Analytics
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
          {data.teams.length} distinct historical franchise identities preserved without destructive renaming
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="space-y-3 max-h-[820px] overflow-y-auto pr-1">
          {data.overview.map((t) => {
            const winRate = t.matches > 0 ? ((t.wins / t.matches) * 100).toFixed(1) : '—';
            const isSelected = selectedTeam === t.team;
            return (
              <button
                key={t.team}
                type="button"
                onClick={() => openTeamProfile(t.team)}
                className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-gradient-to-r from-[#FB542B] to-[#E0350B] text-white border-transparent shadow-lg shadow-orange-500/25'
                    : 'brave-card hover:border-[#FB542B]/40 text-slate-900 dark:text-white'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center space-x-2.5 overflow-hidden">
                    <TeamLogo teamName={t.team} size="md" />
                    <h3 className="font-extrabold font-heading text-sm line-clamp-1">{t.team}</h3>
                  </div>
                  <ChevronRight className={`w-4 h-4 shrink-0 ${isSelected ? 'text-white' : 'text-slate-400'}`} />
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <span className={`text-[10px] uppercase font-semibold block ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>Matches</span>
                    <span className="font-black font-heading text-sm">{t.matches}</span>
                  </div>
                  <div>
                    <span className={`text-[10px] uppercase font-semibold block ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>Wins</span>
                    <span className="font-black font-heading text-sm">{t.wins}</span>
                  </div>
                  <div>
                    <span className={`text-[10px] uppercase font-semibold block ${isSelected ? 'text-white/80' : 'text-slate-400'}`}>Win %</span>
                    <span className="font-black font-heading text-sm">{winRate}{winRate !== '—' ? '%' : ''}</span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="lg:col-span-2">
          {profileLoading ? (
            <div className="brave-card p-12"><LoadingSpinner message="Loading franchise history..." /></div>
          ) : profileError ? (
            <ErrorMessage message={profileError} onRetry={() => selectedTeam && openTeamProfile(selectedTeam)} />
          ) : teamProfile ? (
            <div className="space-y-6">
              <div className="brave-card p-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-center space-x-4">
                    <div className="w-16 h-16 rounded-3xl bg-slate-100 dark:bg-slate-800 p-2 flex items-center justify-center border border-slate-200 dark:border-white/[0.08]">
                      <TeamLogo teamName={teamProfile.team_name} size="lg" />
                    </div>
                    <div>
                      <h2 className="text-2xl font-black font-heading text-slate-900 dark:text-white">{teamProfile.team_name}</h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {teamProfile.overall.matches} matches • {teamProfile.overall.wins} wins • {teamProfile.seasons.length} seasons active
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 no-print">
                    <button type="button" onClick={handleExportCsv} className="brave-btn-secondary px-3 py-1.5 text-xs gap-1.5">
                      <Download className="w-3.5 h-3.5" />
                      <span>CSV</span>
                    </button>
                    <button type="button" onClick={handleExportPdf} className="brave-btn-secondary px-3 py-1.5 text-xs gap-1.5">
                      <FileText className="w-3.5 h-3.5" />
                      <span>PDF</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                    <span className="text-[10px] text-slate-400 uppercase font-semibold block">Total Matches</span>
                    <span className="text-lg font-black font-heading text-slate-900 dark:text-white">{teamProfile.overall.matches}</span>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
                    <span className="text-[10px] text-emerald-500 uppercase font-semibold block">Total Wins</span>
                    <span className="text-lg font-black font-heading text-emerald-500">{teamProfile.overall.wins}</span>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20">
                    <span className="text-[10px] text-rose-500 uppercase font-semibold block">Total Losses</span>
                    <span className="text-lg font-black font-heading text-rose-500">{teamProfile.overall.losses}</span>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20">
                    <span className="text-[10px] text-indigo-400 uppercase font-semibold block">Win %</span>
                    <span className="text-lg font-black font-heading text-indigo-400">
                      {teamProfile.overall.matches > 0 ? `${((teamProfile.overall.wins / teamProfile.overall.matches) * 100).toFixed(1)}%` : '—'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="brave-card overflow-hidden">
                <div className="p-4 border-b border-slate-200 dark:border-white/[0.08]">
                  <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white uppercase tracking-wider">
                    Season-by-Season Performance
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 font-bold border-b border-slate-200 dark:border-white/[0.08]">
                      <tr>
                        <th className="p-3">Season</th>
                        <th className="p-3 text-right">Matches</th>
                        <th className="p-3 text-right">Wins</th>
                        <th className="p-3 text-right">Losses</th>
                        <th className="p-3 text-right">NR / Tie</th>
                        <th className="p-3 text-right">Win %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {teamProfile.seasons.map((s) => (
                        <tr key={s.season} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="p-3 font-bold text-slate-900 dark:text-white">{s.season}</td>
                          <td className="p-3 text-right">{s.matches}</td>
                          <td className="p-3 text-right font-bold text-emerald-500">{s.wins}</td>
                          <td className="p-3 text-right text-rose-500">{s.losses}</td>
                          <td className="p-3 text-right text-slate-400">{s.no_result_or_tie}</td>
                          <td className="p-3 text-right font-extrabold text-slate-900 dark:text-white">
                            {s.matches > 0 ? `${((s.wins / s.matches) * 100).toFixed(1)}%` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {teamProfile.top_batters.length > 0 && (
                <div className="brave-card p-5">
                  <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white mb-3 flex items-center gap-2">
                    <TeamLogo teamName={teamProfile.team_name} size="sm" />
                    <span>All-Time Top Batters (Regular Innings)</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {teamProfile.top_batters.map((b) => (
                      <div key={b.batter} className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-white/[0.08] flex items-center justify-between">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">{b.full_name || b.batter}</div>
                          <div className="text-[11px] text-slate-400">{b.matches} matches</div>
                        </div>
                        <div className="font-extrabold font-heading text-[#FB542B] text-sm">
                          {b.total_runs.toLocaleString()} runs
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
