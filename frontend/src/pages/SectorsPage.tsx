import { useEffect, useState } from "react";
import { Compass, Search } from "lucide-react";
import { api, fmtPct, pctClass } from "../api";
import type { SectorItem } from "../types";

interface Props {
  onSelectStock: (code: string) => void;
  refreshTick: number;
}

export function SectorsPage({ onSelectStock, refreshTick }: Props) {
  const [tab, setTab] = useState<"industries" | "concepts" | "regions">("industries");
  const [sortBy, setSortBy] = useState<"change_pct" | "main_net_yi" | "up_count">("change_pct");
  const [q, setQ] = useState("");
  const [data, setData] = useState<{
    updated_at: string;
    industries: SectorItem[];
    concepts: SectorItem[];
    regions: SectorItem[];
  } | null>(null);

  useEffect(() => {
    api
      .getAllSectors()
      .then((res) => setData(res))
      .catch(() => {});
  }, [refreshTick]);

  const rawList = data ? data[tab] || [] : [];
  const list = rawList
    .filter((s) => !q.trim() || s.name.includes(q.trim()) || (s.leader_name || "").includes(q.trim()))
    .sort((a, b) => Number(b[sortBy] || 0) - Number(a[sortBy] || 0));

  return (
    <div className="space-y-4">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Compass className="w-5 h-5 text-blue-400" />
              <h1 className="font-bold text-base">行业 / 概念 / 地域板块全景分析</h1>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              实时透视主线行业、热门题材概念与各省市地域板块资金流向、涨跌广度及领涨龙头。
            </p>
          </div>
          {data?.updated_at && <span className="text-xs font-mono text-slate-400">更新于 {data.updated_at}</span>}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800 text-xs">
          <div className="flex gap-2">
            {(
              [
                ["industries", `行业板块 (${data?.industries.length ?? 0})`],
                ["concepts", `概念题材 (${data?.concepts.length ?? 0})`],
                ["regions", `地域板块 (${data?.regions.length ?? 0})`],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                className={`px-3.5 py-1.5 rounded-lg font-medium border transition ${
                  tab === k ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-950 border-slate-800 text-slate-300"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-200"
            >
              <option value="change_pct">按板块涨幅排序</option>
              <option value="main_net_yi">按主力净流入排序</option>
              <option value="up_count">按上涨家数排序</option>
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜板块名或领涨股..."
                className="bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 w-44"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Sector Heatmap Cards (Top 8) */}
      {list.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
          {list.slice(0, 8).map((s) => (
            <div
              key={`card-${s.code}`}
              onClick={() => s.leader_code && onSelectStock(s.leader_code)}
              className={`p-3 rounded-xl border cursor-pointer transition space-y-1.5 ${
                s.change_pct >= 2
                  ? "bg-red-500/15 border-red-500/40"
                  : s.change_pct > 0
                    ? "bg-red-500/10 border-slate-800"
                    : "bg-emerald-500/10 border-slate-800"
              }`}
            >
              <div className="flex items-center justify-between font-semibold">
                <span className="truncate">{s.name}</span>
                <span className={`font-mono ${pctClass(s.change_pct)}`}>{fmtPct(s.change_pct)}</span>
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                <span>
                  净流 {s.main_net_yi >= 0 ? "+" : ""}
                  {s.main_net_yi}亿
                </span>
                <span>
                  <span className="text-red-400">{s.up_count}</span> / {s.down_count}
                </span>
              </div>
              {s.leader_name && (
                <div className="text-[11px] text-slate-400 truncate">
                  龙头：<span className="text-blue-300">{s.leader_name}</span> ({fmtPct(s.leader_pct)})
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Full Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2 w-12">排名</th>
                <th className="py-2">板块名称</th>
                <th className="py-2 text-right">板块涨幅</th>
                <th className="py-2 text-right">主力净流入</th>
                <th className="py-2">涨跌广度（红涨/绿跌）</th>
                <th className="py-2 text-right">领涨龙头（点击穿透）</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {list.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-500">
                    当前暂无该类板块数据（若处于腾讯备源模式，点击驾驶舱「立即刷新全A」在东财恢复后将自动补全概念与地域板块）
                  </td>
                </tr>
              ) : (
                list.map((s, i) => {
                  const tot = s.up_count + s.down_count || 1;
                  const upPct = Math.round((s.up_count / tot) * 100);
                  return (
                    <tr key={s.code} className="hover:bg-slate-800/40">
                      <td className="py-2.5 font-mono text-slate-400">#{i + 1}</td>
                      <td className="py-2.5 font-semibold text-sm">{s.name}</td>
                      <td className={`py-2.5 text-right font-mono font-bold ${pctClass(s.change_pct)}`}>{fmtPct(s.change_pct)}</td>
                      <td className={`py-2.5 text-right font-mono ${pctClass(s.main_net_yi)}`}>
                        {s.main_net_yi >= 0 ? "+" : ""}
                        {s.main_net_yi}亿
                      </td>
                      <td className="py-2.5 w-48">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 rounded-full overflow-hidden flex bg-slate-800">
                            <div style={{ width: `${upPct}%` }} className="bg-red-500" />
                            <div style={{ width: `${100 - upPct}%` }} className="bg-emerald-500" />
                          </div>
                          <span className="font-mono text-[11px] text-slate-400 w-14 text-right">
                            {s.up_count}/{s.down_count}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 text-right">
                        {s.leader_code ? (
                          <button onClick={() => onSelectStock(s.leader_code)} className="text-blue-400 hover:underline font-medium">
                            {s.leader_name} <span className={`font-mono ${pctClass(s.leader_pct)}`}>{fmtPct(s.leader_pct)}</span>
                          </button>
                        ) : (
                          "--"
                        )}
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
