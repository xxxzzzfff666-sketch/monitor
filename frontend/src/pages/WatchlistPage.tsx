import { useEffect, useState } from "react";
import { Star, Bell, Search, Save, Trash2, ShoppingCart } from "lucide-react";
import { api, fmtPct, fmtWan, pctClass } from "../api";
import type { PaperOrderPreset, WatchlistItem } from "../types";

interface Props {
  onSelectStock: (code: string) => void;
  onOpenPaperOrder: (preset: PaperOrderPreset) => void;
  onToast: (msg: string) => void;
  onWatchlistChanged: () => void;
  refreshTick: number;
}

export function WatchlistPage({
  onSelectStock,
  onOpenPaperOrder,
  onToast,
  onWatchlistChanged,
  refreshTick,
}: Props) {
  const [items, setItems] = useState<WatchlistItem[]>([]);
  const [searchQ, setSearchQ] = useState("");
  const [searchRes, setSearchRes] = useState<
    Array<{ code: string; name: string; board: string; sector: string; price: number; change_pct: number }>
  >([]);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [highPrice, setHighPrice] = useState("");
  const [lowPrice, setLowPrice] = useState("");
  const [chgPct, setChgPct] = useState("");
  const [note, setNote] = useState("");
  const [enabled, setEnabled] = useState(true);

  const load = async () => {
    try {
      const res = await api.getWatchlist();
      setItems(res.items);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    load();
  }, [refreshTick]);

  useEffect(() => {
    const q = searchQ.trim();
    if (!q) {
      setSearchRes([]);
      return;
    }
    const t = window.setTimeout(() => {
      api
        .searchStocks(q)
        .then((res) => setSearchRes(res.items))
        .catch(() => {});
    }, 180);
    return () => window.clearTimeout(t);
  }, [searchQ]);

  const handleAdd = async (code: string, name: string) => {
    await api.addWatchlist(code, name);
    setSearchQ("");
    setSearchRes([]);
    onToast(`已添加自选股：${name} (${code})`);
    await load();
    onWatchlistChanged();
  };

  const handleRemove = async (code: string, name: string) => {
    await api.removeWatchlist(code);
    onToast(`已移除自选股：${name}`);
    await load();
    onWatchlistChanged();
  };

  const startEdit = (w: WatchlistItem) => {
    setEditingCode(w.code);
    setHighPrice(w.alert_high_price != null ? String(w.alert_high_price) : "");
    setLowPrice(w.alert_low_price != null ? String(w.alert_low_price) : "");
    setChgPct(w.alert_change_pct != null ? String(w.alert_change_pct) : "");
    setNote(w.note || "");
    setEnabled(w.alert_enabled ?? true);
  };

  const handleSaveAlert = async (code: string) => {
    await api.updateWatchlistAlert(code, {
      alert_high_price: highPrice.trim() ? Number(highPrice) : null,
      alert_low_price: lowPrice.trim() ? Number(lowPrice) : null,
      alert_change_pct: chgPct.trim() ? Number(chgPct) : null,
      note,
      alert_enabled: enabled,
    });
    setEditingCode(null);
    onToast(`已保存 ${code} 的价格预警规则（触发时将实时弹窗+提示音+推送企业微信）`);
    await load();
  };

  return (
    <div className="space-y-4">
      {/* Header & Quick Add */}
      <div className="bg-slate-900 border border-amber-500/30 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Star className="w-5 h-5 text-amber-400" />
            <h1 className="font-bold text-base">自选股实时行情与价格预警（支持目标价 / 止损价 / 涨跌幅触发）</h1>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            盘中随全市场快照自动盯盘，一旦触及设定的突破价、止损价或涨跌幅阈值，立刻弹窗发声并同步推送企业微信。
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
          <input
            type="text"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="搜索代码或名称添加自选..."
            className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-3 py-2 text-xs focus:outline-none focus:border-amber-500"
          />
          {searchRes.length > 0 && (
            <div className="absolute right-0 mt-1 w-full bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-40 max-h-64 overflow-y-auto">
              {searchRes.map((s) => (
                <div
                  key={s.code}
                  onClick={() => handleAdd(s.code, s.name)}
                  className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-800 cursor-pointer border-b border-slate-800/60 last:border-0"
                >
                  <span>
                    <strong>{s.name}</strong> <span className="font-mono text-slate-400">{s.code}</span>
                  </span>
                  <span className="text-amber-300 font-medium">+ 添加</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Watchlist Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2">股票 / 板块</th>
                <th className="py-2 text-right">实时现价 / 涨幅</th>
                <th className="py-2 text-right">主力净流 / 换手</th>
                <th className="py-2">价格预警条件（目标 / 止损 / 异动%）</th>
                <th className="py-2">备注与触发状态</th>
                <th className="py-2 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-500">
                    暂无自选股。可在右上角搜索添加，或在排行榜点击「自选」收藏并设置价格预警。
                  </td>
                </tr>
              ) : (
                items.map((w) => {
                  const isEditing = editingCode === w.code;
                  return (
                    <tr key={w.code} className="hover:bg-slate-800/40">
                      <td className="py-3 cursor-pointer" onClick={() => onSelectStock(w.code)}>
                        <div className="font-bold text-sm text-blue-400 hover:underline">
                          {w.name} <span className="font-mono text-xs text-slate-400">{w.code}</span>
                        </div>
                        <div className="text-slate-400">
                          {w.board} {w.sector ? `· ${w.sector}` : ""}
                        </div>
                      </td>
                      <td className="py-3 text-right font-mono cursor-pointer" onClick={() => onSelectStock(w.code)}>
                        <div className="font-bold text-sm">{w.price.toFixed(2)}</div>
                        <div className={pctClass(w.change_pct)}>{fmtPct(w.change_pct)}</div>
                      </td>
                      <td className="py-3 text-right font-mono">
                        <div className={pctClass(w.main_net_wan)}>{fmtWan(w.main_net_wan)}</div>
                        <div className="text-slate-400">
                          换手 {w.turnover ?? 0}% · 量比 {w.vol_ratio ?? 0}
                        </div>
                      </td>
                      <td className="py-3">
                        {isEditing ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="number"
                              step="0.01"
                              value={highPrice}
                              onChange={(e) => setHighPrice(e.target.value)}
                              placeholder="突破高价"
                              className="w-20 bg-slate-950 border border-slate-700 rounded px-1.5 py-1 font-mono"
                            />
                            <input
                              type="number"
                              step="0.01"
                              value={lowPrice}
                              onChange={(e) => setLowPrice(e.target.value)}
                              placeholder="跌破低价"
                              className="w-20 bg-slate-950 border border-slate-700 rounded px-1.5 py-1 font-mono"
                            />
                            <input
                              type="number"
                              step="0.5"
                              value={chgPct}
                              onChange={(e) => setChgPct(e.target.value)}
                              placeholder="涨跌幅±%"
                              className="w-20 bg-slate-950 border border-slate-700 rounded px-1.5 py-1 font-mono"
                            />
                            <label className="inline-flex items-center gap-1 text-slate-300">
                              <input
                                type="checkbox"
                                checked={enabled}
                                onChange={(e) => setEnabled(e.target.checked)}
                                className="accent-amber-500"
                              />
                              开启
                            </label>
                          </div>
                        ) : (
                          <div className="flex flex-wrap gap-1.5 font-mono">
                            {w.alert_high_price != null && (
                              <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-300">
                                ≥ ¥{Number(w.alert_high_price).toFixed(2)}
                              </span>
                            )}
                            {w.alert_low_price != null && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                                ≤ ¥{Number(w.alert_low_price).toFixed(2)}
                              </span>
                            )}
                            {w.alert_change_pct != null && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                                ±{w.alert_change_pct}%
                              </span>
                            )}
                            {w.alert_high_price == null && w.alert_low_price == null && w.alert_change_pct == null && (
                              <span className="text-slate-500">未设预警（点右侧铃铛设置）</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3">
                        {isEditing ? (
                          <input
                            type="text"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            placeholder="备注关注理由..."
                            className="w-full bg-slate-950 border border-slate-700 rounded px-2 py-1"
                          />
                        ) : (
                          <div className="space-y-1">
                            {w.alert_triggered && (
                              <span className="inline-block px-2 py-0.5 rounded bg-red-600/25 border border-red-500/50 text-red-300 font-bold">
                                🔔 {w.alert_triggered}
                              </span>
                            )}
                            {w.note && <div className="text-slate-400">{w.note}</div>}
                          </div>
                        )}
                      </td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {isEditing ? (
                            <button
                              onClick={() => handleSaveAlert(w.code)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white"
                            >
                              <Save className="w-3 h-3" /> 保存
                            </button>
                          ) : (
                            <button
                              onClick={() => startEdit(w)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-950 border border-slate-700 hover:border-amber-500 text-amber-300"
                              title="设置价格预警"
                            >
                              <Bell className="w-3 h-3" /> 预警
                            </button>
                          )}
                          <button
                            onClick={() =>
                              onOpenPaperOrder({
                                side: "BUY",
                                code: w.code,
                                name: w.name,
                                price: w.price,
                                note: "自选股模拟买入",
                              })
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-red-600/20 border border-red-500/40 text-red-300 hover:bg-red-600 hover:text-white"
                          >
                            <ShoppingCart className="w-3 h-3" /> 买
                          </button>
                          <button
                            onClick={() => handleRemove(w.code, w.name)}
                            className="p-1 rounded-lg text-slate-500 hover:text-red-400"
                            title="移出自选"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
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
