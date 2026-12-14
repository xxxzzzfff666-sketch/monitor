import { Fragment, useEffect, useState } from "react";
import {
  Trophy,
  Star,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
  Calendar,
  GitCompare,
  Save,
  Trash2,
  ArrowUpRight,
  ArrowDownRight,
  Brain,
  ChevronDown,
  ChevronUp,
  ShoppingCart,
} from "lucide-react";
import { api, fmtPct, fmtWan, pctClass } from "../api";
import type {
  DailyReasonSummary,
  LeaderboardCompareResult,
  LeaderboardItem,
  LeaderboardSnapshotDetail,
  LeaderboardSnapshotSummary,
  PaperOrderPreset,
} from "../types";
import { DailyReasonSummaryPanel, StockReasonAnalysisPanel } from "../components/ReasonAnalysisCard";

interface Props {
  onSelectStock: (code: string) => void;
  watchlistCodes: Set<string>;
  onToggleWatchlist: (code: string, name: string) => void;
  refreshTick: number;
  onToast: (msg: string) => void;
  onOpenPaperOrder: (preset: PaperOrderPreset) => void;
}

const BOARDS = ["全部", "沪主板", "深主板", "创业板", "科创板", "北交所"];
const RATINGS = ["全部", "强烈关注", "重点跟踪", "逢低观察"];
const STRATEGIES = ["全部", "A", "B", "C"];

export function LeaderboardPage({
  onSelectStock,
  watchlistCodes,
  onToggleWatchlist,
  refreshTick,
  onToast,
  onOpenPaperOrder,
}: Props) {
  const [viewMode, setViewMode] = useState<"live" | "history" | "compare">("live");

  // Live view state
  const [board, setBoard] = useState("全部");
  const [rating, setRating] = useState("全部");
  const [strategy, setStrategy] = useState("全部");
  const [minScore, setMinScore] = useState(72);
  const [data, setData] = useState<{
    updated_at: string;
    market_temp: number;
    temp_label: string;
    position_advice: string;
    daily_reason_summary?: DailyReasonSummary;
    items: LeaderboardItem[];
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [expandedLiveCode, setExpandedLiveCode] = useState<string | null>(null);
  const [expandedHistCode, setExpandedHistCode] = useState<string | null>(null);

  // Snapshot save state
  const [snapLabel, setSnapLabel] = useState("盘中快照");
  const [savingSnap, setSavingSnap] = useState(false);

  // History view state
  const [historyList, setHistoryList] = useState<LeaderboardSnapshotSummary[]>([]);
  const [selectedSnapId, setSelectedSnapId] = useState<number | null>(null);
  const [snapDetail, setSnapDetail] = useState<LeaderboardSnapshotDetail | null>(null);

  // Compare view state
  const [compareIdA, setCompareIdA] = useState<number | null>(null);
  const [compareIdB, setCompareIdB] = useState<number | null>(null);
  const [compareRes, setCompareRes] = useState<LeaderboardCompareResult | null>(null);
  const [compareTab, setCompareTab] = useState<"retained" | "new" | "dropped">("retained");

  const loadLive = async () => {
    setLoading(true);
    try {
      const res = await api.getLeaderboard({ board, rating, strategy, min_score: minScore });
      setData(res);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  const loadHistory = async () => {
    try {
      const res = await api.getLeaderboardHistory();
      const list = res.items || [];
      setHistoryList(list);
      if (list.length > 0 && (selectedSnapId === null || !list.some((x) => x.id === selectedSnapId))) {
        setSelectedSnapId(list[0].id);
      }
      if (list.length >= 2) {
        if (compareIdB === null || !list.some((x) => x.id === compareIdB)) setCompareIdB(list[0].id);
        if (compareIdA === null || !list.some((x) => x.id === compareIdA)) setCompareIdA(list[1].id);
      } else if (list.length === 1) {
        setCompareIdA(list[0].id);
        setCompareIdB(list[0].id);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadLive();
  }, [board, rating, strategy, minScore, refreshTick]);

  useEffect(() => {
    loadHistory();
  }, [viewMode, refreshTick]);

  useEffect(() => {
    if (viewMode === "history" && selectedSnapId !== null) {
      api
        .getLeaderboardSnapshotDetail(selectedSnapId)
        .then((res) => setSnapDetail(res))
        .catch(() => setSnapDetail(null));
    }
  }, [viewMode, selectedSnapId, refreshTick]);

  useEffect(() => {
    if (viewMode === "compare" && compareIdA !== null && compareIdB !== null) {
      api
        .compareLeaderboardSnapshots(compareIdA, compareIdB)
        .then((res) => setCompareRes(res))
        .catch(() => setCompareRes(null));
    }
  }, [viewMode, compareIdA, compareIdB]);

  const handleSaveSnapshot = async () => {
    setSavingSnap(true);
    try {
      const label = snapLabel.trim() || "手动快照";
      const res = await api.saveLeaderboardSnapshot(label);
      if (res.saved) {
        onToast(`已保存榜单快照：${res.trade_date} [${res.snapshot_label}]（共 ${res.count} 只）`);
        await loadHistory();
      } else {
        onToast("当前排行榜为空，暂无法保存");
      }
    } catch (e: any) {
      onToast(`保存失败：${e.message}`);
    } finally {
      setSavingSnap(false);
    }
  };

  const handleDeleteSnapshot = async (id: number, label: string) => {
    await api.deleteLeaderboardSnapshot(id);
    onToast(`已删除历史快照：${label}`);
    if (selectedSnapId === id) {
      setSelectedSnapId(null);
      setSnapDetail(null);
    }
    await loadHistory();
  };

  const items = data?.items || [];

  return (
    <div className="space-y-4">
      {/* Header + 3-Mode Switcher */}
      <div className="bg-slate-900 border border-amber-500/30 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <Trophy className="w-5 h-5 text-amber-400" />
              <h1 className="font-bold text-base">股票短线推荐购买排行榜（每日自动留档 · 支持跨日对比）</h1>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              系统每个交易日自动保存当日排行榜（含尾盘快照），支持随时回看历史榜单的上榜至今真实盈亏，以及任意两天对比分析。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="text"
              value={snapLabel}
              onChange={(e) => setSnapLabel(e.target.value)}
              placeholder="快照标签 (如 早盘/尾盘)"
              className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 w-36 text-slate-200 focus:outline-none focus:border-amber-500"
            />
            <button
              onClick={handleSaveSnapshot}
              disabled={savingSnap}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold disabled:opacity-50"
            >
              <Save className="w-3.5 h-3.5" />
              {savingSnap ? "保存中..." : "保存当前快照"}
            </button>
          </div>
        </div>

        {/* Mode Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 text-xs">
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => setViewMode("live")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium transition ${
                viewMode === "live"
                  ? "bg-blue-600 text-white"
                  : "bg-slate-950 border border-slate-800 text-slate-300 hover:border-slate-600"
              }`}
            >
              <Trophy className="w-3.5 h-3.5" />
              今日实时排行榜
            </button>
            <button
              onClick={() => setViewMode("history")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium transition ${
                viewMode === "history"
                  ? "bg-blue-600 text-white"
                  : "bg-slate-950 border border-slate-800 text-slate-300 hover:border-slate-600"
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              每日历史榜单回看
              <span className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-[11px]">{historyList.length}</span>
            </button>
            <button
              onClick={() => setViewMode("compare")}
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-medium transition ${
                viewMode === "compare"
                  ? "bg-blue-600 text-white"
                  : "bg-slate-950 border border-slate-800 text-slate-300 hover:border-slate-600"
              }`}
            >
              <GitCompare className="w-3.5 h-3.5" />
              多日榜单对比分析
            </button>
          </div>

          {data && (
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
                大盘温度 <strong className="text-red-400 font-mono">{data.market_temp}°</strong> ({data.temp_label})
              </span>
              {viewMode === "live" && (
                <button
                  onClick={loadLive}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                  刷新
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ================= VIEW 1: LIVE LEADERBOARD ================= */}
      {viewMode === "live" && (
        <>
          <DailyReasonSummaryPanel
            summary={data?.daily_reason_summary}
            title="今日短线推荐购买原因总览分析（全市场归因）"
          />

          {items.length >= 3 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {items.slice(0, 3).map((it, idx) => (
                <div
                  key={it.code}
                  onClick={() => onSelectStock(it.code)}
                  className={`p-4 rounded-xl bg-slate-900 border cursor-pointer transition space-y-3 ${
                    idx === 0
                      ? "border-amber-500/60 shadow-lg shadow-amber-500/5"
                      : idx === 1
                        ? "border-slate-500/60"
                        : "border-amber-700/60"
                  }`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center font-mono font-bold text-sm ${
                          idx === 0
                            ? "bg-amber-400 text-slate-950"
                            : idx === 1
                              ? "bg-slate-300 text-slate-950"
                              : "bg-amber-700 text-white"
                        }`}
                      >
                        #{it.rank}
                      </div>
                      <div>
                        <div className="font-bold text-base">
                          {it.name} <span className="font-mono text-xs text-slate-400">{it.code}</span>
                        </div>
                        <div className="text-xs text-slate-400">
                          {it.board} · {it.sector}
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-xl font-bold font-mono text-red-400">{it.buy_score}</div>
                      <div className="text-xs px-2 py-0.5 rounded bg-red-500/15 text-red-300">{it.buy_rating}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono bg-slate-950 rounded-lg p-2 border border-slate-800">
                    <div>
                      <div className="text-slate-400">现价/涨幅</div>
                      <div className={`font-bold ${pctClass(it.change_pct)}`}>{it.price.toFixed(2)}</div>
                      <div className={pctClass(it.change_pct)}>{fmtPct(it.change_pct)}</div>
                    </div>
                    <div>
                      <div className="text-slate-400">主力净流</div>
                      <div className={`font-bold ${pctClass(it.main_net_wan)}`}>{fmtWan(it.main_net_wan)}</div>
                      <div className="text-slate-400">占 {it.main_net_pct}%</div>
                    </div>
                    <div>
                      <div className="text-slate-400">盈亏比参考</div>
                      <div className="font-bold text-amber-300">{it.expected_rr} : 1</div>
                      <div className="text-slate-400">策略 {it.matched_strategies.join("+")}</div>
                    </div>
                  </div>

                  <div className="text-xs space-y-1">
                    <div className="flex justify-between text-slate-300 font-mono">
                      <span>买点区间: {it.entry_zone}</span>
                      <span className="text-emerald-400">止损: {it.stop_loss.toFixed(2)}</span>
                    </div>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {it.reasons.slice(0, 3).map((r, i) => (
                        <span key={i} className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">
                          {r}
                        </span>
                      ))}
                    </div>
                    {it.analysis?.headline && (
                      <div className="pt-1.5 mt-1 border-t border-slate-800/80 text-slate-300 leading-relaxed line-clamp-2">
                        <span className="text-blue-400 font-semibold">推荐原因：</span>
                        {it.analysis.headline}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-slate-400">板块：</span>
                {BOARDS.map((b) => (
                  <button
                    key={b}
                    onClick={() => setBoard(b)}
                    className={`px-2.5 py-1 rounded-lg border transition ${
                      board === b
                        ? "bg-blue-600 border-blue-500 text-white"
                        : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600"
                    }`}
                  >
                    {b}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={rating}
                  onChange={(e) => setRating(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-slate-200"
                >
                  {RATINGS.map((r) => (
                    <option key={r} value={r}>
                      推荐等级：{r}
                    </option>
                  ))}
                </select>

                <select
                  value={strategy}
                  onChange={(e) => setStrategy(e.target.value)}
                  className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-slate-200"
                >
                  {STRATEGIES.map((s) => (
                    <option key={s} value={s}>
                      策略过滤：{s === "全部" ? "A/B/C 全部" : `策略 ${s}`}
                    </option>
                  ))}
                </select>

                <label className="flex items-center gap-2">
                  <span className="text-slate-400">最低分</span>
                  <input
                    type="range"
                    min={60}
                    max={92}
                    value={minScore}
                    onChange={(e) => setMinScore(Number(e.target.value))}
                    className="w-24 accent-blue-500"
                  />
                  <span className="font-mono font-bold text-amber-300">{minScore}</span>
                </label>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2.5 w-12">排名</th>
                    <th className="py-2.5">股票 / 板块</th>
                    <th className="py-2.5 text-right">现价 / 涨幅</th>
                    <th className="py-2.5 text-right">主力净流 / 占比</th>
                    <th className="py-2.5 text-right">参考买点 / 目标 / 止损</th>
                    <th className="py-2.5">策略共振与入选依据</th>
                    <th className="py-2.5 text-right">推荐分 / 等级</th>
                    <th className="py-2.5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-500">
                        当前筛选条件下暂无上榜标的，可尝试降低最低评分或切换板块
                      </td>
                    </tr>
                  ) : (
                    items.map((it) => {
                      const inWatch = watchlistCodes.has(it.code);
                      const isExpanded = expandedLiveCode === it.code;
                      return (
                        <Fragment key={it.code}>
                          <tr
                            onClick={() => onSelectStock(it.code)}
                            className="hover:bg-slate-800/40 cursor-pointer"
                          >
                            <td className="py-3 font-mono font-bold text-sm">
                              <span className={it.rank <= 3 ? "text-amber-400" : "text-slate-400"}>#{it.rank}</span>
                            </td>
                            <td className="py-3">
                              <div className="font-semibold text-sm">
                                {it.name} <span className="font-mono text-xs text-slate-400">{it.code}</span>
                              </div>
                              <div className="text-slate-400">
                                {it.board} · {it.sector} · 换手 {it.turnover}%
                              </div>
                            </td>
                            <td className="py-3 text-right font-mono">
                              <div className="font-semibold text-sm">{it.price.toFixed(2)}</div>
                              <div className={pctClass(it.change_pct)}>{fmtPct(it.change_pct)}</div>
                            </td>
                            <td className="py-3 text-right font-mono">
                              <div className={`font-semibold ${pctClass(it.main_net_wan)}`}>{fmtWan(it.main_net_wan)}</div>
                              <div className="text-slate-400">占比 {it.main_net_pct}%</div>
                            </td>
                            <td className="py-3 text-right font-mono">
                              <div>买点 {it.entry_zone}</div>
                              <div className="text-slate-400">
                                目标 <span className="text-red-400">{it.target_price.toFixed(2)}</span> · 止损{" "}
                                <span className="text-emerald-400">{it.stop_loss.toFixed(2)}</span>
                              </div>
                            </td>
                            <td className="py-3">
                              <div className="flex flex-wrap items-center gap-1">
                                <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-semibold">
                                  策略 {it.matched_strategies.join("+")}
                                </span>
                                {it.mine_status === "pass" ? (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                                    <ShieldCheck className="w-3 h-3" /> 排雷通过
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                                    <AlertTriangle className="w-3 h-3" /> 警示
                                  </span>
                                )}
                                {it.reasons.slice(0, 2).map((r, i) => (
                                  <span key={i} className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300">
                                    {r}
                                  </span>
                                ))}
                              </div>
                            </td>
                            <td className="py-3 text-right">
                              <div className="font-mono font-bold text-base text-red-400">{it.buy_score}</div>
                              <div className="text-[11px] text-amber-300">{it.buy_rating}</div>
                            </td>
                            <td className="py-3 text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  onClick={() =>
                                    onOpenPaperOrder({
                                      side: "BUY",
                                      code: it.code,
                                      name: it.name,
                                      price: it.price,
                                      stopLoss: it.stop_loss,
                                      takeProfit: it.target_price,
                                      note: `排行榜#${it.rank}(${it.buy_score}分)`,
                                    })
                                  }
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-600/20 border border-red-500/40 text-red-300 hover:bg-red-600 hover:text-white text-xs transition"
                                  title="使用虚拟资金模拟买入"
                                >
                                  <ShoppingCart className="w-3 h-3" />
                                  模拟买
                                </button>
                                <button
                                  onClick={() => setExpandedLiveCode(isExpanded ? null : it.code)}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs transition ${
                                    isExpanded
                                      ? "border-blue-500 bg-blue-600/20 text-blue-300"
                                      : "border-slate-700 bg-slate-950 text-blue-300 hover:border-blue-500"
                                  }`}
                                  title="展开/收起推荐原因深度分析"
                                >
                                  <Brain className="w-3 h-3" />
                                  原因
                                  {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                </button>
                                <button
                                  onClick={() => onToggleWatchlist(it.code, it.name)}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs ${
                                    inWatch
                                      ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                                      : "border-slate-700 bg-slate-950 hover:border-blue-500"
                                  }`}
                                >
                                  <Star className="w-3 h-3" />
                                </button>
                              </div>
                            </td>
                          </tr>
                          {isExpanded && it.analysis && (
                            <tr className="bg-slate-950/60">
                              <td colSpan={8} className="p-3">
                                <StockReasonAnalysisPanel analysis={it.analysis} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ================= VIEW 2: DAILY HISTORY REVIEW ================= */}
      {viewMode === "history" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Left: Saved Snapshots List */}
          <div className="xl:col-span-4 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-sm">已保存的每日榜单快照 ({historyList.length})</h2>
              <span className="text-xs text-slate-400">SQLite 永久留档</span>
            </div>
            <div className="space-y-2 max-h-[680px] overflow-y-auto pr-1">
              {historyList.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  暂无历史快照，点击右上角「保存当前快照」即可立即留档
                </div>
              ) : (
                historyList.map((s) => {
                  const active = selectedSnapId === s.id;
                  return (
                    <div
                      key={s.id}
                      onClick={() => setSelectedSnapId(s.id)}
                      className={`p-3 rounded-xl border cursor-pointer transition space-y-1.5 text-xs ${
                        active
                          ? "bg-slate-800/80 border-blue-500 ring-1 ring-blue-500/30"
                          : "bg-slate-950 border-slate-800 hover:border-slate-600"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-sm">{s.trade_date}</span>
                          <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300">{s.snapshot_label}</span>
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSnapshot(s.id, `${s.trade_date} ${s.snapshot_label}`);
                          }}
                          className="text-slate-500 hover:text-red-400 p-0.5"
                          title="删除该快照"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between text-slate-400 font-mono">
                        <span>温度 {s.market_temp}° · {s.total_stocks}只</span>
                        <span>
                          至今均收益{" "}
                          <strong className={pctClass(s.performance.avg_since_pct)}>
                            {fmtPct(s.performance.avg_since_pct)}
                          </strong>
                        </span>
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-400">
                        <span className="truncate">Top3: {s.top3.map((x) => x.name).join(" / ")}</span>
                        <span className="shrink-0 font-mono text-amber-300">胜率 {s.performance.win_rate}%</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Selected Snapshot Detail with Live Performance Tracking */}
          <div className="xl:col-span-8 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
            {!snapDetail ? (
              <div className="py-16 text-center text-xs text-slate-500">请从左侧选择一条历史榜单快照进行回看与复盘</div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800">
                  <div>
                    <h2 className="font-bold text-base">
                      {snapDetail.trade_date} · {snapDetail.snapshot_label}
                    </h2>
                    <div className="text-xs text-slate-400">
                      保存时间：{snapDetail.saved_at} · 当时大盘温度 {snapDetail.market_temp}° ({snapDetail.temp_label})
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-center text-xs font-mono">
                    <div className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800">
                      <div className="text-slate-400">上榜至今胜率</div>
                      <div className="font-bold text-amber-300 text-sm">{snapDetail.performance.win_rate}%</div>
                    </div>
                    <div className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800">
                      <div className="text-slate-400">平均涨跌幅</div>
                      <div className={`font-bold text-sm ${pctClass(snapDetail.performance.avg_since_pct)}`}>
                        {fmtPct(snapDetail.performance.avg_since_pct)}
                      </div>
                    </div>
                    <div className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800">
                      <div className="text-slate-400">至今最强股</div>
                      <div className="font-bold text-red-400 text-sm truncate max-w-[110px]">
                        {snapDetail.performance.best_stock
                          ? `${snapDetail.performance.best_stock.name} ${fmtPct(snapDetail.performance.best_stock.since_pct)}`
                          : "--"}
                      </div>
                    </div>
                  </div>
                </div>

                <DailyReasonSummaryPanel
                  summary={snapDetail.daily_reason_summary}
                  title={`${snapDetail.trade_date} [${snapDetail.snapshot_label}] 推荐原因总览复盘`}
                />

                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="py-2">当时排名</th>
                        <th className="py-2">股票 / 板块</th>
                        <th className="py-2 text-right">上榜价 / 涨幅</th>
                        <th className="py-2 text-right">当前最新价</th>
                        <th className="py-2 text-right">上榜至今盈亏</th>
                        <th className="py-2 text-right">当时评分 / 策略</th>
                        <th className="py-2 text-right">当时推荐原因</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {snapDetail.items.map((it) => {
                        const isExp = expandedHistCode === `${snapDetail.id}-${it.code}`;
                        return (
                          <Fragment key={it.code}>
                            <tr
                              onClick={() => onSelectStock(it.code)}
                              className="hover:bg-slate-800/40 cursor-pointer"
                            >
                              <td className="py-2.5 font-mono font-bold text-slate-400">#{it.rank}</td>
                              <td className="py-2.5">
                                <div className="font-semibold">
                                  {it.name} <span className="font-mono text-slate-400">{it.code}</span>
                                </div>
                                <div className="text-slate-400">
                                  {it.board} · {it.sector}
                                </div>
                              </td>
                              <td className="py-2.5 text-right font-mono">
                                <div>{it.price.toFixed(2)}</div>
                                <div className={pctClass(it.change_pct)}>{fmtPct(it.change_pct)}</div>
                              </td>
                              <td className="py-2.5 text-right font-mono">
                                {it.current_price !== null ? it.current_price.toFixed(2) : "--"}
                              </td>
                              <td className={`py-2.5 text-right font-mono font-bold text-sm ${pctClass(it.since_pct)}`}>
                                {fmtPct(it.since_pct)}
                              </td>
                              <td className="py-2.5 text-right font-mono">
                                <span className="text-red-400 font-bold">{it.buy_score}分</span>{" "}
                                <span className="text-slate-400">({it.matched_strategies.join("+")})</span>
                              </td>
                              <td className="py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                                <button
                                  onClick={() =>
                                    setExpandedHistCode(isExp ? null : `${snapDetail.id}-${it.code}`)
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs ${
                                    isExp
                                      ? "border-blue-500 bg-blue-600/20 text-blue-300"
                                      : "border-slate-700 bg-slate-950 text-blue-300 hover:border-blue-500"
                                  }`}
                                >
                                  <Brain className="w-3 h-3" />
                                  查看原因
                                  {isExp ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                </button>
                              </td>
                            </tr>
                            {isExp && it.analysis && (
                              <tr className="bg-slate-950/60">
                                <td colSpan={7} className="p-3">
                                  <StockReasonAnalysisPanel analysis={it.analysis} />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ================= VIEW 3: MULTI-DAY COMPARISON ================= */}
      {viewMode === "compare" && (
        <div className="space-y-4">
          {/* Selector Bar */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2">
                <span className="text-slate-400 font-medium">基准快照 (A·较早)：</span>
                <select
                  value={compareIdA ?? ""}
                  onChange={(e) => setCompareIdA(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
                >
                  {historyList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.trade_date} · {s.snapshot_label} (温度{s.market_temp}°)
                    </option>
                  ))}
                </select>
              </label>

              <span className="text-slate-500 font-bold">VS</span>

              <label className="flex items-center gap-2">
                <span className="text-slate-400 font-medium">对比快照 (B·较新)：</span>
                <select
                  value={compareIdB ?? ""}
                  onChange={(e) => setCompareIdB(Number(e.target.value))}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
                >
                  {historyList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.trade_date} · {s.snapshot_label} (温度{s.market_temp}°)
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {historyList.length < 2 && (
              <span className="text-amber-300">
                提示：目前仅有 {historyList.length} 条快照；明日起系统每天自动留档，或可先手动保存一条不同标签快照体验对比。
              </span>
            )}
          </div>

          {compareRes && (
            <>
              {/* Summary KPI Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
                <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400">大盘情绪变化</div>
                  <div className="text-base font-bold font-mono mt-1">
                    {compareRes.snapshot_a.market_temp}° → {compareRes.snapshot_b.market_temp}°
                  </div>
                  <div className={`font-mono ${pctClass(compareRes.summary.temp_delta)}`}>
                    {compareRes.summary.temp_delta > 0 ? "+" : ""}
                    {compareRes.summary.temp_delta}°
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400">榜单延续度（主线持续性）</div>
                  <div className="text-lg font-bold font-mono text-amber-300 mt-1">
                    {compareRes.summary.continuity_pct}%
                  </div>
                  <div className="text-slate-400">高=主线延续 · 低=快速轮动</div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-900 border border-red-500/30">
                  <div className="text-slate-400">持续霸榜（连续上榜）</div>
                  <div className="text-lg font-bold font-mono text-red-400 mt-1">
                    {compareRes.summary.retained_count} 只
                  </div>
                  <div className="text-slate-400">资金持续聚焦核心</div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-900 border border-blue-500/30">
                  <div className="text-slate-400">新晋上榜（新热点）</div>
                  <div className="text-lg font-bold font-mono text-blue-400 mt-1">
                    {compareRes.summary.new_count} 只
                  </div>
                  <div className="text-slate-400">对比日新进入榜单</div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-slate-400">跌出榜单（轮动退潮）</div>
                  <div className="text-lg font-bold font-mono text-emerald-400 mt-1">
                    {compareRes.summary.dropped_count} 只
                  </div>
                  <div className="text-slate-400">基准日上榜但对比日未入选</div>
                </div>
              </div>

              {/* Sector Shift Pill Bar */}
              {compareRes.sector_shifts.length > 0 && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2.5 text-xs">
                  <div className="font-semibold text-sm">主线行业席位迁移（A → B 上榜家数增减）</div>
                  <div className="flex flex-wrap gap-2">
                    {compareRes.sector_shifts.map((sec) => (
                      <span
                        key={sec.sector}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono ${
                          sec.delta > 0
                            ? "bg-red-500/15 border-red-500/40 text-red-300"
                            : sec.delta < 0
                              ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                              : "bg-slate-950 border-slate-800 text-slate-300"
                        }`}
                      >
                        <span>{sec.sector}</span>
                        <span>
                          {sec.count_a}→{sec.count_b} ({sec.delta > 0 ? `+${sec.delta}` : sec.delta})
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Comparison Detail Tables */}
              <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap gap-2 text-xs pb-2 border-b border-slate-800">
                  <button
                    onClick={() => setCompareTab("retained")}
                    className={`px-3 py-1.5 rounded-lg font-medium ${
                      compareTab === "retained" ? "bg-red-600 text-white" : "bg-slate-950 border border-slate-800 text-slate-300"
                    }`}
                  >
                    🔥 持续霸榜 ({compareRes.retained.length})
                  </button>
                  <button
                    onClick={() => setCompareTab("new")}
                    className={`px-3 py-1.5 rounded-lg font-medium ${
                      compareTab === "new" ? "bg-blue-600 text-white" : "bg-slate-950 border border-slate-800 text-slate-300"
                    }`}
                  >
                    🆕 新晋上榜 ({compareRes.new_entries.length})
                  </button>
                  <button
                    onClick={() => setCompareTab("dropped")}
                    className={`px-3 py-1.5 rounded-lg font-medium ${
                      compareTab === "dropped" ? "bg-slate-700 text-white" : "bg-slate-950 border border-slate-800 text-slate-300"
                    }`}
                  >
                    📤 跌出榜单 ({compareRes.dropped.length})
                  </button>
                </div>

                {compareTab === "retained" && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="py-2">股票 / 板块</th>
                          <th className="py-2 text-right">排名变化 (A → B)</th>
                          <th className="py-2 text-right">评分变化 (A → B)</th>
                          <th className="py-2 text-right">价格变化 (A → B)</th>
                          <th className="py-2 text-right">区间涨跌幅</th>
                          <th className="py-2 text-right">对比日主力净流</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {compareRes.retained.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-slate-500">
                              两个快照之间暂无重叠股票（说明市场轮动切换较快）
                            </td>
                          </tr>
                        ) : (
                          compareRes.retained.map((r) => (
                            <tr
                              key={r.code}
                              onClick={() => onSelectStock(r.code)}
                              className="hover:bg-slate-800/40 cursor-pointer"
                            >
                              <td className="py-2.5">
                                <div className="font-semibold">
                                  {r.name} <span className="font-mono text-slate-400">{r.code}</span>
                                </div>
                                <div className="text-slate-400">
                                  {r.board} · {r.sector}
                                </div>
                              </td>
                              <td className="py-2.5 text-right font-mono">
                                #{r.rank_a} → <strong>#{r.rank_b}</strong>{" "}
                                {r.rank_delta > 0 ? (
                                  <span className="inline-flex items-center text-red-400">
                                    <ArrowUpRight className="w-3 h-3" />+{r.rank_delta}
                                  </span>
                                ) : r.rank_delta < 0 ? (
                                  <span className="inline-flex items-center text-emerald-400">
                                    <ArrowDownRight className="w-3 h-3" />
                                    {r.rank_delta}
                                  </span>
                                ) : (
                                  <span className="text-slate-500">持平</span>
                                )}
                              </td>
                              <td className="py-2.5 text-right font-mono">
                                {r.score_a} → <strong>{r.score_b}</strong>{" "}
                                <span className={pctClass(r.score_delta)}>
                                  ({r.score_delta > 0 ? `+${r.score_delta}` : r.score_delta})
                                </span>
                              </td>
                              <td className="py-2.5 text-right font-mono">
                                {r.price_a.toFixed(2)} → {r.price_b.toFixed(2)}
                              </td>
                              <td className={`py-2.5 text-right font-mono font-bold ${pctClass(r.interval_pct)}`}>
                                {fmtPct(r.interval_pct)}
                              </td>
                              <td className={`py-2.5 text-right font-mono ${pctClass(r.main_net_wan_b)}`}>
                                {fmtWan(r.main_net_wan_b)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}

                {compareTab === "new" && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="py-2">新晋排名</th>
                          <th className="py-2">股票 / 板块</th>
                          <th className="py-2 text-right">上榜价 / 涨幅</th>
                          <th className="py-2 text-right">主力净流</th>
                          <th className="py-2 text-right">推荐分 / 策略</th>
                          <th className="py-2 text-right">至今盈亏</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {compareRes.new_entries.map((it) => (
                          <tr
                            key={it.code}
                            onClick={() => onSelectStock(it.code)}
                            className="hover:bg-slate-800/40 cursor-pointer"
                          >
                            <td className="py-2.5 font-mono font-bold text-blue-400">#{it.rank}</td>
                            <td className="py-2.5">
                              <div className="font-semibold">
                                {it.name} <span className="font-mono text-slate-400">{it.code}</span>
                              </div>
                              <div className="text-slate-400">
                                {it.board} · {it.sector}
                              </div>
                            </td>
                            <td className="py-2.5 text-right font-mono">
                              {it.price.toFixed(2)} <span className={pctClass(it.change_pct)}>{fmtPct(it.change_pct)}</span>
                            </td>
                            <td className={`py-2.5 text-right font-mono ${pctClass(it.main_net_wan)}`}>
                              {fmtWan(it.main_net_wan)}
                            </td>
                            <td className="py-2.5 text-right font-mono">
                              <span className="text-red-400 font-bold">{it.buy_score}分</span> ({it.matched_strategies.join("+")})
                            </td>
                            <td className={`py-2.5 text-right font-mono font-bold ${pctClass(it.since_pct)}`}>
                              {fmtPct(it.since_pct)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {compareTab === "dropped" && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="py-2">原排名(A)</th>
                          <th className="py-2">股票 / 板块</th>
                          <th className="py-2 text-right">原上榜价(A)</th>
                          <th className="py-2 text-right">当前最新价</th>
                          <th className="py-2 text-right">原上榜至今盈亏</th>
                          <th className="py-2 text-right">原评分</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {compareRes.dropped.map((it) => (
                          <tr
                            key={it.code}
                            onClick={() => onSelectStock(it.code)}
                            className="hover:bg-slate-800/40 cursor-pointer"
                          >
                            <td className="py-2.5 font-mono text-slate-400">#{it.rank}</td>
                            <td className="py-2.5">
                              <div className="font-semibold">
                                {it.name} <span className="font-mono text-slate-400">{it.code}</span>
                              </div>
                              <div className="text-slate-400">
                                {it.board} · {it.sector}
                              </div>
                            </td>
                            <td className="py-2.5 text-right font-mono">{it.price.toFixed(2)}</td>
                            <td className="py-2.5 text-right font-mono">
                              {it.current_price !== null ? it.current_price.toFixed(2) : "--"}
                            </td>
                            <td className={`py-2.5 text-right font-mono font-bold ${pctClass(it.since_pct)}`}>
                              {fmtPct(it.since_pct)}
                            </td>
                            <td className="py-2.5 text-right font-mono text-slate-300">{it.buy_score}分</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
