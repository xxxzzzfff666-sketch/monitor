import { useEffect, useState } from "react";
import { X, Search, ShoppingCart, TrendingDown } from "lucide-react";
import { api, fmtPct, pctClass } from "../api";
import type { PaperAccount, PaperOrderPreset } from "../types";

interface Props {
  preset: PaperOrderPreset | null;
  onClose: () => void;
  onDone: (msg: string) => void;
}

export function PaperTradeModal({ preset, onClose, onDone }: Props) {
  const [account, setAccount] = useState<PaperAccount | null>(null);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [price, setPrice] = useState(0);
  const [searchQ, setSearchQ] = useState("");
  const [searchList, setSearchList] = useState<
    Array<{ code: string; name: string; board: string; sector: string; price: number; change_pct: number }>
  >([]);

  const [buyMode, setBuyMode] = useState<"amount" | "shares">("amount");
  const [buyAmount, setBuyAmount] = useState(20000);
  const [buyShares, setBuyShares] = useState(100);
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [note, setNote] = useState("");

  const [sellShares, setSellShares] = useState(100);
  const [submitting, setSubmitting] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    if (!preset) return;
    setErrMsg("");
    setCode(preset.code || "");
    setName(preset.name || "");
    setPrice(preset.price || 0);
    setStopLoss(preset.stopLoss ? String(preset.stopLoss) : "");
    setTakeProfit(preset.takeProfit ? String(preset.takeProfit) : "");
    setNote(preset.note || (preset.side === "BUY" ? "模拟买入" : "模拟卖出"));
    setSellShares(preset.sellableShares || 100);
    setBuyMode("amount");

    api
      .getPaperPortfolio()
      .then((res) => {
        setAccount(res.account);
        if (preset.side === "BUY") {
          const defaultAmt = Math.min(20000, Math.floor(res.account.cash / 1000) * 1000 || Math.floor(res.account.cash));
          setBuyAmount(defaultAmt > 0 ? defaultAmt : 10000);
        }
      })
      .catch(() => {});
  }, [preset]);

  useEffect(() => {
    const q = searchQ.trim();
    if (!q) {
      setSearchList([]);
      return;
    }
    const t = window.setTimeout(() => {
      api
        .searchStocks(q)
        .then((res) => setSearchList(res.items))
        .catch(() => {});
    }, 180);
    return () => window.clearTimeout(t);
  }, [searchQ]);

  if (!preset) return null;

  const isBuy = preset.side === "BUY";
  const cash = account?.cash ?? 0;
  const commRate = account?.commission_rate ?? 0.00025;
  const stampRate = account?.stamp_tax_rate ?? 0.0005;

  // Live order preview math
  const estBuyShares =
    price > 0
      ? buyMode === "amount"
        ? Math.floor((Math.min(buyAmount, cash) / (1 + commRate)) / (price * 100)) * 100
        : Math.floor(buyShares / 100) * 100
      : 0;
  const estBuyGross = estBuyShares * price;
  const estBuyFee = estBuyShares > 0 ? Math.max(5, Number((estBuyGross * commRate).toFixed(2))) : 0;

  const estSellGross = sellShares * price;
  const estSellFee =
    sellShares > 0
      ? Number((Math.max(5, estSellGross * commRate) + estSellGross * stampRate).toFixed(2))
      : 0;

  const handleSubmit = async () => {
    if (!code) return setErrMsg("请先选择股票");
    setSubmitting(true);
    setErrMsg("");
    try {
      if (isBuy) {
        const res = await api.paperBuy({
          code,
          amount: buyMode === "amount" ? buyAmount : undefined,
          shares: buyMode === "shares" ? buyShares : undefined,
          stop_loss_price: stopLoss ? Number(stopLoss) : null,
          take_profit_price: takeProfit ? Number(takeProfit) : null,
          note,
        });
        onDone(
          `✅ 模拟买入成交：${res.name}(${res.code}) ${res.shares}股 @ ${res.price.toFixed(2)}元（总花费 ${res.total_cost.toFixed(2)}元，剩余现金 ${res.cash_left.toFixed(2)}元）`
        );
      } else {
        const res = await api.paperSell({ code, shares: sellShares, note });
        const pnlSign = res.realized_pnl >= 0 ? "+" : "";
        onDone(
          `✅ 模拟卖出成交：${res.name}(${res.code}) ${res.shares}股 @ ${res.price.toFixed(2)}元（已实现盈亏 ${pnlSign}${res.realized_pnl.toFixed(2)}元 / ${pnlSign}${res.realized_pnl_pct}%）`
        );
      }
      onClose();
    } catch (e: any) {
      let msg = e.message || "下单失败";
      try {
        const parsed = JSON.parse(msg);
        if (parsed.detail) msg = parsed.detail;
      } catch {
        // plain text
      }
      setErrMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-3" onClick={onClose}>
        <div
          className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl p-5 space-y-4 text-xs"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2 font-bold text-base">
              {isBuy ? (
                <ShoppingCart className="w-4 h-4 text-red-400" />
              ) : (
                <TrendingDown className="w-4 h-4 text-emerald-400" />
              )}
              <span>{isBuy ? "模拟盘 · 虚拟资金买入" : "模拟盘 · 持仓卖出"}</span>
            </div>
            <button onClick={onClose} className="p-1 rounded-lg hover:bg-slate-800">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Stock Picker if no code preset */}
          {!preset.code ? (
            <div className="space-y-1.5 relative">
              <label className="text-slate-400">搜索选择 A 股标的</label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="输入代码或名称，如 600580 / 卧龙电驱"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-3 py-2 text-slate-100 focus:outline-none focus:border-blue-500"
                />
              </div>
              {searchList.length > 0 && (
                <div className="max-h-44 overflow-y-auto rounded-lg bg-slate-950 border border-slate-700 divide-y divide-slate-800">
                  {searchList.map((s) => (
                    <div
                      key={s.code}
                      onClick={() => {
                        setCode(s.code);
                        setName(s.name);
                        setPrice(s.price);
                        setSearchQ("");
                        setSearchList([]);
                      }}
                      className="flex items-center justify-between px-3 py-2 hover:bg-slate-800 cursor-pointer"
                    >
                      <span>
                        <strong>{s.name}</strong> <span className="font-mono text-slate-400">{s.code}</span> ({s.board})
                      </span>
                      <span className={`font-mono ${pctClass(s.change_pct)}`}>
                        {s.price.toFixed(2)} ({fmtPct(s.change_pct)})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {/* Selected Stock Summary */}
          {code && (
            <div className="flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div>
                <div className="font-bold text-sm">
                  {name} <span className="font-mono text-xs text-slate-400">{code}</span>
                </div>
                <div className="text-slate-400 mt-0.5">
                  可用现金：<span className="font-mono text-amber-300 font-semibold">¥{cash.toLocaleString()}</span>
                </div>
              </div>
              <div className="text-right font-mono">
                <div className="text-slate-400">当前参考价</div>
                <div className="text-base font-bold text-red-400">¥{price.toFixed(2)}</div>
              </div>
            </div>
          )}

          {/* BUY FORM */}
          {isBuy ? (
            <div className="space-y-3">
              <div className="flex gap-2">
                <button
                  onClick={() => setBuyMode("amount")}
                  className={`flex-1 py-1.5 rounded-lg border font-medium ${
                    buyMode === "amount" ? "bg-red-600 border-red-500 text-white" : "bg-slate-950 border-slate-800 text-slate-300"
                  }`}
                >
                  按金额买入 (元)
                </button>
                <button
                  onClick={() => setBuyMode("shares")}
                  className={`flex-1 py-1.5 rounded-lg border font-medium ${
                    buyMode === "shares" ? "bg-red-600 border-red-500 text-white" : "bg-slate-950 border-slate-800 text-slate-300"
                  }`}
                >
                  按股数买入 (100股整数倍)
                </button>
              </div>

              {buyMode === "amount" ? (
                <div className="space-y-2">
                  <label className="text-slate-300 font-medium">你想买多少钱？（自动按 100 股/手换算）</label>
                  <input
                    type="number"
                    min={1000}
                    step={1000}
                    value={buyAmount}
                    onChange={(e) => setBuyAmount(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono font-bold text-amber-300"
                  />
                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {[
                      ["1万", 10000],
                      ["2万", 20000],
                      ["5万", 50000],
                      ["1/4仓", Math.floor(cash * 0.25)],
                      ["半仓", Math.floor(cash * 0.5)],
                      ["全仓", Math.floor(cash)],
                    ].map(([lbl, val]) => (
                      <button
                        key={String(lbl)}
                        onClick={() => setBuyAmount(Number(val))}
                        className="py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-mono"
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <label className="text-slate-300 font-medium">买入股数（A股 1 手 = 100 股）</label>
                  <input
                    type="number"
                    min={100}
                    step={100}
                    value={buyShares}
                    onChange={(e) => setBuyShares(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono font-bold text-amber-300"
                  />
                </div>
              )}

              {/* Stop-loss / Take-profit */}
              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-slate-400">参考止损价 (选填)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={stopLoss}
                    onChange={(e) => setStopLoss(e.target.value)}
                    placeholder="如 19.50"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">参考止盈价 (选填)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={takeProfit}
                    onChange={(e) => setTakeProfit(e.target.value)}
                    placeholder="如 23.80"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono"
                  />
                </label>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 font-mono space-y-1 text-slate-300">
                <div className="flex justify-between">
                  <span>预计成交股数</span>
                  <strong className="text-slate-100">
                    {estBuyShares} 股 ({estBuyShares / 100} 手)
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>成交额 + 佣金(万2.5最低5元)</span>
                  <strong className="text-red-400">
                    ¥{estBuyGross.toFixed(2)} + ¥{estBuyFee.toFixed(2)}
                  </strong>
                </div>
              </div>
            </div>
          ) : (
            /* SELL FORM */
            <div className="space-y-3">
              <div className="flex justify-between text-slate-400 font-mono">
                <span>总持仓：{preset.totalShares || 0} 股</span>
                <span>当前可卖：{preset.sellableShares || 0} 股</span>
              </div>
              <div className="space-y-2">
                <label className="text-slate-300 font-medium">卖出股数</label>
                <input
                  type="number"
                  min={100}
                  max={preset.sellableShares || 100}
                  step={100}
                  value={sellShares}
                  onChange={(e) => setSellShares(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono font-bold text-emerald-300"
                />
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() =>
                      setSellShares(Math.max(100, Math.floor(((preset.sellableShares || 0) * 0.5) / 100) * 100))
                    }
                    className="py-1.5 rounded bg-slate-800 hover:bg-slate-700"
                  >
                    卖一半 (1/2)
                  </button>
                  <button
                    onClick={() =>
                      setSellShares(Math.max(100, Math.floor(((preset.sellableShares || 0) * 0.33) / 100) * 100))
                    }
                    className="py-1.5 rounded bg-slate-800 hover:bg-slate-700"
                  >
                    卖 1/3
                  </button>
                  <button
                    onClick={() => setSellShares(preset.sellableShares || 0)}
                    className="py-1.5 rounded bg-emerald-600/30 border border-emerald-500/40 text-emerald-300"
                  >
                    全部清仓
                  </button>
                </div>
              </div>

              <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 font-mono space-y-1 text-slate-300">
                <div className="flex justify-between">
                  <span>预计卖出金额</span>
                  <strong>¥{estSellGross.toFixed(2)}</strong>
                </div>
                <div className="flex justify-between">
                  <span>预计税费(佣金+万5印花税)</span>
                  <span className="text-slate-400">-¥{estSellFee.toFixed(2)}</span>
                </div>
              </div>
            </div>
          )}

          {errMsg && (
            <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300">{errMsg}</div>
          )}

          <div className="flex gap-2 pt-1">
            <button
              onClick={onClose}
              className="flex-1 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium"
            >
              取消
            </button>
            <button
              onClick={handleSubmit}
              disabled={submitting || !code}
              className={`flex-1 py-2 rounded-xl font-bold text-white disabled:opacity-50 ${
                isBuy ? "bg-red-600 hover:bg-red-500" : "bg-emerald-600 hover:bg-emerald-500"
              }`}
            >
              {submitting ? "成交中..." : isBuy ? "确认模拟买入" : "确认模拟卖出"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
