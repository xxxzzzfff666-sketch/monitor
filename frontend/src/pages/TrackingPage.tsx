import { useEffect, useState } from "react";
import { Play, BookmarkPlus, Wallet, ShoppingCart, RotateCcw, LineChart, ClipboardCheck, Sparkles, Trash2 } from "lucide-react";
import { api, fmtPct, pctClass } from "../api";
import type { DailyReviewItem, PaperOrderPreset, PaperPortfolio } from "../types";
import { EChartBox } from "../components/EChartBox";

const LESSON_PRESETS = ["严格执行止损", "追高吃面", "卖飞主线龙头", "做好日内高抛低吸", "逆势空仓防守", "踏空板块启动", "仓位控制得当"];

interface Props {
  onSelectStock: (code: string) => void;
  onToast: (msg: string) => void;
  onOpenPaperOrder: (preset: PaperOrderPreset) => void;
  paperTick: number;
}

export function TrackingPage({ onSelectStock, onToast, onOpenPaperOrder, paperTick }: Props) {
  const [subTab, setSubTab] = useState<"account" | "backtest" | "review">("account");

  // Virtual Cash Account state
  const [portfolio, setPortfolio] = useState<PaperPortfolio | null>(null);
  const [capitalInput, setCapitalInput] = useState("100000");
  const [savingCap, setSavingCap] = useState(false);

  // Strategy Tracking & K-line Backtest state
  const [summary, setSummary] = useState<any>(null);
  const [btStrategy, setBtStrategy] = useState("B");
  const [holdDays, setHoldDays] = useState(3);
  const [stopLoss, setStopLoss] = useState(-5);
  const [takeProfit, setTakeProfit] = useState(10);
  const [btResult, setBtResult] = useState<any>(null);
  const [runningBt, setRunningBt] = useState(false);

  // Custom Technical Condition Validator state
  const [conds, setConds] = useState({
    macd_golden_cross: false,
    kdj_low_golden: false,
    above_ma20: true,
    above_boll_mid: true,
    rsi_oversold_rebound: false,
    vol_surge: true,
    min_change_pct: 1.0,
    max_change_pct: 8.5,
  });
  const [valHoldDays, setValHoldDays] = useState(3);
  const [valResult, setValResult] = useState<any>(null);
  const [runningVal, setRunningVal] = useState(false);

  // Daily Review Journal state
  const [reviews, setReviews] = useState<DailyReviewItem[]>([]);
  const [revDate, setRevDate] = useState(new Date().toISOString().slice(0, 10));
  const [revSummary, setRevSummary] = useState("");
  const [revTemp, setRevTemp] = useState(50);
  const [revMood, setRevMood] = useState("平稳");
  const [revLessons, setRevLessons] = useState<string[]>([]);
  const [revContent, setRevContent] = useState("");
  const [revPlan, setRevPlan] = useState("");
  const [revFocus, setRevFocus] = useState("");

  const loadPortfolio = async () => {
    try {
      const res = await api.getPaperPortfolio();
      setPortfolio(res);
      setCapitalInput(String(Math.round(res.account.initial_cash)));
    } catch {
      // ignore
    }
  };

  const loadTracking = async () => {
    try {
      const res = await api.getTracking();
      setSummary(res);
    } catch {
      // ignore
    }
  };

  const loadReviews = async () => {
    try {
      const res = await api.getReviews();
      setReviews(res.items);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadPortfolio();
    loadTracking();
    loadReviews();
  }, [paperTick]);

  const handleAutoFillReview = async () => {
    try {
      const res = await api.getReviewAutoSummary();
      setRevDate(res.trade_date);
      setRevSummary(res.market_summary);
      setRevTemp(res.market_temp);
      setRevFocus(res.focus_codes.join(", "));
      onToast("已自动填充今日大盘情绪、主线板块、排行榜 Top3 与模拟盘摘要");
    } catch (e: any) {
      onToast(`自动汇总失败：${e.message}`);
    }
  };

  const handleSaveReview = async () => {
    await api.saveReview({
      trade_date: revDate,
      market_summary: revSummary,
      market_temp: revTemp,
      mood_tag: revMood,
      lessons_tags: revLessons,
      content: revContent,
      tomorrow_plan: revPlan,
      focus_codes: revFocus
        .split(/[,，\s]+/)
        .map((x) => x.trim())
        .filter(Boolean),
    });
    onToast(`✅ 已保存 ${revDate} 每日复盘记录`);
    await loadReviews();
  };

  const handleRunValidator = async () => {
    setRunningVal(true);
    try {
      const res = await api.runConditionValidator({
        conditions: conds,
        hold_days: valHoldDays,
        stop_loss_pct: -5,
        take_profit_pct: 10,
        sample_size: 12,
      });
      setValResult(res);
      onToast(`历史条件验证完成：共触发 ${res.trade_count} 次，胜率 ${res.win_rate}%`);
    } catch (e: any) {
      onToast(`验证失败：${e.message}`);
    } finally {
      setRunningVal(false);
    }
  };

  const handleApplyCapital = async (resetAccount: boolean) => {
    const val = Number(capitalInput);
    if (!val || val < 1000) return onToast("初始资金需至少 1,000 元");
    setSavingCap(true);
    try {
      await api.configPaperAccount({ initial_cash: val, reset_account: resetAccount });
      onToast(
        resetAccount
          ? `✅ 已清空持仓并重置模拟账户本金为 ¥${val.toLocaleString()}`
          : `✅ 已调整模拟账户总本金为 ¥${val.toLocaleString()}`
      );
      await loadPortfolio();
    } catch (e: any) {
      onToast(`操作失败：${e.message}`);
    } finally {
      setSavingCap(false);
    }
  };

  const handleToggleT1 = async (enabled: boolean) => {
    await api.configPaperAccount({ t_plus_1_enabled: enabled });
    onToast(enabled ? "已开启严格 A 股 T+1 规则（今日买入明日可卖）" : "已关闭 T+1 限制（允许当日随时练手卖出）");
    await loadPortfolio();
  };

  const handleRecordNow = async () => {
    const res = await api.recordTrackingNow();
    onToast(`已将今日 ABC 策略高分信号归档，新增 ${res.recorded} 条追踪记录`);
    await loadTracking();
  };

  const handleRunBacktest = async () => {
    setRunningBt(true);
    try {
      const res = await api.runBacktest({
        strategy: btStrategy,
        hold_days: holdDays,
        stop_loss_pct: stopLoss,
        take_profit_pct: takeProfit,
        sample_size: 12,
      });
      setBtResult(res);
      onToast(`回测完成：共测试 ${res.stock_count} 只活跃股，触发 ${res.trade_count} 笔模拟交易`);
    } catch (e: any) {
      onToast(`回测失败：${e.message}`);
    } finally {
      setRunningBt(false);
    }
  };

  const btChartOption = btResult?.curve?.length
    ? {
        backgroundColor: "transparent",
        tooltip: { trigger: "axis" as const },
        grid: { left: 48, right: 16, top: 20, bottom: 26 },
        xAxis: {
          type: "category" as const,
          data: btResult.curve.map((c: any) => c.date.slice(5)),
          axisLabel: { color: "#94a3b8", fontSize: 11 },
        },
        yAxis: {
          type: "value" as const,
          axisLabel: { color: "#94a3b8", fontSize: 11, formatter: "{value}%" },
          splitLine: { lineStyle: { color: "#1e293b" } },
        },
        series: [
          {
            name: "模拟累计收益%",
            type: "line" as const,
            smooth: true,
            data: btResult.curve.map((c: any) => c.equity_pct),
            lineStyle: { color: "#ef4444", width: 2.5 },
            areaStyle: { color: "rgba(239,68,68,0.12)" },
          },
        ],
      }
    : null;

  const acct = portfolio?.account;

  return (
    <div className="space-y-4">
      {/* Sub-tab Switcher */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setSubTab("account")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold transition ${
              subTab === "account" ? "bg-red-600 text-white" : "bg-slate-950 border border-slate-800 text-slate-300"
            }`}
          >
            <Wallet className="w-4 h-4" />
            虚拟资金模拟炒股账户（可自由设本金 & 买卖）
          </button>
          <button
            onClick={() => setSubTab("backtest")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold transition ${
              subTab === "backtest" ? "bg-blue-600 text-white" : "bg-slate-950 border border-slate-800 text-slate-300"
            }`}
          >
            <LineChart className="w-4 h-4" />
            策略信号自动追踪 & 120日K线回测
          </button>
          <button
            onClick={() => setSubTab("review")}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold transition ${
              subTab === "review" ? "bg-emerald-600 text-white" : "bg-slate-950 border border-slate-800 text-slate-300"
            }`}
          >
            <ClipboardCheck className="w-4 h-4" />
            历史条件验证 & 每日复盘记录
          </button>
        </div>

        {subTab === "account" && (
          <button
            onClick={() => onOpenPaperOrder({ side: "BUY", note: "模拟盘手动买入" })}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold"
          >
            <ShoppingCart className="w-4 h-4" />
            搜索并买入股票
          </button>
        )}
      </div>

      {/* ================= TAB 1: VIRTUAL CASH PAPER ACCOUNT ================= */}
      {subTab === "account" && acct && (
        <div className="space-y-4">
          {/* 5 Asset KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-slate-400">总资产 (元)</div>
              <div className="text-lg font-bold font-mono mt-1">¥{acct.total_assets.toLocaleString()}</div>
              <div className="text-slate-400 font-mono">初始本金 ¥{acct.initial_cash.toLocaleString()}</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-slate-400">可用现金 (元)</div>
              <div className="text-lg font-bold font-mono text-amber-300 mt-1">¥{acct.cash.toLocaleString()}</div>
              <div className="text-slate-400">当前仓位 {acct.position_ratio_pct}%</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-slate-400">持仓总市值 (元)</div>
              <div className="text-lg font-bold font-mono mt-1">¥{acct.market_value.toLocaleString()}</div>
              <div className={`font-mono ${pctClass(acct.floating_pnl)}`}>
                浮盈 {acct.floating_pnl >= 0 ? "+" : ""}
                {acct.floating_pnl.toFixed(2)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-slate-400">累计总盈亏 / 收益率</div>
              <div className={`text-lg font-bold font-mono mt-1 ${pctClass(acct.total_pnl)}`}>
                {acct.total_pnl >= 0 ? "+" : ""}¥{acct.total_pnl.toLocaleString()}
              </div>
              <div className={`font-mono font-semibold ${pctClass(acct.total_return_pct)}`}>
                {fmtPct(acct.total_return_pct)}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-slate-400">已平仓胜率 / 已实现盈亏</div>
              <div className="text-lg font-bold font-mono text-red-400 mt-1">{acct.win_rate}%</div>
              <div className={`font-mono ${pctClass(acct.realized_pnl)}`}>
                {acct.sell_count} 笔 · {acct.realized_pnl >= 0 ? "+" : ""}¥{acct.realized_pnl.toFixed(2)}
              </div>
            </div>
          </div>

          {/* Capital Configuration & T+1 Toggle Bar */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-200">设置模拟本金(元)：</span>
              <input
                type="number"
                min={1000}
                step={10000}
                value={capitalInput}
                onChange={(e) => setCapitalInput(e.target.value)}
                className="w-32 bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 font-mono font-bold text-amber-300"
              />
              {[
                ["5万", 50000],
                ["10万", 100000],
                ["50万", 500000],
                ["100万", 1000000],
              ].map(([lbl, val]) => (
                <button
                  key={String(lbl)}
                  onClick={() => setCapitalInput(String(val))}
                  className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 font-mono"
                >
                  {lbl}
                </button>
              ))}
              <button
                onClick={() => handleApplyCapital(false)}
                disabled={savingCap}
                className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium"
              >
                调整本金
              </button>
              <button
                onClick={() => {
                  if (window.confirm("确定清空所有持仓和交易记录，并按输入框金额重置账户吗？")) {
                    handleApplyCapital(true);
                  }
                }}
                disabled={savingCap}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-red-600/80 text-slate-300 hover:text-white transition"
              >
                <RotateCcw className="w-3.5 h-3.5" /> 重置清零
              </button>
            </div>

            <label className="flex items-center gap-2 cursor-pointer text-slate-300">
              <input
                type="checkbox"
                checked={acct.t_plus_1_enabled}
                onChange={(e) => handleToggleT1(e.target.checked)}
                className="accent-red-500"
              />
              <span>严格 A 股 T+1 规则（今日买明日可卖）</span>
            </label>
          </div>

          {/* Current Positions Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm">当前模拟持仓（{portfolio?.positions.length || 0} 只）</h2>
              <span className="text-xs text-slate-400">
                实时按最新行情计算浮盈 · 也可在「短线购买排行榜」点每只股的「模拟买」下单
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2">股票 / 板块</th>
                    <th className="py-2 text-right">总持仓 / 可卖(T+1)</th>
                    <th className="py-2 text-right">成本价 / 现价</th>
                    <th className="py-2 text-right">持仓市值</th>
                    <th className="py-2 text-right">浮动盈亏 / 比例</th>
                    <th className="py-2 text-right">止盈 / 止损线</th>
                    <th className="py-2 text-right">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {!portfolio?.positions.length ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-slate-500">
                        当前空仓。点击右上角「搜索并买入股票」，或去「短线购买排行榜」挑选高分股点「模拟买」开始实战练手！
                      </td>
                    </tr>
                  ) : (
                    portfolio.positions.map((p) => (
                      <tr key={p.code} onClick={() => onSelectStock(p.code)} className="hover:bg-slate-800/40 cursor-pointer">
                        <td className="py-3">
                          <div className="font-semibold text-sm">
                            {p.name} <span className="font-mono text-xs text-slate-400">{p.code}</span>
                          </div>
                          <div className="text-slate-400">
                            {p.board} · {p.sector} · 买入日 {p.buy_date}
                          </div>
                        </td>
                        <td className="py-3 text-right font-mono">
                          <div className="font-semibold">{p.shares} 股</div>
                          <div className={p.sellable_shares > 0 ? "text-emerald-400" : "text-amber-400"}>
                            可卖 {p.sellable_shares} 股
                          </div>
                        </td>
                        <td className="py-3 text-right font-mono">
                          <div>成本 {p.avg_cost.toFixed(2)}</div>
                          <div className={pctClass(p.day_change_pct)}>
                            现价 {p.current_price.toFixed(2)} ({fmtPct(p.day_change_pct)})
                          </div>
                        </td>
                        <td className="py-3 text-right font-mono font-semibold">¥{p.market_value.toLocaleString()}</td>
                        <td className="py-3 text-right font-mono">
                          <div className={`font-bold text-sm ${pctClass(p.floating_pnl)}`}>
                            {p.floating_pnl >= 0 ? "+" : ""}¥{p.floating_pnl.toFixed(2)}
                          </div>
                          <div className={pctClass(p.floating_pnl_pct)}>{fmtPct(p.floating_pnl_pct)}</div>
                        </td>
                        <td className="py-3 text-right font-mono">
                          <div className="text-red-400">
                            止盈 {p.take_profit_price ? p.take_profit_price.toFixed(2) : "--"}
                          </div>
                          <div className="text-emerald-400">
                            止损 {p.stop_loss_price ? p.stop_loss_price.toFixed(2) : "--"}
                          </div>
                          {p.alert && (
                            <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                              ⚠ {p.alert}
                            </span>
                          )}
                        </td>
                        <td className="py-3 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex gap-1.5">
                            <button
                              onClick={() =>
                                onOpenPaperOrder({
                                  side: "BUY",
                                  code: p.code,
                                  name: p.name,
                                  price: p.current_price,
                                  stopLoss: p.stop_loss_price ?? undefined,
                                  takeProfit: p.take_profit_price ?? undefined,
                                  note: "持仓加仓",
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-red-600/20 border border-red-500/40 text-red-300 hover:bg-red-600 hover:text-white"
                            >
                              加仓
                            </button>
                            <button
                              onClick={() =>
                                onOpenPaperOrder({
                                  side: "SELL",
                                  code: p.code,
                                  name: p.name,
                                  price: p.current_price,
                                  sellableShares: p.sellable_shares,
                                  totalShares: p.shares,
                                  note: "模拟卖出",
                                })
                              }
                              className="px-2.5 py-1 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600 hover:text-white"
                            >
                              卖出
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Historical Trades Ledger */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <h2 className="font-bold text-sm">模拟交易交割单（含佣金与印花税）</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2">成交时间</th>
                    <th className="py-2">方向</th>
                    <th className="py-2">股票</th>
                    <th className="py-2 text-right">成交价</th>
                    <th className="py-2 text-right">股数</th>
                    <th className="py-2 text-right">成交金额</th>
                    <th className="py-2 text-right">税费</th>
                    <th className="py-2 text-right">已实现盈亏</th>
                    <th className="py-2">备注</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {!portfolio?.trades.length ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        暂无模拟交易记录
                      </td>
                    </tr>
                  ) : (
                    portfolio.trades.map((t) => (
                      <tr key={t.id} onClick={() => onSelectStock(t.code)} className="hover:bg-slate-800/40 cursor-pointer">
                        <td className="py-2.5 font-mono text-slate-400">{t.trade_time.replace("T", " ")}</td>
                        <td className="py-2.5">
                          <span
                            className={`px-2 py-0.5 rounded font-semibold ${
                              t.side === "BUY" ? "bg-red-500/20 text-red-300" : "bg-emerald-500/20 text-emerald-300"
                            }`}
                          >
                            {t.side === "BUY" ? "买入" : "卖出"}
                          </span>
                        </td>
                        <td className="py-2.5 font-medium">
                          {t.name} <span className="font-mono text-slate-400">{t.code}</span>
                        </td>
                        <td className="py-2.5 text-right font-mono">{t.price.toFixed(2)}</td>
                        <td className="py-2.5 text-right font-mono">{t.shares}</td>
                        <td className="py-2.5 text-right font-mono">¥{t.amount.toLocaleString()}</td>
                        <td className="py-2.5 text-right font-mono text-slate-400">¥{t.fee.toFixed(2)}</td>
                        <td className={`py-2.5 text-right font-mono font-bold ${pctClass(t.realized_pnl)}`}>
                          {t.realized_pnl !== null
                            ? `${t.realized_pnl >= 0 ? "+" : ""}¥${t.realized_pnl.toFixed(2)} (${fmtPct(t.realized_pnl_pct)})`
                            : "--"}
                        </td>
                        <td className="py-2.5 text-slate-400">{t.note}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 2: STRATEGY SIGNAL TRACKING & K-LINE BACKTEST ================= */}
      {subTab === "backtest" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {(["A", "B", "C"] as const).map((k) => {
              const st = summary?.strategies?.[k] || {
                count: 0,
                evaluated: 0,
                win_rate: 0,
                profit_loss_ratio: 0,
                cum_return_pct: 0,
                eval_horizon: k === "C" ? "T+5" : "T+1",
              };
              const title = k === "A" ? "策略 A · 盘中追击" : k === "B" ? "策略 B · 尾盘潜伏" : "策略 C · 事件波段";
              return (
                <div key={k} className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-sm">{title}</span>
                    <span className="px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 font-mono">
                      记录 {st.count} 笔 · 已评估 {st.evaluated}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-1 text-center font-mono">
                    <div className="p-2 rounded bg-slate-950 border border-slate-800">
                      <div className="text-[11px] text-slate-400">{st.eval_horizon} 胜率</div>
                      <div className="text-base font-bold text-red-400">{st.win_rate}%</div>
                    </div>
                    <div className="p-2 rounded bg-slate-950 border border-slate-800">
                      <div className="text-[11px] text-slate-400">盈亏比</div>
                      <div className="text-base font-bold">{st.profit_loss_ratio}</div>
                    </div>
                    <div className="p-2 rounded bg-slate-950 border border-slate-800">
                      <div className="text-[11px] text-slate-400">累计收益</div>
                      <div className={`text-base font-bold ${pctClass(st.cum_return_pct)}`}>{fmtPct(st.cum_return_pct)}</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-sm">真实历史日K线策略回测引擎（近 120 交易日）</h2>
                <p className="text-xs text-slate-400">拉取当前排行榜高活跃标的近 120 日真实日K线，按所选策略与止盈止损执行本地回测</p>
              </div>
              <button
                onClick={handleRunBacktest}
                disabled={runningBt}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {runningBt ? "正在拉取真实K线并回测..." : "立即运行历史回测"}
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-slate-400">测试策略</span>
                <select
                  value={btStrategy}
                  onChange={(e) => setBtStrategy(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5"
                >
                  <option value="A">策略 A (放量突破)</option>
                  <option value="B">策略 B (尾盘稳健潜伏)</option>
                  <option value="C">策略 C (趋势回踩启动)</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">持有周期 (交易日)</span>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={holdDays}
                  onChange={(e) => setHoldDays(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">止损线 (%)</span>
                <input
                  type="number"
                  max={-1}
                  min={-20}
                  value={stopLoss}
                  onChange={(e) => setStopLoss(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-slate-400">止盈线 (%)</span>
                <input
                  type="number"
                  min={2}
                  max={50}
                  value={takeProfit}
                  onChange={(e) => setTakeProfit(Number(e.target.value))}
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono"
                />
              </label>
            </div>

            {btResult && (
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs font-mono">
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">触发交易数</div>
                    <div className="text-base font-bold">{btResult.trade_count} 笔</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">历史胜率</div>
                    <div className="text-base font-bold text-red-400">{btResult.win_rate}%</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">单笔均收益</div>
                    <div className={`text-base font-bold ${pctClass(btResult.avg_return_pct)}`}>{fmtPct(btResult.avg_return_pct)}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">组合模拟收益</div>
                    <div className={`text-base font-bold ${pctClass(btResult.total_return_pct)}`}>{fmtPct(btResult.total_return_pct)}</div>
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">最大回撤</div>
                    <div className="text-base font-bold text-emerald-400">{fmtPct(btResult.max_drawdown_pct)}</div>
                  </div>
                </div>
                {btChartOption && <EChartBox option={btChartOption} height={190} />}
              </div>
            )}
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-sm">每日推荐信号自动追踪台账</h2>
                <p className="text-xs text-slate-400">自动记录高分信号触发价，后续交易日自动回填 T+1 / T+3 / T+5 实绩</p>
              </div>
              <button
                onClick={handleRecordNow}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs"
              >
                <BookmarkPlus className="w-3.5 h-3.5" /> 立即归档当前信号
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2">触发日期</th>
                    <th className="py-2">策略</th>
                    <th className="py-2">股票 / 板块</th>
                    <th className="py-2 text-right">触发价</th>
                    <th className="py-2 text-right">评分 / 大盘温度</th>
                    <th className="py-2 text-right">T+1 最高</th>
                    <th className="py-2 text-right">T+1 收盘</th>
                    <th className="py-2 text-right">T+3 收盘</th>
                    <th className="py-2 text-right">T+5 收盘</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {!summary?.records?.length ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-500">
                        暂无历史归档信号
                      </td>
                    </tr>
                  ) : (
                    summary.records.slice(0, 30).map((r: any) => (
                      <tr key={r.id} onClick={() => onSelectStock(r.code)} className="hover:bg-slate-800/40 cursor-pointer">
                        <td className="py-2.5 font-mono">{r.trade_date}</td>
                        <td className="py-2.5">
                          <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 font-semibold">策略 {r.strategy_type}</span>
                        </td>
                        <td className="py-2.5">
                          <span className="font-semibold">{r.name}</span>{" "}
                          <span className="font-mono text-slate-400">{r.code}</span>{" "}
                          <span className="text-slate-500">{r.board}</span>
                        </td>
                        <td className="py-2.5 text-right font-mono">{Number(r.trigger_price).toFixed(2)}</td>
                        <td className="py-2.5 text-right font-mono">
                          {r.total_score}分 / {r.market_temp}°
                        </td>
                        <td className={`py-2.5 text-right font-mono ${pctClass(r.t1_high_pct)}`}>{fmtPct(r.t1_high_pct)}</td>
                        <td className={`py-2.5 text-right font-mono ${pctClass(r.t1_close_pct)}`}>{fmtPct(r.t1_close_pct)}</td>
                        <td className={`py-2.5 text-right font-mono ${pctClass(r.t3_close_pct)}`}>{fmtPct(r.t3_close_pct)}</td>
                        <td className={`py-2.5 text-right font-mono ${pctClass(r.t5_close_pct)}`}>{fmtPct(r.t5_close_pct)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: CUSTOM CONDITION VALIDATOR & DAILY REVIEW JOURNAL ================= */}
      {subTab === "review" && (
        <div className="space-y-4">
          {/* Custom Historical Condition Validator */}
          <div className="bg-slate-900 border border-blue-500/30 rounded-xl p-4 space-y-3.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-bold text-sm">🧪 自定义技术指标历史条件验证器（MACD / KDJ / RSI / BOLL / MA20）</h2>
                <p className="text-slate-400">自由勾选技术面组合条件，在真实 120 日历史日 K 线上验证历史触发胜率与盈亏比</p>
              </div>
              <button
                onClick={handleRunValidator}
                disabled={runningVal}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5" />
                {runningVal ? "正在验证历史条件..." : "运行历史条件验证"}
              </button>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2">
              {(
                [
                  ["macd_golden_cross", "MACD 金叉"],
                  ["kdj_low_golden", "KDJ 低位金叉"],
                  ["above_ma20", "收盘站上 MA20"],
                  ["above_boll_mid", "站上 BOLL 中轨"],
                  ["rsi_oversold_rebound", "RSI6 超卖反抽"],
                  ["vol_surge", "放量 ≥ 1.35 倍"],
                ] as const
              ).map(([k, lbl]) => (
                <label
                  key={k}
                  className={`flex items-center gap-2 p-2.5 rounded-lg border cursor-pointer ${
                    conds[k] ? "bg-blue-500/15 border-blue-500/50 text-blue-200" : "bg-slate-950 border-slate-800 text-slate-400"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={conds[k]}
                    onChange={(e) => setConds({ ...conds, [k]: e.target.checked })}
                    className="accent-blue-500"
                  />
                  <span>{lbl}</span>
                </label>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2">
                <span className="text-slate-400">单日涨幅区间(%)：</span>
                <input
                  type="number"
                  value={conds.min_change_pct}
                  onChange={(e) => setConds({ ...conds, min_change_pct: Number(e.target.value) })}
                  className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono"
                />
                <span>~</span>
                <input
                  type="number"
                  value={conds.max_change_pct}
                  onChange={(e) => setConds({ ...conds, max_change_pct: Number(e.target.value) })}
                  className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono"
                />
              </label>
              <label className="flex items-center gap-2">
                <span className="text-slate-400">验证持有天数：</span>
                <input
                  type="number"
                  min={1}
                  max={15}
                  value={valHoldDays}
                  onChange={(e) => setValHoldDays(Number(e.target.value))}
                  className="w-16 bg-slate-950 border border-slate-800 rounded px-2 py-1 font-mono"
                />
              </label>
            </div>

            {valResult && (
              <div className="space-y-3 pt-2 border-t border-slate-800">
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center font-mono">
                  <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">历史触发次数</div>
                    <div className="text-base font-bold">{valResult.trade_count} 次</div>
                  </div>
                  <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">条件历史胜率</div>
                    <div className="text-base font-bold text-red-400">{valResult.win_rate}%</div>
                  </div>
                  <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">单次均收益</div>
                    <div className={`text-base font-bold ${pctClass(valResult.avg_return_pct)}`}>{fmtPct(valResult.avg_return_pct)}</div>
                  </div>
                  <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">盈亏比</div>
                    <div className="text-base font-bold text-amber-300">{valResult.profit_loss_ratio}</div>
                  </div>
                  <div className="p-2.5 rounded bg-slate-950 border border-slate-800">
                    <div className="text-slate-400">最大回撤</div>
                    <div className="text-base font-bold text-emerald-400">{fmtPct(valResult.max_drawdown_pct)}</div>
                  </div>
                </div>
                {valResult.trades?.length > 0 && (
                  <div className="max-h-52 overflow-y-auto">
                    <table className="w-full text-left">
                      <thead className="text-slate-400 border-b border-slate-800">
                        <tr>
                          <th className="py-1.5">股票</th>
                          <th className="py-1.5">触发日 → 退出日</th>
                          <th className="py-1.5 text-right">买价 → 卖价</th>
                          <th className="py-1.5 text-right">收益率</th>
                          <th className="py-1.5 text-right">退出原因</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60 font-mono">
                        {valResult.trades.slice(0, 15).map((t: any, idx: number) => (
                          <tr key={idx} onClick={() => onSelectStock(t.code)} className="hover:bg-slate-800/40 cursor-pointer">
                            <td className="py-1.5 font-sans">
                              {t.name} <span className="font-mono text-slate-400">{t.code}</span>
                            </td>
                            <td className="py-1.5 text-slate-400">
                              {t.entry_date} → {t.exit_date}
                            </td>
                            <td className="py-1.5 text-right">
                              {t.entry_price} → {t.exit_price}
                            </td>
                            <td className={`py-1.5 text-right font-bold ${pctClass(t.return_pct)}`}>{fmtPct(t.return_pct)}</td>
                            <td className="py-1.5 text-right font-sans text-slate-400">{t.exit_reason}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Daily Review Journal */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 text-xs">
            <div className="xl:col-span-7 bg-slate-900 border border-emerald-500/30 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-bold text-sm">📝 每日复盘记录本（SQLite 永久保存）</h2>
                <button
                  onClick={handleAutoFillReview}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-600 hover:text-white"
                >
                  <Sparkles className="w-3.5 h-3.5" /> 一键带入今日大盘与账户摘要
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <label className="space-y-1">
                  <span className="text-slate-400">复盘日期</span>
                  <input
                    type="date"
                    value={revDate}
                    onChange={(e) => setRevDate(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-400">今日交易心态</span>
                  <select
                    value={revMood}
                    onChange={(e) => setRevMood(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5"
                  >
                    <option value="冷静克制">冷静克制</option>
                    <option value="平稳">平稳</option>
                    <option value="偏贪婪追高">偏贪婪追高</option>
                    <option value="偏恐慌焦虑">偏恐慌焦虑</option>
                  </select>
                </label>
                <label className="space-y-1 col-span-2 sm:col-span-1">
                  <span className="text-slate-400">明日重点股票代码</span>
                  <input
                    type="text"
                    value={revFocus}
                    onChange={(e) => setRevFocus(e.target.value)}
                    placeholder="如 600580, 001270"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono"
                  />
                </label>
              </div>

              <div className="space-y-1">
                <span className="text-slate-400">大盘与模拟盘自动摘要</span>
                <textarea
                  rows={3}
                  value={revSummary}
                  onChange={(e) => setRevSummary(e.target.value)}
                  placeholder="可点击右上角「一键带入今日大盘与账户摘要」自动生成..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5 text-slate-300"
                />
              </div>

              <div className="space-y-1.5">
                <span className="text-slate-400">今日操作得失标签（可多选）</span>
                <div className="flex flex-wrap gap-1.5">
                  {LESSON_PRESETS.map((tag) => {
                    const on = revLessons.includes(tag);
                    return (
                      <button
                        key={tag}
                        onClick={() =>
                          setRevLessons(on ? revLessons.filter((x) => x !== tag) : [...revLessons, tag])
                        }
                        className={`px-2.5 py-1 rounded-lg border ${
                          on ? "bg-emerald-600 border-emerald-500 text-white" : "bg-slate-950 border-slate-800 text-slate-400"
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-slate-400">今日复盘笔记（为什么赚/为什么亏）</span>
                <textarea
                  rows={3}
                  value={revContent}
                  onChange={(e) => setRevContent(e.target.value)}
                  placeholder="记录今天的买卖逻辑、盘面节奏变化、做T失误或亮点..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5"
                />
              </div>

              <div className="space-y-1">
                <span className="text-slate-400">明日作战计划与失效条件</span>
                <textarea
                  rows={2}
                  value={revPlan}
                  onChange={(e) => setRevPlan(e.target.value)}
                  placeholder="明天开盘重点盯哪个板块？如果低于什么条件就放弃或止损？"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg p-2.5"
                />
              </div>

              <button
                onClick={handleSaveReview}
                className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
              >
                保存 {revDate} 复盘日记
              </button>
            </div>

            <div className="xl:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
              <h2 className="font-bold text-sm">历史复盘档案 ({reviews.length} 篇)</h2>
              <div className="space-y-2.5 max-h-[560px] overflow-y-auto pr-1">
                {reviews.length === 0 ? (
                  <div className="py-12 text-center text-slate-500">暂无复盘日记，写下今天的第一篇复盘吧！</div>
                ) : (
                  reviews.map((r) => (
                    <div
                      key={r.trade_date}
                      onClick={() => {
                        setRevDate(r.trade_date);
                        setRevSummary(r.market_summary);
                        setRevTemp(r.market_temp);
                        setRevMood(r.mood_tag);
                        setRevLessons(r.lessons_tags || []);
                        setRevContent(r.content);
                        setRevPlan(r.tomorrow_plan);
                        setRevFocus((r.focus_codes || []).join(", "));
                      }}
                      className="p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/50 cursor-pointer space-y-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-sm">{r.trade_date}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">{r.mood_tag}</span>
                          <span className="font-mono text-amber-300">{r.market_temp}°</span>
                        </div>
                        <button
                          onClick={async (e) => {
                            e.stopPropagation();
                            await api.deleteReview(r.trade_date);
                            onToast(`已删除 ${r.trade_date} 复盘`);
                            await loadReviews();
                          }}
                          className="text-slate-500 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {r.lessons_tags?.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {r.lessons_tags.map((t) => (
                            <span key={t} className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300">
                              {t}
                            </span>
                          ))}
                        </div>
                      )}
                      {r.content && <div className="text-slate-300 line-clamp-2">{r.content}</div>}
                      {r.tomorrow_plan && <div className="text-slate-400 line-clamp-1">明日计划：{r.tomorrow_plan}</div>}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
