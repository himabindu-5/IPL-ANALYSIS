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

const GET_CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_GET_RETRIES = 3;
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);
const REQUEST_TIMEOUT_MS = 45_000;

interface CacheEntry {
  data: unknown;
  expiresAt: number;
}

const getCache = new Map<string, CacheEntry>();
const inFlightGets = new Map<string, Promise<unknown>>();

function qs(params: URLSearchParams): string {
  const s = params.toString();
  return s ? `?${s}` : '';
}

function createAbortError(): Error {
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  return err;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
    const timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(createAbortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function raceWithSignal<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(createAbortError());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(createAbortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      }
    );
  });
}

function isNetworkFailure(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === 'AbortError') return false;
  return err instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(err.message);
}

function getRetryDelayMs(attempt: number, retryAfterHeader?: string | null): number {
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds > 0) {
      return Math.min(seconds * 1000, 10_000);
    }
  }
  const base = 1000 * Math.pow(2, attempt);
  const jitter = Math.floor(Math.random() * 450);
  return Math.min(base + jitter, 8_000);
}

function normalizeFetchError(err: unknown, status?: number): Error {
  if (status === 429) {
    return new Error(
      'The analytics server is temporarily busy (rate limit). Please wait a moment and tap Retry.'
    );
  }
  if (status && RETRYABLE_STATUSES.has(status)) {
    return new Error(
      'The analytics server is waking up or temporarily unavailable. Please tap Retry in a few seconds.'
    );
  }
  if (isNetworkFailure(err)) {
    return new Error(
      'Unable to reach the analytics server right now (it may be waking up or temporarily busy). Please tap Retry in a few seconds.'
    );
  }
  return err instanceof Error ? err : new Error('Failed to load data. Please try again.');
}

async function extractErrorMessage(res: Response, fallback: string): Promise<string> {
  if (res.status === 429) {
    return 'The analytics server is temporarily busy (rate limit). Please wait a moment and tap Retry.';
  }
  if (res.status === 502 || res.status === 503 || res.status === 504) {
    return 'The analytics server is waking up or temporarily unavailable. Please tap Retry in a few seconds.';
  }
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

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = REQUEST_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const externalSignal = init?.signal;
  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  let timedOut = false;
  const timer = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) {
      throw new TypeError('Request timed out while contacting the analytics server');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

async function apiGetJson<T>(url: string, fallbackError: string, signal?: AbortSignal): Promise<T> {
  const cached = getCache.get(url);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data as T;
  }
  if (cached) {
    getCache.delete(url);
  }

  const existing = inFlightGets.get(url);
  if (existing) {
    return raceWithSignal(existing as Promise<T>, signal);
  }

  // Note: intentionally omit custom headers (like legacy bypass-tunnel-reminder)
  // so cross-origin GET requests stay CORS simple requests with zero OPTIONS preflights.
  const requestPromise = (async (): Promise<T> => {
    let lastError: unknown = null;
    let lastStatus: number | undefined;

    for (let attempt = 0; attempt <= MAX_GET_RETRIES; attempt++) {
      try {
        const res = await fetchWithTimeout(url);
        if (res.ok) {
          const data = (await res.json()) as T;
          getCache.set(url, { data, expiresAt: Date.now() + GET_CACHE_TTL_MS });
          return data;
        }
        lastStatus = res.status;
        if (RETRYABLE_STATUSES.has(res.status) && attempt < MAX_GET_RETRIES) {
          await delay(getRetryDelayMs(attempt, res.headers.get('Retry-After')));
          continue;
        }
        throw new Error(await extractErrorMessage(res, fallbackError));
      } catch (err) {
        lastError = err;
        if (isNetworkFailure(err) && attempt < MAX_GET_RETRIES) {
          await delay(getRetryDelayMs(attempt));
          continue;
        }
        throw normalizeFetchError(err, lastStatus);
      }
    }

    throw normalizeFetchError(lastError, lastStatus);
  })().finally(() => {
    inFlightGets.delete(url);
  });

  inFlightGets.set(url, requestPromise);
  return raceWithSignal(requestPromise, signal);
}

async function apiPostJson<T>(url: string, body: unknown, fallbackError: string): Promise<T> {
  try {
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(await extractErrorMessage(res, fallbackError));
    }
    return (await res.json()) as T;
  } catch (err) {
    throw normalizeFetchError(err);
  }
}

export async function fetchStatus(signal?: AbortSignal): Promise<StatusResponse> {
  return apiGetJson<StatusResponse>(`${API_BASE}/status`, 'Failed to fetch system status', signal);
}

export async function fetchAboutDataset(signal?: AbortSignal): Promise<AboutDatasetResponse> {
  return apiGetJson<AboutDatasetResponse>(`${API_BASE}/about`, 'Failed to load dataset metadata', signal);
}

export async function fetchDashboard(
  season?: string,
  team?: string,
  signal?: AbortSignal
): Promise<DashboardResponse> {
  const params = new URLSearchParams();
  if (season && season !== 'All') params.append('season', season);
  if (team && team !== 'All') params.append('team', team);
  return apiGetJson<DashboardResponse>(
    `${API_BASE}/dashboard${qs(params)}`,
    'Failed to fetch dashboard data',
    signal
  );
}

export async function fetchSeasons(signal?: AbortSignal): Promise<SeasonInfo[]> {
  return apiGetJson<SeasonInfo[]>(`${API_BASE}/seasons`, 'Failed to fetch seasons list', signal);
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

  return apiGetJson<MatchesListResponse>(
    `${API_BASE}/matches${qs(params)}`,
    'Failed to fetch matches',
    signal
  );
}

export async function fetchMatchDetail(matchId: string, signal?: AbortSignal): Promise<MatchDetailResponse> {
  return apiGetJson<MatchDetailResponse>(
    `${API_BASE}/matches/${encodeURIComponent(matchId)}`,
    'Failed to fetch match scorecard',
    signal
  );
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

  return apiGetJson<PlayersListResponse>(
    `${API_BASE}/players${qs(params)}`,
    'Failed to fetch players',
    signal
  );
}

export async function fetchPlayerProfile(playerId: string, signal?: AbortSignal): Promise<PlayerProfile> {
  return apiGetJson<PlayerProfile>(
    `${API_BASE}/players/${encodeURIComponent(playerId)}`,
    'Failed to fetch player profile',
    signal
  );
}

export async function comparePlayers(ids: string[], signal?: AbortSignal): Promise<PlayerComparisonResponse> {
  const params = new URLSearchParams({ ids: ids.join(',') });
  return apiGetJson<PlayerComparisonResponse>(
    `${API_BASE}/players/compare${qs(params)}`,
    'Failed to compare players',
    signal
  );
}

export async function fetchTeams(signal?: AbortSignal): Promise<TeamsListResponse> {
  return apiGetJson<TeamsListResponse>(`${API_BASE}/teams`, 'Failed to fetch teams list', signal);
}

export async function fetchTeamProfile(teamName: string, signal?: AbortSignal): Promise<TeamProfile> {
  return apiGetJson<TeamProfile>(
    `${API_BASE}/teams/${encodeURIComponent(teamName)}`,
    'Failed to fetch team profile',
    signal
  );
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
  return apiGetJson<VenuesResponse>(
    `${API_BASE}/venues${qs(params)}`,
    'Failed to fetch venue analytics',
    signal
  );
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

  return apiGetJson<BattingAnalyticsResponse>(
    `${API_BASE}/batting${qs(params)}`,
    'Failed to fetch batting analytics',
    signal
  );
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

  return apiGetJson<BowlingAnalyticsResponse>(
    `${API_BASE}/bowling${qs(params)}`,
    'Failed to fetch bowling analytics',
    signal
  );
}

export async function fetchHeadToHead(
  team1: string,
  team2: string,
  signal?: AbortSignal
): Promise<HeadToHeadResponse> {
  const params = new URLSearchParams({ team1, team2 });
  return apiGetJson<HeadToHeadResponse>(
    `${API_BASE}/head-to-head${qs(params)}`,
    'Failed to fetch head-to-head analytics',
    signal
  );
}

export async function fetchQualityReport(signal?: AbortSignal): Promise<QualityReportResponse> {
  return apiGetJson<QualityReportResponse>(
    `${API_BASE}/quality-report`,
    'Failed to fetch data quality report',
    signal
  );
}

export async function fetchAuctionFranchises(signal?: AbortSignal): Promise<FranchiseMeta[]> {
  return apiGetJson<FranchiseMeta[]>(
    `${API_BASE}/auction/franchises`,
    'Failed to fetch auction franchises',
    signal
  );
}

export async function fetchAuctionTeam(
  teamName: string,
  signal?: AbortSignal
): Promise<AuctionTeamProfileResponse> {
  return apiGetJson<AuctionTeamProfileResponse>(
    `${API_BASE}/auction/teams/${encodeURIComponent(teamName)}`,
    `Failed to fetch auction profile for ${teamName}`,
    signal
  );
}

export async function simulateTrade(payload: TradeSimulationRequest): Promise<TradeSimulationResponse> {
  return apiPostJson<TradeSimulationResponse>(
    `${API_BASE}/auction/simulate-trade`,
    payload,
    'Failed to simulate franchise trade'
  );
}

export async function evaluateBid(payload: BidEvaluationRequest): Promise<BidEvaluationResponse> {
  return apiPostJson<BidEvaluationResponse>(
    `${API_BASE}/auction/evaluate-bid`,
    payload,
    'Failed to evaluate player auction bid'
  );
}
