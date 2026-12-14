import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { api, fmtPct, fmtWan, pctClass } from "../api";
import type { LhbItem } from "../types";

interface Props {
  onSelectStock: (code: string) => void;
  onToast: (msg: string) => void;
}

export function LhbPage({ onSelectStock, onToast }: Props) {
  const [level, setLevel] = useState("all");
  const [tradeDate, setTradeDate] = useState("");
  const [items, setItems] = useState<LhbItem[]>([]);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    try {
      const res = await api.getLhb(level);
      setTradeDate(res.trade_date);
      setItems(res.items);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    load();
  }, [level]);

  const handleRefresh = async () => {
    setLoading(true);
    try {
      const res = await api.refreshLhb();
      onToast(`已同步龙虎榜（${res.trade_date || "最新交易日"}），共 ${res.count} 只活跃上榜股`);
      await load();
    } catch (e: any) {
      onToast(`同步失败：${e.message}`);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="font-bold text-base">盘后龙虎榜 · 游资 / 机构席位画像 {tradeDate && `(${tradeDate})`}</h1>
          <p className="text-xs text-slate-400">
            自动识别机构专用、一线游资、量化席位及散户“拉萨天团”，辅助判断次日接力溢价与接盘风险。
          </p>
        </div>
        <button
          onClick={handleRefresh}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          同步最新龙虎榜
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5 text-xs pb-2 border-b border-slate-800">
        {[
          ["all", "全部上榜股"],
          ["high", "机构+游资合力精选"],
          ["mid", "常规/量化博弈"],
          ["danger", "拉萨接盘/大幅流出警告"],
        ].map(([k, v]) => (
          <button
            key={k}
            onClick={() => setLevel(k)}
            className={`px-2.5 py-1 rounded-lg border ${
              level === k ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-950 border-slate-800 text-slate-300"
            }`}
          >
            {v}
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="py-12 text-center text-xs text-slate-500">
          暂无龙虎榜数据，请点击右上角「同步最新龙虎榜」拉取最近交易日榜单
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {items.map((it) => (
            <div
              key={it.code}
              className={`p-4 rounded-xl bg-slate-950 border space-y-3 text-xs ${
                it.synergy_level === "danger" ? "border-red-500/50" : "border-slate-800"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => onSelectStock(it.code)}
                    className="font-bold text-sm text-blue-400 hover:underline"
                  >
                    {it.name}
                  </button>
                  <span className="font-mono text-slate-400">{it.code}</span>
                  <span className={`font-mono font-semibold ${pctClass(it.change_pct)}`}>{fmtPct(it.change_pct)}</span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-semibold ${
                    it.synergy_level === "high"
                      ? "bg-red-500/20 text-red-300"
                      : it.synergy_level === "danger"
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-blue-500/20 text-blue-300"
                  }`}
                >
                  {it.synergy_tag}
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                <span className="truncate max-w-[65%]">{it.reason}</span>
                <span className="font-mono">
                  净买：<strong className={pctClass(it.net_buy_wan)}>{fmtWan(it.net_buy_wan)}</strong>
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 border-t border-slate-800">
                <div>
                  <div className="text-red-400 font-medium mb-1">买方前五</div>
                  <ul className="space-y-1 text-slate-300">
                    {it.buy_seats.map((s, i) => (
                      <li key={i} className="flex justify-between gap-1">
                        <span className="truncate">
                          {s.tag ? <span className="text-amber-300 font-medium">[{s.tag}] </span> : null}
                          {s.name}
                        </span>
                        <span className="font-mono text-red-300 shrink-0">{fmtWan(s.amt_wan)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <div className="text-emerald-400 font-medium mb-1">卖方前五</div>
                  <ul className="space-y-1 text-slate-300">
                    {it.sell_seats.map((s, i) => (
                      <li key={i} className="flex justify-between gap-1">
                        <span className="truncate">
                          {s.tag ? <span className="text-amber-300 font-medium">[{s.tag}] </span> : null}
                          {s.name}
                        </span>
                        <span className="font-mono text-emerald-300 shrink-0">{fmtWan(-s.amt_wan)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
