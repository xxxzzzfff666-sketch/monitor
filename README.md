---
title: A股全景监测与短线量化辅助系统
emoji: 📈
colorFrom: red
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# A股全景监测与短线量化辅助系统（云端永久分享版）

集成了全A五板块（沪主板/深主板/创业板/科创板/北交所）实时行情监测、盘中异动雷达、ABC三套短线策略、每日短线推荐购买排行榜与历史对比、主力资金拆解、分时/日/周/月多周期 K 线与 MACD/KDJ/RSI/BOLL 指标、做 T 区间与风险失效条件、7x24 国际国内重大财经快讯、自选股价格预警、本地关键词公告排雷与虚拟资金模拟盘。

## 权限与安全说明
- 云端默认开启 **公开分享访客只读模式**（`SHARE_MODE=1`），朋友打开链接即可自由浏览全部行情、排行榜、指标与新闻，无法误改你的策略、模拟盘或企业微信配置。
- 管理员点击页面右上角 **「访客只读」** 输入管理员口令（默认 `xzf1888`，建议在云平台的 `Secrets / Environment Variables` 中修改 `ADMIN_PIN`）即可解锁全部管理与模拟盘操作权限。

## 免费云端部署方式（电脑关机也可 24 小时手机访问）

### 方式一：Hugging Face Spaces（免费 2核16G，推荐）
1. 登录 https://huggingface.co/new-space ，创建一个新 Space：
   - **Space SDK** 选择 **Docker** → 模板选 **Blank**
   - **Visibility** 选择 **Public**（免费且朋友免登录即可打开）
   - **Hardware** 选择 **CPU basic · 2 vCPU · 16 GB · FREE**
2. 进入新建好的 Space → 点击 **Files** → **Add file** → **Upload files**，将本项目 `cloud_upload/` 文件夹内的全部文件直接拖进去并提交（Commit）。
3. 等待约 2~3 分钟自动构建完成后，即可获得永久不过期的手机分享链接：
   `https://<你的用户名>-<你的Space名>.hf.space`
4. （可选）如需在云端修改管理员口令，进入 Space → **Settings** → **Variables and secrets** → 新增 `ADMIN_PIN`。
5. （可选）Hugging Face 免费 Space 连续 48 小时无人访问才会休眠；在 https://uptimerobot.com （免费）添加一个每 30 分钟访问 `https://<你的链接>/api/health` 的监控即可实现真正 24/7 永不休眠。

### 方式二：Render（支持 GitHub 一键 Blueprint）
1. 将 `cloud_upload/` 里的文件上传到你的 GitHub 仓库。
2. 登录 https://render.com → **New** → **Blueprint**（或 Web Service）→ 关联仓库，会自动读取 `render.yaml` 与 `Dockerfile` 完成免费构建，获得永久 `https://xxx.onrender.com` 链接。
3. 配合 UptimeRobot 每 10 分钟定时 ping `/api/health` 可避免 15 分钟休眠。
