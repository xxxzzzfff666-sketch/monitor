import { useEffect, useMemo, useRef, useState } from "react";
import {
  LayoutDashboard,
  Trophy,
  Zap,
  Target,
  Newspaper,
  Globe,
  Flame,
  LineChart,
  Settings,
  Search,
  Volume2,
  VolumeX,
  Star,
  Compass,
  Lock,
  Unlock,
} from "lucide-react";
import { api, fmtPct, pctClass, setStoredAdminPin } from "./api";
import type {
  AnomalyItem,
  AppSettings,
  GlobalNewsItem,
  LeaderboardItem,
  MarketOverview,
  PaperOrderPreset,
  WatchlistItem,
} from "./types";
import { DashboardPage } from "./pages/DashboardPage";
import { LeaderboardPage } from "./pages/LeaderboardPage";
import { RadarPage } from "./pages/RadarPage";
import { StrategiesPage } from "./pages/StrategiesPage";
import { AnnouncementsPage } from "./pages/AnnouncementsPage";
import { GlobalNewsPage } from "./pages/GlobalNewsPage";
import { WatchlistPage } from "./pages/WatchlistPage";
import { SectorsPage } from "./pages/SectorsPage";
import { LhbPage } from "./pages/LhbPage";
import { TrackingPage } from "./pages/TrackingPage";
import { SettingsPage } from "./pages/SettingsPage";
import { StockDrawer } from "./components/StockDrawer";
import { PaperTradeModal } from "./components/PaperTradeModal";

const NAV_ITEMS = [
  { id: "dashboard", label: "总览驾驶舱", icon: LayoutDashboard },
  { id: "leaderboard", label: "短线购买排行榜", icon: Trophy, highlight: true },
  { id: "watchlist", label: "自选与价格预警", icon: Star },
  { id: "sectors", label: "行业概念地域板块", icon: Compass },
  { id: "radar", label: "盘中异动雷达", icon: Zap },
  { id: "strategies", label: "ABC 策略选股", icon: Target },
  { id: "global_news", label: "国际国内财经", icon: Globe },
  { id: "announcements", label: "公告与排雷库", icon: Newspaper },
  { id: "lhb", label: "盘后龙虎榜", icon: Flame },
  { id: "tracking", label: "模拟盘/验证/复盘", icon: LineChart },
  { id: "settings", label: "参数与企业微信", icon: Settings },
];

function playBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.14);
  } catch {
    // ignore browser autoplay restriction
  }
}

export function App() {
  const [activeTab, setActiveTab] = useState("dashboard");
  const [overview, setOverview] = useState<MarketOverview | null>(null);
  const [leaderboardTop, setLeaderboardTop] = useState<LeaderboardItem[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyItem[]>([]);
  const [majorNews, setMajorNews] = useState<GlobalNewsItem[]>([]);
  const [newsTick, setNewsTick] = useState(0);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [drawerCode, setDrawerCode] = useState<string | null>(null);
  const [paperOrder, setPaperOrder] = useState<PaperOrderPreset | null>(null);
  const [paperTick, setPaperTick] = useState(0);
  const [soundOn, setSoundOn] = useState(true);
  const [wsOnline, setWsOnline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [shareMode, setShareMode] = useState(false);
  const [isAdmin, setIsAdmin] = useState(true);
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState("");

  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<
    Array<{ code: string; name: string; board: string; sector: string; price: number; change_pct: number }>
  >([]);
  const soundRef = useRef(soundOn);
  soundRef.current = soundOn;

  const showToast = (msg: string) => {
    setToast(msg);
    window.clearTimeout((window as any)._toastT);
    (window as any)._toastT = window.setTimeout(() => setToast(null), 3000);
  };

  const watchlistCodes = useMemo(() => new Set(watchlist.map((w) => w.code)), [watchlist]);

  const loadMajorNews = async () => {
    try {
      const gn = await api.getGlobalNews({ importance_min: 1, limit: 12 });
      // Prefer important items first on dashboard
      const sorted = [...gn.items].sort((a, b) => b.importance - a.importance);
      setMajorNews(sorted.slice(0, 6));
    } catch {
      // ignore
    }
  };

  const loadInitial = async () => {
    try {
      const [ov, lb, anom, wl, st, auth] = await Promise.all([
        api.getOverview(),
        api.getLeaderboard({ min_score: 70 }),
        api.getAnomalies({ exclude_mine: true }),
        api.getWatchlist(),
        api.getSettings(),
        api.getAuthStatus(),
      ]);
      setOverview(ov);
      setLeaderboardTop(lb.items.slice(0, 10));
      setAnomalies(anom.items.slice(0, 20));
      setWatchlist(wl.items);
      setSoundOn(st.sound_enabled);
      setShareMode(auth.share_mode);
      setIsAdmin(auth.is_admin);
      await loadMajorNews();
    } catch {
      // backend may still be warming up
    }
  };

  useEffect(() => {
    loadInitial();

    let ws: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let alive = true;

    const connect = () => {
      if (!alive) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${window.location.host}/ws/realtime`);
      ws.onopen = () => setWsOnline(true);
      ws.onclose = () => {
        setWsOnline(false);
        if (alive) reconnectTimer = window.setTimeout(connect, 3500);
      };
      ws.onerror = () => {
        ws?.close();
      };
      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.type === "market_pulse") {
            if (msg.overview) setOverview(msg.overview);
            if (msg.leaderboard_top) setLeaderboardTop(msg.leaderboard_top);
            if (msg.new_anomalies?.length) {
              setAnomalies((prev) => [...msg.new_anomalies, ...prev].slice(0, 60));
              if (soundRef.current && msg.new_anomalies.some((a: AnomalyItem) => a.score >= 82)) {
                playBeep();
              }
            }
            if (msg.price_alerts?.length) {
              if (soundRef.current) playBeep();
              const pa = msg.price_alerts[0];
              showToast(`🔔 自选预警：${pa.name}(${pa.code}) ${pa.reason}`);
            }
            setRefreshTick((t) => t + 1);
          } else if (msg.type === "global_news_updated") {
            setNewsTick((t) => t + 1);
            loadMajorNews();
          }
        } catch {
          // ignore
        }
      };
    };

    connect();
    return () => {
      alive = false;
      window.clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, []);

  useEffect(() => {
    const q = searchQ.trim();
    if (!q) {
      setSearchResults([]);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .searchStocks(q)
        .then((res) => setSearchResults(res.items))
        .catch(() => {});
    }, 200);
    return () => window.clearTimeout(timer);
  }, [searchQ]);

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await api.refreshMarket();
      setOverview(res.overview);
      const lb = await api.getLeaderboard({ min_score: 70 });
      setLeaderboardTop(lb.items.slice(0, 10));
      setRefreshTick((t) => t + 1);
      showToast(`已刷新全市场 ${res.overview.total_stocks} 只股票实时行情`);
    } catch (e: any) {
      showToast(`刷新失败：${e.message}`);
    } finally {
      setRefreshing(false);
    }
  };

  const handleToggleWatchlist = async (code: string, name: string) => {
    try {
      if (watchlistCodes.has(code)) {
        await api.removeWatchlist(code);
        showToast(`已移出自选：${name} (${code})`);
      } else {
        await api.addWatchlist(code, name);
        showToast(`已加入自选：${name} (${code})`);
      }
      const wl = await api.getWatchlist();
      setWatchlist(wl.items);
    } catch (e: any) {
      showToast(e.message || "操作失败");
    }
  };

  const handleUnlockAdmin = async () => {
    try {
      const res = await api.verifyAdminPin(pinInput);
      if (res.ok) {
        setStoredAdminPin(pinInput.trim());
        setIsAdmin(true);
        setPinModalOpen(false);
        setPinInput("");
        showToast("✅ 已解锁管理员权限");
      } else {
        showToast("❌ 管理员口令错误");
      }
    } catch {
      showToast("验证失败");
    }
  };

  const handleSettingsChanged = (s: AppSettings) => {
    setSoundOn(s.sound_enabled);
    setRefreshTick((t) => t + 1);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-3 sm:px-5 py-2.5">
        <div className="max-w-[1640px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2 shrink-0 cursor-pointer" onClick={() => setActiveTab("dashboard")}>
              <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-red-500 to-amber-500 text-slate-950 flex items-center justify-center font-black text-xs">
                A+
              </div>
              <div>
                <div className="font-bold text-sm leading-tight">A股全景监测台</div>
                <div className="text-[11px] text-slate-400">全板块量化辅助 · 本地版</div>
              </div>
            </div>

            {/* Live Indices */}
            <div className="hidden xl:flex items-center gap-3 pl-3 border-l border-slate-800 text-xs font-mono">
              {(overview?.indices || []).slice(0, 5).map((idx) => (
                <div key={idx.code} className="flex items-center gap-1.5">
                  <span className="text-slate-400">{idx.name.replace("指数", "").replace("成指", "成")}</span>
                  <span className={`font-semibold ${pctClass(idx.change_pct)}`}>{idx.price.toFixed(2)}</span>
                  <span className={pctClass(idx.change_pct)}>{fmtPct(idx.change_pct)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Global Stock Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="搜代码/名称/行业..."
                className="bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs w-44 sm:w-52 focus:outline-none focus:border-blue-500"
              />
              {searchResults.length > 0 && (
                <div className="absolute right-0 mt-1 w-72 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl z-50 overflow-hidden max-h-80 overflow-y-auto">
                  {searchResults.map((r) => (
                    <div
                      key={r.code}
                      onClick={() => {
                        setDrawerCode(r.code);
                        setSearchQ("");
                        setSearchResults([]);
                      }}
                      className="flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-800 cursor-pointer border-b border-slate-800/60 last:border-0"
                    >
                      <div>
                        <span className="font-semibold">{r.name}</span>{" "}
                        <span className="font-mono text-slate-400">{r.code}</span>
                        <div className="text-[11px] text-slate-500">
                          {r.board} · {r.sector}
                        </div>
                      </div>
                      <div className="text-right font-mono">
                        <div>{r.price.toFixed(2)}</div>
                        <div className={pctClass(r.change_pct)}>{fmtPct(r.change_pct)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {overview && (
              <span className="px-2.5 py-1 rounded-lg bg-red-500/15 text-red-300 text-xs font-mono font-semibold">
                情绪 {overview.temperature}°
              </span>
            )}

            {shareMode && (
              <button
                onClick={() => {
                  if (isAdmin) {
                    setStoredAdminPin("");
                    setIsAdmin(false);
                    showToast("已切换回访客只读模式");
                  } else {
                    setPinModalOpen(true);
                  }
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium ${
                  isAdmin
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "bg-amber-500/15 border-amber-500/40 text-amber-300"
                }`}
              >
                {isAdmin ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                {isAdmin ? "管理员" : "访客只读"}
              </button>
            )}

            <button
              onClick={() => setSoundOn((v) => !v)}
              className="p-1.5 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-600 text-slate-300"
              title={soundOn ? "关闭异动提示音" : "开启异动提示音"}
            >
              {soundOn ? <Volume2 className="w-4 h-4 text-amber-400" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
            </button>

            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-800 text-xs text-slate-400">
              <span className={`w-2 h-2 rounded-full ${wsOnline ? "bg-emerald-400" : "bg-amber-400"}`} />
              {wsOnline ? "实时推送中" : "连接中"}
            </span>
          </div>
        </div>
      </header>

      {/* Mobile Nav */}
      <nav className="lg:hidden bg-slate-900 border-b border-slate-800 px-3 py-2 overflow-x-auto">
        <div className="flex items-center gap-1.5 whitespace-nowrap">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium ${
                  active ? "bg-blue-600 text-white" : "bg-slate-950 border border-slate-800 text-slate-300"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Main Container */}
      <div className="max-w-[1640px] mx-auto flex">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex flex-col w-56 shrink-0 bg-slate-900/50 border-r border-slate-800 p-3 gap-1 sticky top-[57px] self-start min-h-[calc(100vh-57px)]">
          <div className="text-[11px] font-medium text-slate-500 px-2.5 py-1">监测与选股导航</div>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs font-medium transition ${
                  active
                    ? "bg-blue-600 text-white"
                    : item.highlight
                      ? "text-amber-300 hover:bg-slate-800/80"
                      : "text-slate-300 hover:bg-slate-800/70"
                }`}
              >
                <span className="flex items-center gap-2">
                  <Icon className="w-4 h-4" />
                  {item.label}
                </span>
                {item.highlight && !active && (
                  <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">TOP</span>
                )}
              </button>
            );
          })}

          {/* Sidebar Watchlist */}
          <div className="mt-4 pt-4 border-t border-slate-800 px-1 space-y-2">
            <div className="flex items-center justify-between text-xs px-1.5">
              <span className="text-slate-400 font-medium">我的自选监控</span>
              <span className="font-mono text-slate-500">{watchlist.length} 只</span>
            </div>
            <div className="space-y-1 max-h-64 overflow-y-auto">
              {watchlist.length === 0 ? (
                <div className="text-[11px] text-slate-500 px-1.5">点击任意股票的「加自选」收藏</div>
              ) : (
                watchlist.map((w) => (
                  <div
                    key={w.code}
                    onClick={() => setDrawerCode(w.code)}
                    className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-slate-900 border border-slate-800/80 hover:border-blue-500/60 cursor-pointer text-xs"
                  >
                    <span className="truncate font-medium">{w.name}</span>
                    <span className={`font-mono ${pctClass(w.change_pct)}`}>{fmtPct(w.change_pct)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main className="flex-1 min-w-0 p-3 sm:p-5">
          {activeTab === "dashboard" && (
            <DashboardPage
              overview={overview}
              leaderboard={leaderboardTop}
              anomalies={anomalies}
              majorNews={majorNews}
              refreshing={refreshing}
              onRefresh={handleManualRefresh}
              onSelectStock={setDrawerCode}
              onNavigate={setActiveTab}
            />
          )}
          {activeTab === "leaderboard" && (
            <LeaderboardPage
              onSelectStock={setDrawerCode}
              watchlistCodes={watchlistCodes}
              onToggleWatchlist={handleToggleWatchlist}
              refreshTick={refreshTick}
              onToast={showToast}
              onOpenPaperOrder={setPaperOrder}
            />
          )}
          {activeTab === "watchlist" && (
            <WatchlistPage
              onSelectStock={setDrawerCode}
              onOpenPaperOrder={setPaperOrder}
              onToast={showToast}
              onWatchlistChanged={async () => {
                const wl = await api.getWatchlist();
                setWatchlist(wl.items);
              }}
              refreshTick={refreshTick}
            />
          )}
          {activeTab === "sectors" && <SectorsPage onSelectStock={setDrawerCode} refreshTick={refreshTick} />}
          {activeTab === "radar" && <RadarPage onSelectStock={setDrawerCode} refreshTick={refreshTick} />}
          {activeTab === "strategies" && (
            <StrategiesPage
              onSelectStock={setDrawerCode}
              watchlistCodes={watchlistCodes}
              onToggleWatchlist={handleToggleWatchlist}
              refreshTick={refreshTick}
            />
          )}
          {activeTab === "global_news" && <GlobalNewsPage onToast={showToast} newsTick={newsTick} />}
          {activeTab === "announcements" && <AnnouncementsPage onSelectStock={setDrawerCode} onToast={showToast} />}
          {activeTab === "lhb" && <LhbPage onSelectStock={setDrawerCode} onToast={showToast} />}
          {activeTab === "tracking" && (
            <TrackingPage
              onSelectStock={setDrawerCode}
              onToast={showToast}
              onOpenPaperOrder={setPaperOrder}
              paperTick={paperTick}
            />
          )}
          {activeTab === "settings" && (
            <SettingsPage onToast={showToast} onSettingsChanged={handleSettingsChanged} />
          )}
        </main>
      </div>

      {/* Global Stock Penetration Drawer */}
      <StockDrawer
        code={drawerCode}
        onClose={() => setDrawerCode(null)}
        inWatchlist={drawerCode ? watchlistCodes.has(drawerCode) : false}
        onToggleWatchlist={handleToggleWatchlist}
        onOpenPaperOrder={setPaperOrder}
      />

      {/* Global Virtual Cash Paper Trading Modal */}
      <PaperTradeModal
        preset={paperOrder}
        onClose={() => setPaperOrder(null)}
        onDone={(msg) => {
          showToast(msg);
          setPaperTick((t) => t + 1);
        }}
      />

      {/* Admin PIN Unlock Modal */}
      {pinModalOpen && (
        <div
          className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4"
          onClick={() => setPinModalOpen(false)}
        >
          <div
            className="w-full max-w-xs bg-slate-900 border border-slate-700 rounded-2xl p-5 space-y-3 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="font-bold text-sm flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-amber-400" /> 输入管理员口令解锁
            </div>
            <p className="text-slate-400">公开分享模式下，访客可自由浏览全部行情、榜单与图表；输入管理员口令后可修改配置与模拟盘下单。</p>
            <input
              type="password"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleUnlockAdmin()}
              placeholder="请输入管理员口令"
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-sm font-mono"
            />
            <div className="flex gap-2">
              <button
                onClick={() => setPinModalOpen(false)}
                className="flex-1 py-2 rounded-lg bg-slate-800 text-slate-300"
              >
                取消
              </button>
              <button
                onClick={handleUnlockAdmin}
                className="flex-1 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold"
              >
                解锁
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 border border-blue-500/60 text-slate-100 px-4 py-2.5 rounded-xl shadow-2xl text-xs max-w-sm">
          {toast}
        </div>
      )}
    </div>
  );
}
