import { useEffect, useState } from "react";
import { X, Star, ShieldCheck, AlertTriangle, ShoppingCart, Repeat, ShieldAlert } from "lucide-react";
import { api, fmtPct, fmtWan, pctClass } from "../api";
import type { PaperOrderPreset, StockDetail, TechnicalIndicators } from "../types";
import { EChartBox } from "./EChartBox";
import { StockReasonAnalysisPanel } from "./ReasonAnalysisCard";

interface Props {
  code: string | null;
  onClose: () => void;
  inWatchlist: boolean;
  onToggleWatchlist: (code: string, name: string) => void;
  onOpenPaperOrder: (preset: PaperOrderPreset) => void;
}

export function StockDrawer({ code, onClose, inWatchlist, onToggleWatchlist, onOpenPaperOrder }: Props) {
  const [detail, setDetail] = useState<StockDetail | null>(null);
  const [loading, setLoading] = useState(false);

  const [period, setPeriod] = useState<"trend" | "day" | "week" | "month">("day");
  const [overlay, setOverlay] = useState<"ma" | "boll">("ma");
  const [subInd, setSubInd] = useState<"macd" | "kdj" | "rsi">("macd");

  const [periodBars, setPeriodBars] = useState<StockDetail["klines"]>([]);
  const [periodInd, setPeriodInd] = useState<TechnicalIndicators | null>(null);
  const [loadingPeriod, setLoadingPeriod] = useState(false);

  useEffect(() => {
    if (!code) {
      setDetail(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setPeriod("day");
    api
      .getStockDetail(code)
      .then((res) => {
        if (alive) {
          setDetail(res);
          setPeriodBars(res.klines || []);
          setPeriodInd(res.indicators || null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [code]);

  useEffect(() => {
    if (!code || !detail) return;
    if (period === "trend") return;
    if (period === "day") {
      setPeriodBars(detail.klines || []);
      setPeriodInd(detail.indicators || null);
      return;
    }
    let alive = true;
    setLoadingPeriod(true);
    api
      .getStockKlinePeriod(code, period)
      .then((res) => {
        if (alive) {
          setPeriodBars(res.klines || []);
          setPeriodInd(res.indicators || null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoadingPeriod(false);
      });
    return () => {
      alive = false;
    };
  }, [period, code]);

  if (!code) return null;

  // Intraday Trend Option
  const trendOption = detail?.trends?.length
    ? {
        backgroundColor: "transparent",
        tooltip: { trigger: "axis" as const },
        grid: { left: 48, right: 14, top: 18, bottom: 24 },
        xAxis: {
          type: "category" as const,
          data: detail.trends.map((t) => t.time),
          axisLabel: { color: "#94a3b8", fontSize: 10 },
          axisLine: { lineStyle: { color: "#334155" } },
        },
        yAxis: {
          type: "value" as const,
          scale: true,
          axisLabel: { color: "#94a3b8", fontSize: 10 },
          splitLine: { lineStyle: { color: "#1e293b" } },
        },
        series: [
          {
            name: "分时现价",
            type: "line" as const,
            showSymbol: false,
            data: detail.trends.map((t) => t.price),
            lineStyle: { color: "#ef4444", width: 2 },
          },
          {
            name: "均价线(VWAP)",
            type: "line" as const,
            showSymbol: false,
            data: detail.trends.map((t) => t.avg_price),
            lineStyle: { color: "#f59e0b", width: 1.4, type: "dashed" as const },
          },
        ],
      }
    : null;

  // Multi-period K-line + MA/BOLL Overlay Option
  const klineOption = periodBars.length
    ? {
        backgroundColor: "transparent",
        tooltip: { trigger: "axis" as const },
        legend: {
          top: 0,
          textStyle: { color: "#94a3b8", fontSize: 10 },
          itemWidth: 12,
          itemHeight: 6,
        },
        grid: { left: 48, right: 14, top: 26, bottom: 22 },
        xAxis: {
          type: "category" as const,
          data: periodBars.map((k) => (period === "month" ? k.date.slice(0, 7) : k.date.slice(5))),
          axisLabel: { color: "#94a3b8", fontSize: 10 },
          axisLine: { lineStyle: { color: "#334155" } },
        },
        yAxis: {
          type: "value" as const,
          scale: true,
          axisLabel: { color: "#94a3b8", fontSize: 10 },
          splitLine: { lineStyle: { color: "#1e293b" } },
        },
        series: [
          {
            name: period === "day" ? "日K" : period === "week" ? "周K" : "月K",
            type: "candlestick" as const,
            data: periodBars.map((k) => [k.open, k.close, k.low, k.high]),
            itemStyle: {
              color: "#ef4444",
              color0: "#10b981",
              borderColor: "#ef4444",
              borderColor0: "#10b981",
            },
          },
          ...(overlay === "ma" && periodInd
            ? [
                { name: "MA5", type: "line" as const, showSymbol: false, data: periodInd.ma5, lineStyle: { width: 1.2, color: "#f59e0b" } },
                { name: "MA10", type: "line" as const, showSymbol: false, data: periodInd.ma10, lineStyle: { width: 1.2, color: "#38bdf8" } },
                { name: "MA20", type: "line" as const, showSymbol: false, data: periodInd.ma20, lineStyle: { width: 1.2, color: "#c084fc" } },
              ]
            : overlay === "boll" && periodInd
              ? [
                  { name: "BOLL上轨", type: "line" as const, showSymbol: false, data: periodInd.boll.upper, lineStyle: { width: 1.2, color: "#f87171", type: "dashed" as const } },
                  { name: "BOLL中轨", type: "line" as const, showSymbol: false, data: periodInd.boll.mid, lineStyle: { width: 1.3, color: "#fbbf24" } },
                  { name: "BOLL下轨", type: "line" as const, showSymbol: false, data: periodInd.boll.lower, lineStyle: { width: 1.2, color: "#34d399", type: "dashed" as const } },
                ]
              : []),
        ],
      }
    : null;

  // Sub-chart Option (MACD / KDJ / RSI)
  const subChartOption = periodInd && periodInd.dates.length
    ? subInd === "macd"
      ? {
          backgroundColor: "transparent",
          tooltip: { trigger: "axis" as const },
          grid: { left: 48, right: 14, top: 18, bottom: 20 },
          xAxis: {
            type: "category" as const,
            data: periodInd.dates.map((d) => d.slice(5)),
            axisLabel: { color: "#64748b", fontSize: 10 },
          },
          yAxis: {
            type: "value" as const,
            axisLabel: { color: "#64748b", fontSize: 10 },
            splitLine: { lineStyle: { color: "#1e293b" } },
          },
          series: [
            {
              name: "MACD柱",
              type: "bar" as const,
              data: periodInd.macd.hist.map((v) => ({
                value: v,
                itemStyle: { color: v >= 0 ? "#ef4444" : "#10b981" },
              })),
            },
            { name: "DIF", type: "line" as const, showSymbol: false, data: periodInd.macd.dif, lineStyle: { width: 1.3, color: "#f59e0b" } },
            { name: "DEA", type: "line" as const, showSymbol: false, data: periodInd.macd.dea, lineStyle: { width: 1.3, color: "#38bdf8" } },
          ],
        }
      : subInd === "kdj"
        ? {
            backgroundColor: "transparent",
            tooltip: { trigger: "axis" as const },
            grid: { left: 48, right: 14, top: 18, bottom: 20 },
            xAxis: {
              type: "category" as const,
              data: periodInd.dates.map((d) => d.slice(5)),
              axisLabel: { color: "#64748b", fontSize: 10 },
            },
            yAxis: {
              type: "value" as const,
              axisLabel: { color: "#64748b", fontSize: 10 },
              splitLine: { lineStyle: { color: "#1e293b" } },
            },
            series: [
              { name: "K", type: "line" as const, showSymbol: false, data: periodInd.kdj.k, lineStyle: { width: 1.3, color: "#f59e0b" } },
              { name: "D", type: "line" as const, showSymbol: false, data: periodInd.kdj.d, lineStyle: { width: 1.3, color: "#38bdf8" } },
              { name: "J", type: "line" as const, showSymbol: false, data: periodInd.kdj.j, lineStyle: { width: 1.3, color: "#c084fc" } },
            ],
          }
        : {
            backgroundColor: "transparent",
            tooltip: { trigger: "axis" as const },
            grid: { left: 48, right: 14, top: 18, bottom: 20 },
            xAxis: {
              type: "category" as const,
              data: periodInd.dates.map((d) => d.slice(5)),
              axisLabel: { color: "#64748b", fontSize: 10 },
            },
            yAxis: {
              type: "value" as const,
              min: 0,
              max: 100,
              axisLabel: { color: "#64748b", fontSize: 10 },
              splitLine: { lineStyle: { color: "#1e293b" } },
            },
            series: [
              { name: "RSI6", type: "line" as const, showSymbol: false, data: periodInd.rsi.rsi6, lineStyle: { width: 1.4, color: "#f59e0b" } },
              { name: "RSI12", type: "line" as const, showSymbol: false, data: periodInd.rsi.rsi12, lineStyle: { width: 1.3, color: "#38bdf8" } },
              { name: "RSI24", type: "line" as const, showSymbol: false, data: periodInd.rsi.rsi24, lineStyle: { width: 1.2, color: "#c084fc" } },
            ],
          }
    : null;

  const cyqOption = detail?.cyq?.bins?.length
    ? {
        backgroundColor: "transparent",
        tooltip: { trigger: "axis" as const },
        grid: { left: 48, right: 16, top: 10, bottom: 20 },
        xAxis: {
          type: "value" as const,
          axisLabel: { color: "#94a3b8", fontSize: 10, formatter: "{value}%" },
          splitLine: { lineStyle: { color: "#1e293b" } },
        },
        yAxis: {
          type: "category" as const,
          data: detail.cyq.bins.map((b) => b.price.toFixed(2)),
          axisLabel: { color: "#94a3b8", fontSize: 10 },
          axisLine: { lineStyle: { color: "#334155" } },
        },
        series: [
          {
            name: "筹码占比",
            type: "bar" as const,
            data: detail.cyq.bins.map((b) => ({
              value: b.ratio,
              itemStyle: { color: b.is_profit ? "#ef4444" : "#38bdf8" },
            })),
          },
        ],
      }
    : null;

  return (
    <>
      <div className="fixed inset-0 bg-black/60 z-40" onClick={onClose} />
      <aside className="fixed top-0 right-0 h-full w-full sm:w-[600px] bg-slate-950 border-l border-slate-800 z-50 overflow-y-auto shadow-2xl">
        <div className="p-4 sm:p-5 space-y-4">
          {loading || !detail ? (
            <div className="py-20 text-center text-sm text-slate-400">正在加载 {code} 多周期走势、技术指标与风控诊断...</div>
          ) : (
            <>
              {/* Header */}
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-800">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-lg font-bold">{detail.name}</h2>
                    <span className="font-mono text-xs text-slate-400">{detail.code}</span>
                    <span className="px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 text-xs">{detail.board}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 text-xs">{detail.industry}</span>
                  </div>
                  <div className="text-xs text-slate-400 mt-1">
                    成交额 {(detail.amount_wan / 10000).toFixed(2)}亿 · 量比 {detail.vol_ratio} · 换手 {detail.turnover}%
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={() =>
                      onOpenPaperOrder({
                        side: "BUY",
                        code: detail.code,
                        name: detail.name,
                        price: detail.price,
                        stopLoss: detail.cyq.stop_loss,
                        takeProfit: detail.cyq.resistance,
                        note: "个股穿透诊断买入",
                      })
                    }
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-medium transition"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    模拟买
                  </button>
                  <button
                    onClick={() => onToggleWatchlist(detail.code, detail.name)}
                    className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs transition ${
                      inWatchlist
                        ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                        : "border-slate-700 bg-slate-900 hover:border-blue-500"
                    }`}
                  >
                    <Star className="w-3.5 h-3.5" />
                    {inWatchlist ? "已自选" : "加自选"}
                  </button>
                  <button onClick={onClose} className="p-1.5 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-600">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Price & Core KPIs */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-xs text-slate-400">最新现价</div>
                  <div className={`text-lg font-bold font-mono ${pctClass(detail.change_pct)}`}>{detail.price.toFixed(2)}</div>
                  <div className={`text-xs font-mono ${pctClass(detail.change_pct)}`}>{fmtPct(detail.change_pct)}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-xs text-slate-400">综合诊断评分</div>
                  <div className="text-lg font-bold font-mono text-red-400">
                    {detail.score}
                    <span className="text-xs font-normal text-slate-400"> /100</span>
                  </div>
                  <div className="text-xs text-slate-400">
                    公告分 {detail.raw_news_score >= 0 ? "+" : ""}
                    {detail.raw_news_score}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-800">
                  <div className="text-xs text-slate-400">主力净流入</div>
                  <div className={`text-lg font-bold font-mono ${pctClass(detail.main_net_wan)}`}>{fmtWan(detail.main_net_wan)}</div>
                  <div className="text-xs text-slate-400">净占比 {detail.main_net_pct.toFixed(1)}%</div>
                </div>
              </div>

              {/* Multi-Period Chart (分时 / 日线 / 周线 / 月线) + MA/BOLL + MACD/KDJ/RSI */}
              <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex gap-1">
                    {(
                      [
                        ["trend", "分时"],
                        ["day", "日线"],
                        ["week", "周线"],
                        ["month", "月线"],
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        onClick={() => setPeriod(k)}
                        className={`px-2.5 py-1 rounded font-medium ${
                          period === k ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                        }`}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>

                  {period !== "trend" && (
                    <div className="flex gap-1">
                      <button
                        onClick={() => setOverlay("ma")}
                        className={`px-2 py-0.5 rounded ${overlay === "ma" ? "bg-amber-500/20 text-amber-300 border border-amber-500/40" : "bg-slate-800 text-slate-400"}`}
                      >
                        MA均线
                      </button>
                      <button
                        onClick={() => setOverlay("boll")}
                        className={`px-2 py-0.5 rounded ${overlay === "boll" ? "bg-amber-500/20 text-amber-300 border border-amber-500/40" : "bg-slate-800 text-slate-400"}`}
                      >
                        BOLL布林
                      </button>
                    </div>
                  )}
                </div>

                {loadingPeriod ? (
                  <div className="h-44 flex items-center justify-center text-xs text-slate-400">正在切换周期K线...</div>
                ) : period === "trend" && trendOption ? (
                  <EChartBox option={trendOption} height={195} />
                ) : period !== "trend" && klineOption ? (
                  <EChartBox option={klineOption} height={195} />
                ) : (
                  <div className="h-36 flex items-center justify-center text-xs text-slate-500">暂无该周期走势数据</div>
                )}

                {/* Technical Signals & Sub-Chart Switcher (MACD / KDJ / RSI) */}
                {period !== "trend" && periodInd && (
                  <div className="pt-2 border-t border-slate-800 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex gap-1">
                        {(["macd", "kdj", "rsi"] as const).map((k) => (
                          <button
                            key={k}
                            onClick={() => setSubInd(k)}
                            className={`px-2 py-0.5 rounded font-mono uppercase ${
                              subInd === k ? "bg-blue-600 text-white" : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {k}
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {periodInd.signals.map((sig) => (
                          <span
                            key={sig.name}
                            className={`px-1.5 py-0.5 rounded text-[11px] ${
                              sig.status === "bull"
                                ? "bg-red-500/15 text-red-300"
                                : sig.status === "bear"
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : sig.status === "warn"
                                    ? "bg-amber-500/15 text-amber-300"
                                    : "bg-slate-800 text-slate-300"
                            }`}
                          >
                            {sig.name}:{sig.text}
                          </span>
                        ))}
                      </div>
                    </div>
                    {subChartOption && <EChartBox option={subChartOption} height={125} />}
                  </div>
                )}
              </div>

              {/* 做T参考与仓位风险提示 */}
              {detail.risk_plan && (
                <div className="p-3.5 rounded-xl bg-slate-900 border border-amber-500/30 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sm flex items-center gap-1.5 text-amber-300">
                      <Repeat className="w-4 h-4" /> 做T参考 & 仓位风控建议
                    </span>
                    <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 font-medium">
                      {detail.risk_plan.t_trade.suitability}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center font-mono">
                    <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                      <div className="text-slate-400">低吸做T区(买)</div>
                      <div className="font-bold text-emerald-400">{detail.risk_plan.t_trade.buy_zone}</div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                      <div className="text-slate-400">高抛做T区(卖)</div>
                      <div className="font-bold text-red-400">{detail.risk_plan.t_trade.sell_zone}</div>
                    </div>
                    <div className="p-2 rounded-lg bg-slate-950 border border-slate-800">
                      <div className="text-slate-400">建议单票仓位</div>
                      <div className="font-bold text-amber-300">≤ {detail.risk_plan.position_risk.max_single_pos_pct}%</div>
                    </div>
                  </div>

                  <div className="text-slate-300 leading-relaxed">{detail.risk_plan.t_trade.note}</div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 text-slate-300 leading-relaxed">
                    <strong className="text-amber-300">仓位风控：</strong>
                    {detail.risk_plan.position_risk.advice}
                  </div>
                </div>
              )}

              {/* 支撑位、压力位与明确风险失效条件 */}
              <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5 text-xs">
                <div className="font-bold text-sm flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4 text-red-400" /> 支撑位 / 压力位 & 风险失效条件
                </div>
                <div className="grid grid-cols-3 gap-2 text-center font-mono">
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">参考支撑位</div>
                    <div className="font-bold text-sm">{detail.cyq.support.toFixed(2)}</div>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">上方压力位</div>
                    <div className="font-bold text-sm text-red-400">{detail.cyq.resistance.toFixed(2)}</div>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">防守止损线</div>
                    <div className="font-bold text-sm text-emerald-400">{detail.cyq.stop_loss.toFixed(2)}</div>
                  </div>
                </div>

                {detail.risk_plan?.invalidation_conditions && (
                  <div className="space-y-1.5 pt-1">
                    <div className="text-red-300 font-semibold">以下任意条件触发即视为短线逻辑失效（放弃介入或执行止损）：</div>
                    {detail.risk_plan.invalidation_conditions.map((inv, idx) => (
                      <div key={idx} className="p-2 rounded-lg bg-red-500/10 border border-red-500/20 text-slate-200">
                        <span className="font-semibold text-red-300">[{inv.type}] </span>
                        {inv.condition}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Recommendation Reason Deep-Dive */}
              {detail.analysis && <StockReasonAnalysisPanel analysis={detail.analysis} compact />}

              {/* Order Flow Split */}
              <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5 text-xs">
                <div className="font-semibold">大户 / 散户实时资金流拆解</div>
                <div className="w-full h-3 rounded-full overflow-hidden flex bg-slate-800">
                  <div style={{ width: `${detail.flow_split.super_big}%` }} className="bg-red-600" title="超大单" />
                  <div style={{ width: `${detail.flow_split.big}%` }} className="bg-red-400" title="大单" />
                  <div style={{ width: `${detail.flow_split.mid}%` }} className="bg-amber-400" title="中单" />
                  <div style={{ width: `${detail.flow_split.small}%` }} className="bg-emerald-500" title="小单" />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center font-mono">
                  <div className="p-1.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">超大单</div>
                    <div className={pctClass(detail.super_big_net_wan)}>{fmtWan(detail.super_big_net_wan)}</div>
                  </div>
                  <div className="p-1.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">大单</div>
                    <div className={pctClass(detail.big_net_wan)}>{fmtWan(detail.big_net_wan)}</div>
                  </div>
                  <div className="p-1.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">中单</div>
                    <div className={pctClass(detail.mid_net_wan)}>{fmtWan(detail.mid_net_wan)}</div>
                  </div>
                  <div className="p-1.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">小单(散户)</div>
                    <div className={pctClass(detail.small_net_wan)}>{fmtWan(detail.small_net_wan)}</div>
                  </div>
                </div>
              </div>

              {/* CYQ Chip Distribution */}
              <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">CYQ 筹码峰估算 & 股东户数</span>
                  <span className="text-slate-400">红=获利盘 · 蓝=套牢盘</span>
                </div>
                <div className="grid grid-cols-4 gap-2 text-center font-mono">
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">获利盘</div>
                    <div className="font-bold text-red-400">{detail.cyq.profit_pct}%</div>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">平均成本</div>
                    <div className="font-bold">{detail.cyq.avg_cost.toFixed(2)}</div>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">90%集中度</div>
                    <div className="font-bold">{detail.cyq.conc_90}%</div>
                  </div>
                  <div className="p-2 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">股东户数</div>
                    <div
                      className={`font-bold ${detail.holder_change_pct !== null && detail.holder_change_pct < 0 ? "text-red-400" : "text-slate-300"}`}
                    >
                      {detail.holder_change_pct !== null ? `${detail.holder_change_pct > 0 ? "+" : ""}${detail.holder_change_pct}%` : "--"}
                    </div>
                  </div>
                </div>
                {cyqOption && <EChartBox option={cyqOption} height={175} />}
              </div>

              {/* Mine Shield & News */}
              <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-2.5 text-xs">
                <div className="font-semibold">排雷状态与近期公告</div>
                <div
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-lg ${
                    detail.mine_status === "pass"
                      ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                      : "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                  }`}
                >
                  {detail.mine_status === "pass" ? <ShieldCheck className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                  <span>{detail.mine_note}</span>
                </div>
                {detail.news_items.length > 0 ? (
                  <ul className="space-y-1.5 text-slate-300">
                    {detail.news_items.map((n, i) => (
                      <li key={i} className="p-2 rounded bg-slate-950 border border-slate-800">
                        <div className="flex justify-between gap-2">
                          <span className="font-medium">{n.title}</span>
                          <span className={`font-mono shrink-0 ${pctClass(n.score)}`}>
                            {n.score > 0 ? "+" : ""}
                            {n.score}分
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="text-slate-500">近 10 日暂无命中关键词的公告/电报记录</div>
                )}
              </div>
            </>
          )}
        </div>
      </aside>
    </>
  );
}
