import type {
  AboutDatasetResponse,
  AuctionTeamProfileResponse,
  BattingAnalyticsResponse,
  BidEvaluationRequest,
  BidEvaluationResponse,
  BowlingAnalyticsResponse,
  DashboardResponse,
  FranchiseMeta,
  HeadToHeadResponse,
  MatchDetailResponse,
  MatchesListResponse,
  PlayerComparisonResponse,
  PlayerProfile,
  PlayersListResponse,
  QualityReportResponse,
  SeasonInfo,
  StatusResponse,
  TeamProfile,
  TeamsListResponse,
  TradeSimulationRequest,
  TradeSimulationResponse,
  VenuesResponse,
} from '../types';

const BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const API_BASE = `${BASE_URL}/api`;

async function extractErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = await res.json();
    if (typeof data?.detail === 'string') return data.detail;
    if (Array.isArray(data?.detail) && data.detail[0]?.msg) {
      return data.detail.map((d: { msg: string }) => d.msg).join('; ');
    }
  } catch {
    // ignore JSON parse failure
  }
  return fallback;
}

async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  const headers = {
    'bypass-tunnel-reminder': 'true',
    ...(init?.headers || {}),
  };
  return fetch(url, { ...init, headers });
}

export async function fetchStatus(signal?: AbortSignal): Promise<StatusResponse> {
  const res = await apiFetch(`${API_BASE}/status`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch system status'));
  return res.json();
}

export async function fetchAboutDataset(signal?: AbortSignal): Promise<AboutDatasetResponse> {
  const res = await apiFetch(`${API_BASE}/about`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to load dataset metadata'));
  return res.json();
}

export async function fetchDashboard(
  season?: string,
  team?: string,
  signal?: AbortSignal
): Promise<DashboardResponse> {
  const params = new URLSearchParams();
  if (season && season !== 'All') params.append('season', season);
  if (team && team !== 'All') params.append('team', team);
  const res = await apiFetch(`${API_BASE}/dashboard?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch dashboard data'));
  return res.json();
}

export async function fetchSeasons(signal?: AbortSignal): Promise<SeasonInfo[]> {
  const res = await apiFetch(`${API_BASE}/seasons`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch seasons list'));
  return res.json();
}

export async function fetchMatches(
  season?: string,
  team?: string,
  search?: string,
  page: number = 1,
  limit: number = 20,
  venue?: string,
  signal?: AbortSignal
): Promise<MatchesListResponse> {
  const params = new URLSearchParams();
  if (season && season !== 'All') params.append('season', season);
  if (team && team !== 'All') params.append('team', team);
  if (venue && venue !== 'All') params.append('venue', venue);
  if (search && search.trim()) params.append('search', search.trim());
  params.append('page', String(page));
  params.append('limit', String(limit));

  const res = await apiFetch(`${API_BASE}/matches?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch matches'));
  return res.json();
}

export async function fetchMatchDetail(matchId: string, signal?: AbortSignal): Promise<MatchDetailResponse> {
  const res = await apiFetch(`${API_BASE}/matches/${encodeURIComponent(matchId)}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch match scorecard'));
  return res.json();
}

export async function fetchPlayers(
  search?: string,
  season?: string,
  role?: string,
  page: number = 1,
  limit: number = 24,
  signal?: AbortSignal
): Promise<PlayersListResponse> {
  const params = new URLSearchParams();
  if (search && search.trim()) params.append('search', search.trim());
  if (season && season !== 'All') params.append('season', season);
  if (role && role !== 'All') params.append('role', role);
  params.append('page', String(page));
  params.append('limit', String(limit));

  const res = await apiFetch(`${API_BASE}/players?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch players'));
  return res.json();
}

export async function fetchPlayerProfile(playerId: string, signal?: AbortSignal): Promise<PlayerProfile> {
  const res = await apiFetch(`${API_BASE}/players/${encodeURIComponent(playerId)}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch player profile'));
  return res.json();
}

export async function comparePlayers(ids: string[], signal?: AbortSignal): Promise<PlayerComparisonResponse> {
  const params = new URLSearchParams({ ids: ids.join(',') });
  const res = await apiFetch(`${API_BASE}/players/compare?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to compare players'));
  return res.json();
}

export async function fetchTeams(signal?: AbortSignal): Promise<TeamsListResponse> {
  const res = await apiFetch(`${API_BASE}/teams`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch teams list'));
  return res.json();
}

export async function fetchTeamProfile(teamName: string, signal?: AbortSignal): Promise<TeamProfile> {
  const res = await apiFetch(`${API_BASE}/teams/${encodeURIComponent(teamName)}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch team profile'));
  return res.json();
}

export async function fetchVenuesAnalytics(
  season?: string,
  team?: string,
  venue?: string,
  signal?: AbortSignal
): Promise<VenuesResponse> {
  const params = new URLSearchParams();
  if (season && season !== 'All') params.append('season', season);
  if (team && team !== 'All') params.append('team', team);
  if (venue && venue !== 'All') params.append('venue', venue);
  const res = await apiFetch(`${API_BASE}/venues?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch venue analytics'));
  return res.json();
}

export async function fetchBattingAnalytics(
  season?: string,
  search?: string,
  sortBy: string = 'runs',
  order: string = 'desc',
  page: number = 1,
  limit: number = 25,
  signal?: AbortSignal
): Promise<BattingAnalyticsResponse> {
  const params = new URLSearchParams();
  if (season && season !== 'All') params.append('season', season);
  if (search && search.trim()) params.append('search', search.trim());
  params.append('sort_by', sortBy);
  params.append('order', order);
  params.append('page', String(page));
  params.append('limit', String(limit));

  const res = await apiFetch(`${API_BASE}/batting?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch batting analytics'));
  return res.json();
}

export async function fetchBowlingAnalytics(
  season?: string,
  search?: string,
  sortBy: string = 'wickets',
  order: string = 'desc',
  page: number = 1,
  limit: number = 25,
  signal?: AbortSignal
): Promise<BowlingAnalyticsResponse> {
  const params = new URLSearchParams();
  if (season && season !== 'All') params.append('season', season);
  if (search && search.trim()) params.append('search', search.trim());
  params.append('sort_by', sortBy);
  params.append('order', order);
  params.append('page', String(page));
  params.append('limit', String(limit));

  const res = await apiFetch(`${API_BASE}/bowling?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch bowling analytics'));
  return res.json();
}

export async function fetchHeadToHead(
  team1: string,
  team2: string,
  signal?: AbortSignal
): Promise<HeadToHeadResponse> {
  const params = new URLSearchParams({ team1, team2 });
  const res = await apiFetch(`${API_BASE}/head-to-head?${params.toString()}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch head-to-head analytics'));
  return res.json();
}

export async function fetchQualityReport(signal?: AbortSignal): Promise<QualityReportResponse> {
  const res = await apiFetch(`${API_BASE}/quality-report`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch data quality report'));
  return res.json();
}

export async function fetchAuctionFranchises(signal?: AbortSignal): Promise<FranchiseMeta[]> {
  const res = await apiFetch(`${API_BASE}/auction/franchises`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to fetch auction franchises'));
  return res.json();
}

export async function fetchAuctionTeam(
  teamName: string,
  signal?: AbortSignal
): Promise<AuctionTeamProfileResponse> {
  const res = await apiFetch(`${API_BASE}/auction/teams/${encodeURIComponent(teamName)}`, { signal });
  if (!res.ok) throw new Error(await extractErrorMessage(res, `Failed to fetch auction profile for ${teamName}`));
  return res.json();
}

export async function simulateTrade(payload: TradeSimulationRequest): Promise<TradeSimulationResponse> {
  const res = await apiFetch(`${API_BASE}/auction/simulate-trade`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to simulate franchise trade'));
  return res.json();
}

export async function evaluateBid(payload: BidEvaluationRequest): Promise<BidEvaluationResponse> {
  const res = await apiFetch(`${API_BASE}/auction/evaluate-bid`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await extractErrorMessage(res, 'Failed to evaluate player auction bid'));
  return res.json();
}
