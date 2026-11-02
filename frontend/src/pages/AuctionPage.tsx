import React, { useEffect, useState, useMemo } from 'react';
import { 
  Sparkles, Users, ShieldAlert, ArrowRightLeft, 
  HelpCircle, Flame, PieChart as PieIcon, Layers, Plus,
  DollarSign, AlertTriangle, RefreshCw, Trash2
} from 'lucide-react';
import { 
  PieChart, Pie, Cell, Tooltip, ResponsiveContainer, Legend 
} from 'recharts';
import { fetchAuctionFranchises, fetchAuctionTeam, simulateTrade, evaluateBid } from '../services/api';
import type { 
  FranchiseMeta, AuctionTeamProfileResponse, SquadPlayer,
  TradeSimulationResponse, BidEvaluationResponse 
} from '../types';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { ErrorMessage } from '../components/ErrorMessage';
import { TeamLogo } from '../components/TeamLogo';

export const AuctionPage: React.FC = () => {
  const [franchises, setFranchises] = useState<FranchiseMeta[]>([]);
  const [selectedTeam, setSelectedTeam] = useState<string>('Chennai Super Kings');
  const [teamData, setTeamData] = useState<AuctionTeamProfileResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedPlayer, setSelectedPlayer] = useState<SquadPlayer | null>(null);
  const [activeTab, setActiveTab] = useState<'roster' | 'simulator' | 'xi' | 'trades'>('roster');

  // Interactive Playing XI State
  const [customXI, setCustomXI] = useState<SquadPlayer[]>([]);

  // Interactive Bidding Simulator State
  const [bidPlayerName, setBidPlayerName] = useState<string>('');
  const [bidAmountCr, setBidAmountCr] = useState<number>(8.0);
  const [bidRole, setBidRole] = useState<string>('All-Rounder');
  const [bidIsOverseas, setBidIsOverseas] = useState<boolean>(false);
  const [bidEvaluation, setBidEvaluation] = useState<BidEvaluationResponse | null>(null);
  const [bidLoading, setBidLoading] = useState<boolean>(false);
  const [provisionalSquad, setProvisionalSquad] = useState<SquadPlayer[]>([]);

  // Interactive Trade Simulator State
  const [tradeGivePlayer, setTradeGivePlayer] = useState<string>('');
  const [tradeGetPlayer, setTradeGetPlayer] = useState<string>('');
  const [tradeCashCr, setTradeCashCr] = useState<number>(0.0);
  const [tradeResult, setTradeResult] = useState<TradeSimulationResponse | null>(null);
  const [tradeLoading, setTradeLoading] = useState<boolean>(false);

  // Load list of franchises on mount
  useEffect(() => {
    fetchAuctionFranchises()
      .then((data) => {
        setFranchises(data);
        if (data.length > 0 && !selectedTeam) {
          setSelectedTeam(data[0].name);
        }
      })
      .catch((err) => {
        console.error('Failed to load auction franchises', err);
      });
  }, []);

  // Load team auction profile when selectedTeam changes
  useEffect(() => {
    if (!selectedTeam) return;
    setLoading(true);
    setError(null);
    setBidEvaluation(null);
    setTradeResult(null);
    setProvisionalSquad([]);

    fetchAuctionTeam(selectedTeam)
      .then((data) => {
        setTeamData(data);
        if (data.squad.length > 0) {
          setSelectedPlayer(data.squad[0]);
          setTradeGivePlayer(data.squad[0].player);
        }
        if (data.optimal_playing_xi.length > 0) {
          setCustomXI(data.optimal_playing_xi);
        }
        if (data.recommended_trades.length > 0) {
          setTradeGetPlayer(data.recommended_trades[0].target);
        }
      })
      .catch((err) => {
        setError(err.message || 'Failed to load auction profile');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [selectedTeam]);

  // Combined Squad (Original + Provisional additions)
  const effectiveSquad = useMemo(() => {
    if (!teamData) return [];
    return [...teamData.squad, ...provisionalSquad];
  }, [teamData, provisionalSquad]);

  // Dynamic remaining purse including provisional bids
  const dynamicPurse = useMemo(() => {
    if (!teamData) return 0;
    const provisionalSpent = provisionalSquad.reduce((sum, p) => sum + p.price_cr, 0);
    return Math.max(0, +(teamData.team_info.remaining_purse_cr - provisionalSpent).toFixed(2));
  }, [teamData, provisionalSquad]);

  // Playing XI validations
  const xiOverseasCount = useMemo(() => {
    return customXI.filter(p => p.is_overseas).length;
  }, [customXI]);

  const xiWicketKeeperCount = useMemo(() => {
    return customXI.filter(p => p.role === 'Wicketkeeper').length;
  }, [customXI]);

  const xiBowlingOptions = useMemo(() => {
    return customXI.filter(p => p.role === 'Fast Bowler' || p.role === 'Spin Bowler' || p.role === 'All-Rounder').length;
  }, [customXI]);

  const xiPowerScore = useMemo(() => {
    if (customXI.length === 0) return 0;
    const totalImpact = customXI.reduce((sum, p) => sum + p.impact_score, 0);
    return Math.round(totalImpact / customXI.length);
  }, [customXI]);

  // Toggle player into or out of Playing XI
  const handleToggleXI = (player: SquadPlayer) => {
    const exists = customXI.some(p => p.player === player.player);
    if (exists) {
      setCustomXI(customXI.filter(p => p.player !== player.player));
    } else {
      if (customXI.length >= 11) {
        alert('Playing XI cannot exceed 11 players. Remove a player before adding another.');
        return;
      }
      if (player.is_overseas && xiOverseasCount >= 4) {
        alert('IPL Rules dictate a maximum of 4 Overseas players in the matchday XI.');
        return;
      }
      setCustomXI([...customXI, player]);
    }
  };

  // Reset Playing XI to AI Optimal XI
  const handleResetXI = () => {
    if (teamData?.optimal_playing_xi) {
      setCustomXI(teamData.optimal_playing_xi);
    }
  };

  // Evaluate Custom Bid
  const handleEvaluateBid = async () => {
    if (!bidPlayerName.trim() || !selectedTeam) return;
    setBidLoading(true);
    try {
      const res = await evaluateBid({
        team: selectedTeam,
        player: bidPlayerName.trim(),
        bid_cr: bidAmountCr,
        role: bidRole,
        is_overseas: bidIsOverseas
      });
      setBidEvaluation(res);
    } catch (err: any) {
      alert(err.message || 'Evaluation failed');
    } finally {
      setBidLoading(false);
    }
  };

  // Add evaluated player to provisional squad
  const handleAddProvisional = () => {
    if (!bidEvaluation) return;
    if (dynamicPurse < bidEvaluation.bid_cr) {
      alert('Insufficient purse to complete this provisional acquisition.');
      return;
    }
    const newPlayer: SquadPlayer = {
      player: bidEvaluation.player,
      full_name: bidEvaluation.full_name,
      role: bidEvaluation.role,
      is_overseas: bidEvaluation.is_overseas,
      price_cr: bidEvaluation.bid_cr,
      career_runs: 0,
      career_wickets: 0,
      strike_rate: 135.0,
      economy: 8.5,
      fours: 0,
      sixes: 0,
      player_of_match_awards: 0,
      pp_sr: 130.0,
      death_sr: 155.0,
      death_econ: 8.8,
      forte: bidEvaluation.forte,
      impact_score: bidEvaluation.impact_score,
      fair_value_cr: bidEvaluation.fair_valuation_cr,
      vfm_index: bidEvaluation.vfm_index,
      roi_status: bidEvaluation.roi_status,
      roi_color: bidEvaluation.roi_color,
      radar_skills: [
        { subject: 'Power Hitting', score: 65 },
        { subject: 'Strike Rate', score: 70 },
        { subject: 'Death Impact', score: 60 },
        { subject: 'Clutch POM', score: 50 },
        { subject: 'Consistency', score: 65 }
      ]
    };
    setProvisionalSquad([...provisionalSquad, newPlayer]);
    setBidEvaluation(null);
    setBidPlayerName('');
  };

  // Simulate Trade
  const handleSimulateTrade = async () => {
    if (!selectedTeam || !tradeGivePlayer || !tradeGetPlayer) return;
    setTradeLoading(true);
    try {
      const res = await simulateTrade({
        team: selectedTeam,
        give_player: tradeGivePlayer,
        get_player: tradeGetPlayer,
        cash_cr: tradeCashCr
      });
      setTradeResult(res);
    } catch (err: any) {
      alert(err.message || 'Trade simulation failed');
    } finally {
      setTradeLoading(false);
    }
  };

  const ROLE_COLORS: Record<string, string> = {
    'Batter': '#3B82F6',
    'Fast Bowler': '#EF4444',
    'Spin Bowler': '#8B5CF6',
    'All-Rounder': '#10B981',
    'Wicketkeeper': '#F59E0B'
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-300">
      
      {/* Brave Hero Header */}
      <div className="relative overflow-hidden brave-card p-6 sm:p-8 bg-gradient-to-r from-[#080B11] via-[#101426] to-[#0A0D18] text-white border-orange-500/30">
        <div className="absolute top-0 right-0 w-96 h-96 bg-gradient-to-br from-[#FB542B]/20 to-[#434FCF]/25 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-[#FB542B]/20 border border-[#FB542B]/40 text-[#FB542B] text-xs font-bold uppercase tracking-wider mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Interactive Franchise War Room</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-black font-heading tracking-tight text-white">
              IPL Auction & Squad Intelligence Hub
            </h1>
            <p className="mt-2 text-sm sm:text-base text-slate-300 max-w-2xl font-normal">
              Empirical decision engine for IPL franchises. Equates player price to ball-by-ball output, simulates real-time bidding, builds matchday Playing XIs, and models inter-franchise trades.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="px-4 py-3 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xs text-center">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Official Purse Cap</span>
              <span className="text-xl sm:text-2xl font-black font-heading text-white">₹120.0 Cr</span>
            </div>
            <div className="px-4 py-3 rounded-2xl bg-white/5 border border-white/10 backdrop-blur-xs text-center">
              <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider block">Real Verified Data</span>
              <span className="text-xl sm:text-2xl font-black font-heading text-emerald-400">809 Players</span>
            </div>
          </div>
        </div>
      </div>

      {/* Franchise Selector Tabs */}
      <div className="overflow-x-auto no-scrollbar pb-2">
        <div className="flex items-center space-x-2 sm:space-x-3 min-w-max">
          {franchises.map((f) => {
            const isSelected = selectedTeam === f.name || selectedTeam === f.short_name;
            return (
              <button
                key={f.id}
                onClick={() => setSelectedTeam(f.name)}
                className={`flex items-center space-x-2.5 px-4 py-2.5 rounded-2xl font-bold text-xs sm:text-sm transition-all duration-200 border ${
                  isSelected
                    ? 'bg-gradient-to-r from-[#FB542B] to-[#E0350B] text-white border-transparent shadow-lg shadow-orange-500/25 scale-102 ring-2 ring-[#FB542B]/40'
                    : 'brave-card text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-600'
                }`}
              >
                <div className="w-6 h-6 flex items-center justify-center">
                  <TeamLogo teamName={f.name} size="sm" />
                </div>
                <span>{f.short_name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {loading && <LoadingSpinner />}
      {error && <ErrorMessage message={error} />}

      {teamData && !loading && (
        <div className="space-y-8">
          
          {/* Franchise Header & Live Budget Metrics Bar */}
          <div className="brave-card p-6 sm:p-7">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-6 border-b border-slate-200 dark:border-white/[0.08]">
              <div className="flex items-center space-x-4">
                <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-slate-100 dark:bg-slate-800 p-2 flex items-center justify-center border border-slate-200 dark:border-slate-700 shadow-inner">
                  <TeamLogo teamName={teamData.team_info.name} size="lg" />
                </div>
                <div>
                  <div className="flex items-center space-x-2">
                    <h2 className="text-2xl sm:text-3xl font-black font-heading text-slate-900 dark:text-white">
                      {teamData.team_info.name}
                    </h2>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold text-white shadow-xs" style={{ backgroundColor: teamData.team_info.primary_color }}>
                      {teamData.team_info.short_name}
                    </span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <span>Captain: <strong className="text-slate-800 dark:text-slate-200">{teamData.team_info.captain}</strong></span>
                    <span>•</span>
                    <span>Venue: <strong className="text-slate-800 dark:text-slate-200">{teamData.team_info.home_venue}</strong></span>
                  </p>
                </div>
              </div>

              {/* 4 Financial & Composition KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
                <div className="p-3 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">Purse Spent</span>
                  <span className="text-lg sm:text-xl font-extrabold font-heading text-slate-900 dark:text-white">₹{teamData.team_info.total_spent_cr} Cr</span>
                  <span className="text-[10px] text-slate-400 block mt-0.5">{((teamData.team_info.total_spent_cr / 120.0) * 100).toFixed(0)}% of ₹120 Cr</span>
                </div>

                <div className="p-3 sm:p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/20">
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider block">Active Purse</span>
                  <span className="text-lg sm:text-xl font-extrabold font-heading text-emerald-600 dark:text-emerald-400">₹{dynamicPurse} Cr</span>
                  <span className="text-[10px] text-emerald-600/80 dark:text-emerald-500 block mt-0.5">
                    {provisionalSquad.length > 0 ? `(-₹${provisionalSquad.reduce((s, p) => s + p.price_cr, 0)} Cr in sim)` : 'Live & Available'}
                  </span>
                </div>

                <div className="p-3 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">Total Squad</span>
                  <span className="text-lg sm:text-xl font-extrabold font-heading text-slate-900 dark:text-white">{effectiveSquad.length} / 25</span>
                  <span className="text-[10px] text-slate-400 block mt-0.5">{25 - effectiveSquad.length} Open Slots</span>
                </div>

                <div className="p-3 sm:p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                  <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider block">Overseas Cap</span>
                  <span className="text-lg sm:text-xl font-extrabold font-heading text-indigo-500 dark:text-indigo-400">
                    {effectiveSquad.filter(p => p.is_overseas).length} / 8
                  </span>
                  <span className="text-[10px] text-slate-400 block mt-0.5">Max 4 in Playing XI</span>
                </div>
              </div>
            </div>

            {/* Valuation Formula Banner */}
            <div className="mt-6 p-4 rounded-2xl bg-gradient-to-r from-blue-900/10 via-indigo-900/10 to-orange-900/10 border border-indigo-500/20 text-xs sm:text-sm text-slate-700 dark:text-slate-300">
              <div className="flex items-start space-x-3">
                <HelpCircle className="w-5 h-5 text-[#FB542B] shrink-0 mt-0.5" />
                <div className="space-y-1.5 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white uppercase tracking-wider text-[11px]">
                      {teamData.valuation_formula.formula_name}
                    </span>
                    <div className="flex items-center space-x-3 text-[11px] font-semibold">
                      <span className="text-emerald-500 flex items-center space-x-1">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                        <span>Steal (≥125%)</span>
                      </span>
                      <span className="text-blue-500 flex items-center space-x-1">
                        <span className="w-2 h-2 rounded-full bg-blue-500 inline-block" />
                        <span>Fair (85-125%)</span>
                      </span>
                      <span className="text-amber-500 flex items-center space-x-1">
                        <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                        <span>Overpaid (&lt;85%)</span>
                      </span>
                    </div>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 text-xs font-mono">
                    {teamData.valuation_formula.impact_equation}
                  </p>
                  <p className="text-slate-600 dark:text-slate-400 text-xs font-mono">
                    {teamData.valuation_formula.fair_value_equation} | {teamData.valuation_formula.vfm_equation}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* War Room Interactive Action Tabs */}
          <div className="flex items-center space-x-2 border-b border-slate-200 dark:border-white/[0.08] pb-3 overflow-x-auto no-scrollbar">
            <button
              onClick={() => setActiveTab('roster')}
              className={`flex items-center space-x-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                activeTab === 'roster'
                  ? 'brave-btn-primary'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Users className="w-4 h-4" />
              <span>Squad Roster & Valuation ({effectiveSquad.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('simulator')}
              className={`flex items-center space-x-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                activeTab === 'simulator'
                  ? 'brave-btn-primary'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <DollarSign className="w-4 h-4" />
              <span>Live Bidding Simulator</span>
              {provisionalSquad.length > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-white/20 text-white text-[10px]">
                  +{provisionalSquad.length}
                </span>
              )}
            </button>

            <button
              onClick={() => setActiveTab('xi')}
              className={`flex items-center space-x-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                activeTab === 'xi'
                  ? 'brave-btn-primary'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>Interactive Playing XI ({customXI.length}/11)</span>
            </button>

            <button
              onClick={() => setActiveTab('trades')}
              className={`flex items-center space-x-2 px-4 py-2.5 rounded-full text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                activeTab === 'trades'
                  ? 'brave-btn-primary'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <ArrowRightLeft className="w-4 h-4" />
              <span>Deficits & Trade Sandbox ({teamData.recommended_trades.length})</span>
            </button>
          </div>

          {/* TAB 1: SQUAD ROSTER & DEEP VALUATION */}
          {activeTab === 'roster' && (
            <div className="space-y-6">
              
              {/* Spend Chart and Player Spotlight */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                
                {/* Spend Allocation Donut */}
                <div className="brave-card p-6">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="text-base font-bold font-heading text-slate-900 dark:text-white flex items-center space-x-2">
                      <PieIcon className="w-4 h-4 text-[#FB542B]" />
                      <span>Spend Allocation</span>
                    </h3>
                    <span className="text-xs text-slate-400">Total: ₹{teamData.team_info.total_spent_cr} Cr</span>
                  </div>
                  
                  <div className="h-64 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={teamData.spend_by_role}
                          dataKey="spent_cr"
                          nameKey="role"
                          cx="50%"
                          cy="50%"
                          innerRadius={55}
                          outerRadius={85}
                          paddingAngle={3}
                        >
                          {teamData.spend_by_role.map((entry) => (
                            <Cell key={entry.role} fill={ROLE_COLORS[entry.role] || '#64748B'} />
                          ))}
                        </Pie>
                        <Tooltip 
                          formatter={(value: any) => [`₹${Number(value).toFixed(2)} Cr`, 'Purse Spent']}
                          contentStyle={{ backgroundColor: '#0d111c', borderColor: '#334155', borderRadius: '12px', color: '#fff' }}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Player Forte & Valuation Spotlight */}
                <div className="lg:col-span-2 brave-card p-6 flex flex-col justify-between">
                  {selectedPlayer ? (
                    <div>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-white/[0.08]">
                        <div>
                          <div className="flex items-center space-x-2">
                            <span className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white">
                              {selectedPlayer.full_name || selectedPlayer.player}
                            </span>
                            {selectedPlayer.full_name && selectedPlayer.full_name !== selectedPlayer.player && (
                              <span className="text-xs text-slate-400 font-mono">
                                ({selectedPlayer.player})
                              </span>
                            )}
                            {selectedPlayer.is_overseas && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 border border-blue-500/30">
                                ✈️ Overseas
                              </span>
                            )}
                            <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full text-white" style={{ backgroundColor: ROLE_COLORS[selectedPlayer.role] || '#64748B' }}>
                              {selectedPlayer.role}
                            </span>
                          </div>
                          
                          {/* Forte Badge */}
                          <div className="mt-2 inline-flex items-center space-x-1.5 px-3 py-1 rounded-xl bg-orange-500/10 border border-orange-500/30 text-[#FB542B] text-xs font-bold">
                            <Flame className="w-3.5 h-3.5" />
                            <span>Forte: {selectedPlayer.forte}</span>
                          </div>
                        </div>

                        {/* Price & Valuation Badge */}
                        <div className="flex items-center space-x-3">
                          <div className="text-right">
                            <span className="text-[11px] text-slate-400 font-semibold block">Auction Price</span>
                            <span className="text-lg font-black font-heading text-slate-900 dark:text-white">₹{selectedPlayer.price_cr} Cr</span>
                          </div>
                          <div className="h-8 w-px bg-slate-200 dark:bg-slate-700" />
                          <div className="text-right">
                            <span className="text-[11px] text-slate-400 font-semibold block">Implied Fair Value</span>
                            <span className="text-lg font-black font-heading text-indigo-500">₹{selectedPlayer.fair_value_cr} Cr</span>
                          </div>
                        </div>
                      </div>

                      {/* Stats & Empirical Phase Highlights */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 my-4">
                        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                          <span className="text-[11px] text-slate-400 block font-semibold">Career Runs</span>
                          <span className="text-base font-extrabold font-heading text-slate-900 dark:text-white">{selectedPlayer.career_runs.toLocaleString()}</span>
                          <span className="text-[10px] text-slate-500 block">SR: {selectedPlayer.strike_rate}</span>
                        </div>

                        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                          <span className="text-[11px] text-slate-400 block font-semibold">Career Wickets</span>
                          <span className="text-base font-extrabold font-heading text-slate-900 dark:text-white">{selectedPlayer.career_wickets}</span>
                          <span className="text-[10px] text-slate-500 block">Econ: {selectedPlayer.economy || '—'}</span>
                        </div>

                        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                          <span className="text-[11px] text-slate-400 block font-semibold">Death Phase Impact</span>
                          <span className="text-base font-extrabold font-heading text-[#FB542B]">
                            {selectedPlayer.death_sr > 0 ? `${selectedPlayer.death_sr} SR` : selectedPlayer.death_econ > 0 ? `${selectedPlayer.death_econ} Econ` : 'N/A'}
                          </span>
                          <span className="text-[10px] text-slate-500 block">Overs 16–20 empirical</span>
                        </div>

                        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                          <span className="text-[11px] text-slate-400 block font-semibold">VFM % Index</span>
                          <span className={`text-base font-extrabold font-heading ${
                            selectedPlayer.vfm_index >= 125 ? 'text-emerald-500' : selectedPlayer.vfm_index >= 85 ? 'text-blue-500' : 'text-amber-500'
                          }`}>
                            {selectedPlayer.vfm_index}%
                          </span>
                          <span className="text-[10px] text-slate-500 block">{selectedPlayer.roi_status}</span>
                        </div>
                      </div>

                      {/* Formula Equating Calculation Card */}
                      <div className="p-3.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 text-xs">
                        <span className="font-bold text-slate-800 dark:text-slate-200 block mb-1">
                          Empirical Valuation Equating Result:
                        </span>
                        <p className="text-slate-600 dark:text-slate-300">
                          Total Impact Score: <strong>{selectedPlayer.impact_score} pts</strong> computed from {selectedPlayer.career_runs} runs + {selectedPlayer.career_wickets} wkts + {selectedPlayer.player_of_match_awards} Player of Match awards + phase mastery. 
                          {selectedPlayer.vfm_index >= 125 
                            ? ' Delivers exceptional return over auction investment (Steal Buy).'
                            : selectedPlayer.vfm_index >= 85 
                              ? ' Return is commensurate with price paid (Fair Valuation).'
                              : ' Highly priced relative to historical delivery output (High-Risk Investment).'
                          }
                        </p>
                      </div>
                    </div>
                  ) : (
                    <div className="text-center py-12 text-slate-400">Select a player from the squad below to inspect deep metrics</div>
                  )}
                </div>
              </div>

              {/* Squad Valuation Table */}
              <div className="brave-card overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between">
                  <h3 className="text-base font-bold font-heading text-slate-900 dark:text-white">
                    Franchise Squad Roster & Valuation Breakdown
                  </h3>
                  <span className="text-xs text-slate-400">Showing {effectiveSquad.length} Players</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 text-xs uppercase font-semibold">
                      <tr>
                        <th className="px-5 py-3">Player</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Forte</th>
                        <th className="px-4 py-3 text-right">Price Paid</th>
                        <th className="px-4 py-3 text-right">Fair Value</th>
                        <th className="px-4 py-3 text-center">VFM Index</th>
                        <th className="px-4 py-3 text-center">Status</th>
                        <th className="px-4 py-3 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                      {effectiveSquad.map((p) => {
                        const isSelected = selectedPlayer?.player === p.player;
                        return (
                          <tr 
                            key={p.player} 
                            onClick={() => setSelectedPlayer(p)}
                            className={`cursor-pointer transition-colors ${
                              isSelected 
                                ? 'bg-orange-500/10 dark:bg-orange-500/15' 
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                            }`}
                          >
                            <td className="px-5 py-3.5">
                              <div className="font-bold text-slate-900 dark:text-white">
                                {p.full_name || p.player}
                              </div>
                              {p.full_name && p.full_name !== p.player && (
                                <div className="text-[11px] text-slate-400 font-mono">
                                  {p.player}
                                </div>
                              )}
                              {p.is_overseas && (
                                <span className="text-[10px] text-blue-500 font-semibold">✈️ Overseas</span>
                              )}
                            </td>
                            <td className="px-4 py-3.5">
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-bold text-white inline-block" style={{ backgroundColor: ROLE_COLORS[p.role] || '#64748B' }}>
                                {p.role}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 font-medium text-slate-600 dark:text-slate-300">
                              {p.forte}
                            </td>
                            <td className="px-4 py-3.5 text-right font-bold text-slate-900 dark:text-white font-mono">
                              ₹{p.price_cr} Cr
                            </td>
                            <td className="px-4 py-3.5 text-right font-bold text-indigo-500 font-mono">
                              ₹{p.fair_value_cr} Cr
                            </td>
                            <td className="px-4 py-3.5 text-center font-extrabold font-mono">
                              <span className={p.vfm_index >= 125 ? 'text-emerald-500' : p.vfm_index >= 85 ? 'text-blue-500' : 'text-amber-500'}>
                                {p.vfm_index}%
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-center">
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                                p.roi_color === 'emerald' ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/20' :
                                p.roi_color === 'blue' ? 'bg-blue-500/10 text-blue-500 border border-blue-500/20' :
                                'bg-amber-500/10 text-amber-500 border border-amber-500/20'
                              }`}>
                                {p.roi_status}
                              </span>
                            </td>
                            <td className="px-4 py-3.5 text-center">
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleXI(p);
                                }}
                                className={`px-3 py-1 rounded-full text-xs font-bold transition-all ${
                                  customXI.some(x => x.player === p.player)
                                    ? 'bg-emerald-500 text-white'
                                    : 'brave-btn-secondary'
                                }`}
                              >
                                {customXI.some(x => x.player === p.player) ? 'In XI ✓' : '+ Add XI'}
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: LIVE BIDDING SIMULATOR */}
          {activeTab === 'simulator' && (
            <div className="space-y-6">
              
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                
                {/* Simulator Controls Card */}
                <div className="brave-card p-6 space-y-5">
                  <div className="flex items-center space-x-2 pb-3 border-b border-slate-200 dark:border-white/[0.08]">
                    <DollarSign className="w-5 h-5 text-[#FB542B]" />
                    <h3 className="text-base font-bold font-heading text-slate-900 dark:text-white">
                      Auction Bid Engine
                    </h3>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                        Player Name or Target
                      </label>
                      <input 
                        type="text"
                        value={bidPlayerName}
                        onChange={(e) => setBidPlayerName(e.target.value)}
                        placeholder="e.g. Jasprit Bumrah, Travis Head, Nicholas Pooran"
                        className="w-full px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-white/[0.08] text-sm text-slate-900 dark:text-white focus:outline-hidden focus:border-[#FB542B]"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between items-center mb-1">
                        <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          Simulated Bid Amount
                        </label>
                        <span className="text-sm font-black font-heading text-[#FB542B]">
                          ₹{bidAmountCr.toFixed(2)} Cr
                        </span>
                      </div>
                      <input 
                        type="range"
                        min="0.5"
                        max="27.0"
                        step="0.25"
                        value={bidAmountCr}
                        onChange={(e) => setBidAmountCr(parseFloat(e.target.value))}
                        className="w-full accent-[#FB542B] cursor-pointer"
                      />
                      <div className="flex justify-between text-[10px] text-slate-400 mt-1">
                        <span>₹0.5 Cr (Base)</span>
                        <span>₹14 Cr</span>
                        <span>₹27 Cr (Record)</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                          Role
                        </label>
                        <select
                          value={bidRole}
                          onChange={(e) => setBidRole(e.target.value)}
                          className="w-full px-3 py-2 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-slate-900 dark:text-white"
                        >
                          <option value="Batter">Batter</option>
                          <option value="Fast Bowler">Fast Bowler</option>
                          <option value="Spin Bowler">Spin Bowler</option>
                          <option value="All-Rounder">All-Rounder</option>
                          <option value="Wicketkeeper">Wicketkeeper</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-1">
                          Player Origin
                        </label>
                        <select
                          value={bidIsOverseas ? 'overseas' : 'domestic'}
                          onChange={(e) => setBidIsOverseas(e.target.value === 'overseas')}
                          className="w-full px-3 py-2 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-white/[0.08] text-xs font-medium text-slate-900 dark:text-white"
                        >
                          <option value="domestic">Domestic (Indian)</option>
                          <option value="overseas">Overseas (International)</option>
                        </select>
                      </div>
                    </div>

                    <button
                      onClick={handleEvaluateBid}
                      disabled={bidLoading || !bidPlayerName.trim()}
                      className="w-full py-3 brave-btn-primary text-sm font-bold disabled:opacity-50"
                    >
                      {bidLoading ? 'Analyzing Empirical Deliveries...' : 'Run Empirical Valuation'}
                    </button>
                  </div>
                </div>

                {/* Simulation Evaluation Result */}
                <div className="lg:col-span-2 brave-card p-6 flex flex-col justify-between">
                  {bidEvaluation ? (
                    <div className="space-y-5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-white/[0.08]">
                        <div>
                          <div className="flex items-center space-x-2">
                            <h4 className="text-xl sm:text-2xl font-black font-heading text-slate-900 dark:text-white">
                              {bidEvaluation.full_name}
                            </h4>
                            {bidEvaluation.is_overseas && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-500/10 text-blue-500 border border-blue-500/30">
                                ✈️ Overseas
                              </span>
                            )}
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full text-white" style={{ backgroundColor: ROLE_COLORS[bidEvaluation.role] || '#64748B' }}>
                              {bidEvaluation.role}
                            </span>
                          </div>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                            Forte: <strong className="text-[#FB542B]">{bidEvaluation.forte}</strong>
                          </p>
                        </div>

                        <div className="flex items-center space-x-3">
                          <div className="text-right">
                            <span className="text-[11px] text-slate-400 font-semibold block">Proposed Bid</span>
                            <span className="text-xl font-black font-heading text-slate-900 dark:text-white">₹{bidEvaluation.bid_cr} Cr</span>
                          </div>
                          <div className="h-8 w-px bg-slate-200 dark:bg-slate-700" />
                          <div className="text-right">
                            <span className="text-[11px] text-slate-400 font-semibold block">Empirical Fair Value</span>
                            <span className="text-xl font-black font-heading text-indigo-500">₹{bidEvaluation.fair_valuation_cr} Cr</span>
                          </div>
                        </div>
                      </div>

                      {/* Financial Verdict Banner */}
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                          <span className="text-[11px] text-slate-400 block font-semibold">Value For Money</span>
                          <span className={`text-lg font-black font-heading ${
                            bidEvaluation.vfm_index >= 125 ? 'text-emerald-500' : bidEvaluation.vfm_index >= 85 ? 'text-blue-500' : 'text-amber-500'
                          }`}>
                            {bidEvaluation.vfm_index}%
                          </span>
                          <span className="text-[10px] text-slate-400 block">{bidEvaluation.roi_status}</span>
                        </div>

                        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                          <span className="text-[11px] text-slate-400 block font-semibold">Purse After Bid</span>
                          <span className={`text-lg font-black font-heading ${bidEvaluation.is_affordable ? 'text-slate-900 dark:text-white' : 'text-red-500'}`}>
                            ₹{bidEvaluation.new_remaining_purse_cr} Cr
                          </span>
                          <span className="text-[10px] text-slate-400 block">
                            {bidEvaluation.is_affordable ? 'Within Franchise Purse' : 'Exceeds Remaining Purse!'}
                          </span>
                        </div>

                        <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-white/[0.08]">
                          <span className="text-[11px] text-slate-400 block font-semibold">Roster Capacity</span>
                          <span className="text-lg font-black font-heading text-slate-900 dark:text-white">
                            {bidEvaluation.squad_slots_remaining} Slots Open
                          </span>
                          <span className="text-[10px] text-slate-400 block">
                            {bidEvaluation.overseas_allowed ? 'Overseas quota valid' : 'Overseas limit (8) exceeded!'}
                          </span>
                        </div>
                      </div>

                      <div className="p-4 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/80 text-xs sm:text-sm">
                        <strong className="text-slate-900 dark:text-white block mb-1">Empirical Valuation Assessment:</strong>
                        <p className="text-slate-600 dark:text-slate-300">{bidEvaluation.verdict}</p>
                      </div>

                      <div className="flex items-center justify-end space-x-3 pt-2">
                        <button
                          onClick={handleAddProvisional}
                          disabled={!bidEvaluation.is_affordable}
                          className="px-5 py-2.5 brave-btn-primary text-xs font-bold inline-flex items-center space-x-2 disabled:opacity-50"
                        >
                          <Plus className="w-4 h-4" />
                          <span>Add to Provisional Squad Roster</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-16 text-center text-slate-400">
                      <DollarSign className="w-12 h-12 text-slate-500 mb-3" />
                      <h4 className="text-base font-bold text-slate-700 dark:text-slate-300">
                        Interactive Bidding Simulator Ready
                      </h4>
                      <p className="text-xs max-w-sm mt-1 text-slate-500">
                        Enter any player and target bid on the left. The engine analyzes 295k delivery records to determine implied market fair value and budget impact.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Provisional Squad Section */}
              {provisionalSquad.length > 0 && (
                <div className="brave-card p-6">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center space-x-2">
                      <Sparkles className="w-5 h-5 text-emerald-500" />
                      <h3 className="text-base font-bold font-heading text-slate-900 dark:text-white">
                        Simulated Provisional Acquisitions ({provisionalSquad.length})
                      </h3>
                    </div>
                    <button
                      onClick={() => setProvisionalSquad([])}
                      className="text-xs text-red-400 hover:text-red-300 font-bold inline-flex items-center space-x-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear All Simulated Bids</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {provisionalSquad.map((p, idx) => (
                      <div key={idx} className="p-4 rounded-2xl bg-emerald-500/5 border border-emerald-500/20 flex items-center justify-between">
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white">{p.full_name || p.player}</div>
                          <div className="text-xs text-slate-400">{p.role} • {p.forte}</div>
                        </div>
                        <div className="text-right">
                          <span className="font-extrabold font-heading text-emerald-500 block font-mono">₹{p.price_cr} Cr</span>
                          <span className="text-[10px] text-slate-400">VFM: {p.vfm_index}%</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: INTERACTIVE PLAYING XI BUILDER */}
          {activeTab === 'xi' && (
            <div className="space-y-6">
              
              {/* Playing XI Rule Constraints Bar */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className={`p-4 rounded-2xl border ${
                  customXI.length === 11 
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500' 
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-500'
                }`}>
                  <span className="text-[11px] font-bold uppercase tracking-wider block">Squad Size</span>
                  <span className="text-xl font-black font-heading">{customXI.length} / 11</span>
                  <span className="text-[10px] block mt-0.5">
                    {customXI.length === 11 ? 'XI Complete ✓' : `${11 - customXI.length} more needed`}
                  </span>
                </div>

                <div className={`p-4 rounded-2xl border ${
                  xiOverseasCount <= 4 
                    ? 'bg-blue-500/10 border-blue-500/30 text-blue-500' 
                    : 'bg-red-500/10 border-red-500/30 text-red-500'
                }`}>
                  <span className="text-[11px] font-bold uppercase tracking-wider block">Overseas Cap</span>
                  <span className="text-xl font-black font-heading">{xiOverseasCount} / 4 Max</span>
                  <span className="text-[10px] block mt-0.5">
                    {xiOverseasCount <= 4 ? 'Within Legal Quota ✓' : 'Exceeds 4 Overseas Rule!'}
                  </span>
                </div>

                <div className={`p-4 rounded-2xl border ${
                  xiWicketKeeperCount >= 1 
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500' 
                    : 'bg-amber-500/10 border-amber-500/30 text-amber-500'
                }`}>
                  <span className="text-[11px] font-bold uppercase tracking-wider block">Wicketkeeper</span>
                  <span className="text-xl font-black font-heading">{xiWicketKeeperCount} Active</span>
                  <span className="text-[10px] block mt-0.5">
                    {xiWicketKeeperCount >= 1 ? 'Designated WK Present ✓' : 'Must select at least 1 WK!'}
                  </span>
                </div>

                <div className="p-4 rounded-2xl bg-orange-500/10 border border-orange-500/30 text-[#FB542B]">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider block">Team Power Index</span>
                    <button
                      onClick={handleResetXI}
                      className="text-[10px] underline hover:text-white font-bold"
                    >
                      Reset AI Optimal
                    </button>
                  </div>
                  <span className="text-xl font-black font-heading">{xiPowerScore} pts</span>
                  <span className="text-[10px] block mt-0.5">{xiBowlingOptions} Bowling Options Active</span>
                </div>
              </div>

              {/* Matchday XI Grid */}
              <div className="brave-card p-6">
                <div className="flex items-center justify-between mb-4">
                  <div>
                    <h3 className="text-lg font-bold font-heading text-slate-900 dark:text-white">
                      Active Matchday XI Lineup ({customXI.length})
                    </h3>
                    <p className="text-xs text-slate-400">Click any player card to remove them to the bench</p>
                  </div>
                  <button
                    onClick={handleResetXI}
                    className="px-3.5 py-1.5 brave-btn-secondary text-xs font-bold inline-flex items-center space-x-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Auto-Balance XI</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                  {customXI.map((p, idx) => (
                    <div 
                      key={p.player}
                      onClick={() => handleToggleXI(p)}
                      className="p-4 rounded-2xl brave-card-elevated hover:border-[#FB542B] cursor-pointer transition-all group relative overflow-hidden"
                    >
                      <div className="flex items-start justify-between">
                        <span className="w-6 h-6 rounded-full bg-slate-700 text-white font-bold text-xs flex items-center justify-center">
                          {idx + 1}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white" style={{ backgroundColor: ROLE_COLORS[p.role] || '#64748B' }}>
                          {p.role}
                        </span>
                      </div>

                      <div className="mt-3">
                        <div className="font-bold text-base text-slate-900 dark:text-white group-hover:text-[#FB542B] transition-colors">
                          {p.full_name || p.player}
                        </div>
                        {p.full_name && p.full_name !== p.player && (
                          <div className="text-[11px] text-slate-400 font-mono">
                            {p.player}
                          </div>
                        )}
                        <div className="text-xs text-slate-400 mt-0.5">
                          Forte: <span className="text-slate-300 font-medium">{p.forte}</span>
                        </div>
                      </div>

                      <div className="mt-3 pt-3 border-t border-slate-200 dark:border-white/[0.08] flex items-center justify-between text-xs">
                        <span className="text-slate-400">Impact: <strong>{p.impact_score}</strong></span>
                        <span className="text-xs text-red-400 font-bold opacity-0 group-hover:opacity-100 transition-opacity">
                          Remove ✕
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Bench Pool */}
              <div className="brave-card p-6">
                <h4 className="text-base font-bold font-heading text-slate-900 dark:text-white mb-2">
                  Available Bench Pool ({effectiveSquad.filter(p => !customXI.some(x => x.player === p.player)).length})
                </h4>
                <p className="text-xs text-slate-400 mb-4">Click any bench player to swap or promote them into the Playing XI</p>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                  {effectiveSquad
                    .filter(p => !customXI.some(x => x.player === p.player))
                    .map((p) => (
                      <button
                        key={p.player}
                        onClick={() => handleToggleXI(p)}
                        className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-white/[0.08] text-left hover:border-[#FB542B] transition-all"
                      >
                        <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                          {p.full_name || p.player}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5 truncate">{p.role}</div>
                        <div className="text-[10px] text-emerald-500 font-bold mt-1">+ Promote</div>
                      </button>
                    ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: DEFICITS & TRADE SANDBOX */}
          {activeTab === 'trades' && (
            <div className="space-y-6">
              
              {/* Franchise Deficits Section */}
              <div className="brave-card p-6">
                <div className="flex items-center space-x-2 pb-3 mb-4 border-b border-slate-200 dark:border-white/[0.08]">
                  <ShieldAlert className="w-5 h-5 text-amber-500" />
                  <h3 className="text-base font-bold font-heading text-slate-900 dark:text-white">
                    Empirical Team Deficits & Structural Vulnerabilities
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {teamData.team_deficits.map((d, idx) => (
                    <div key={idx} className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-start space-x-3">
                      <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5" />
                      <div>
                        <strong className="text-xs font-bold uppercase tracking-wider text-amber-400 block mb-1">
                          Deficit #{idx + 1}
                        </strong>
                        <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300">
                          {d}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Trade Window Sandbox Card */}
              <div className="brave-card p-6 space-y-6">
                <div className="flex items-center space-x-2 pb-3 border-b border-slate-200 dark:border-white/[0.08]">
                  <ArrowRightLeft className="w-5 h-5 text-[#FB542B]" />
                  <h3 className="text-base font-bold font-heading text-slate-900 dark:text-white">
                    Franchise Inter-Trade Simulator
                  </h3>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  {/* Give Player */}
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-2">
                      Trade Away (Your Roster)
                    </label>
                    <select
                      value={tradeGivePlayer}
                      onChange={(e) => setTradeGivePlayer(e.target.value)}
                      className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-white/[0.08] text-sm font-semibold text-slate-900 dark:text-white"
                    >
                      {teamData.squad.map((p) => (
                        <option key={p.player} value={p.player}>
                          {p.full_name || p.player} ({p.role} • ₹{p.price_cr} Cr)
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Get Player */}
                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 block mb-2">
                      Acquire Target (Rival Roster)
                    </label>
                    <select
                      value={tradeGetPlayer}
                      onChange={(e) => setTradeGetPlayer(e.target.value)}
                      className="w-full px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-white/[0.08] text-sm font-semibold text-slate-900 dark:text-white"
                    >
                      {teamData.recommended_trades.map((t) => (
                        <option key={t.target} value={t.target}>
                          {t.target_full_name || t.target} ({t.role} • {t.team})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Cash Adjustment */}
                  <div>
                    <div className="flex justify-between items-center mb-2">
                      <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Cash Adjustment
                      </label>
                      <span className="text-xs font-mono font-bold text-[#FB542B]">
                        ₹{tradeCashCr.toFixed(2)} Cr
                      </span>
                    </div>
                    <input 
                      type="range"
                      min="-10.0"
                      max="10.0"
                      step="0.5"
                      value={tradeCashCr}
                      onChange={(e) => setTradeCashCr(parseFloat(e.target.value))}
                      className="w-full accent-[#FB542B] cursor-pointer mt-2"
                    />
                    <div className="flex justify-between text-[10px] text-slate-400 mt-1">
                      <span>-₹10 Cr (Receive)</span>
                      <span>Even</span>
                      <span>+₹10 Cr (Pay)</span>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    onClick={handleSimulateTrade}
                    disabled={tradeLoading || !tradeGivePlayer || !tradeGetPlayer}
                    className="px-6 py-3 brave-btn-primary text-sm font-bold disabled:opacity-50 inline-flex items-center space-x-2"
                  >
                    <ArrowRightLeft className="w-4 h-4" />
                    <span>{tradeLoading ? 'Simulating Dynamic Trade...' : 'Simulate Inter-Franchise Trade'}</span>
                  </button>
                </div>

                {/* Simulation Output */}
                {tradeResult && (
                  <div className="mt-4 p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-white/[0.08] space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-700">
                      <span className="text-xs font-bold uppercase tracking-wider text-emerald-500">
                        Trade Simulation Output: {tradeResult.verdict}
                      </span>
                      <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        tradeResult.impact_score_delta >= 0 
                          ? 'bg-emerald-500/10 text-emerald-500 border border-emerald-500/30' 
                          : 'bg-amber-500/10 text-amber-500 border border-amber-500/30'
                      }`}>
                        {tradeResult.impact_score_delta >= 0 ? `+${tradeResult.impact_score_delta}` : tradeResult.impact_score_delta} Impact Delta
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs sm:text-sm">
                      <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700">
                        <span className="text-[11px] text-slate-400 block font-semibold">Giving Away</span>
                        <strong className="text-slate-900 dark:text-white block mt-0.5">{tradeResult.give_player.full_name}</strong>
                        <span className="text-slate-400 text-xs">Cost: ₹{tradeResult.give_player.cost_cr} Cr</span>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700">
                        <span className="text-[11px] text-slate-400 block font-semibold">Acquiring</span>
                        <strong className="text-slate-900 dark:text-white block mt-0.5">{tradeResult.get_player.full_name}</strong>
                        <span className="text-slate-400 text-xs">Forte: {tradeResult.get_player.forte}</span>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700">
                        <span className="text-[11px] text-slate-400 block font-semibold">New Remaining Purse</span>
                        <strong className="text-emerald-500 font-mono text-base block mt-0.5">₹{tradeResult.new_remaining_purse_cr} Cr</strong>
                        <span className="text-slate-400 text-xs">Was ₹{tradeResult.current_purse_cr} Cr</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Recommended Trades Table */}
              <div className="brave-card overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-white/[0.08]">
                  <h3 className="text-base font-bold font-heading text-slate-900 dark:text-white">
                    Algorithmic Deficit-Solving Trade Recommendations
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 text-xs uppercase font-semibold">
                      <tr>
                        <th className="px-5 py-3">Target Player</th>
                        <th className="px-4 py-3">Current Team</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Strategic Gain</th>
                        <th className="px-4 py-3">Trade Feasibility</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                      {teamData.recommended_trades.map((t) => (
                        <tr key={t.target} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="px-5 py-3.5">
                            <div className="font-bold text-slate-900 dark:text-white">
                              {t.target_full_name || t.target}
                            </div>
                            {t.target_full_name && t.target_full_name !== t.target && (
                              <div className="text-[11px] text-slate-400 font-mono">
                                {t.target}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3.5 text-slate-600 dark:text-slate-300 font-medium">
                            {t.team}
                          </td>
                          <td className="px-4 py-3.5">
                            <span className="px-2 py-0.5 rounded-full text-[11px] font-bold text-white inline-block" style={{ backgroundColor: ROLE_COLORS[t.role] || '#64748B' }}>
                              {t.role}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-emerald-500 font-semibold">
                            {t.impact_gain}
                          </td>
                          <td className="px-4 py-3.5">
                            <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                              t.trade_feasibility === 'High' ? 'bg-emerald-500/10 text-emerald-500' :
                              t.trade_feasibility === 'Medium' ? 'bg-blue-500/10 text-blue-500' :
                              'bg-amber-500/10 text-amber-500'
                            }`}>
                              {t.trade_feasibility}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 text-right">
                            <button
                              onClick={() => {
                                setTradeGetPlayer(t.target);
                                setActiveTab('trades');
                              }}
                              className="px-3 py-1 brave-btn-secondary text-xs font-bold"
                            >
                              Load in Simulator →
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

        </div>
      )}

    </div>
  );
};
