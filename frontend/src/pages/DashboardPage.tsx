import { RefreshCw, Trophy, Zap, ArrowRight, Globe } from "lucide-react";
import { fmtPct, fmtWan, pctClass } from "../api";
import type { AnomalyItem, GlobalNewsItem, LeaderboardItem, MarketOverview } from "../types";
import { EChartBox } from "../components/EChartBox";

interface Props {
  overview: MarketOverview | null;
  leaderboard: LeaderboardItem[];
  anomalies: AnomalyItem[];
  majorNews: GlobalNewsItem[];
  refreshing: boolean;
  onRefresh: () => void;
  onSelectStock: (code: string) => void;
  onNavigate: (tab: string) => void;
}

export function DashboardPage({
  overview,
  leaderboard,
  anomalies,
  majorNews,
  refreshing,
  onRefresh,
  onSelectStock,
  onNavigate,
}: Props) {
  if (!overview) {
    return (
      <div className="p-12 text-center text-sm text-slate-400 bg-slate-900 border border-slate-800 rounded-xl">
        正在首次拉取全市场 5300+ 只 A 股实时行情与资金流数据，请稍候...
      </div>
    );
  }

  const total = overview.total_stocks || 1;
  const upW = Math.round((overview.up_count / total) * 100);
  const flatW = Math.round((overview.flat_count / total) * 100);
  const downW = Math.max(0, 100 - upW - flatW);

  const gaugeOption = {
    backgroundColor: "transparent",
    series: [
      {
        type: "gauge" as const,
        startAngle: 195,
        endAngle: -15,
        min: 0,
        max: 100,
        radius: "98%",
        center: ["50%", "66%"],
        progress: { show: true, width: 11, roundCap: true },
        axisLine: { lineStyle: { width: 11, color: [[1, "#1e293b"]] as [number, string][] } },
        pointer: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        detail: {
          valueAnimation: true,
          offsetCenter: [0, "-12%"],
          fontSize: 24,
          fontWeight: 700,
          formatter: "{value}°",
          color: overview.temperature >= 60 ? "#f87171" : overview.temperature >= 40 ? "#fbbf24" : "#34d399",
        },
        data: [{ value: overview.temperature, name: overview.temp_label }],
        title: { offsetCenter: [0, "28%"], fontSize: 12, color: "#94a3b8" },
        itemStyle: {
          color: overview.temperature >= 60 ? "#ef4444" : overview.temperature >= 40 ? "#f59e0b" : "#10b981",
        },
      },
    ],
  };

  return (
    <div className="space-y-4">
      {/* Status Banner */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`px-2 py-0.5 rounded font-medium ${
              overview.is_live ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
            }`}
          >
            {overview.is_live ? `实盘在线 · 耗时 ${overview.latency_ms}ms` : `缓存/离线模式 (${overview.source})`}
          </span>
          <span className="text-slate-400">
            覆盖全市场 <strong className="text-slate-200 font-mono">{overview.total_stocks}</strong> 只股票（含主板/创业板/科创板/北交所）· 更新于 {overview.timestamp}
          </span>
        </div>
        <button
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 transition disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
          {refreshing ? "正在刷新..." : "立即刷新全A"}
        </button>
      </div>

      {/* Top 3 KPI Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Sentiment Gauge */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm">大盘情绪温度计</h2>
            <span className="text-xs px-2 py-0.5 rounded bg-red-500/15 text-red-300">{overview.phase.label}</span>
          </div>
          <div className="grid grid-cols-12 items-center gap-2">
            <div className="col-span-6">
              <EChartBox option={gaugeOption} height={135} />
            </div>
            <div className="col-span-6 space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">全A总成交</span>
                <span className="font-mono font-semibold">{overview.total_amount_yi.toLocaleString()}亿</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">全A主力净流</span>
                <span className={`font-mono font-semibold ${pctClass(overview.total_main_yi)}`}>
                  {overview.total_main_yi >= 0 ? "+" : ""}
                  {overview.total_main_yi}亿
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">盘中炸板率</span>
                <span className="font-mono font-semibold">{overview.broken_rate}%</span>
              </div>
              <div className="pt-1 text-slate-300 leading-snug">{overview.position_advice}</div>
            </div>
          </div>
        </div>

        {/* Market Breadth */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm">全市场涨跌分布</h2>
            <span className="text-xs text-slate-400">涨停 {overview.limit_up_count} · 跌停 {overview.limit_down_count}</span>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
              <div className="text-xs text-slate-400">上涨</div>
              <div className="text-lg font-bold font-mono text-red-400">{overview.up_count}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
              <div className="text-xs text-slate-400">平盘</div>
              <div className="text-lg font-bold font-mono text-slate-300">{overview.flat_count}</div>
            </div>
            <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
              <div className="text-xs text-slate-400">下跌</div>
              <div className="text-lg font-bold font-mono text-emerald-400">{overview.down_count}</div>
            </div>
          </div>
          <div className="space-y-1.5">
            <div className="w-full h-2.5 rounded-full overflow-hidden flex bg-slate-800">
              <div style={{ width: `${upW}%` }} className="bg-red-500" />
              <div style={{ width: `${flatW}%` }} className="bg-slate-500" />
              <div style={{ width: `${downW}%` }} className="bg-emerald-500" />
            </div>
            <div className="flex justify-between text-xs font-mono text-slate-400">
              <span className="text-red-400">上涨占比 {upW}%</span>
              <span>炸板 {overview.broken_limit_count} 家</span>
              <span className="text-emerald-400">下跌占比 {downW}%</span>
            </div>
          </div>
        </div>

        {/* All 5 Boards Breakdown */}
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm">全板块实时表现（全部已接入）</h2>
            <span className="text-xs text-slate-400">均幅 / 涨停</span>
          </div>
          <div className="space-y-1.5 text-xs">
            {overview.board_stats.map((b) => (
              <div key={b.board} className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="font-medium w-14">{b.board}</span>
                  <span className="text-slate-400 font-mono">
                    {b.up}/{b.count}涨
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono">
                  <span className={pctClass(b.avg_pct)}>{fmtPct(b.avg_pct)}</span>
                  <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 w-12 text-center">{b.limit_up}板</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Featured Short-Term Buy Leaderboard Preview */}
      <div className="bg-slate-900 border border-amber-500/30 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-400" />
            <h2 className="font-semibold text-sm">股票短线推荐购买排行榜 · Top 6 速览</h2>
            <span className="text-xs px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">多策略共振 + 排雷通过</span>
          </div>
          <button
            onClick={() => onNavigate("leaderboard")}
            className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 font-medium"
          >
            查看完整 Top 50 购买排行榜 <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {leaderboard.slice(0, 6).map((item) => (
            <div
              key={item.code}
              onClick={() => onSelectStock(item.code)}
              className="p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-amber-500/60 cursor-pointer transition space-y-2 text-xs"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center font-mono font-bold shrink-0 ${
                      item.rank === 1
                        ? "bg-amber-500 text-slate-950"
                        : item.rank === 2
                          ? "bg-slate-300 text-slate-950"
                          : item.rank === 3
                            ? "bg-amber-700 text-white"
                            : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {item.rank}
                  </span>
                  <div className="min-w-0">
                    <div className="font-semibold text-sm truncate">
                      {item.name} <span className="font-mono text-xs text-slate-400">{item.code}</span>
                    </div>
                    <div className="text-slate-400 truncate">
                      {item.board} · {item.sector}
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono font-bold text-base text-red-400">{item.buy_score}分</div>
                  <div className="text-[11px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300">{item.buy_rating}</div>
                </div>
              </div>

              <div className="flex items-center justify-between font-mono pt-1 border-t border-slate-800/80">
                <span>
                  现价 <strong>{item.price.toFixed(2)}</strong>{" "}
                  <span className={pctClass(item.change_pct)}>{fmtPct(item.change_pct)}</span>
                </span>
                <span className={pctClass(item.main_net_wan)}>主力 {fmtWan(item.main_net_wan)}</span>
              </div>

              <div className="flex items-center justify-between text-slate-400">
                <span>参考买点: {item.entry_zone}</span>
                <span>策略 {item.matched_strategies.join("+")}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Global & Domestic Major Financial News Wire Preview */}
      <div className="bg-slate-900 border border-purple-500/30 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-purple-400" />
            <h2 className="font-semibold text-sm">国际国内 7×24 重大财经速递</h2>
            <span className="text-xs px-2 py-0.5 rounded bg-purple-500/15 text-purple-300">华尔街见闻 · 同花顺 · 新浪实时</span>
          </div>
          <button
            onClick={() => onNavigate("global_news")}
            className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 font-medium"
          >
            查看全部国际国内快讯 <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {majorNews.length === 0 ? (
            <div className="md:col-span-2 py-6 text-center text-xs text-slate-500">正在同步最新国际国内重大财经快讯...</div>
          ) : (
            majorNews.slice(0, 6).map((n) => (
              <div
                key={n.id}
                onClick={() => onNavigate("global_news")}
                className={`p-3 rounded-xl bg-slate-950 border cursor-pointer hover:border-purple-500/60 transition space-y-1.5 text-xs ${
                  n.importance === 3 ? "border-red-500/40" : "border-slate-800"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-1.5 py-0.5 rounded font-semibold ${
                        n.region === "international" ? "bg-purple-500/20 text-purple-300" : "bg-blue-500/20 text-blue-300"
                      }`}
                    >
                      {n.region === "international" ? "国际" : "国内"}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{n.category}</span>
                    {n.importance >= 2 && (
                      <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 font-semibold">
                        {n.importance === 3 ? "重磅" : "重要"}
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-slate-500">{n.published_at.slice(11, 16)}</span>
                </div>
                <div className="text-slate-200 line-clamp-2 leading-relaxed">{n.content || n.title}</div>
                {n.impact_sectors.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {n.impact_sectors.map((sec) => (
                      <span key={sec} className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[11px]">
                        {sec}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Mainline Sectors + Real-time Anomaly Stream */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-6 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold text-sm">主线行业 & 概念板块 Top 8</h2>
            <span className="text-xs text-slate-400">涨幅 · 主力净流 · 领涨股</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2">行业板块</th>
                  <th className="py-2 text-right">涨幅</th>
                  <th className="py-2 text-right">主力净流</th>
                  <th className="py-2 text-right">涨/跌</th>
                  <th className="py-2 text-right">领涨股</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {overview.top_industries.slice(0, 8).map((sec) => (
                  <tr key={sec.code} className="hover:bg-slate-800/50">
                    <td className="py-2 font-medium">{sec.name}</td>
                    <td className={`py-2 text-right font-mono ${pctClass(sec.change_pct)}`}>{fmtPct(sec.change_pct)}</td>
                    <td className={`py-2 text-right font-mono ${pctClass(sec.main_net_yi)}`}>
                      {sec.main_net_yi >= 0 ? "+" : ""}
                      {sec.main_net_yi}亿
                    </td>
                    <td className="py-2 text-right font-mono text-slate-400">
                      <span className="text-red-400">{sec.up_count}</span>/{sec.down_count}
                    </td>
                    <td className="py-2 text-right">
                      {sec.leader_code ? (
                        <button
                          onClick={() => onSelectStock(sec.leader_code)}
                          className="text-blue-400 hover:underline"
                        >
                          {sec.leader_name} ({fmtPct(sec.leader_pct)})
                        </button>
                      ) : (
                        "--"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-6 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5">
              <Zap className="w-4 h-4 text-amber-400" />
              <h2 className="font-semibold text-sm">最新实时异动快讯</h2>
            </div>
            <button onClick={() => onNavigate("radar")} className="text-xs text-blue-400 hover:underline">
              完整异动雷达 →
            </button>
          </div>
          <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
            {anomalies.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">暂无新触发异动（盘中每 5 秒自动扫描全市场 6 类异动）</div>
            ) : (
              anomalies.slice(0, 8).map((a, idx) => (
                <div
                  key={`${a.code}-${a.time}-${idx}`}
                  onClick={() => onSelectStock(a.code)}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-blue-500/60 cursor-pointer text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono text-slate-500 shrink-0">{a.time}</span>
                    <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-300 font-medium shrink-0">{a.anomaly_type}</span>
                    <span className="font-semibold shrink-0">{a.name}</span>
                    <span className="text-slate-400 truncate">{a.detail}</span>
                  </div>
                  <span className={`font-mono font-semibold shrink-0 ${pctClass(a.change_pct)}`}>{fmtPct(a.change_pct)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
