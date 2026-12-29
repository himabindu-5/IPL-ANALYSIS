import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  Download,
  Flame,
  Info,
  Layers,
  PieChart as PieIcon,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Undo2,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { evaluateBid, fetchAuctionFranchises, fetchAuctionTeam, simulateTrade } from '../services/api';
import type {
  AuctionTeamProfileResponse,
  BidEvaluationResponse,
  FranchiseMeta,
  SquadPlayer,
  TradeSimulationResponse,
} from '../types';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { ErrorMessage } from '../components/ErrorMessage';
import { TeamLogo } from '../components/TeamLogo';
import { formatCurrencyCr, formatDecimal } from '../utils/formatters';
import { exportJsonFile } from '../utils/export';

const STORAGE_KEY = 'ipl_auction_simulations_v2';
const MAX_SQUAD_SIZE = 25;
const MAX_OVERSEAS_SQUAD = 8;
const MAX_OVERSEAS_XI = 4;

interface SavedSimulation {
  team: string;
  savedAt: string;
  provisionalSquad: SquadPlayer[];
  customXIIds: string[];
  tradeHistory: TradeSimulationResponse[];
}

function loadAllSaved(): Record<string, SavedSimulation> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function persistAllSaved(map: Record<string, SavedSimulation>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

const ROLE_COLORS: Record<string, string> = {
  Batter: '#3B82F6',
  'Fast Bowler': '#EF4444',
  'Spin Bowler': '#8B5CF6',
  'All-Rounder': '#10B981',
  Wicketkeeper: '#F59E0B',
};

const ROLES = ['Batter', 'Wicketkeeper', 'All-Rounder', 'Fast Bowler', 'Spin Bowler'];

export const AuctionPage: React.FC = () => {
  const [franchises, setFranchises] = useState<FranchiseMeta[]>([]);
  const [selectedTeam, setSelectedTeam] = useState<string>('Chennai Super Kings');
  const [teamData, setTeamData] = useState<AuctionTeamProfileResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'roster' | 'simulator' | 'xi' | 'trades' | 'compare'>('roster');
  const [selectedPlayer, setSelectedPlayer] = useState<SquadPlayer | null>(null);

  // Notice banner (replaces browser alert())
  const [notice, setNotice] = useState<{ kind: 'success' | 'error' | 'info'; message: string } | null>(null);

  // Interactive Squad / Simulation State
  const [provisionalSquad, setProvisionalSquad] = useState<SquadPlayer[]>([]);
  const [customXI, setCustomXI] = useState<SquadPlayer[]>([]);
  const [tradeHistory, setTradeHistory] = useState<TradeSimulationResponse[]>([]);
  const [savedSimulations, setSavedSimulations] = useState<Record<string, SavedSimulation>>(() => loadAllSaved());

  // Bidding Simulator State
  const [bidPlayerName, setBidPlayerName] = useState<string>('');
  const [bidAmountCr, setBidAmountCr] = useState<number>(8.0);
  const [bidRole, setBidRole] = useState<string>('All-Rounder');
  const [bidIsOverseas, setBidIsOverseas] = useState<boolean>(false);
  const [bidEvaluation, setBidEvaluation] = useState<BidEvaluationResponse | null>(null);
  const [bidLoading, setBidLoading] = useState<boolean>(false);
  const [bidError, setBidError] = useState<string | null>(null);

  // Trade Simulator State
  const [tradeGivePlayer, setTradeGivePlayer] = useState<string>('');
  const [tradeGetPlayer, setTradeGetPlayer] = useState<string>('');
  const [tradeCashCr, setTradeCashCr] = useState<number>(0.0);
  const [tradeResult, setTradeResult] = useState<TradeSimulationResponse | null>(null);
  const [tradeLoading, setTradeLoading] = useState<boolean>(false);
  const [tradeError, setTradeError] = useState<string | null>(null);

  const reqIdRef = useRef(0);

  const showNotice = (kind: 'success' | 'error' | 'info', message: string) => {
    setNotice({ kind, message });
  };

  useEffect(() => {
    const controller = new AbortController();
    fetchAuctionFranchises(controller.signal)
      .then((data) => setFranchises(data))
      .catch((err) => {
        if (err?.name !== 'AbortError') console.error('Failed to load franchises', err);
      });
    return () => controller.abort();
  }, []);

  const loadTeam = useCallback(async (teamName: string, signal?: AbortSignal) => {
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    setNotice(null);
    setBidEvaluation(null);
    setBidError(null);
    setTradeResult(null);
    setTradeError(null);
    setProvisionalSquad([]);
    setTradeHistory([]);

    try {
      const data = await fetchAuctionTeam(teamName, signal);
      if (reqId !== reqIdRef.current) return;
      setTeamData(data);
      setSelectedPlayer(data.squad[0] || null);
      setTradeGivePlayer(data.squad[0]?.player || '');
      setTradeGetPlayer(data.recommended_trades[0]?.target || '');
      setCustomXI(data.optimal_playing_xi || []);
    } catch (err: any) {
      if (err?.name !== 'AbortError' && reqId === reqIdRef.current) {
        setError(err.message || 'Failed to load auction profile');
      }
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadTeam(selectedTeam, controller.signal);
    return () => controller.abort();
  }, [selectedTeam, loadTeam]);

  // Combined effective squad (Reference Snapshot + Provisional Additions)
  const effectiveSquad = useMemo(() => {
    if (!teamData) return [];
    return [...teamData.squad, ...provisionalSquad];
  }, [teamData, provisionalSquad]);

  const effectivePurse = useMemo(() => {
    if (!teamData) return 0;
    const provSpend = provisionalSquad.reduce((sum, p) => sum + p.price_cr, 0);
    return +(teamData.team_info.remaining_purse_cr - provSpend).toFixed(2);
  }, [teamData, provisionalSquad]);

  const effectiveOverseas = useMemo(
    () => effectiveSquad.filter((p) => p.is_overseas).length,
    [effectiveSquad]
  );

  // Role spend breakdown reflecting simulated additions
  const effectiveSpendByRole = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of effectiveSquad) {
      map[p.role] = +( (map[p.role] || 0) + p.price_cr ).toFixed(2);
    }
    return Object.entries(map).map(([role, spent_cr]) => ({ role, spent_cr }));
  }, [effectiveSquad]);

  // Playing XI rule checks (official IPL rules vs optional simulator guidance)
  const xiOverseasCount = useMemo(() => customXI.filter((p) => p.is_overseas).length, [customXI]);
  const xiWkCount = useMemo(() => customXI.filter((p) => p.role === 'Wicketkeeper').length, [customXI]);
  const xiBowlerCount = useMemo(
    () => customXI.filter((p) => p.role === 'Fast Bowler' || p.role === 'Spin Bowler' || p.role === 'All-Rounder').length,
    [customXI]
  );
  const xiPowerScore = useMemo(() => {
    if (customXI.length === 0) return 0;
    return Math.round(customXI.reduce((sum, p) => sum + p.impact_score, 0) / customXI.length);
  }, [customXI]);

  const handleToggleXI = (player: SquadPlayer) => {
    const key = player.player_id || player.player;
    const exists = customXI.some((p) => (p.player_id || p.player) === key);
    if (exists) {
      setCustomXI((prev) => prev.filter((p) => (p.player_id || p.player) !== key));
      setNotice(null);
      return;
    }
    if (customXI.length >= 11) {
      showNotice('error', 'Official IPL rule: Playing XI cannot exceed 11 players.');
      return;
    }
    if (player.is_overseas && xiOverseasCount >= MAX_OVERSEAS_XI) {
      showNotice('error', `Official IPL rule: Maximum ${MAX_OVERSEAS_XI} overseas players allowed in the Playing XI.`);
      return;
    }
    setCustomXI((prev) => [...prev, player]);
    setNotice(null);
  };

  const handleResetXI = () => {
    if (teamData?.optimal_playing_xi) {
      setCustomXI(teamData.optimal_playing_xi);
      showNotice('info', 'Reset Playing XI to model-suggested baseline.');
    }
  };

  // Evaluate Custom Bid against CURRENT simulated squad state
  const handleEvaluateBid = async () => {
    setBidError(null);
    setBidEvaluation(null);
    const trimmed = bidPlayerName.trim();
    if (!trimmed) {
      setBidError('Enter a valid player name or ID to evaluate.');
      return;
    }
    if (!Number.isFinite(bidAmountCr) || bidAmountCr <= 0) {
      setBidError('Bid amount must be greater than ₹0.00 Cr.');
      return;
    }
    if (bidAmountCr > 120) {
      setBidError('Bid amount cannot exceed the ₹120.00 Cr franchise budget cap.');
      return;
    }

    setBidLoading(true);
    try {
      const existingIds = effectiveSquad
        .map((p) => p.player_id)
        .filter((id): id is string => Boolean(id));
      const res = await evaluateBid({
        team: selectedTeam,
        player: trimmed,
        bid_cr: bidAmountCr,
        role: bidRole,
        is_overseas: bidIsOverseas,
        current_purse_cr: Math.max(0, effectivePurse),
        current_squad_size: effectiveSquad.length,
        current_overseas_count: effectiveOverseas,
        existing_player_ids: existingIds,
      });
      setBidEvaluation(res);
    } catch (err: any) {
      setBidError(err.message || 'Bid evaluation failed');
    } finally {
      setBidLoading(false);
    }
  };

  // Add evaluated player using REAL stats returned by backend (zero fabricated placeholders!)
  const handleAddProvisional = () => {
    if (!bidEvaluation) return;
    if (bidEvaluation.can_acquire === false) {
      showNotice('error', bidEvaluation.verdict);
      return;
    }
    const isDuplicate = effectiveSquad.some(
      (p) =>
        (bidEvaluation.player_id && p.player_id === bidEvaluation.player_id) ||
        p.player.toLowerCase() === bidEvaluation.player.toLowerCase()
    );
    if (isDuplicate) {
      showNotice('error', `${bidEvaluation.full_name} is already in your current simulated squad.`);
      return;
    }
    if (effectivePurse < bidEvaluation.bid_cr) {
      showNotice('error', `Insufficient remaining purse (${formatCurrencyCr(effectivePurse)}).`);
      return;
    }
    if (effectiveSquad.length >= MAX_SQUAD_SIZE) {
      showNotice('error', `Squad size limit (${MAX_SQUAD_SIZE}) reached.`);
      return;
    }
    if (bidEvaluation.is_overseas && effectiveOverseas >= MAX_OVERSEAS_SQUAD) {
      showNotice('error', `Overseas squad limit (${MAX_OVERSEAS_SQUAD}) reached.`);
      return;
    }

    const acquired: SquadPlayer = {
      player_id: bidEvaluation.player_id,
      player: bidEvaluation.player,
      full_name: bidEvaluation.full_name,
      role: bidEvaluation.role,
      is_overseas: bidEvaluation.is_overseas,
      price_cr: bidEvaluation.bid_cr,
      data_available: bidEvaluation.data_available,
      career_runs: bidEvaluation.career_runs ?? 0,
      career_wickets: bidEvaluation.career_wickets ?? 0,
      strike_rate: bidEvaluation.strike_rate ?? null,
      economy: bidEvaluation.economy ?? null,
      fours: bidEvaluation.fours ?? 0,
      sixes: bidEvaluation.sixes ?? 0,
      player_of_match_awards: bidEvaluation.player_of_match_awards ?? 0,
      pp_sr: bidEvaluation.pp_sr ?? null,
      death_sr: bidEvaluation.death_sr ?? null,
      death_econ: bidEvaluation.death_econ ?? null,
      forte: bidEvaluation.forte,
      impact_score: bidEvaluation.impact_score,
      fair_value_cr: bidEvaluation.fair_valuation_cr,
      vfm_index: bidEvaluation.vfm_index,
      roi_status: bidEvaluation.roi_status,
      roi_color: bidEvaluation.roi_color,
      radar_skills: bidEvaluation.radar_skills || [],
      is_provisional: true,
    };

    setProvisionalSquad((prev) => [...prev, acquired]);
    setBidEvaluation(null);
    setBidPlayerName('');
    showNotice('success', `Added ${acquired.full_name || acquired.player} to simulated squad at ${formatCurrencyCr(acquired.price_cr)}.`);
  };

  const handleUndoAcquisition = () => {
    if (provisionalSquad.length === 0) return;
    const removed = provisionalSquad[provisionalSquad.length - 1];
    setProvisionalSquad((prev) => prev.slice(0, -1));
    setCustomXI((prev) => prev.filter((p) => (p.player_id || p.player) !== (removed.player_id || removed.player)));
    showNotice('info', `Undid simulated acquisition of ${removed.full_name || removed.player}.`);
  };

  const handleRemoveProvisional = (player: SquadPlayer) => {
    const key = player.player_id || player.player;
    setProvisionalSquad((prev) => prev.filter((p) => (p.player_id || p.player) !== key));
    setCustomXI((prev) => prev.filter((p) => (p.player_id || p.player) !== key));
    showNotice('info', `Removed ${player.full_name || player.player} from simulated squad.`);
  };

  // Simulate Trade with strict validation
  const handleSimulateTrade = async () => {
    setTradeError(null);
    setTradeResult(null);
    if (!tradeGivePlayer.trim() || !tradeGetPlayer.trim()) {
      setTradeError('Select an outgoing player and specify an incoming player.');
      return;
    }
    setTradeLoading(true);
    try {
      const existingNames = effectiveSquad.map((p) => p.player);
      const res = await simulateTrade({
        team: selectedTeam,
        give_player: tradeGivePlayer,
        get_player: tradeGetPlayer.trim(),
        cash_cr: tradeCashCr,
        current_purse_cr: Math.max(0, effectivePurse),
        existing_players: existingNames,
      });
      setTradeResult(res);
      setTradeHistory((prev) => [res, ...prev].slice(0, 10));
    } catch (err: any) {
      setTradeError(err.message || 'Trade simulation failed');
    } finally {
      setTradeLoading(false);
    }
  };

  // Persistence in localStorage (Save / Restore / Reset / Export)
  const handleSaveSimulation = () => {
    if (!teamData) return;
    const next: Record<string, SavedSimulation> = {
      ...savedSimulations,
      [selectedTeam]: {
        team: selectedTeam,
        savedAt: new Date().toISOString(),
        provisionalSquad,
        customXIIds: customXI.map((p) => p.player_id || p.player),
        tradeHistory,
      },
    };
    setSavedSimulations(next);
    persistAllSaved(next);
    showNotice('success', `Saved local simulation for ${selectedTeam} (${provisionalSquad.length} provisional additions).`);
  };

  const handleRestoreSimulation = () => {
    const saved = savedSimulations[selectedTeam];
    if (!saved || !teamData) return;
    setProvisionalSquad(saved.provisionalSquad || []);
    setTradeHistory(saved.tradeHistory || []);
    const combined = [...teamData.squad, ...(saved.provisionalSquad || [])];
    const restoredXI = saved.customXIIds
      .map((id) => combined.find((p) => (p.player_id || p.player) === id))
      .filter((p): p is SquadPlayer => Boolean(p));
    setCustomXI(restoredXI.length > 0 ? restoredXI : teamData.optimal_playing_xi);
    showNotice('success', `Restored simulation saved ${new Date(saved.savedAt).toLocaleString()}.`);
  };

  const handleResetSimulation = () => {
    if (!teamData) return;
    setProvisionalSquad([]);
    setTradeHistory([]);
    setCustomXI(teamData.optimal_playing_xi || []);
    setBidEvaluation(null);
    setTradeResult(null);
    showNotice('info', 'Reset simulation to reference snapshot roster.');
  };

  const handleExportSimulation = () => {
    if (!teamData) return;
    exportJsonFile(`ipl-auction-sim-${teamData.team_info.short_name}.json`, {
      disclaimer: 'Hypothetical local simulation — NOT an official franchise record.',
      exported_at: new Date().toISOString(),
      team: teamData.team_info.name,
      roster_season: teamData.team_info.roster_season,
      effective_remaining_purse_cr: effectivePurse,
      squad_size: effectiveSquad.length,
      overseas_count: effectiveOverseas,
      provisional_acquisitions: provisionalSquad,
      playing_xi: customXI.map((p) => ({ player: p.full_name || p.player, role: p.role, is_overseas: p.is_overseas, impact_score: p.impact_score })),
      simulated_trades: tradeHistory,
    });
  };

  const comparisonRows = useMemo(() => {
    const list: Array<{ team: string; savedAt: string; additions: number; spendAdded: number; xiCount: number }> = Object.values(savedSimulations).map((s) => ({
      team: s.team,
      savedAt: s.savedAt,
      additions: s.provisionalSquad.length,
      spendAdded: +s.provisionalSquad.reduce((sum, p) => sum + p.price_cr, 0).toFixed(2),
      xiCount: s.customXIIds.length,
    }));
    return list;
  }, [savedSimulations]);

  const savedForTeam = savedSimulations[selectedTeam];

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="relative overflow-hidden brave-card p-6 sm:p-7 bg-gradient-to-r from-[#080B11] via-[#101426] to-[#0A0D18] text-white border-orange-500/30">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div>
            <div className="inline-flex items-center space-x-2 px-3 py-1 rounded-full bg-[#FB542B]/20 border border-[#FB542B]/40 text-[#FB542B] text-xs font-bold uppercase tracking-wider mb-3">
              <Sparkles className="w-3.5 h-3.5" />
              <span>Interactive Franchise War Room (Simulator)</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-black font-heading tracking-tight text-white">
              IPL Auction &amp; Squad Intelligence Hub
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-300 max-w-2xl">
              Combines historical ball-by-ball statistics with a 2025 reference retention snapshot. Valuations, VFM %, and trade verdicts are model-generated estimates.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={handleSaveSimulation} disabled={!teamData} className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
              <Save className="w-3.5 h-3.5 text-emerald-400" />
              <span>Save Sim</span>
            </button>
            <button type="button" onClick={handleRestoreSimulation} disabled={!savedForTeam} className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
              <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
              <span>Restore</span>
            </button>
            <button type="button" onClick={handleUndoAcquisition} disabled={provisionalSquad.length === 0} className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
              <Undo2 className="w-3.5 h-3.5 text-amber-400" />
              <span>Undo</span>
            </button>
            <button type="button" onClick={handleResetSimulation} disabled={!teamData} className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/20 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
              <Trash2 className="w-3.5 h-3.5 text-rose-400" />
              <span>Reset</span>
            </button>
            <button type="button" onClick={handleExportSimulation} disabled={!teamData} className="px-3.5 py-2 rounded-full bg-[#FB542B] hover:bg-[#E0350B] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          </div>
        </div>
      </div>

      {/* Franchise Selector */}
      <div className="overflow-x-auto no-scrollbar pb-1">
        <div className="flex items-center space-x-2 min-w-max">
          {franchises.map((f) => {
            const isSelected = selectedTeam === f.name;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedTeam(f.name)}
                className={`flex items-center space-x-2 px-3.5 py-2 rounded-2xl font-bold text-xs transition-all border cursor-pointer ${
                  isSelected
                    ? 'bg-gradient-to-r from-[#FB542B] to-[#E0350B] text-white border-transparent shadow-md'
                    : 'brave-card text-slate-700 dark:text-slate-300 hover:border-[#FB542B]/40'
                }`}
              >
                <TeamLogo teamName={f.name} size="sm" />
                <span>{f.short_name}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Notification Banner */}
      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          className={`p-3.5 rounded-2xl text-xs font-semibold flex items-center justify-between gap-2 border ${
            notice.kind === 'error'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-500'
              : notice.kind === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-500'
                : 'bg-sky-500/10 border-sky-500/30 text-sky-500'
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.kind === 'error' ? <AlertTriangle className="w-4 h-4 shrink-0" /> : notice.kind === 'success' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <Info className="w-4 h-4 shrink-0" />}
            <span>{notice.message}</span>
          </span>
          <button type="button" onClick={() => setNotice(null)} className="underline text-[11px] cursor-pointer">Dismiss</button>
        </div>
      )}

      {loading && <LoadingSpinner message="Loading franchise auction model..." />}
      {error && !loading && <ErrorMessage message={error} onRetry={() => loadTeam(selectedTeam)} />}

      {teamData && !loading && (
        <div className="space-y-6">
          {/* Disclaimer Banner */}
          {teamData.data_disclaimer && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 text-xs flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                <strong>Season Snapshot:</strong> {teamData.team_info.roster_season}. {teamData.data_disclaimer}
              </span>
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="brave-card p-4">
              <div className="text-[10px] font-bold uppercase text-slate-400">Franchise</div>
              <div className="text-sm font-black font-heading text-slate-900 dark:text-white mt-1 truncate">{teamData.team_info.name}</div>
              <div className="text-[11px] text-slate-500 truncate">Captain: {teamData.team_info.captain}</div>
            </div>
            <div className="brave-card p-4">
              <div className="text-[10px] font-bold uppercase text-slate-400">Remaining Purse (Sim)</div>
              <div className={`text-xl font-black font-mono mt-1 ${effectivePurse >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
                {formatCurrencyCr(effectivePurse)}
              </div>
              <div className="text-[11px] text-slate-500">Cap: {formatCurrencyCr(teamData.team_info.total_budget_cr)}</div>
            </div>
            <div className="brave-card p-4">
              <div className="text-[10px] font-bold uppercase text-slate-400">Squad Size (Sim)</div>
              <div className="text-xl font-black font-mono text-slate-900 dark:text-white mt-1">
                {effectiveSquad.length} / {MAX_SQUAD_SIZE}
              </div>
              <div className="text-[11px] text-slate-500">{provisionalSquad.length} provisional added</div>
            </div>
            <div className="brave-card p-4">
              <div className="text-[10px] font-bold uppercase text-slate-400">Overseas Quota</div>
              <div className="text-xl font-black font-mono text-indigo-400 mt-1">
                {effectiveOverseas} / {MAX_OVERSEAS_SQUAD}
              </div>
              <div className="text-[11px] text-slate-500">Official squad max: 8</div>
            </div>
            <div className="brave-card p-4">
              <div className="text-[10px] font-bold uppercase text-slate-400">Model XI Power</div>
              <div className="text-xl font-black font-mono text-[#FB542B] mt-1">{xiPowerScore} pts</div>
              <div className="text-[11px] text-slate-500">Avg impact per XI slot</div>
            </div>
          </div>

          {/* Sub Tabs */}
          <div className="flex flex-wrap gap-2">
            {[
              { id: 'roster' as const, label: `Squad & Valuation (${effectiveSquad.length})`, icon: Users },
              { id: 'simulator' as const, label: 'Bid Simulator', icon: Plus },
              { id: 'xi' as const, label: `Playing XI Builder (${customXI.length}/11)`, icon: Layers },
              { id: 'trades' as const, label: 'Trade Window', icon: ArrowRightLeft },
              { id: 'compare' as const, label: `Saved Sims (${comparisonRows.length})`, icon: PieIcon },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold transition-all cursor-pointer ${
                    activeTab === t.id
                      ? 'bg-[#434FCF] text-white shadow-sm'
                      : 'brave-btn-secondary'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* ROSTER & VALUATION TAB */}
          {activeTab === 'roster' && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="brave-card overflow-hidden lg:col-span-2">
                <div className="px-5 py-3 border-b border-slate-200 dark:border-white/[0.08] flex items-center justify-between">
                  <h2 className="text-sm font-bold font-heading text-slate-900 dark:text-white">
                    Squad Roster &amp; Empirical Valuation Model (PVM)
                  </h2>
                  <span className="text-[10px] text-slate-400 font-mono">Click row for breakdown</span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 uppercase font-bold border-b border-slate-200 dark:border-white/[0.08]">
                      <tr>
                        <th className="p-3">Player</th>
                        <th className="p-3">Role</th>
                        <th className="p-3 text-right">Ref / Bid Price</th>
                        <th className="p-3 text-right">Est. Value</th>
                        <th className="p-3 text-right">VFM %</th>
                        <th className="p-3">Tag</th>
                        <th className="p-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {effectiveSquad.map((p) => (
                        <tr
                          key={p.player_id || p.player}
                          onClick={() => setSelectedPlayer(p)}
                          className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer ${
                            selectedPlayer && (selectedPlayer.player_id || selectedPlayer.player) === (p.player_id || p.player)
                              ? 'bg-[#FB542B]/5'
                              : ''
                          }`}
                        >
                          <td className="p-3">
                            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                              <span>{p.full_name || p.player}</span>
                              {p.is_overseas && <span className="text-[9px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-400 font-bold">OS</span>}
                              {p.is_provisional && <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-bold">SIM</span>}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono">{p.forte}</div>
                          </td>
                          <td className="p-3">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white" style={{ backgroundColor: ROLE_COLORS[p.role] || '#64748B' }}>
                              {p.role}
                            </span>
                          </td>
                          <td className="p-3 text-right font-mono">{formatCurrencyCr(p.price_cr)}</td>
                          <td className="p-3 text-right font-mono font-bold text-emerald-500">{formatCurrencyCr(p.fair_value_cr)}</td>
                          <td className="p-3 text-right font-mono font-bold">{p.vfm_index.toFixed(1)}%</td>
                          <td className="p-3">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              p.roi_color === 'emerald'
                                ? 'bg-emerald-500/10 text-emerald-500'
                                : p.roi_color === 'blue'
                                  ? 'bg-blue-500/10 text-blue-400'
                                  : 'bg-amber-500/10 text-amber-500'
                            }`}>
                              {p.roi_status}
                            </span>
                          </td>
                          <td className="p-3 text-right">
                            {p.is_provisional && (
                              <button
                                type="button"
                                onClick={(e) => { e.stopPropagation(); handleRemoveProvisional(p); }}
                                className="text-rose-500 hover:underline text-[11px] font-semibold cursor-pointer"
                              >
                                Remove
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Right Column: Spend Pie + Selected Player Card */}
              <div className="space-y-6">
                <div className="brave-card p-5">
                  <h3 className="text-sm font-bold font-heading text-slate-900 dark:text-white mb-2">Purse Allocation by Role</h3>
                  <div className="h-52">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={effectiveSpendByRole} dataKey="spent_cr" nameKey="role" cx="50%" cy="50%" innerRadius={40} outerRadius={68} paddingAngle={3}>
                          {effectiveSpendByRole.map((entry) => (
                            <Cell key={entry.role} fill={ROLE_COLORS[entry.role] || '#64748B'} />
                          ))}
                        </Pie>
                        <Tooltip formatter={(val: any) => [formatCurrencyCr(Number(val)), 'Allocated']} contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }} />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {selectedPlayer && (
                  <div className="brave-card p-5 space-y-3">
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="text-base font-black font-heading text-slate-900 dark:text-white">
                          {selectedPlayer.full_name || selectedPlayer.player}
                        </h3>
                        <p className="text-[11px] text-[#FB542B] font-semibold">{selectedPlayer.forte}</p>
                      </div>
                      <Flame className="w-4 h-4 text-[#FB542B]" />
                    </div>
                    {selectedPlayer.data_available === false ? (
                      <p className="text-xs text-slate-400 italic">No historical IPL ball-by-ball statistics recorded for this player.</p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60"><span className="text-[10px] text-slate-400 block">Runs / SR</span><strong>{selectedPlayer.career_runs} / {formatDecimal(selectedPlayer.strike_rate, 1)}</strong></div>
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60"><span className="text-[10px] text-slate-400 block">Wkts / Econ</span><strong>{selectedPlayer.career_wickets} / {formatDecimal(selectedPlayer.economy)}</strong></div>
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60"><span className="text-[10px] text-slate-400 block">PP SR / Death SR</span><strong>{formatDecimal(selectedPlayer.pp_sr, 1)} / {formatDecimal(selectedPlayer.death_sr, 1)}</strong></div>
                        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60"><span className="text-[10px] text-slate-400 block">Model Impact</span><strong className="text-[#FB542B]">{selectedPlayer.impact_score} pts</strong></div>
                      </div>
                    )}
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-white/[0.06]">
                      <strong>Formula (Estimate):</strong> {teamData.valuation_formula.fair_value_equation}
                    </div>
                  </div>
                )}

                <div className="brave-card p-5 space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                    <span>Squad Deficits (Analysis)</span>
                  </h3>
                  <ul className="list-disc pl-4 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {teamData.team_deficits.map((d, i) => <li key={i}>{d}</li>)}
                  </ul>
                </div>
              </div>
            </div>
          )}

          {/* LIVE BID SIMULATOR */}
          {activeTab === 'simulator' && (
            <div className="brave-card p-6 space-y-5">
              <div>
                <h2 className="text-lg font-black font-heading text-slate-900 dark:text-white">Live Bid Evaluator (Simulated Purse &amp; Rules)</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Validated on both frontend and backend against your current simulated squad ({effectiveSquad.length}/{MAX_SQUAD_SIZE} players, {effectiveOverseas}/{MAX_OVERSEAS_SQUAD} overseas, {formatCurrencyCr(effectivePurse)} remaining).
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label htmlFor="bid-player" className="block text-[11px] font-bold uppercase text-slate-400 mb-1">Player Name / ID</label>
                  <input
                    id="bid-player"
                    type="text"
                    value={bidPlayerName}
                    onChange={(e) => setBidPlayerName(e.target.value)}
                    placeholder="e.g. Jasprit Bumrah or JJ Bumrah"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label htmlFor="bid-role" className="block text-[11px] font-bold uppercase text-slate-400 mb-1">Role</label>
                  <select
                    id="bid-role"
                    value={bidRole}
                    onChange={(e) => setBidRole(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                  >
                    {ROLES.map((r) => <option key={r} value={r} className="dark:bg-[#121624]">{r}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="bid-amount" className="block text-[11px] font-bold uppercase text-slate-400 mb-1">
                    Bid Amount: <span className="text-[#FB542B] font-mono">{formatCurrencyCr(bidAmountCr)}</span>
                  </label>
                  <input
                    id="bid-amount"
                    type="range"
                    min={0.2}
                    max={25}
                    step={0.2}
                    value={bidAmountCr}
                    onChange={(e) => setBidAmountCr(parseFloat(e.target.value))}
                    className="w-full accent-[#FB542B] mt-2"
                  />
                </div>
                <div className="flex items-end gap-3">
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 pb-2 cursor-pointer">
                    <input type="checkbox" checked={bidIsOverseas} onChange={(e) => setBidIsOverseas(e.target.checked)} className="accent-[#FB542B]" />
                    <span>Overseas</span>
                  </label>
                  <button type="button" onClick={handleEvaluateBid} disabled={bidLoading} className="brave-btn-primary px-5 py-2 text-xs font-bold flex-1">
                    {bidLoading ? 'Evaluating...' : 'Evaluate Bid'}
                  </button>
                </div>
              </div>

              {bidError && <ErrorMessage message={bidError} />}

              {bidEvaluation && (
                <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-white/[0.08] space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-black font-heading text-slate-900 dark:text-white">{bidEvaluation.full_name}</h3>
                      <p className="text-xs text-slate-400 font-mono">{bidEvaluation.forte} • ID: {bidEvaluation.player_id || '—'}</p>
                    </div>
                    <span className={`px-3 py-1 rounded-full text-xs font-bold ${
                      bidEvaluation.can_acquire === false
                        ? 'bg-rose-500/15 text-rose-500'
                        : bidEvaluation.roi_color === 'emerald'
                          ? 'bg-emerald-500/15 text-emerald-500'
                          : bidEvaluation.roi_color === 'blue'
                            ? 'bg-blue-500/15 text-blue-400'
                            : 'bg-amber-500/15 text-amber-500'
                    }`}>
                      {bidEvaluation.can_acquire === false ? 'Rule Violation' : bidEvaluation.roi_status}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div className="p-3 rounded-xl bg-white dark:bg-[#131828]"><span className="text-[10px] text-slate-400 block">Bid Price</span><strong className="font-mono text-base">{formatCurrencyCr(bidEvaluation.bid_cr)}</strong></div>
                    <div className="p-3 rounded-xl bg-white dark:bg-[#131828]"><span className="text-[10px] text-slate-400 block">Est. Fair Value</span><strong className="font-mono text-base text-emerald-500">{formatCurrencyCr(bidEvaluation.fair_valuation_cr)}</strong></div>
                    <div className="p-3 rounded-xl bg-white dark:bg-[#131828]"><span className="text-[10px] text-slate-400 block">VFM Index</span><strong className="font-mono text-base">{bidEvaluation.vfm_index.toFixed(1)}%</strong></div>
                    <div className="p-3 rounded-xl bg-white dark:bg-[#131828]"><span className="text-[10px] text-slate-400 block">Purse After Bid</span><strong className="font-mono text-base">{formatCurrencyCr(bidEvaluation.new_remaining_purse_cr)}</strong></div>
                  </div>

                  <div className="text-xs font-medium text-slate-600 dark:text-slate-300">{bidEvaluation.verdict}</div>

                  {bidEvaluation.data_available === false && (
                    <div className="text-[11px] text-amber-500 font-medium">
                      Note: No historical IPL ball-by-ball statistics recorded for this player; zeros/dashes reflect missing match data rather than placeholder estimates.
                    </div>
                  )}

                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleAddProvisional}
                      disabled={bidEvaluation.can_acquire === false}
                      className="brave-btn-primary px-5 py-2 text-xs font-bold gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add to Simulated Squad</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PLAYING XI BUILDER */}
          {activeTab === 'xi' && (
            <div className="space-y-4">
              <div className="brave-card p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap gap-3 text-xs">
                  <span className={`px-3 py-1.5 rounded-full font-bold border ${customXI.length === 11 ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30' : 'bg-amber-500/10 text-amber-500 border-amber-500/30'}`}>
                    Official: {customXI.length}/11 Players
                  </span>
                  <span className={`px-3 py-1.5 rounded-full font-bold border ${xiOverseasCount <= MAX_OVERSEAS_XI ? 'bg-emerald-500/10 text-emerald-500 border-emerald-500/30' : 'bg-rose-500/10 text-rose-500 border-rose-500/30'}`}>
                    Official: {xiOverseasCount}/{MAX_OVERSEAS_XI} Overseas
                  </span>
                  <span className={`px-3 py-1.5 rounded-full font-bold border ${xiWkCount >= 1 ? 'bg-blue-500/10 text-blue-400 border-blue-500/30' : 'bg-amber-500/10 text-amber-500 border-amber-500/30'}`}>
                    Simulator Guideline: {xiWkCount} WK
                  </span>
                  <span className={`px-3 py-1.5 rounded-full font-bold border ${xiBowlerCount >= 5 ? 'bg-blue-500/10 text-blue-400 border-blue-500/30' : 'bg-amber-500/10 text-amber-500 border-amber-500/30'}`}>
                    Simulator Guideline: {xiBowlerCount} Bowling Options
                  </span>
                </div>
                <button type="button" onClick={handleResetXI} className="brave-btn-secondary px-4 py-1.5 text-xs">
                  Reset to Model XI
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {effectiveSquad.map((p) => {
                  const key = p.player_id || p.player;
                  const inXI = customXI.some((x) => (x.player_id || x.player) === key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleToggleXI(p)}
                      className={`p-4 rounded-2xl text-left border transition-all cursor-pointer ${
                        inXI
                          ? 'bg-[#FB542B]/10 border-[#FB542B]'
                          : 'brave-card hover:border-[#FB542B]/40'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">{p.full_name || p.player}</span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${inXI ? 'bg-[#FB542B] text-white' : 'bg-slate-200 dark:bg-slate-800 text-slate-500'}`}>
                          {inXI ? 'IN XI' : 'BENCH'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-2">
                        <span>{p.role}</span>
                        {p.is_overseas && <span className="text-indigo-400 font-bold">Overseas</span>}
                        <span className="font-mono">Impact: {p.impact_score}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TRADE WINDOW */}
          {activeTab === 'trades' && (
            <div className="space-y-6">
              <div className="brave-card p-6 space-y-4">
                <div>
                  <h2 className="text-lg font-black font-heading text-slate-900 dark:text-white">Hypothetical Trade Simulator</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    All trades are hypothetical simulations validated against the reference roster, verified player registry, and non-negative purse limits.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="trade-give" className="block text-[11px] font-bold uppercase text-slate-400 mb-1">Outgoing Player ({teamData.team_info.short_name})</label>
                    <select
                      id="trade-give"
                      value={tradeGivePlayer}
                      onChange={(e) => setTradeGivePlayer(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                    >
                      {teamData.squad.map((p) => (
                        <option key={p.player_id || p.player} value={p.player} className="dark:bg-[#121624]">
                          {p.full_name || p.player} ({formatCurrencyCr(p.price_cr)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="trade-get" className="block text-[11px] font-bold uppercase text-slate-400 mb-1">Incoming Target Player</label>
                    <input
                      id="trade-get"
                      type="text"
                      value={tradeGetPlayer}
                      onChange={(e) => setTradeGetPlayer(e.target.value)}
                      placeholder="e.g. Travis Head or TM Head"
                      className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="trade-cash" className="block text-[11px] font-bold uppercase text-slate-400 mb-1">
                      Cash Adjustment: <span className="text-[#FB542B] font-mono">{formatCurrencyCr(tradeCashCr)}</span>
                    </label>
                    <input
                      id="trade-cash"
                      type="range"
                      min={-15}
                      max={15}
                      step={0.5}
                      value={tradeCashCr}
                      onChange={(e) => setTradeCashCr(parseFloat(e.target.value))}
                      className="w-full accent-[#FB542B] mt-2"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button type="button" onClick={handleSimulateTrade} disabled={tradeLoading} className="brave-btn-primary px-6 py-2.5 text-xs font-bold gap-2">
                    <ArrowRightLeft className="w-3.5 h-3.5" />
                    <span>{tradeLoading ? 'Simulating...' : 'Simulate Trade'}</span>
                  </button>
                </div>

                {tradeError && <ErrorMessage message={tradeError} />}

                {tradeResult && (
                  <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-white/[0.08] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase text-emerald-500">{tradeResult.verdict}</span>
                      <span className="text-xs font-mono font-bold">
                        Impact Delta: {tradeResult.impact_score_delta >= 0 ? `+${tradeResult.impact_score_delta}` : tradeResult.impact_score_delta}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      <div className="p-3 rounded-xl bg-white dark:bg-[#131828]"><span className="text-[10px] text-slate-400 block">Outgoing</span><strong>{tradeResult.give_player.full_name}</strong><div className="text-slate-400">{formatCurrencyCr(tradeResult.give_player.cost_cr)}</div></div>
                      <div className="p-3 rounded-xl bg-white dark:bg-[#131828]"><span className="text-[10px] text-slate-400 block">Incoming (Est. Value)</span><strong>{tradeResult.get_player.full_name}</strong><div className="text-slate-400">{formatCurrencyCr(tradeResult.get_player.estimated_valuation_cr)}</div></div>
                      <div className="p-3 rounded-xl bg-white dark:bg-[#131828]"><span className="text-[10px] text-slate-400 block">Purse After Trade</span><strong className="text-emerald-500 font-mono text-base">{formatCurrencyCr(tradeResult.new_remaining_purse_cr)}</strong></div>
                    </div>
                  </div>
                )}
              </div>

              <div className="brave-card overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-200 dark:border-white/[0.08] text-xs font-bold uppercase tracking-wider text-slate-400">
                  Model-Suggested Targets (Hypothetical)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 uppercase font-semibold">
                      <tr>
                        <th className="p-3">Target</th>
                        <th className="p-3">Team</th>
                        <th className="p-3">Role</th>
                        <th className="p-3">Strategic Idea</th>
                        <th className="p-3 text-right">Load</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                      {teamData.recommended_trades.map((t) => (
                        <tr key={t.target}>
                          <td className="p-3 font-bold text-slate-900 dark:text-white">{t.target_full_name || t.target}</td>
                          <td className="p-3">{t.team}</td>
                          <td className="p-3">{t.role}</td>
                          <td className="p-3 text-emerald-500 font-medium">{t.impact_gain}</td>
                          <td className="p-3 text-right">
                            <button type="button" onClick={() => setTradeGetPlayer(t.target)} className="brave-btn-secondary px-3 py-1 text-[11px]">
                              Load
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

          {/* COMPARE SAVED SIMULATIONS */}
          {activeTab === 'compare' && (
            <div className="brave-card p-6 space-y-4">
              <div>
                <h2 className="text-lg font-black font-heading text-slate-900 dark:text-white">Saved Local Simulations</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Stored locally in your browser (<code className="font-mono">localStorage</code>). Completely separate from historical IPL records.
                </p>
              </div>
              {comparisonRows.length === 0 ? (
                <p className="text-xs text-slate-400 italic py-6">No saved simulations yet. Click &ldquo;Save Sim&rdquo; above to snapshot a franchise build.</p>
              ) : (
                <>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={comparisonRows}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 163, 184, 0.15)" />
                        <XAxis dataKey="team" tick={{ fontSize: 10, fill: '#94a3b8' }} />
                        <YAxis tick={{ fontSize: 10, fill: '#94a3b8' }} />
                        <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderRadius: '12px', border: 'none', color: '#fff', fontSize: '11px' }} />
                        <Bar dataKey="spendAdded" fill="#FB542B" name="Added Spend (₹ Cr)" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-400 uppercase font-semibold">
                        <tr>
                          <th className="p-3">Team</th>
                          <th className="p-3">Saved At</th>
                          <th className="p-3 text-right">Provisional Adds</th>
                          <th className="p-3 text-right">Added Spend</th>
                          <th className="p-3 text-right">XI Count</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-white/[0.06]">
                        {comparisonRows.map((r) => (
                          <tr key={r.team}>
                            <td className="p-3 font-bold text-slate-900 dark:text-white">{r.team}</td>
                            <td className="p-3 font-mono text-slate-400">{new Date(r.savedAt).toLocaleString()}</td>
                            <td className="p-3 text-right font-mono">{r.additions}</td>
                            <td className="p-3 text-right font-mono">{formatCurrencyCr(r.spendAdded)}</td>
                            <td className="p-3 text-right font-mono">{r.xiCount}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
