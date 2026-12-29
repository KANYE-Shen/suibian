# 随便 Lab（suibian.fun）改造进度记录与最终汇报（PROGRESS.md）

分支：`feat/v3-commercial`  
目标：面向个人 ICP 备案与国内免费内测上线的七阶段完整改造（域名 `suibian.fun`，腾讯云上海轻量云 4核4G，小红书/抖音账号「随便研究所」手机与微信内置浏览器引流优先）。

---

## 一、七阶段完成记录与关键决策

### ✅ 阶段一：免费内测模式（Commit `c180ec8`）
- **改动内容**：
  - 新增环境变量 `BETA_FREE`（默认 `true`）与 `BETA_DAILY_REPORT_LIMIT`（默认 `1`，设为 `0` 时仅限邀请码解锁），同步接入 `.env.example` 与前端编译参数 `build.mjs`。
  - `BETA_FREE=true` 时：前端隐藏全部套餐价格、付款按钮、补差价升级入口、收银台弹窗及管理沙盒付费身份；全部日常小训练与 1.0x 原速看干货免费开放；服务端拦截全部下单与确认付款接口（返回 `403`）。
  - AI 详细报告改为 `POST /api/v3/beta/unlock` 解锁（每账号按本地自然日限额免费解锁，或输入内测邀请码解锁；同一场测试重复打开幂等不重扣）。
  - 管理后台新增「内测邀请码」管理：支持单张自定义或批量生成、设置可用次数与备注、复制、查看使用次数与使用者明细、随时作废。
  - 关闭 `BETA_FREE=false` 后完整恢复原有付费墙、价格展示、72 小时补差价升级与收银台逻辑，历史订单与支付代码完整保留。
- **关键决策**：邀请码存储在服务端顶层 `db.invites` 中，不进入公开配置 `publicConfig`，既防止普通访客枚举邀请码，也避免后台保存常规设置时覆盖并发核销记录。
- **测试结果**：`105 / 105` 通过。

### ✅ 阶段二：合规页面与文案（Commit `94004d6`）
- **改动内容**：
  - 新增 [src/V3LegalPages.tsx](src/V3LegalPages.tsx)，按国内个人开发者免费内测真实数据流提供**隐私政策（`?legal=privacy`）**、**用户协议（`?legal=terms`）**、**免责声明（`?legal=disclaimer`）**三个独立页面，说明收集字段、境内存储位置、一键清除本机记录与申请删除服务器账号流程、AI 报告仅供参考及未成年人需监护人同意；页脚与登录/注册弹窗均挂接入口。
  - 页脚新增 `ICP_BEIAN` 环境变量控制：未配置或留空时不渲染任何备案占位文字，配置后自动显示工信部备案外链。
  - 全仓品牌名统一为「随便 Lab」，清除旧品牌名及全部医学越界表述，并在前后端模型输出校验中使用 Unicode 转义正则拦截越界输出、自动回退本地安全报告。
- **全仓清理位置清单**：`src/V3LegalPages.tsx`、`src/V3App.tsx`、`src/ui.tsx`、`src/enduranceCorpus.ts`、`src/v3AdminData.ts`、`src/ai.ts`、`server/prompts.mjs`、`server/portrait.md`、`server/report.mjs`、`server/server.mjs`、`server/v3Server.mjs`、`build.mjs`、`.env.example`、`README.md`、`docs/attention-baseline.md`、`docs/专注度训练网站-研究证据与验证方案.md`、`docs/报告规则与场景建议.md`、`docs/服务器与后台配置使用说明.md`、`docs/随便 Lab-单次测评与九项新增测试.docx`、`tests/ai.test.ts`。
- **测试结果**：`108 / 108` 通过，全仓扫描 0 残留。

### ✅ 阶段三：数据与账号安全（Commit `4ccbb3a`）
- **改动内容**：
  - 新增 [server/backup.mjs](server/backup.mjs) 并加固 [server/v3Store.mjs](server/v3Store.mjs)：同目录临时文件 + `fsync` + 原子重命名写入；自动定时备份轮换（每小时保留最近 24 份、每天保留最近 7 份，目录由 `V3_BACKUP_DIR` 配置）；启动校验数据完整性，损坏时隔离原文件并自动从最近有效备份恢复。
  - 用户密码保持每用户独立随机盐 + `scrypt` 哈希存储；移除管理员默认弱密码回退，未在 `.env` 配置高强度 `ADMIN_PASSWORD` 时锁定管理后台登录（返回 `403 ADMIN_WEAK_PASSWORD`）。
  - 新增 [server/rateLimit.mjs](server/rateLimit.mjs)：对注册、用户/管理员登录、未缓存 AI 报告/复述/周评及内测解锁接口实施 IP + 账号双维度滑动窗口限流，阈值均可由 `.env` 配置，超限返回 `429`、`Retry-After` 与明确中文提示。
  - 可信反代（`TRUST_PROXY=true`）与 HTTPS 下会话 Cookie 强制附带 `Secure` 与 `HttpOnly`，同站使用 `SameSite=Lax`（兼容微信内置浏览器与 iOS Safari），跨站 HTTPS 使用 `SameSite=None; Secure`。
- **测试结果**：`114 / 114` 通过。

### ✅ 阶段四：AI 接口国内化与兜底（Commit `30164bc`）
- **改动内容**：
  - `OPENAI_BASE_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL`、`OPENAI_TIMEOUT_MS` 全量走 `.env` 并支持热读，兼容通义千问 DashScope 兼容模式、DeepSeek、中转站及 OpenAI 格式接口，自动处理模型参数差异与 ```` ```json ```` 代码框输出。
  - 单次调用默认 45 秒超时（客户端 AI 请求超时同步设为 100 秒），失败或结构/红线校验不通过时自动重试 1 次（不重复预扣预算）；仍不可用时无感降级为本地规则报告（HTTP `200`，`fallback: true`），用户零感知中断。
  - 每日 AI 花费封顶（`DAILY_AI_BUDGET_CNY` 与后台封顶值取严）实时生效；管理后台实时展示**当日调用次数、当日预估花费 / 封顶金额、当日自动降级次数**。
- **测试结果**：`118 / 118` 通过。

### ✅ 阶段五：手机端与引流闭环（Commit `28c21cd`）
- **改动内容**：
  - 首屏 3 秒直达：顶部清晰呈现「6 维日常注意力卡点 · 约 5 分钟测完 · 免费免注册直测」，取消首次访问阻断式全屏弹窗，免注册直接开测；测完在报告页醒目引导访客一键注册保存成绩并合并记录。
  - 手机与微信内置浏览器特化：触控防连续误触与 >=52px 触控区；每完成一题实时持久化进度，6 小时内切后台或刷新页面自动恢复到当前题说明页；针对微信 WebView `speechSynthesis` 挂起无回调增加 1800ms 看门狗自动降级同步字幕。
  - 新增 [src/v3ShareCard.ts](src/v3ShareCard.ts) 六维雷达分享长图：`1080 × 1440` 竖版画布绘制真实六维雷达、风格标签、一句结论与站点域名 `suibian.fun`，不含任何个人敏感信息，支持微信内长按保存与一键复制 `suibian.fun/?from=share` 回流链接。
  - 渠道参数 `?from=xhs` / `?from=douyin` / `?from=share` 全程透传归因（访问 → 开测 → 测完 → 解锁 → 注册），访客合并自动去重，管理后台支持按渠道独立查看与横向对比漏斗。
- **测试结果**：`122 / 122` 通过。

### ✅ 阶段六：部署包（Commit `2b0dc75`）
- **改动内容**：
  - 提供 [Dockerfile](Dockerfile)、[.dockerignore](.dockerignore)、[docker-compose.yml](docker-compose.yml) 与免 Docker 的 [deploy/suibian.service](deploy/suibian.service) 双部署方案；新增 [deploy/nginx-suibian.fun.conf](deploy/nginx-suibian.fun.conf) 覆盖 `suibian.fun` / `www.suibian.fun` HTTPS、301 规范域名跳转、静态资源缓存、接口反代与 `X-Real-IP` 透传。
  - `GET /api/v3/health` 返回版本号、运行模式（`beta`/`production` 及中文标签）、数据文件及备份状态；新增 [server/logger.mjs](server/logger.mjs) 实现按天轮换日志与独立错误日志（自动脱敏敏感头与口令）。
  - [.env.example](.env.example) 汇总全量配置项（中文注释 + 假示例值）；新增 [DEPLOY.md](DEPLOY.md) 提供全新 Ubuntu 服务器从零上线完整命令顺序。
- **测试结果**：`126 / 126` 通过。

### ✅ 阶段七：测试与收尾（当前阶段）
- **改动内容**：
  - 新增 [tests/v3-smoke-and-load.test.ts](tests/v3-smoke-and-load.test.ts)：
    1. **端到端冒烟测试**：完整覆盖小红书渠道访客进站（`?from=xhs`）→ 免注册开测 → 完成 6 题看免费结果 → 管理员生成邀请码 → 访客凭邀请码解锁 AI 详细报告（模拟模型响应，0 真实额度消耗）→ 签到并注册正式账号合并成绩/解锁状态/报告缓存 → 管理员登录核对 `xhs` 渠道五步漏斗与邀请码核销明细。
    2. **50 用户并发压测**：35 名独立 IP 访客并发开测、解锁并拉取报告全部成功（HTTP 200），15 名共享突发 IP 访客并发触发 `429 RATE_LIMITED` 限流拦截，服务零崩溃、健康检查正常、磁盘 `store.json` 结构完整且无任何 `.tmp` 残留。
  - 全面更新 [README.md](README.md)（项目介绍、免费内测模式、手机/微信与渠道能力、本地启动、生产部署入口与测试说明），统一「随便 Lab」品牌名。
- **最终测试结果**：`npm run build` 退出码 `0`（生成 `index.html`），`npm test` **`128 / 128` 全部通过（0 失败，0 跳过）**，Git 跟踪文件全仓禁词与旧品牌名扫描 **0 命中**。

---

## 二、生产上线简要步骤（详见 `DEPLOY.md`）

1. **服务器初始化**：在腾讯云上海轻量云（4核4G Ubuntu）放行 `22 / 80 / 443` 端口，将 `suibian.fun` 与 `www.suibian.fun` 的 DNS `A` 记录解析至服务器公网 IP。
2. **拉取代码与安装构建**：安装 Node.js 22 LTS（或 Docker），克隆仓库并检出 `feat/v3-commercial` 分支，复制 `cp .env.example .env` 并填入真实配置，执行 `npm ci && npm run build && npm test`。
3. **启动后端服务（二选一）**：
   - **systemd 方式（推荐）**：复制 `deploy/suibian.service` 至 `/etc/systemd/system/suibian.service`，执行 `sudo systemctl daemon-reload && sudo systemctl enable --now suibian`。
   - **Docker 方式**：执行 `docker compose up -d --build`。
4. **配置 Nginx 与 HTTPS 证书**：复制 `deploy/nginx-suibian.fun.conf` 至 `/etc/nginx/sites-available/suibian.fun` 并软链启用，使用 Certbot 申请 `suibian.fun` 与 `www.suibian.fun` 的 Let's Encrypt 证书，执行 `sudo nginx -t && sudo systemctl reload nginx`。
5. **上线验收**：验证 `curl -s https://suibian.fun/api/v3/health` 返回 `"ok":true` 与 `"releaseMode":"beta"`，并在手机微信中打开 `https://suibian.fun/?from=xhs` 走通测试、分享长图保存与后台漏斗统计。

---

## 三、需要你手动配置的清单

1. **域名解析与个人 ICP 备案**：
   - 在腾讯云完成 `suibian.fun` 个人 ICP 备案（备案名称与网站日常习惯练习工具定位保持一致，期间保持 `BETA_FREE=true` 不开放任何收费）。
   - 备案通过拿到备案号后，填入服务器 `.env` 的 `ICP_BEIAN=沪ICP备XXXXXXXX号-1`（若修改了前端编译期变量则执行一次 `npm run build` 并重启服务，页脚即自动展示备案号；备案下来前留空即可自动隐藏）。
2. **服务器 `.env` 必填密钥与生产参数**：
   - `ADMIN_USERNAME` 与 **`ADMIN_PASSWORD`**（必须改为至少 12 位大小写字母+数字+符号的独立强密码，否则后台拒绝登录）。
   - `OPENAI_BASE_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL`（如通义千问 DashScope 兼容地址 `https://dashscope.aliyuncs.com/compatible-mode/v1` + 你的千问 API Key + `qwen-plus`，或你自用的兼容接口与模型名）及 `DAILY_AI_BUDGET_CNY`（每日花费封顶保护值，如 `30` 或 `50`）。
   - `BETA_FREE=true`、`BETA_DAILY_REPORT_LIMIT=1`（若希望完全凭小红书/抖音私信发邀请码解锁，可改为 `0`）。
   - `TRUST_PROXY=true`、`CORS_ORIGINS=https://suibian.fun,https://www.suibian.fun`、`SUIBIAN_PROD=true`（构建正式页面时隐藏左下角开发视图切换浮钮）。
3. **HTTPS 证书签发**：
   - 在服务器上运行 `DEPLOY.md` 中的 `certbot` 命令签发 `suibian.fun` 与 `www.suibian.fun` 证书。
4. **发放内测邀请码与引流链接**：
   - 用管理员账号登录 `https://suibian.fun` 右下角盾牌后台 →「内测邀请码」面板批量生成邀请码。
   - 在小红书账号「随便研究所」挂载/发送 `https://suibian.fun/?from=xhs`，在抖音挂载/发送 `https://suibian.fun/?from=douyin`。

---

## 四、遗留问题 / BLOCKED 项
- **BLOCKED 项**：**无（0 项）**。所有阶段均在不删除历史数据、不篡改既有支付核心算法、不改动任何题目计分公式的前提下全部完成并通过验证。
