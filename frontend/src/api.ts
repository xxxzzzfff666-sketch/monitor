import type {
  AnnouncementItem,
  AnomalyItem,
  AppSettings,
  DailyReasonSummary,
  DailyReviewItem,
  GlobalNewsResponse,
  KeywordRule,
  LeaderboardCompareResult,
  LeaderboardItem,
  LeaderboardSnapshotDetail,
  LeaderboardSnapshotSummary,
  LhbItem,
  MarketOverview,
  PaperPortfolio,
  SectorItem,
  StockDetail,
  StrategyConfig,
  StrategyPick,
  TechnicalIndicators,
  WatchlistItem,
} from "./types";

export function getStoredAdminPin(): string {
  try {
    return window.sessionStorage.getItem("a_share_admin_pin") || "";
  } catch {
    return "";
  }
}

export function setStoredAdminPin(pin: string): void {
  try {
    if (pin) window.sessionStorage.setItem("a_share_admin_pin", pin);
    else window.sessionStorage.removeItem("a_share_admin_pin");
  } catch {
    // ignore
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const pin = getStoredAdminPin();
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (pin) headers["X-Admin-Pin"] = pin;
  const res = await fetch(url, {
    ...init,
    headers: { ...headers, ...(init?.headers as Record<string, string> | undefined) },
  });
  if (!res.ok) {
    const text = await res.text();
    try {
      const j = JSON.parse(text);
      if (j?.detail) throw new Error(String(j.detail));
    } catch (err: any) {
      if (err instanceof Error && err.message && !text.startsWith("{")) throw err;
      if (err instanceof Error && text.startsWith("{")) throw err;
    }
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json();
}

export const api = {
  getAuthStatus: () => req<{ share_mode: boolean; is_admin: boolean }>("/api/auth/status"),
  verifyAdminPin: (pin: string) =>
    req<{ ok: boolean; is_admin: boolean }>("/api/auth/verify", { method: "POST", body: JSON.stringify({ pin }) }),
  getOverview: () => req<MarketOverview>("/api/market/overview"),
  refreshMarket: () => req<{ ok: boolean; overview: MarketOverview }>("/api/market/refresh", { method: "POST" }),
  searchStocks: (q: string) =>
    req<{ items: Array<{ code: string; name: string; board: string; sector: string; price: number; change_pct: number }> }>(
      `/api/market/search?q=${encodeURIComponent(q)}`
    ),

  getLeaderboard: (params: { board?: string; rating?: string; strategy?: string; min_score?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.board) sp.set("board", params.board);
    if (params.rating) sp.set("rating", params.rating);
    if (params.strategy) sp.set("strategy", params.strategy);
    if (params.min_score !== undefined) sp.set("min_score", String(params.min_score));
    return req<{
      updated_at: string;
      market_temp: number;
      temp_label: string;
      position_advice: string;
      daily_reason_summary?: DailyReasonSummary;
      total: number;
      items: LeaderboardItem[];
    }>(`/api/leaderboard?${sp.toString()}`);
  },
  getLeaderboardHistory: () => req<{ items: LeaderboardSnapshotSummary[] }>("/api/leaderboard/history"),
  saveLeaderboardSnapshot: (snapshot_label = "每日快照") =>
    req<{ saved: boolean; id?: number; trade_date?: string; snapshot_label?: string; count?: number }>(
      "/api/leaderboard/snapshot",
      { method: "POST", body: JSON.stringify({ snapshot_label }) }
    ),
  getLeaderboardSnapshotDetail: (id: number) => req<LeaderboardSnapshotDetail>(`/api/leaderboard/history/${id}`),
  deleteLeaderboardSnapshot: (id: number) => req<{ ok: boolean }>(`/api/leaderboard/history/${id}`, { method: "DELETE" }),
  compareLeaderboardSnapshots: (id_a: number, id_b: number) =>
    req<LeaderboardCompareResult>(`/api/leaderboard/compare?id_a=${id_a}&id_b=${id_b}`),

  getAnomalies: (params: { anomaly_type?: string; mainline_only?: boolean; exclude_mine?: boolean; board?: string } = {}) => {
    const sp = new URLSearchParams();
    if (params.anomaly_type) sp.set("anomaly_type", params.anomaly_type);
    if (params.mainline_only !== undefined) sp.set("mainline_only", String(params.mainline_only));
    if (params.exclude_mine !== undefined) sp.set("exclude_mine", String(params.exclude_mine));
    if (params.board) sp.set("board", params.board);
    return req<{ items: AnomalyItem[] }>(`/api/radar/anomalies?${sp.toString()}`);
  },

  getStrategyConfigs: () => req<Record<string, StrategyConfig>>("/api/strategies"),
  getStrategyPicks: (stype: string, minScore = 70, board = "全部") =>
    req<{ strategy: string; total: number; items: StrategyPick[] }>(
      `/api/strategies/${stype}/picks?min_score=${minScore}&board=${encodeURIComponent(board)}`
    ),
  updateStrategyConfig: (stype: string, weights: Record<string, number>, filters?: Record<string, any>) =>
    req<StrategyConfig>(`/api/strategies/${stype}/config`, {
      method: "PUT",
      body: JSON.stringify({ weights, filters }),
    }),

  getStockDetail: (code: string) => req<StockDetail>(`/api/stocks/${code}/detail`),
  getStockKlinePeriod: (code: string, period: "day" | "week" | "month") =>
    req<{
      code: string;
      period: string;
      klines: Array<{ date: string; open: number; close: number; high: number; low: number; volume: number; change_pct: number }>;
      indicators: TechnicalIndicators;
    }>(`/api/stocks/${code}/kline?period=${period}`),
  getAllSectors: () =>
    req<{ updated_at: string; industries: SectorItem[]; concepts: SectorItem[]; regions: SectorItem[] }>("/api/sectors"),

  getAnnouncements: (sentiment = "all") =>
    req<{ items: AnnouncementItem[] }>(`/api/announcements?sentiment=${encodeURIComponent(sentiment)}`),
  refreshAnnouncements: () => req<{ ok: boolean; inserted: number }>("/api/announcements/refresh", { method: "POST" }),

  getGlobalNews: (params: { region?: string; category?: string; importance_min?: number; q?: string; limit?: number } = {}) => {
    const sp = new URLSearchParams();
    if (params.region) sp.set("region", params.region);
    if (params.category) sp.set("category", params.category);
    if (params.importance_min !== undefined) sp.set("importance_min", String(params.importance_min));
    if (params.q) sp.set("q", params.q);
    if (params.limit) sp.set("limit", String(params.limit));
    return req<GlobalNewsResponse>(`/api/news/global?${sp.toString()}`);
  },
  refreshGlobalNews: () => req<{ ok: boolean; inserted: number }>("/api/news/global/refresh", { method: "POST" }),
  getKeywords: () => req<{ items: KeywordRule[] }>("/api/rules/keywords"),
  addKeyword: (keyword: string, category: string, weight: number) =>
    req<KeywordRule>("/api/rules/keywords", {
      method: "POST",
      body: JSON.stringify({ keyword, category, weight }),
    }),
  deleteKeyword: (id: number) => req<{ ok: boolean }>(`/api/rules/keywords/${id}`, { method: "DELETE" }),
  testKeywordRules: (text: string) =>
    req<{ score: number; sentiment: string; is_mine_alert: boolean; matched_keywords: string[] }>("/api/rules/test", {
      method: "POST",
      body: JSON.stringify({ text }),
    }),

  getLhb: (level = "all") => req<{ trade_date: string; items: LhbItem[] }>(`/api/lhb?level=${encodeURIComponent(level)}`),
  refreshLhb: () => req<{ trade_date: string; count: number }>("/api/lhb/refresh", { method: "POST" }),

  getTracking: () => req<any>("/api/tracking"),
  recordTrackingNow: () => req<{ ok: boolean; recorded: number }>("/api/tracking/record-now", { method: "POST" }),
  runBacktest: (body: { strategy: string; hold_days: number; stop_loss_pct: number; take_profit_pct: number; sample_size: number }) =>
    req<any>("/api/backtest/run", { method: "POST", body: JSON.stringify(body) }),

  getPaperPortfolio: () => req<PaperPortfolio>("/api/paper/portfolio"),
  configPaperAccount: (body: { initial_cash?: number; reset_account?: boolean; t_plus_1_enabled?: boolean }) =>
    req<{ ok: boolean; initial_cash: number; reset: boolean; t_plus_1_enabled: boolean }>("/api/paper/account/config", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  paperBuy: (body: {
    code: string;
    amount?: number;
    shares?: number;
    stop_loss_price?: number | null;
    take_profit_price?: number | null;
    note?: string;
  }) => req<any>("/api/paper/buy", { method: "POST", body: JSON.stringify(body) }),
  paperSell: (body: { code: string; shares?: number; ratio?: number; note?: string }) =>
    req<any>("/api/paper/sell", { method: "POST", body: JSON.stringify(body) }),

  getWatchlist: () => req<{ items: WatchlistItem[] }>("/api/watchlist"),
  addWatchlist: (code: string, name = "", note = "") =>
    req<{ ok: boolean }>("/api/watchlist", { method: "POST", body: JSON.stringify({ code, name, note }) }),
  updateWatchlistAlert: (
    code: string,
    patch: {
      note?: string;
      alert_high_price?: number | null;
      alert_low_price?: number | null;
      alert_change_pct?: number | null;
      alert_enabled?: boolean;
    }
  ) => req<{ ok: boolean }>(`/api/watchlist/${code}/alert`, { method: "PUT", body: JSON.stringify(patch) }),
  removeWatchlist: (code: string) => req<{ ok: boolean }>(`/api/watchlist/${code}`, { method: "DELETE" }),

  runConditionValidator: (body: {
    conditions: Record<string, any>;
    hold_days: number;
    stop_loss_pct: number;
    take_profit_pct: number;
    sample_size: number;
  }) => req<any>("/api/validator/run", { method: "POST", body: JSON.stringify(body) }),

  getReviews: () => req<{ items: DailyReviewItem[] }>("/api/reviews"),
  getReviewAutoSummary: () =>
    req<{ trade_date: string; market_temp: number; market_summary: string; focus_codes: string[] }>(
      "/api/reviews/auto-summary"
    ),
  saveReview: (body: DailyReviewItem) =>
    req<{ ok: boolean; trade_date: string }>("/api/reviews", { method: "POST", body: JSON.stringify(body) }),
  deleteReview: (tradeDate: string) => req<{ ok: boolean }>(`/api/reviews/${tradeDate}`, { method: "DELETE" }),

  getSettings: () => req<AppSettings>("/api/settings"),
  updateSettings: (patch: Partial<AppSettings>) =>
    req<AppSettings>("/api/settings", { method: "PUT", body: JSON.stringify(patch) }),
  testWeCom: (webhook_url?: string) =>
    req<{ ok: boolean; message: string }>("/api/settings/test-wecom", {
      method: "POST",
      body: JSON.stringify({ webhook_url }),
    }),
};

export function pctClass(val: number | null | undefined): string {
  if (val === null || val === undefined || val === 0) return "text-slate-400";
  return val > 0 ? "text-red-400" : "text-emerald-400";
}

export function fmtPct(val: number | null | undefined): string {
  if (val === null || val === undefined) return "--";
  return `${val > 0 ? "+" : ""}${val.toFixed(2)}%`;
}

export function fmtWan(val: number): string {
  if (Math.abs(val) >= 10000) {
    return `${val > 0 ? "+" : ""}${(val / 10000).toFixed(2)}亿`;
  }
  return `${val > 0 ? "+" : ""}${val.toFixed(0)}万`;
}
