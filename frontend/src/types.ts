export interface StatusResponse {
  status: string;
  api_version?: string;
  database_mode: 'postgresql' | 'sqlite' | 'unknown' | 'error';
  database_message: string;
  row_counts: Record<string, number>;
}

export interface AboutDatasetResponse {
  dataset_version: string;
  date_range: { start: string; end: string };
  counts: Record<string, number>;
  identity_summary: {
    status_counts: Record<string, number>;
    duplicate_display_names: Array<{ display_name: string; count: number }>;
    raw_only_non_participants: Array<{ player_name: string; source_player_id: string }>;
  };
  methodology: string[];
  sources: string[];
}

export interface DashboardSummary {
  total_matches: number;
  total_players: number;
  global_total_players?: number;
  total_deliveries: number;
  total_seasons: number;
  available_seasons: string[];
  available_teams?: string[];
  total_wins: number;
}

export interface PieChartItem {
  name: string;
  value: number;
  color?: string;
}

export interface DashboardCharts {
  season_matches: Array<{ season: string; matches: number; dec_matches: number }>;
  team_wins: Array<{ team: string; wins: number }>;
  season_trends: Array<{ season: string; total_runs: number; extra_runs: number; total_deliveries: number }>;
  toss_decision_pie?: PieChartItem[];
  match_outcome_pie?: PieChartItem[];
  boundary_share_pie?: PieChartItem[];
}

export interface DashboardResponse {
  filters_applied?: { season: string; team: string };
  summary: DashboardSummary;
  charts: DashboardCharts;
  chart_scopes?: Record<string, string>;
}

export interface SeasonInfo {
  season: string;
  matches: number;
  start_date: string;
  end_date: string;
  venues: number;
  cities: number;
}

export interface Match {
  match_id: string;
  date: string;
  season: string;
  team1: string;
  team2: string;
  venue: string;
  canonical_venue?: string;
  city: string | null;
  toss_winner: string | null;
  toss_decision: string | null;
  winner: string | null;
  result: string | null;
  result_margin: number | null;
  method: string | null;
  player_of_match: string | null;
  result_category?: 'win' | 'interrupted_win' | 'tie' | 'super_over' | 'no_result';
  result_label?: string;
}

export interface MatchesListResponse {
  total: number;
  page: number;
  limit: number;
  pages: number;
  data: Match[];
}

export interface ScorecardBattingRow {
  batter: string;
  batting_team: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  dots: number;
  strike_rate: number | null;
  dismissal: string;
}

export interface ScorecardBowlingRow {
  bowler: string;
  runs_conceded: number;
  legal_balls: number;
  overs: string;
  wickets: number;
  economy: number | null;
  wides: number;
  noballs: number;
  dots: number;
}

export interface FallOfWicket {
  wicket_no: number;
  score: number;
  over: string;
  player_out: string;
  dismissal: string;
}

export interface InningsScorecard {
  innings_no: number;
  is_super_over: boolean;
  batting_team: string;
  total_runs: number;
  wickets: number;
  overs: string;
  run_rate: number | null;
  extras_breakdown: Record<string, number>;
  batting: ScorecardBattingRow[];
  bowling: ScorecardBowlingRow[];
  fall_of_wickets: FallOfWicket[];
  over_progression: Array<{ over: number; runs: number; wickets: number; cumulative_runs: number }>;
}

export interface MatchDetailResponse {
  match: Match;
  innings: Array<{
    innings_no: number;
    is_super_over?: boolean;
    batting_team: string;
    batter_runs: number;
    extra_runs: number;
    total_runs: number;
    wickets?: number;
    legal_balls?: number;
    total_deliveries: number;
    overs?: string;
    run_rate?: number | null;
    extras_breakdown?: Record<string, number>;
  }>;
  top_batters: ScorecardBattingRow[];
  top_bowlers: ScorecardBowlingRow[];
  scorecard?: InningsScorecard[];
  progression_chart?: Array<{
    over: number;
    inn1_runs?: number;
    inn1_team?: string;
    inn2_runs?: number;
    inn2_team?: string;
  }>;
}

export interface Player {
  player_id: string;
  display_name: string;
  full_name?: string;
  identity_status?: string;
  identity_source?: string;
  alias_count: number;
  matches_seen: number;
  registry_names: string;
  total_runs: number | null;
  total_wickets: number | null;
}

export interface PlayersListResponse {
  total: number;
  page: number;
  limit: number;
  pages: number;
  data: Player[];
}

export interface BattingSeasonStat {
  player_id: string;
  display_name: string;
  full_name?: string;
  season: string;
  matches: number;
  innings: number;
  runs: number;
  balls_faced: number;
  fours: number;
  sixes: number;
  dismissals: number;
  not_outs: number;
  fifties: number;
  hundreds: number;
  batting_average: number | null;
  strike_rate: number | null;
}

export interface BowlingSeasonStat {
  player_id: string;
  display_name: string;
  full_name?: string;
  season: string;
  matches: number;
  innings: number;
  legal_balls: number;
  overs: number;
  overs_display?: string;
  runs_conceded: number;
  wickets: number;
  economy: number | null;
  bowling_average: number | null;
  bowling_strike_rate: number | null;
}

export interface PlayerPhaseAnalysis {
  powerplay_runs: number;
  powerplay_balls: number;
  powerplay_sr: number | null;
  powerplay_wickets?: number;
  powerplay_economy?: number | null;
  middle_runs?: number;
  middle_balls?: number;
  middle_sr?: number | null;
  middle_wickets?: number;
  middle_economy?: number | null;
  death_runs: number;
  death_balls: number;
  death_sr: number | null;
  death_wickets: number;
  death_economy: number | null;
  dot_ball_pct?: number | null;
  boundary_pct?: number | null;
  bowling_dot_ball_pct?: number | null;
  batting_consistency?: number | null;
}

export interface PlayerOpponentSplit {
  opponent: string;
  matches: number;
  runs: number;
  balls: number;
  strike_rate: number | null;
  wickets: number;
  overs: string;
  economy: number | null;
}

export interface PlayerProfile {
  player: Player;
  forte?: string;
  phase_analysis?: PlayerPhaseAnalysis;
  career_batting: {
    matches: number;
    innings: number;
    runs: number;
    balls_faced: number;
    fours: number;
    sixes: number;
    dismissals: number;
    not_outs: number;
    fifties: number;
    hundreds: number;
    career_average: number | null;
    career_strike_rate: number | null;
  };
  career_bowling: {
    matches: number;
    innings: number;
    legal_balls: number;
    total_overs: number;
    overs_display?: string;
    runs_conceded: number;
    wickets: number;
    career_economy: number | null;
    career_average: number | null;
    career_strike_rate: number | null;
  };
  batting_seasons: BattingSeasonStat[];
  bowling_seasons: BowlingSeasonStat[];
  opponent_splits?: PlayerOpponentSplit[];
  aliases: string[];
  identity_warning?: string | null;
}

export interface PlayerComparisonResponse {
  players: PlayerProfile[];
  seasons: string[];
  batting_trend: Array<Record<string, string | number | null>>;
  bowling_trend: Array<Record<string, string | number | null>>;
}

export interface TeamOverview {
  team: string;
  matches: number;
  wins: number;
  losses: number;
  no_result_or_tie: number;
  total_runs_for: number;
  total_runs_against: number;
}

export interface TeamsListResponse {
  teams: string[];
  overview: TeamOverview[];
}

export interface TeamSeasonStat {
  season: string;
  team: string;
  matches: number;
  wins: number;
  losses: number;
  no_result_or_tie: number;
  runs_for: number;
  runs_against: number;
}

export interface TeamProfile {
  team_name: string;
  overall: TeamOverview;
  seasons: TeamSeasonStat[];
  recent_matches: Match[];
  top_batters: Array<{ batter: string; full_name?: string; total_runs: number; matches: number }>;
}

export interface VenueStat {
  venue: string;
  city: string | null;
  raw_names: string[];
  matches: number;
  avg_first_innings: number | null;
  highest_score: number | null;
  lowest_score: number | null;
  bat_first_wins: number;
  chasing_wins: number;
  ties: number;
  no_results: number;
}

export interface VenuesResponse {
  filters_applied: { season: string; team: string; venue: string };
  available_venues: string[];
  available_seasons: string[];
  available_teams: string[];
  venues: VenueStat[];
  scoring_trends: Array<{ season: string; matches: number; avg_first_innings: number | null }>;
  team_performance: Array<{ team: string; matches: number; wins: number; losses: number; no_result_or_tie: number; win_pct: number | null }>;
}

export interface BattingAnalyticsResponse {
  total: number;
  page: number;
  limit: number;
  pages: number;
  data: BattingSeasonStat[];
  top_chart: Array<{ display_name: string; total_runs: number; total_sixes: number; total_fours: number }>;
}

export interface BowlingAnalyticsResponse {
  total: number;
  page: number;
  limit: number;
  pages: number;
  data: BowlingSeasonStat[];
  top_chart: Array<{ display_name: string; total_wickets: number; total_runs: number }>;
}

export interface HeadToHeadResponse {
  team1: string;
  team2: string;
  summary: {
    total_matches: number;
    team1_wins: number;
    team2_wins: number;
    ties?: number;
    no_results: number;
    pure_no_results?: number;
  };
  season_breakdown: Array<{ season: string; total: number; team1_wins: number; team2_wins: number; no_result: number; ties?: number }>;
  highest_individual_score: { batter: string; batting_team: string; runs: number; balls: number } | null;
  best_bowling_figures: { bowler: string; runs: number; wickets: number; overs?: string } | null;
  matches: Match[];
}

export interface ValidationCheck {
  id: string;
  title: string;
  description: string;
  status: 'passed' | 'failed' | 'warning';
  details: string;
}

export interface QualityReportResponse {
  status: string;
  dataset_version?: string;
  data_source?: string;
  audit_timestamp?: string;
  total_checks: number;
  passed_checks: number;
  failed_checks: number;
  warning_checks: number;
  checks: ValidationCheck[];
  known_data_quality_issues: Array<Record<string, string>>;
}

export interface FranchiseMeta {
  id: string;
  name: string;
  short_name: string;
  captain: string;
  primary_color: string;
  secondary_color: string;
  total_budget_cr: number;
  home_venue: string;
  roster_season?: string;
}

export interface SquadPlayer {
  player_id?: string | null;
  player: string;
  full_name?: string;
  role: string;
  is_overseas: boolean;
  price_cr: number;
  data_available?: boolean;
  career_runs: number;
  career_wickets: number;
  strike_rate: number | null;
  economy: number | null;
  fours: number;
  sixes: number;
  player_of_match_awards: number;
  pp_sr: number | null;
  death_sr: number | null;
  death_econ: number | null;
  forte: string;
  impact_score: number;
  fair_value_cr: number;
  vfm_index: number;
  roi_status: string;
  roi_color: string;
  radar_skills: Array<{ subject: string; score: number }>;
  is_provisional?: boolean;
}

export interface TradeRecommendation {
  target: string;
  target_full_name?: string;
  team: string;
  role: string;
  price_cr: number;
  impact_gain: string;
  trade_feasibility: string;
  swap_offer: string;
}

export interface AuctionTeamProfileResponse {
  team_info: {
    name: string;
    short_name: string;
    id: string;
    captain: string;
    home_venue: string;
    roster_season?: string;
    primary_color: string;
    secondary_color: string;
    total_budget_cr: number;
    total_spent_cr: number;
    remaining_purse_cr: number;
    squad_size: number;
    max_squad_size?: number;
    overseas_count: number;
    max_overseas: number;
  };
  squad: SquadPlayer[];
  spend_by_role: Array<{ role: string; spent_cr: number }>;
  optimal_playing_xi: SquadPlayer[];
  impact_player_sub: SquadPlayer | null;
  team_deficits: string[];
  recommended_trades: TradeRecommendation[];
  data_disclaimer?: string;
  valuation_formula: {
    formula_name: string;
    impact_equation: string;
    fair_value_equation: string;
    vfm_equation: string;
    thresholds: Array<{ status: string; range: string; color: string }>;
  };
}

export interface TradeSimulationRequest {
  team: string;
  give_player: string;
  get_player: string;
  cash_cr?: number;
  current_purse_cr?: number;
  existing_players?: string[];
}

export interface TradeSimulationResponse {
  valid: boolean;
  team_name: string;
  is_hypothetical?: boolean;
  give_player: {
    player_id?: string | null;
    player: string;
    full_name: string;
    cost_cr: number;
    impact_score: number;
  };
  get_player: {
    player_id?: string | null;
    player: string;
    full_name: string;
    estimated_valuation_cr: number;
    impact_score: number;
    forte: string;
    career_runs: number;
    career_wickets: number;
    strike_rate: number | null;
    economy: number | null;
    data_available?: boolean;
  };
  cash_adjustment_cr: number;
  current_purse_cr: number;
  new_remaining_purse_cr: number;
  impact_score_delta: number;
  verdict: string;
}

export interface BidEvaluationRequest {
  team: string;
  player: string;
  bid_cr: number;
  role?: string;
  is_overseas?: boolean;
  current_purse_cr?: number;
  current_squad_size?: number;
  current_overseas_count?: number;
  existing_player_ids?: string[];
}

export interface BidEvaluationResponse {
  player_id?: string | null;
  player: string;
  full_name: string;
  role: string;
  is_overseas: boolean;
  bid_cr: number;
  fair_valuation_cr: number;
  vfm_index: number;
  roi_status: string;
  roi_color: string;
  impact_score: number;
  forte: string;
  data_available?: boolean;
  career_runs?: number;
  career_wickets?: number;
  strike_rate?: number | null;
  economy?: number | null;
  fours?: number;
  sixes?: number;
  player_of_match_awards?: number;
  pp_sr?: number | null;
  death_sr?: number | null;
  death_econ?: number | null;
  radar_skills?: Array<{ subject: string; score: number }>;
  is_duplicate?: boolean;
  is_affordable: boolean;
  squad_slot_available?: boolean;
  overseas_allowed: boolean;
  can_acquire?: boolean;
  violations?: string[];
  new_remaining_purse_cr: number;
  squad_slots_remaining: number;
  verdict: string;
}
