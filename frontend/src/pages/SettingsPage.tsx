import { useEffect, useState } from "react";
import { Save, Send, Bell } from "lucide-react";
import { api } from "../api";
import type { AppSettings, StrategyConfig } from "../types";

interface Props {
  onToast: (msg: string) => void;
  onSettingsChanged: (s: AppSettings) => void;
}

const ALL_BOARDS = ["沪主板", "深主板", "创业板", "科创板", "北交所"];

export function SettingsPage({ onToast, onSettingsChanged }: Props) {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [configs, setConfigs] = useState<Record<string, StrategyConfig>>({});
  const [activeStrat, setActiveStrat] = useState<"A" | "B" | "C">("A");
  const [testingWeCom, setTestingWeCom] = useState(false);

  useEffect(() => {
    Promise.all([api.getSettings(), api.getStrategyConfigs()]).then(([s, c]) => {
      setSettings(s);
      setConfigs(c);
    });
  }, []);

  if (!settings) {
    return <div className="p-8 text-center text-xs text-slate-400">正在加载本地配置...</div>;
  }

  const toggleBoard = (b: string) => {
    const cur = new Set(settings.boards_enabled);
    if (cur.has(b)) {
      if (cur.size === 1) return onToast("至少保留一个监测板块");
      cur.delete(b);
    } else {
      cur.add(b);
    }
    setSettings({ ...settings, boards_enabled: Array.from(cur) });
  };

  const handleSaveGlobal = async () => {
    const saved = await api.updateSettings(settings);
    setSettings(saved);
    onSettingsChanged(saved);
    onToast("全局配置与企业微信设置已保存并立即生效");
  };

  const handleTestWeCom = async () => {
    setTestingWeCom(true);
    try {
      const res = await api.testWeCom(settings.wecom_webhook);
      onToast(res.ok ? `✅ 企业微信测试消息发送成功！` : `❌ ${res.message}`);
    } catch (e: any) {
      onToast(`❌ 发送失败：${e.message}`);
    } finally {
      setTestingWeCom(false);
    }
  };

  const curCfg = configs[activeStrat];
  const curWeights = curCfg?.weights || { anomaly: 20, fund: 20, sector: 20, chip: 20, news: 20 };
  const weightSum = Object.values(curWeights).reduce((a, b) => a + Number(b), 0);

  const updateWeight = (k: string, val: number) => {
    if (!curCfg) return;
    setConfigs({
      ...configs,
      [activeStrat]: { ...curCfg, weights: { ...curWeights, [k]: val } },
    });
  };

  const handleSaveStrategy = async () => {
    if (!curCfg) return;
    await api.updateStrategyConfig(activeStrat, curCfg.weights, curCfg.filters);
    onToast(`策略 ${activeStrat} 权重已保存并重新计算榜单`);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
      {/* Left: WeCom Webhook + Global Boards + Polling */}
      <div className="space-y-4">
        <div className="bg-slate-900 border border-emerald-500/30 rounded-xl p-4 space-y-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-sm">
              <Bell className="w-4 h-4 text-emerald-400" />
              企业微信机器人实时提醒（已预留完整接口）
            </div>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.wecom_enabled}
                onChange={(e) => setSettings({ ...settings, wecom_enabled: e.target.checked })}
                className="accent-emerald-500"
              />
              <span className={settings.wecom_enabled ? "text-emerald-400 font-semibold" : "text-slate-400"}>
                {settings.wecom_enabled ? "已开启推送" : "未开启"}
              </span>
            </label>
          </div>

          <p className="text-slate-400 leading-relaxed">
            在企业微信群聊中点击「群机器人 → 添加机器人」，复制 Webhook 地址粘贴到下方即可接收短线购买榜 Top 高分股及盘中强异动推送。
          </p>

          <div className="space-y-1.5">
            <label className="text-slate-300 font-medium">企业微信群机器人 Webhook URL</label>
            <input
              type="text"
              value={settings.wecom_webhook}
              onChange={(e) => setSettings({ ...settings, wecom_webhook: e.target.value })}
              placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=你的KEY"
              className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 font-mono text-slate-200 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400">推送最低评分门槛</span>
              <input
                type="number"
                min={65}
                max={98}
                value={settings.wecom_min_score}
                onChange={(e) => setSettings({ ...settings, wecom_min_score: Number(e.target.value) })}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">同股防刷屏冷却 (分钟)</span>
              <input
                type="number"
                min={1}
                max={120}
                value={settings.wecom_cooldown_min}
                onChange={(e) => setSettings({ ...settings, wecom_cooldown_min: Number(e.target.value) })}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            <button
              onClick={handleTestWeCom}
              disabled={testingWeCom}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-medium disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {testingWeCom ? "发送中..." : "发送测试消息到企业微信"}
            </button>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-3.5">
          <h2 className="font-bold text-sm">全局监测板块与采集风控</h2>

          <div className="space-y-1.5">
            <div className="text-slate-400">纳入选股与推荐购买排行榜的板块（默认全板块开启）</div>
            <div className="flex flex-wrap gap-2">
              {ALL_BOARDS.map((b) => {
                const on = settings.boards_enabled.includes(b);
                return (
                  <button
                    key={b}
                    onClick={() => toggleBoard(b)}
                    className={`px-3 py-1.5 rounded-lg border font-medium transition ${
                      on ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-950 border-slate-800 text-slate-400"
                    }`}
                  >
                    {on ? "✓ " : ""}
                    {b}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-slate-400">盘中全A刷新间隔 (秒)</span>
              <select
                value={settings.poll_interval_sec}
                onChange={(e) => setSettings({ ...settings, poll_interval_sec: Number(e.target.value) })}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5"
              >
                <option value={3}>3 秒 (极速)</option>
                <option value={5}>5 秒 (推荐)</option>
                <option value={10}>10 秒 (稳健)</option>
                <option value={15}>15 秒 (省流)</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-slate-400">公告/电报拉取间隔 (秒)</span>
              <input
                type="number"
                min={30}
                max={300}
                value={settings.news_interval_sec}
                onChange={(e) => setSettings({ ...settings, news_interval_sec: Number(e.target.value) })}
                className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 font-mono"
              />
            </label>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center justify-between cursor-pointer">
              <span>严格排雷盾（自动过滤 ST / 立案调查 / 日成交&lt;3000万）</span>
              <input
                type="checkbox"
                checked={settings.mine_strict}
                onChange={(e) => setSettings({ ...settings, mine_strict: e.target.checked })}
                className="accent-blue-500"
              />
            </label>
            <label className="flex items-center justify-between cursor-pointer">
              <span>浏览器声音提示（高分异动触发时发声）</span>
              <input
                type="checkbox"
                checked={settings.sound_enabled}
                onChange={(e) => setSettings({ ...settings, sound_enabled: e.target.checked })}
                className="accent-blue-500"
              />
            </label>
          </div>

          <button
            onClick={handleSaveGlobal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium"
          >
            <Save className="w-3.5 h-3.5" /> 保存全局与预警配置
          </button>
        </div>
      </div>

      {/* Right: ABC Strategy Weight Sliders */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-sm">ABC 策略多因子权重自定义</h2>
          <span
            className={`px-2 py-0.5 rounded font-mono ${
              weightSum === 100 ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300"
            }`}
          >
            合计 {weightSum}%
          </span>
        </div>

        <div className="flex gap-2">
          {(["A", "B", "C"] as const).map((k) => (
            <button
              key={k}
              onClick={() => setActiveStrat(k)}
              className={`flex-1 py-2 rounded-lg border font-medium ${
                activeStrat === k ? "bg-blue-600 border-blue-500 text-white" : "bg-slate-950 border-slate-800 text-slate-300"
              }`}
            >
              策略 {k}
            </button>
          ))}
        </div>

        <div className="space-y-3.5 pt-1">
          {[
            ["anomaly", "量价异动强度（短时涨速 / 突破 / 量比）"],
            ["fund", "主力资金流入（超大单+大单净流入 / 散户交筹）"],
            ["sector", "主线板块共振度（所属行业热度与排名）"],
            ["chip", "筹码与日内结构（换手健康度 / 均价承接）"],
            ["news", "本地公告关键词催化分（业绩 / 订单 / 回购）"],
          ].map(([k, label]) => (
            <div key={k} className="space-y-1">
              <div className="flex justify-between">
                <span className="text-slate-300">{label}</span>
                <span className="font-mono font-bold text-amber-300">{curWeights[k] ?? 0}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={60}
                value={curWeights[k] ?? 0}
                onChange={(e) => updateWeight(k, Number(e.target.value))}
                className="w-full accent-blue-500"
              />
            </div>
          ))}
        </div>

        <button
          onClick={handleSaveStrategy}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium"
        >
          <Save className="w-3.5 h-3.5" /> 保存策略 {activeStrat} 权重并重算排行榜
        </button>
      </div>
    </div>
  );
}
