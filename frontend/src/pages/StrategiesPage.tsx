import { useEffect, useState } from "react";
import { Star, ShieldCheck, AlertTriangle } from "lucide-react";
import { api, fmtPct, fmtWan, pctClass } from "../api";
import type { StrategyPick } from "../types";

interface Props {
  onSelectStock: (code: string) => void;
  watchlistCodes: Set<string>;
  onToggleWatchlist: (code: string, name: string) => void;
  refreshTick: number;
}

const META: Record<string, { title: string; desc: string }> = {
  A: {
    title: "策略 A · 盘中强势追击 / 竞价异动",
    desc: "适用 09:20~14:25 · 捕捉主线板块共振、量价脉冲突破、大单抢筹的 T+1 强势标的",
  },
  B: {
    title: "策略 B · 尾盘潜伏选股",
    desc: "适用 14:25~14:55 · 涨幅温和(+1.2%~6.2%)、全天承接稳健、尾盘资金流入，博次日早盘溢价",
  },
  C: {
    title: "策略 C · 事件驱动 + 波段趋势",
    desc: "适用 3~10 日波段 · 公告利好本地规则催化 + 放量趋势 + 大户吸筹/散户交筹",
  },
};

const BOARDS = ["全部", "沪主板", "深主板", "创业板", "科创板", "北交所"];

export function StrategiesPage({ onSelectStock, watchlistCodes, onToggleWatchlist, refreshTick }: Props) {
  const [stype, setStype] = useState<"A" | "B" | "C">("A");
  const [board, setBoard] = useState("全部");
  const [minScore, setMinScore] = useState(72);
  const [items, setItems] = useState<StrategyPick[]>([]);

  useEffect(() => {
    api
      .getStrategyPicks(stype, minScore, board)
      .then((res) => setItems(res.items))
      .catch(() => {});
  }, [stype, minScore, board, refreshTick]);

  return (
    <div className="space-y-4">
      {/* A / B / C Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {(["A", "B", "C"] as const).map((k) => (
          <button
            key={k}
            onClick={() => setStype(k)}
            className={`text-left p-4 rounded-xl border transition ${
              stype === k
                ? "bg-slate-900 border-blue-500 ring-1 ring-blue-500/40"
                : "bg-slate-900/70 border-slate-800 hover:border-slate-700"
            }`}
          >
            <div className="font-semibold text-sm mb-1">{META[k].title}</div>
            <p className="text-xs text-slate-400 leading-relaxed">{META[k].desc}</p>
          </button>
        ))}
      </div>

      {/* Filter & Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {BOARDS.map((b) => (
              <button
                key={b}
                onClick={() => setBoard(b)}
                className={`px-2.5 py-1 rounded-lg border ${
                  board === b ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-950 border-slate-800 text-slate-300"
                }`}
              >
                {b}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2">
            <span className="text-slate-400">最低综合分：</span>
            <input
              type="range"
              min={60}
              max={92}
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="w-28 accent-blue-500"
            />
            <span className="font-mono font-bold text-amber-300">{minScore} 分</span>
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2">股票 / 板块</th>
                <th className="py-2 text-right">现价 / 涨幅</th>
                <th className="py-2 text-right">量比 / 换手</th>
                <th className="py-2 text-right">主力净流 / 占比</th>
                <th className="py-2 text-right">获利盘估算</th>
                <th className="py-2">透明证据链与排雷</th>
                <th className="py-2 text-right">评分</th>
                <th className="py-2 text-right">自选</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-500">
                    当前策略与评分门槛下暂无入选标的，可适当调低最低评分滑块
                  </td>
                </tr>
              ) : (
                items.map((s) => {
                  const inWatch = watchlistCodes.has(s.code);
                  return (
                    <tr
                      key={s.code}
                      onClick={() => onSelectStock(s.code)}
                      className="hover:bg-slate-800/40 cursor-pointer"
                    >
                      <td className="py-3">
                        <div className="font-semibold text-sm">
                          {s.name} <span className="font-mono text-xs text-slate-400">{s.code}</span>
                        </div>
                        <div className="text-slate-400">
                          {s.board} · {s.sector}
                        </div>
                      </td>
                      <td className="py-3 text-right font-mono">
                        <div className="font-semibold">{s.price.toFixed(2)}</div>
                        <div className={pctClass(s.change_pct)}>{fmtPct(s.change_pct)}</div>
                      </td>
                      <td className="py-3 text-right font-mono">
                        <div>量比 {s.vol_ratio}</div>
                        <div className="text-slate-400">换手 {s.turnover}%</div>
                      </td>
                      <td className="py-3 text-right font-mono">
                        <div className={pctClass(s.main_net_wan)}>{fmtWan(s.main_net_wan)}</div>
                        <div className="text-slate-400">占比 {s.main_net_pct}%</div>
                      </td>
                      <td className="py-3 text-right font-mono">{s.est_profit_pct}%</td>
                      <td className="py-3">
                        <div className="flex flex-wrap gap-1">
                          {s.mine_status === "pass" ? (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                              <ShieldCheck className="w-3 h-3" /> 排雷通过
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                              <AlertTriangle className="w-3 h-3" /> 警示
                            </span>
                          )}
                          {s.reasons.slice(0, 3).map((r, i) => (
                            <span key={i} className="px-1.5 py-0.5 rounded bg-slate-950 border border-slate-800 text-slate-300">
                              {r}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 text-right">
                        <span className="px-2 py-1 rounded-lg bg-red-500/15 text-red-300 font-mono font-bold text-sm">
                          {s.score}
                        </span>
                      </td>
                      <td className="py-3 text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={() => onToggleWatchlist(s.code, s.name)}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs ${
                            inWatch
                              ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                              : "border-slate-700 bg-slate-950 hover:border-blue-500"
                          }`}
                        >
                          <Star className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
