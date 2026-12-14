export interface IndexQuote {
  code: string;
  name: string;
  price: number;
  change_pct: number;
  change_amt: number;
  amount_yi: number;
}

export interface BoardStat {
  board: string;
  count: number;
  up: number;
  limit_up: number;
  avg_pct: number;
}

export interface SectorItem {
  code: string;
  name: string;
  change_pct: number;
  main_net_yi: number;
  main_net_pct: number;
  up_count: number;
  down_count: number;
  leader_name: string;
  leader_code: string;
  leader_pct: number;
}

export interface LimitCluster {
  industry: string;
  count: number;
  stocks: Array<{
    code: string;
    name: string;
    board: string;
    price: number;
    change_pct: number;
    amount_yi: number;
    main_net_wan: number;
  }>;
}

export interface MarketOverview {
  timestamp: string;
  source: string;
  is_live: boolean;
  latency_ms: number;
  phase: { phase: string; label: string };
  indices: IndexQuote[];
  total_stocks: number;
  up_count: number;
  down_count: number;
  flat_count: number;
  limit_up_count: number;
  limit_down_count: number;
  broken_limit_count: number;
  broken_rate: number;
  total_amount_yi: number;
  total_main_yi: number;
  temperature: number;
  temp_label: string;
  position_advice: string;
  board_stats: BoardStat[];
  top_industries: SectorItem[];
  top_concepts: SectorItem[];
  limit_clusters: LimitCluster[];
}

export interface ScoreBreakdown {
  anomaly: number;
  fund: number;
  sector: number;
  chip: number;
  news: number;
}

export interface StrategyPick {
  strategy: string;
  code: string;
  name: string;
  board: string;
  sector: string;
  price: number;
  change_pct: number;
  vol_ratio: number;
  turnover: number;
  amount_yi: number;
  main_net_wan: number;
  main_net_pct: number;
  small_net_wan: number;
  speed_5m: number;
  est_profit_pct: number;
  score: number;
  breakdown: ScoreBreakdown;
  reasons: string[];
  mine_status: "pass" | "warn" | "blocked";
  mine_note: string;
  support: number;
  resistance: number;
  stop_loss: number;
  raw_news_score: number;
}

export interface StockReasonDriver {
  dim: string;
  score: number;
  level: "strong" | "good" | "neutral";
  title: string;
  detail: string;
}

export interface StockReasonAnalysis {
  headline: string;
  primary_driver: string;
  drivers: StockReasonDriver[];
  strategy_fit: string;
  risk_warnings: string[];
}

export interface DailyReasonSummary {
  total: number;
  market_temp: number;
  temp_label: string;
  multi_strategy_pct: number;
  driver_stats: Array<{ name: string; count: number; pct: number }>;
  top_sectors: Array<{ sector: string; count: number; pct: number }>;
  top_boards?: Array<{ board: string; count: number }>;
  daily_conclusion: string;
}

export interface LeaderboardItem extends StrategyPick {
  rank: number;
  buy_score: number;
  buy_rating: "强烈关注" | "重点跟踪" | "逢低观察";
  best_strategy: string;
  matched_strategies: string[];
  entry_zone: string;
  target_price: number;
  expected_rr: number;
  analysis?: StockReasonAnalysis;
}

export interface SnapshotPerformance {
  evaluated: number;
  win_count: number;
  win_rate: number;
  avg_since_pct: number;
  best_stock: { code: string; name: string; since_pct: number } | null;
}

export interface LeaderboardSnapshotSummary {
  id: number;
  trade_date: string;
  snapshot_label: string;
  saved_at: string;
  market_temp: number;
  temp_label: string;
  total_stocks: number;
  top3: Array<{ code: string; name: string; buy_score: number }>;
  performance: SnapshotPerformance;
}

export interface HistoricalLeaderboardRow {
  rank: number;
  code: string;
  name: string;
  board: string;
  sector: string;
  price: number;
  change_pct: number;
  buy_score: number;
  buy_rating: string;
  matched_strategies: string[];
  main_net_wan: number;
  main_net_pct: number;
  turnover: number;
  entry_zone: string;
  target_price: number;
  stop_loss: number;
  expected_rr: number;
  reasons: string[];
  current_price: number | null;
  current_change_pct: number | null;
  since_pct: number | null;
  analysis?: StockReasonAnalysis;
}

export interface LeaderboardSnapshotDetail {
  id: number;
  trade_date: string;
  snapshot_label: string;
  saved_at: string;
  market_temp: number;
  temp_label: string;
  total_stocks: number;
  performance: SnapshotPerformance;
  daily_reason_summary?: DailyReasonSummary;
  items: HistoricalLeaderboardRow[];
}

export interface LeaderboardCompareResult {
  snapshot_a: {
    id: number;
    trade_date: string;
    snapshot_label: string;
    market_temp: number;
    temp_label: string;
    total_stocks: number;
  };
  snapshot_b: {
    id: number;
    trade_date: string;
    snapshot_label: string;
    market_temp: number;
    temp_label: string;
    total_stocks: number;
  };
  summary: {
    temp_delta: number;
    continuity_pct: number;
    retained_count: number;
    new_count: number;
    dropped_count: number;
  };
  sector_shifts: Array<{ sector: string; count_a: number; count_b: number; delta: number }>;
  retained: Array<{
    code: string;
    name: string;
    board: string;
    sector: string;
    rank_a: number;
    rank_b: number;
    rank_delta: number;
    score_a: number;
    score_b: number;
    score_delta: number;
    price_a: number;
    price_b: number;
    interval_pct: number;
    buy_rating_b: string;
    main_net_wan_b: number;
    matched_strategies_b: string[];
  }>;
  new_entries: HistoricalLeaderboardRow[];
  dropped: HistoricalLeaderboardRow[];
}

export interface AnomalyItem {
  time: string;
  created_at: string;
  code: string;
  name: string;
  board: string;
  sector: string;
  anomaly_type: string;
  detail: string;
  price: number;
  change_pct: number;
  main_net_wan?: number;
  score: number;
  is_mainline: boolean;
  mine_pass: boolean;
}

export interface AnnouncementItem {
  id: number;
  code: string;
  name: string;
  source: string;
  title: string;
  url: string;
  sentiment: string;
  score: number;
  is_mine_alert: boolean;
  matched_keywords: string[];
  published_at: string;
}

export interface KeywordRule {
  id: number;
  keyword: string;
  category: string;
  weight: number;
  enabled: number;
}

export interface LhbSeat {
  name: string;
  amt_wan: number;
  tag: string;
  role: string;
}

export interface LhbItem {
  trade_date: string;
  code: string;
  name: string;
  change_pct: number;
  reason: string;
  net_buy_wan: number;
  buy_seats: LhbSeat[];
  sell_seats: LhbSeat[];
  synergy_tag: string;
  synergy_level: "high" | "mid" | "danger";
}

export interface TechnicalIndicators {
  dates: string[];
  ma5: Array<number | null>;
  ma10: Array<number | null>;
  ma20: Array<number | null>;
  boll: { upper: Array<number | null>; mid: Array<number | null>; lower: Array<number | null> };
  macd: { dif: number[]; dea: number[]; hist: number[] };
  kdj: { k: number[]; d: number[]; j: number[] };
  rsi: { rsi6: Array<number | null>; rsi12: Array<number | null>; rsi24: Array<number | null> };
  signals: Array<{ name: string; status: string; text: string }>;
  latest: Record<string, number | null>;
}

export interface RiskPlan {
  t_trade: {
    vwap: number;
    atr_pct: number;
    suitability: string;
    buy_zone: string;
    sell_zone: string;
    est_space_pct: number;
    note: string;
  };
  position_risk: {
    max_single_pos_pct: number;
    risk_level: string;
    stop_loss_risk_pct: number;
    board_limit_pct: number;
    advice: string;
  };
  invalidation_conditions: Array<{ type: string; condition: string }>;
}

export interface StockDetail {
  code: string;
  name: string;
  board: string;
  industry: string;
  price: number;
  change_pct: number;
  vol_ratio: number;
  turnover: number;
  amount_wan: number;
  main_net_wan: number;
  main_net_pct: number;
  super_big_net_wan: number;
  big_net_wan: number;
  mid_net_wan: number;
  small_net_wan: number;
  score: number;
  breakdown: ScoreBreakdown;
  mine_status: string;
  mine_note: string;
  raw_news_score: number;
  news_items: Array<{ title: string; score: number; published_at: string; hits: string[] }>;
  flow_split: { super_big: number; big: number; mid: number; small: number };
  holder_change_pct: number | null;
  cyq: {
    profit_pct: number;
    avg_cost: number;
    conc_90: number;
    above_pressure_pct: number;
    ma5: number;
    ma10: number;
    ma20: number;
    atr14: number;
    support: number;
    resistance: number;
    stop_loss: number;
    bins: Array<{ price: number; ratio: number; is_profit: boolean }>;
  };
  klines: Array<{ date: string; open: number; close: number; high: number; low: number; volume: number; change_pct: number }>;
  indicators?: TechnicalIndicators;
  risk_plan?: RiskPlan;
  trends: Array<{ time: string; price: number; avg_price: number; volume: number }>;
  analysis?: StockReasonAnalysis;
}

export interface AppSettings {
  poll_interval_sec: number;
  news_interval_sec: number;
  mine_strict: boolean;
  alert_min_score: number;
  sound_enabled: boolean;
  desktop_notify: boolean;
  wecom_enabled: boolean;
  wecom_webhook: string;
  wecom_min_score: number;
  wecom_cooldown_min: number;
  boards_enabled: string[];
}

export interface StrategyConfig {
  strategy_type: string;
  name: string;
  weights: Record<string, number>;
  filters: Record<string, any>;
  updated_at: string;
}

export interface WatchlistItem {
  code: string;
  name: string;
  board: string;
  sector?: string;
  price: number;
  change_pct: number;
  main_net_wan: number;
  turnover?: number;
  vol_ratio?: number;
  note: string;
  alert_high_price?: number | null;
  alert_low_price?: number | null;
  alert_change_pct?: number | null;
  alert_enabled?: boolean;
  last_triggered_at?: string;
  alert_triggered?: string;
}

export interface DailyReviewItem {
  trade_date: string;
  market_summary: string;
  market_temp: number;
  mood_tag: string;
  lessons_tags: string[];
  content: string;
  tomorrow_plan: string;
  focus_codes: string[];
  updated_at?: string;
}

export interface PaperAccount {
  initial_cash: number;
  cash: number;
  market_value: number;
  total_assets: number;
  floating_pnl: number;
  realized_pnl: number;
  total_pnl: number;
  total_return_pct: number;
  position_ratio_pct: number;
  commission_rate: number;
  stamp_tax_rate: number;
  t_plus_1_enabled: boolean;
  sell_count: number;
  win_rate: number;
}

export interface PaperPosition {
  code: string;
  name: string;
  board: string;
  sector: string;
  shares: number;
  available_shares: number;
  sellable_shares: number;
  avg_cost: number;
  buy_date: string;
  stop_loss_price: number | null;
  take_profit_price: number | null;
  current_price: number;
  day_change_pct: number;
  market_value: number;
  floating_pnl: number;
  floating_pnl_pct: number;
  alert: string;
}

export interface PaperTrade {
  id: number;
  trade_time: string;
  trade_date: string;
  side: "BUY" | "SELL";
  code: string;
  name: string;
  board: string;
  price: number;
  shares: number;
  amount: number;
  fee: number;
  realized_pnl: number | null;
  realized_pnl_pct: number | null;
  note: string;
}

export interface PaperPortfolio {
  account: PaperAccount;
  positions: PaperPosition[];
  trades: PaperTrade[];
}

export interface PaperOrderPreset {
  side: "BUY" | "SELL";
  code?: string;
  name?: string;
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
  sellableShares?: number;
  totalShares?: number;
  note?: string;
}

export interface GlobalNewsItem {
  id: number;
  region: "domestic" | "international";
  category: string;
  importance: 1 | 2 | 3;
  impact: "bullish" | "bearish" | "neutral";
  impact_sectors: string[];
  source: string;
  title: string;
  content: string;
  url: string;
  published_at: string;
}

export interface GlobalNewsResponse {
  stats: {
    total: number;
    domestic: number;
    international: number;
    major: number;
  };
  items: GlobalNewsItem[];
}
