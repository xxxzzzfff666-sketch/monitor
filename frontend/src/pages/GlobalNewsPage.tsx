import { useEffect, useState } from "react";
import { Globe, RefreshCw, Search, Flame, ExternalLink } from "lucide-react";
import { api } from "../api";
import type { GlobalNewsItem, GlobalNewsResponse } from "../types";

interface Props {
  onToast: (msg: string) => void;
  newsTick: number;
}

const CATEGORIES = ["全部", "宏观政策", "央行利率", "国际政经", "美股科技", "大宗汇率", "A股要闻", "行业动态"];

export function GlobalNewsPage({ onToast, newsTick }: Props) {
  const [region, setRegion] = useState<"all" | "domestic" | "international">("all");
  const [category, setCategory] = useState("全部");
  const [majorOnly, setMajorOnly] = useState(false);
  const [q, setQ] = useState("");
  const [data, setData] = useState<GlobalNewsResponse | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    try {
      const res = await api.getGlobalNews({
        region,
        category,
        importance_min: majorOnly ? 2 : 1,
        q: q.trim() || undefined,
        limit: 100,
      });
      setData(res);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    const t = window.setTimeout(load, 150);
    return () => window.clearTimeout(t);
  }, [region, category, majorOnly, q, newsTick]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await api.refreshGlobalNews();
      onToast(`已同步华尔街见闻 / 同花顺 / 新浪 7×24 全球快讯，新增 ${res.inserted} 条`);
      await load();
    } catch (e: any) {
      onToast(`刷新失败：${e.message}`);
    } finally {
      setRefreshing(false);
    }
  };

  const items = data?.items || [];
  const stats = data?.stats || { total: 0, domestic: 0, international: 0, major: 0 };
  const breakingTop = items.filter((i) => i.importance >= 2).slice(0, 4);

  const renderBadge = (it: GlobalNewsItem) => (
    <div className="flex items-center gap-1.5 flex-wrap">
      <span
        className={`px-2 py-0.5 rounded font-semibold ${
          it.region === "international" ? "bg-purple-500/20 text-purple-300" : "bg-blue-500/20 text-blue-300"
        }`}
      >
        {it.region === "international" ? "国际" : "国内"}
      </span>
      <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300">{it.category}</span>
      {it.importance === 3 && (
        <span className="px-2 py-0.5 rounded bg-red-600/25 border border-red-500/40 text-red-300 font-bold">
          🔥 重磅突发
        </span>
      )}
      {it.importance === 2 && (
        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-semibold">重要</span>
      )}
      {it.impact !== "neutral" && (
        <span
          className={`px-1.5 py-0.5 rounded font-medium ${
            it.impact === "bullish" ? "bg-red-500/15 text-red-300" : "bg-emerald-500/15 text-emerald-300"
          }`}
        >
          {it.impact === "bullish" ? "情绪偏多" : "情绪偏空"}
        </span>
      )}
      <span className="text-slate-500">{it.source}</span>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Header & KPIs */}
      <div className="bg-slate-900 border border-purple-500/30 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Globe className="w-5 h-5 text-purple-400" />
              <h1 className="font-bold text-base">国际国内 7×24 重大财经新闻（多源实时聚合）</h1>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              实时直连华尔街见闻（全球+A股）、同花顺 7×24、新浪财经 7×24，自动区分国际/国内、标注突发重磅并映射受影响 A 股板块。
            </p>
          </div>

          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-medium disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            {refreshing ? "同步中..." : "立即同步全球快讯"}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center text-xs font-mono">
          <div className="p-2.5 rounded-lg bg-slate-950 border border-slate-800">
            <div className="text-slate-400">今日实时收录</div>
            <div className="text-base font-bold text-slate-100">{stats.total} 条</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950 border border-red-500/30">
            <div className="text-slate-400">重要 / 重磅突发</div>
            <div className="text-base font-bold text-red-400">{stats.major} 条</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950 border border-blue-500/30">
            <div className="text-slate-400">国内宏观与A股</div>
            <div className="text-base font-bold text-blue-300">{stats.domestic} 条</div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-950 border border-purple-500/30">
            <div className="text-slate-400">国际政经与大宗</div>
            <div className="text-base font-bold text-purple-300">{stats.international} 条</div>
          </div>
        </div>
      </div>

      {/* Breaking Highlights */}
      {breakingTop.length > 0 && (
        <div className="bg-slate-900 border border-red-500/30 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center gap-1.5 font-bold text-sm text-red-300">
            <Flame className="w-4 h-4 text-red-400" />
            最新重磅要闻聚焦
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
            {breakingTop.map((it) => (
              <div
                key={`top-${it.id}`}
                className="p-3 rounded-xl bg-slate-950 border border-red-500/25 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  {renderBadge(it)}
                  <span className="font-mono text-slate-500 shrink-0">{it.published_at.slice(11, 16)}</span>
                </div>
                <div className="text-sm font-semibold text-slate-100 leading-snug">{it.title}</div>
                {it.content && it.content !== it.title && (
                  <div className="text-slate-400 line-clamp-2 leading-relaxed">{it.content}</div>
                )}
                {it.impact_sectors.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    <span className="text-slate-500">关联板块：</span>
                    {it.impact_sectors.map((sec) => (
                      <span key={sec} className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">
                        {sec}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Bar + 7x24 Wire Timeline */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ["all", "🌐 全部快讯"],
                ["domestic", "🇨🇳 国内要闻"],
                ["international", "🌍 国际财经"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                onClick={() => setRegion(k)}
                className={`px-3 py-1.5 rounded-lg border font-medium transition ${
                  region === k
                    ? "bg-blue-600 border-blue-500 text-white"
                    : "bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600"
                }`}
              >
                {lbl}
              </button>
            ))}

            <label className="inline-flex items-center gap-1.5 ml-2 cursor-pointer text-amber-300 font-medium">
              <input
                type="checkbox"
                checked={majorOnly}
                onChange={(e) => setMajorOnly(e.target.checked)}
                className="accent-red-500"
              />
              仅看重大/突发要闻
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-200"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  频道：{c}
                </option>
              ))}
            </select>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="搜关键词 (美联储/黄金/央行)"
                className="bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 w-48 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>
        </div>

        {/* Live 7x24 Feed */}
        <div className="space-y-2.5 max-h-[760px] overflow-y-auto pr-1">
          {items.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              当前筛选条件下暂无新闻，可点击右上角「立即同步全球快讯」拉取最新电报
            </div>
          ) : (
            items.map((it) => (
              <div
                key={it.id}
                className={`p-3.5 rounded-xl bg-slate-950 border space-y-2 text-xs transition ${
                  it.importance === 3
                    ? "border-red-500/50"
                    : it.importance === 2
                      ? "border-amber-500/35"
                      : "border-slate-800"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {renderBadge(it)}
                  <div className="flex items-center gap-2 font-mono text-slate-500">
                    <span>{it.published_at.slice(5, 19)}</span>
                    {it.url && (
                      <a
                        href={it.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-blue-400 hover:text-blue-300 inline-flex items-center gap-0.5"
                      >
                        原文 <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                <div className={`text-sm leading-relaxed ${it.importance >= 2 ? "font-semibold text-slate-100" : "text-slate-200"}`}>
                  {it.content || it.title}
                </div>

                {it.impact_sectors.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-slate-500">可能影响板块：</span>
                    {it.impact_sectors.map((sec) => (
                      <span
                        key={sec}
                        className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-medium"
                      >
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
    </div>
  );
}
