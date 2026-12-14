import { useEffect, useState } from "react";
import { RefreshCw, Plus, Trash2, FlaskConical } from "lucide-react";
import { api } from "../api";
import type { AnnouncementItem, KeywordRule } from "../types";

interface Props {
  onSelectStock: (code: string) => void;
  onToast: (msg: string) => void;
}

export function AnnouncementsPage({ onSelectStock, onToast }: Props) {
  const [sentiment, setSentiment] = useState("all");
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [rules, setRules] = useState<KeywordRule[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const [newKw, setNewKw] = useState("");
  const [newCat, setNewCat] = useState("利好");
  const [newWeight, setNewWeight] = useState(15);

  const [testText, setTestText] = useState(
    "公司发布2026年业绩预告：业绩预增，预计净利润同比增长85%~105%，同时中标重大合同；但此前筹划的并购重组已终止。"
  );
  const [testRes, setTestRes] = useState<{
    score: number;
    sentiment: string;
    is_mine_alert: boolean;
    matched_keywords: string[];
  } | null>(null);

  const loadAll = async () => {
    try {
      const [ann, kw] = await Promise.all([api.getAnnouncements(sentiment), api.getKeywords()]);
      setItems(ann.items);
      setRules(kw.items);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAll();
  }, [sentiment]);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      const res = await api.refreshAnnouncements();
      onToast(`公告与财联社电报已刷新，新增 ${res.inserted} 条`);
      await loadAll();
    } catch (e: any) {
      onToast(`刷新失败：${e.message}`);
    } finally {
      setRefreshing(false);
    }
  };

  const handleAddRule = async () => {
    if (!newKw.trim()) return;
    try {
      await api.addKeyword(newKw.trim(), newCat, newWeight);
      setNewKw("");
      onToast(`已添加本地规则：${newKw.trim()}`);
      await loadAll();
    } catch (e: any) {
      onToast(`添加失败：${e.message}`);
    }
  };

  const handleDelRule = async (id: number) => {
    await api.deleteKeyword(id);
    await loadAll();
  };

  const handleTest = async () => {
    try {
      const res = await api.testKeywordRules(testText);
      setTestRes(res);
    } catch (e: any) {
      onToast(`测试失败：${e.message}`);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
      {/* Left: Live Announcements */}
      <div className="xl:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="font-bold text-base">公告与快讯监测（纯本地免费关键词规则引擎）</h1>
            <p className="text-xs text-slate-400">同步巨潮/东财公告与财联社电报，支持否定词反转与排雷红牌自动拦截</p>
          </div>
          <button
            onClick={handleRefresh}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? "animate-spin" : ""}`} />
            立即拉取公告
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs pb-2 border-b border-slate-800">
          {[
            ["all", "全部"],
            ["positive", "利好催化"],
            ["negative", "利空警示"],
            ["mine", "排雷红牌"],
          ].map(([k, label]) => (
            <button
              key={k}
              onClick={() => setSentiment(k)}
              className={`px-2.5 py-1 rounded-lg border ${
                sentiment === k ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-950 border-slate-800 text-slate-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
          {items.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">暂无公告数据，点击右上角「立即拉取公告」同步最新消息</div>
          ) : (
            items.map((a) => (
              <div
                key={a.id}
                className={`p-3 rounded-xl bg-slate-950 border space-y-2 text-xs ${
                  a.is_mine_alert ? "border-red-500/60" : "border-slate-800"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-mono text-slate-500">{a.published_at.slice(5, 16)}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">{a.source}</span>
                    {a.code !== "MARKET" ? (
                      <button
                        onClick={() => onSelectStock(a.code)}
                        className="font-semibold text-sm text-blue-400 hover:underline"
                      >
                        {a.name} ({a.code})
                      </button>
                    ) : (
                      <span className="font-semibold text-slate-300">市场电报</span>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono font-bold ${
                      a.is_mine_alert
                        ? "bg-red-500/20 text-red-300"
                        : a.score > 0
                          ? "bg-red-500/15 text-red-300"
                          : a.score < 0
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {a.is_mine_alert ? "排雷红牌 " : ""}
                    {a.score > 0 ? "+" : ""}
                    {a.score}分
                  </span>
                </div>
                <div className="text-sm text-slate-200 leading-relaxed">
                  {a.url ? (
                    <a href={a.url} target="_blank" rel="noreferrer" className="hover:text-blue-400">
                      {a.title}
                    </a>
                  ) : (
                    a.title
                  )}
                </div>
                {a.matched_keywords.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {a.matched_keywords.map((kw, i) => (
                      <span
                        key={i}
                        className={`px-2 py-0.5 rounded font-mono ${
                          a.score >= 0 ? "bg-red-500/15 text-red-300" : "bg-amber-500/15 text-amber-300"
                        }`}
                      >
                        {kw}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Right: Local Rule Tester + Dictionary Manager */}
      <div className="xl:col-span-5 space-y-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-sm">
            <FlaskConical className="w-4 h-4 text-blue-400" />
            本地规则即时测试台
          </div>
          <textarea
            rows={3}
            value={testText}
            onChange={(e) => setTestText(e.target.value)}
            className="w-full rounded-lg bg-slate-950 border border-slate-800 p-2.5 text-slate-200 focus:outline-none focus:border-blue-500"
          />
          <button
            onClick={handleTest}
            className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium"
          >
            运行本地规则打分
          </button>
          {testRes && (
            <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold">
                  规则评分：
                  <span className={`font-mono text-sm ${testRes.score >= 0 ? "text-red-400" : "text-emerald-400"}`}>
                    {testRes.score > 0 ? "+" : ""}
                    {testRes.score} 分
                  </span>
                </span>
                <span className="px-2 py-0.5 rounded bg-slate-800">
                  {testRes.is_mine_alert ? "触发排雷红牌" : `判定：${testRes.sentiment}`}
                </span>
              </div>
              <div className="text-slate-400">
                命中明细：{testRes.matched_keywords.length ? testRes.matched_keywords.join(" 、 ") : "未命中词库"}
              </div>
            </div>
          )}
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3 text-xs">
          <div className="font-semibold text-sm">本地关键词词典（共 {rules.length} 条，持久化至 SQLite）</div>
          <div className="flex gap-1.5">
            <input
              type="text"
              value={newKw}
              onChange={(e) => setNewKw(e.target.value)}
              placeholder="新增关键词 (如 订单暴增)"
              className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5"
            />
            <select
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
              className="bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5"
            >
              <option value="利好">利好</option>
              <option value="利空">利空</option>
              <option value="排雷红线">排雷红线</option>
              <option value="否定反转">否定反转</option>
            </select>
            <input
              type="number"
              value={newWeight}
              onChange={(e) => setNewWeight(Number(e.target.value))}
              className="w-16 bg-slate-950 border border-slate-800 rounded-lg px-2 py-1.5 font-mono"
            />
            <button
              onClick={handleAddRule}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white"
            >
              <Plus className="w-3.5 h-3.5" /> 添加
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-[340px] overflow-y-auto pt-1">
            {rules.map((r) => (
              <span
                key={r.id}
                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-slate-950 border border-slate-800"
              >
                <span
                  className={
                    r.category === "利好"
                      ? "text-red-300"
                      : r.category === "排雷红线"
                        ? "text-red-400 font-bold"
                        : r.category === "利空"
                          ? "text-emerald-300"
                          : "text-amber-300"
                  }
                >
                  {r.keyword}
                </span>
                <span className="font-mono text-slate-500">
                  {r.category === "否定反转" ? "反转" : `${r.weight > 0 ? "+" : ""}${r.weight}`}
                </span>
                <button onClick={() => handleDelRule(r.id)} className="text-slate-500 hover:text-red-400">
                  <Trash2 className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
