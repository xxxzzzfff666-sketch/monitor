import { Brain, AlertTriangle, Compass, CheckCircle2 } from "lucide-react";
import type { DailyReasonSummary, StockReasonAnalysis } from "../types";

export function DailyReasonSummaryPanel({
  summary,
  title = "每日短线推荐原因总览分析",
}: {
  summary?: DailyReasonSummary;
  title?: string;
}) {
  if (!summary || summary.total === 0) return null;

  return (
    <div className="bg-slate-900 border border-blue-500/30 rounded-xl p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Brain className="w-4 h-4 text-blue-400" />
          <h2 className="font-bold text-sm">{title}</h2>
        </div>
        <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 font-mono">
          多策略共振占比 {summary.multi_strategy_pct}%
        </span>
      </div>

      {/* Macro Conclusion */}
      <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 text-slate-200 leading-relaxed">
        {summary.daily_conclusion}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Driver Attribution Bars */}
        <div className="lg:col-span-7 p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
          <div className="font-semibold text-slate-300">五大驱动因子归因分布（今日榜单主要靠什么入选）</div>
          {summary.driver_stats.map((d) => (
            <div key={d.name} className="flex items-center gap-2">
              <span className="w-32 text-slate-400 shrink-0">{d.name}</span>
              <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-blue-500 to-amber-400 rounded-full"
                  style={{ width: `${Math.min(100, d.pct)}%` }}
                />
              </div>
              <span className="w-20 text-right font-mono text-slate-300 shrink-0">
                {d.pct}% ({d.count}只)
              </span>
            </div>
          ))}
        </div>

        {/* Top Recommended Sectors */}
        <div className="lg:col-span-5 p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-2">
          <div className="font-semibold text-slate-300">今日重点推荐行业聚集度</div>
          <div className="flex flex-wrap gap-1.5">
            {summary.top_sectors.map((s) => (
              <span
                key={s.sector}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-800"
              >
                <span className="font-medium text-slate-200">{s.sector}</span>
                <span className="font-mono text-amber-300">
                  {s.count}只 ({s.pct}%)
                </span>
              </span>
            ))}
          </div>
          {summary.top_boards && summary.top_boards.length > 0 && (
            <div className="pt-1.5 border-t border-slate-800/80 flex flex-wrap gap-2 text-[11px] text-slate-400 font-mono">
              <span>板块分布：</span>
              {summary.top_boards.map((b) => (
                <span key={b.board}>
                  {b.board} {b.count}只
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function StockReasonAnalysisPanel({
  analysis,
  compact = false,
}: {
  analysis?: StockReasonAnalysis;
  compact?: boolean;
}) {
  if (!analysis) return null;

  return (
    <div className="p-3.5 rounded-xl bg-slate-950 border border-blue-500/30 space-y-3 text-xs">
      {/* Headline */}
      <div className="flex items-start gap-2">
        <Brain className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-blue-300 mb-0.5">
            核心推荐买入逻辑（第一驱动：{analysis.primary_driver}）
          </div>
          <div className="text-slate-200 leading-relaxed">{analysis.headline}</div>
        </div>
      </div>

      {/* 5-Dimension Drivers Grid */}
      <div className={`grid grid-cols-1 ${compact ? "" : "md:grid-cols-2 xl:grid-cols-3"} gap-2`}>
        {analysis.drivers.map((d) => (
          <div
            key={d.dim}
            className={`p-2.5 rounded-lg border space-y-1 ${
              d.level === "strong"
                ? "bg-red-500/10 border-red-500/30"
                : d.level === "good"
                  ? "bg-blue-500/10 border-blue-500/25"
                  : "bg-slate-900 border-slate-800"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold flex items-center gap-1">
                <CheckCircle2
                  className={`w-3.5 h-3.5 ${
                    d.level === "strong"
                      ? "text-red-400"
                      : d.level === "good"
                        ? "text-blue-400"
                        : "text-slate-500"
                  }`}
                />
                {d.dim}
              </span>
              <span
                className={`font-mono font-bold px-1.5 py-0.5 rounded ${
                  d.level === "strong"
                    ? "bg-red-500/20 text-red-300"
                    : d.level === "good"
                      ? "bg-blue-500/20 text-blue-300"
                      : "bg-slate-800 text-slate-400"
                }`}
              >
                {d.score}分
              </span>
            </div>
            <div className="font-medium text-slate-200">{d.title}</div>
            <div className="text-slate-400 leading-snug">{d.detail}</div>
          </div>
        ))}
      </div>

      {/* Strategy Fit & Risk Warnings */}
      <div className={`grid grid-cols-1 ${compact ? "" : "md:grid-cols-2"} gap-2.5 pt-1 border-t border-slate-800/80`}>
        <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800 space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
            <Compass className="w-3.5 h-3.5" /> 适配操作节奏建议
          </div>
          <div className="text-slate-300 leading-relaxed">{analysis.strategy_fit}</div>
        </div>

        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1">
          <div className="flex items-center gap-1.5 font-semibold text-amber-300">
            <AlertTriangle className="w-3.5 h-3.5" /> 风险与盯盘风控要点
          </div>
          <ul className="space-y-1 text-amber-100/90 leading-relaxed">
            {analysis.risk_warnings.map((w, idx) => (
              <li key={idx}>• {w}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
