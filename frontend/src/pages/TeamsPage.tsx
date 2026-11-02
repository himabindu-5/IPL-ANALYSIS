import React, { useEffect, useState } from 'react';
import { Shield, ChevronRight } from 'lucide-react';
import { fetchTeams, fetchTeamProfile } from '../services/api';
import type { TeamsListResponse, TeamProfile } from '../types';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { TeamLogo } from '../components/TeamLogo';

export const TeamsPage: React.FC = () => {
  const [data, setData] = useState<TeamsListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedTeam, setSelectedTeam] = useState<string | null>(null);
  const [teamProfile, setTeamProfile] = useState<TeamProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);

  const loadTeams = async () => {
    setLoading(true);
    try {
      const res = await fetchTeams();
      setData(res);
      if (res.teams.length > 0) {
        openTeamProfile(res.teams[0]);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const openTeamProfile = async (teamName: string) => {
    setSelectedTeam(teamName);
    setProfileLoading(true);
    try {
      const profile = await fetchTeamProfile(teamName);
      setTeamProfile(profile);
    } catch (err) {
      console.error(err);
    } finally {
      setProfileLoading(false);
    }
  };

  useEffect(() => {
    loadTeams();
  }, []);

  if (loading || !data) return <LoadingSpinner message="Loading franchise statistics..." />;

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="brave-card p-5 sm:p-6">
        <h1 className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white tracking-tight flex items-center gap-2">
          <Shield className="w-5 h-5 text-[#FB542B]" />
          Franchise & Team Analytics
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
          Comprehensive season records, win percentages, and match results across all 19 IPL franchises
        </p>
      </div>

      {/* Main Grid: Team Selector + Active Team Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        
        {/* Left Column: Team List Cards */}
        <div className="space-y-3 max-h-[800px] overflow-y-auto pr-1">
          {data.overview.map((t) => {
            const winRate = t.matches > 0 ? ((t.wins / t.matches) * 100).toFixed(1) : '0';
            const isSelected = selectedTeam === t.team;
            return (
              <div
                key={t.team}
                onClick={() => openTeamProfile(t.team)}
                className={`p-4 rounded-2xl border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-gradient-to-r from-[#FB542B] to-[#E0350B] text-white border-transparent shadow-lg shadow-orange-500/25 scale-101 ring-2 ring-[#FB542B]/40'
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
                    <span className="font-black font-heading text-sm">{winRate}%</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Right Column: Active Team Profile */}
        <div className="lg:col-span-2">
          {profileLoading || !teamProfile ? (
            <div className="brave-card p-12 text-center">
              <LoadingSpinner message="Loading franchise history..." />
            </div>
          ) : (
            <div className="space-y-6">
              
              {/* Franchise Profile Header */}
              <div className="brave-card p-6">
                <div className="flex items-center space-x-4">
                  <div className="w-16 h-16 rounded-3xl bg-slate-100 dark:bg-slate-800 p-2 flex items-center justify-center border border-slate-200 dark:border-white/[0.08]">
                    <TeamLogo teamName={teamProfile.team_name} size="lg" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-black font-heading text-slate-900 dark:text-white">
                      {teamProfile.team_name}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {teamProfile.overall.matches} matches played • {teamProfile.overall.wins} wins • {teamProfile.seasons.length} seasons active
                    </p>
                  </div>
                </div>

                {/* Team Lifetime KPIs */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6">
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                    <span className="text-[10px] text-slate-400 uppercase font-semibold block">Total Matches</span>
                    <span className="text-lg font-black font-heading text-slate-900 dark:text-white">{teamProfile.overall.matches}</span>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-400 uppercase font-semibold block">Total Wins</span>
                    <span className="text-lg font-black font-heading text-emerald-600 dark:text-emerald-400">{teamProfile.overall.wins}</span>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20">
                    <span className="text-[10px] text-rose-600 dark:text-rose-400 uppercase font-semibold block">Total Losses</span>
                    <span className="text-lg font-black font-heading text-rose-600 dark:text-rose-400">{teamProfile.overall.losses}</span>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-indigo-500/10 border border-indigo-500/20">
                    <span className="text-[10px] text-indigo-500 dark:text-indigo-400 uppercase font-semibold block">Lifetime Win %</span>
                    <span className="text-lg font-black font-heading text-indigo-500 dark:text-indigo-400">
                      {((teamProfile.overall.wins / teamProfile.overall.matches) * 100).toFixed(1)}%
                    </span>
                  </div>
                </div>
              </div>

              {/* Season by Season Breakdown */}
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
                        <th className="p-3 text-right">No Result</th>
                        <th className="p-3 text-right">Win %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06] font-medium text-slate-700 dark:text-slate-300">
                      {teamProfile.seasons.map((s, idx) => {
                        const wr = s.matches > 0 ? ((s.wins / s.matches) * 100).toFixed(1) : '0';
                        return (
                          <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                            <td className="p-3 font-bold text-slate-900 dark:text-white">{s.season}</td>
                            <td className="p-3 text-right text-slate-700 dark:text-slate-300">{s.matches}</td>
                            <td className="p-3 text-right font-bold text-emerald-500">{s.wins}</td>
                            <td className="p-3 text-right text-rose-500">{s.losses}</td>
                            <td className="p-3 text-right text-slate-400">{s.no_result_or_tie}</td>
                            <td className="p-3 text-right font-extrabold font-heading text-slate-900 dark:text-white">{wr}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Franchise Top Batters */}
              {teamProfile.top_batters.length > 0 && (
                <div className="brave-card p-5">
                  <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white mb-3 flex items-center gap-2">
                    <TeamLogo teamName={teamProfile.team_name} size="sm" />
                    <span>All-Time Top Batters for {teamProfile.team_name}</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    {teamProfile.top_batters.map((b, idx) => (
                      <div key={idx} className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-white/[0.08] flex items-center justify-between">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">{b.batter}</div>
                          <div className="text-[11px] text-slate-400">{b.matches} matches played</div>
                        </div>
                        <div className="text-right">
                          <div className="font-extrabold font-heading text-[#FB542B] text-sm">{b.total_runs.toLocaleString()} runs</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

            </div>
          )}
        </div>
      </div>

    </div>
  );
};
