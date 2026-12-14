import { useEffect, useState } from "react";
import { Zap } from "lucide-react";
import { api, fmtPct, pctClass } from "../api";
import type { AnomalyItem } from "../types";

interface Props {
  onSelectStock: (code: string) => void;
  refreshTick: number;
}

const TYPES = ["全部", "短时脉冲", "放量突破", "大单突袭", "早盘竞价", "封板/炸板", "尾盘抢筹"];
const BOARDS = ["全部", "沪主板", "深主板", "创业板", "科创板", "北交所"];

export function RadarPage({ onSelectStock, refreshTick }: Props) {
  const [atype, setAtype] = useState("全部");
  const [board, setBoard] = useState("全部");
  const [mainlineOnly, setMainlineOnly] = useState(false);
  const [excludeMine, setExcludeMine] = useState(true);
  const [items, setItems] = useState<AnomalyItem[]>([]);

  useEffect(() => {
    api
      .getAnomalies({ anomaly_type: atype, mainline_only: mainlineOnly, exclude_mine: excludeMine, board })
      .then((res) => setItems(res.items))
      .catch(() => {});
  }, [atype, board, mainlineOnly, excludeMine, refreshTick]);

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Zap className="w-5 h-5 text-amber-400" />
            <h1 className="font-bold text-base">盘中实时异动雷达（6 大异动实时监控）</h1>
          </div>
          <p className="text-xs text-slate-400 mt-0.5">
            每 5 秒全市场 5300+ 股票快照增量比对，同股同类 10 分钟冷却防刷屏；符合门槛时可自动推送企业微信。
          </p>
        </div>
        <span className="text-xs font-mono px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-slate-300">
          当前命中 {items.length} 条
        </span>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800 text-xs">
        <div className="flex flex-wrap gap-1.5">
          {TYPES.map((t) => (
            <button
              key={t}
              onClick={() => setAtype(t)}
              className={`px-2.5 py-1 rounded-lg border transition ${
                atype === t ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-950 border-slate-800 text-slate-300"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={board}
            onChange={(e) => setBoard(e.target.value)}
            className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1 text-slate-200"
          >
            {BOARDS.map((b) => (
              <option key={b} value={b}>
                板块：{b}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={mainlineOnly} onChange={(e) => setMainlineOnly(e.target.checked)} className="accent-blue-500" />
            <span>仅看主线板块</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={excludeMine} onChange={(e) => setExcludeMine(e.target.checked)} className="accent-blue-500" />
            <span>自动剔除排雷红牌</span>
          </label>
        </div>
      </div>

      {/* Stream */}
      <div className="space-y-2">
        {items.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500">当前筛选条件下暂无异动触发记录</div>
        ) : (
          items.map((a, idx) => (
            <div
              key={`${a.code}-${a.created_at}-${idx}`}
              onClick={() => onSelectStock(a.code)}
              className={`flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 border transition cursor-pointer text-xs ${
                a.mine_pass ? "border-slate-800 hover:border-blue-500/60" : "border-red-500/50"
              }`}
            >
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="font-mono text-slate-500">{a.time}</span>
                <span className="px-2 py-0.5 rounded bg-red-500/15 text-red-300 font-semibold">{a.anomaly_type}</span>
                <span className="font-semibold text-sm">{a.name}</span>
                <span className="font-mono text-slate-400">{a.code}</span>
                <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">{a.board}</span>
                <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">{a.sector}</span>
                {a.is_mainline && <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">主线</span>}
                {!a.mine_pass && <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 font-bold">排雷红牌</span>}
              </div>
              <div className="text-slate-300 flex-1 min-w-[200px]">{a.detail}</div>
              <div className="flex items-center gap-3 shrink-0 font-mono">
                <span className="font-semibold">{a.price.toFixed(2)}</span>
                <span className={pctClass(a.change_pct)}>{fmtPct(a.change_pct)}</span>
                <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 font-semibold">{a.score}分</span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
