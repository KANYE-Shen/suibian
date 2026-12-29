# 随便 Lab（suibian.fun）改造进度记录（PROGRESS.md）

分支：`feat/v3-commercial`  
目标：面向个人 ICP 备案与国内免费内测上线的七阶段完整改造（域名 `suibian.fun`，腾讯云上海轻量云 4核4G，手机与微信内置浏览器优先）。

---

## 已完成阶段

### ✅ 阶段一：免费内测模式（已完成 · Commit `c180ec8`）
- **核心改动**：新增 `BETA_FREE`（默认 `true`）与 `BETA_DAILY_REPORT_LIMIT`（默认 `1`）；开启时前端隐藏全部价格、付款、补差与收银台入口，服务端拦截所有支付下单接口，AI 详细报告改为每账号每日限额或邀请码解锁；后台支持生成、查看使用者与作废邀请码；关闭 `BETA_FREE` 可完整恢复原付费墙逻辑。
- **验证结果**：`npm run build` 与 `npm test`（105/105 测试）全部通过。

### ✅ 阶段二：合规页面与文案（已完成 · Commit `94004d6`）
- **核心改动**：新增隐私政策（`?legal=privacy`）、用户协议（`?legal=terms`）、免责声明（`?legal=disclaimer`）三页与本机记录一键清理/账号删除申请；页脚新增 `ICP_BEIAN` 环境变量控制（未配置不显示）；全仓统一「随便 Lab」并清理全部旧品牌名与医学越界词。
- **验证结果**：`npm run build` 与 `npm test`（108/108 测试）全部通过，全仓扫描旧品牌名与医学词 0 处。

### ✅ 阶段三：数据与账号安全（已完成 · Commit `4ccbb3a`）
- **核心改动**：`v3-store.json` 同目录临时文件 + `fsync` 原子重命名写入，每小时保留 24 份 + 每天保留 7 份滚动备份与启动损坏自动隔离自愈；移除管理员默认弱密码，未配置强 `ADMIN_PASSWORD` 时锁定后台；注册、登录、AI 报告与解锁接口启用 IP+账号双维度可配置限流；可信反代 HTTPS 下会话 Cookie 强制 `Secure` + `HttpOnly` 并兼容同站 `Lax` / 跨站 `None`。
- **验证结果**：`npm run build` 与 `npm test`（114/114 测试）全部通过。

### ✅ 阶段四：AI 接口国内化与兜底（已完成 · Commit `30164bc`）
- **核心改动**：`OPENAI_BASE_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL`、`OPENAI_TIMEOUT_MS` 全走 `.env` 并兼容通义千问兼容模式、DeepSeek、中转站与 OpenAI；45 秒超时 + 失败重试 1 次 + Markdown 代码框容错与 JSON 结构/红线校验 + 无感降级本地规则报告（HTTP 200）；每日花费封顶实时生效并在后台显示当日调用次数、预估花费、自动降级次数。
- **验证结果**：`npm run build` 与 `npm test`（118/118 测试）全部通过。

### ✅ 阶段五：手机端与引流闭环（已完成 · Commit `28c21cd`）
- **核心改动**：首屏 3 秒核心标签直达与测后注册合并引导；手机与微信内置浏览器触控防抖、6 小时切后台/刷新进度恢复、微信 `speechSynthesis` 1800ms 看门狗自动降级同步字幕；零敏感信息 `1080 × 1440` 六维雷达分享长图；`?from=xhs/douyin/share` 全链路五步渠道漏斗。
- **验证结果**：`npm run build` 与 `npm test`（122/122 测试）全部通过。

### ✅ 阶段六：部署包（已完成）
- **核心改动**：
  1. 双部署方案：提供 [Dockerfile](Dockerfile)、[.dockerignore](.dockerignore)、[docker-compose.yml](docker-compose.yml)（Node 22 非 root 运行、容器健康检查、数据与日志卷持久化、适配 4核4G 资源限制、网桥可信代理支持）以及免 Docker 的 [deploy/suibian.service](deploy/suibian.service)（`systemd` 独立账号、开机自启与权限加固）。
  2. Nginx 反向代理：新增 [deploy/nginx-suibian.fun.conf](deploy/nginx-suibian.fun.conf)，覆盖 `suibian.fun` 与 `www.suibian.fun` HTTP->HTTPS 跳转、规范域名重定向、静态资源缓存、接口 `no-store` 反代与 `X-Real-IP` / `X-Forwarded-Proto` 透传；修复正式域名下无需开启 `PUBLIC_BETA` 即可正常访问首页及合规页路由。
  3. 健康检查与日志轮换：`GET /api/v3/health` 新增 `version`、`releaseMode`（`beta`/`production`）、`modeLabel` 与 `store` 数据文件及备份状态；新增 [server/logger.mjs](server/logger.mjs) 按天轮换 `app-YYYY-MM-DD.log` 与独立 `error-YYYY-MM-DD.log`（自动脱敏密钥/密码/Cookie 并按保留天数清理）。
  4. 配置汇总与上线指南：[.env.example](.env.example) 全量汇总所有配置项（带中文注释与假示例值）；新增 [DEPLOY.md](DEPLOY.md) 提供腾讯云上海 Ubuntu 服务器从零到 HTTPS 上线与验收的完整命令顺序。
- **验证结果**：`npm run build` 与 `npm test`（126/126 测试）全部通过。

---

## 待完成阶段
- [ ] 阶段七：测试与收尾

## 遗留问题 / BLOCKED 项
- 当前无 BLOCKED 项。
