# 随便 Lab（suibian.fun）改造进度记录（PROGRESS.md）

分支：`feat/v3-commercial`  
目标：面向个人 ICP 备案与国内免费内测上线的七阶段完整改造（域名 `suibian.fun`，腾讯云上海轻量云 4核4G，手机与微信内置浏览器优先）。

---

## 已完成阶段

### ✅ 阶段一：免费内测模式（已完成 · Commit `c180ec8`）
- **核心改动**：
  1. 新增环境变量 `BETA_FREE`（默认 `true`）与 `BETA_DAILY_REPORT_LIMIT`（默认 `1`，设为 `0` 时仅限邀请码解锁），同步写入 `.env.example` 与前端编译配置 `build.mjs`。
  2. `BETA_FREE=true` 时前端隐藏全部套餐价格、付款按钮、补差价升级入口、收银台弹窗及管理沙盒中的付费模拟身份，所有日常小训练与 1.0x 原速看干货免费开放；服务端拦截全部下单与确认付款接口（返回 `403`）。
  3. AI 详细报告改为通过 `POST /api/v3/beta/unlock` 解锁（支持每账号每日免费限额与内测邀请码两种方式，重复打开幂等不重扣）。
  4. 管理后台新增「内测邀请码」管理能力（生成、自定义、批量生成、复制、查看使用次数与使用者明细、随时作废）。
  5. 设置 `BETA_FREE=false` 时完整恢复原有付费墙、价格展示、补差价升级与收银台行为，历史订单与测试数据 100% 兼容。
- **验证结果**：`npm run build` 与 `npm test`（105/105 测试）全部通过。

### ✅ 阶段二：合规页面与文案（已完成 · Commit `94004d6`）
- **核心改动**：
  1. 新增 [src/V3LegalPages.tsx](src/V3LegalPages.tsx)，提供**隐私政策（`?legal=privacy`）**、**用户协议（`?legal=terms`）**、**免责声明（`?legal=disclaimer`）**三个独立合规页面及自助本机数据清除/账号删除申请流程。
  2. 页脚接入 `ICP_BEIAN` 环境变量控制，未配置时完全隐藏，配置后渲染工信部备案链接。
  3. 全仓统一品牌名为「随便 Lab」，全面清除旧名与医学越界表述（清单见上一提交记录），服务端与前端输出校验同步启用 Unicode 越界词拦截与回退。
- **验证结果**：`npm run build` 与 `npm test`（108/108 测试）全部通过，全仓源码与构建产物扫描旧品牌名和医学越界词 0 处。

### ✅ 阶段三：数据与账号安全（已完成）
- **核心改动**：
  1. 新增 [server/backup.mjs](server/backup.mjs) 并升级 [server/v3Store.mjs](server/v3Store.mjs)：`v3-store.json` 采用同目录临时文件 + `fsync` 落盘 + 原子重命名（兼容 Windows 瞬时文件锁重试）；新增定时备份轮换（每小时保留最近 24 份 `v3-store-hourly-YYYYMMDD-HH.json`，每天保留最近 7 份 `v3-store-daily-YYYYMMDD.json`，备份目录可通过 `V3_BACKUP_DIR` 配置）；启动时校验数据文件结构完整性，损坏时自动隔离为 `.corrupt-*.bak` 并从最新有效备份恢复并记录日志。
  2. 密码与管理员安全：核查确认用户密码采用每用户独立 16 字节随机盐 + `scrypt` 64 字节摘要 + 恒定时间比对；移除管理员默认弱密码回退，启动时若未在 `.env` 配置强 `ADMIN_PASSWORD`（或仍为默认/弱口令），直接锁定管理后台登录并返回 `403 ADMIN_WEAK_PASSWORD` 及中文指引。
  3. 新增 [server/rateLimit.mjs](server/rateLimit.mjs) 双维度（IP + 账号）滑动窗口限流：覆盖注册、用户/管理员登录、AI 报告与复述/周评接口、内测解锁接口，所有阈值均可通过 `.env` 配置，超限返回 `429`、`Retry-After` 响应头、`code: 'RATE_LIMITED'` 及明确中文提示。
  4. HTTPS 与反向代理 Cookie 加固：可信反代（`TRUST_PROXY=true`）下正确解析多层 `X-Forwarded-Proto` 与 `X-Forwarded-Host`，HTTPS 下强制附带 `Secure` 与 `HttpOnly`，同站反代使用 `SameSite=Lax`（兼容微信内置浏览器与 iOS Safari），跨站 HTTPS 使用 `SameSite=None; Secure`。
- **关键决策与理由**：
  - 定时备份定时器调用 `.unref()`，既保证常驻服务在无流量时段仍按小时/按天自动生成快照，又不阻塞短生命周期脚本与单元测试退出。
  - 已缓存的 AI 报告重复读取不消耗 AI 接口限流配额，避免用户刷新报告页误触限流。
- **验证结果**：`npm run build` 与 `npm test`（114/114 测试）全部通过。

---

## 待完成阶段
- [ ] 阶段四：AI 接口国内化与兜底
- [ ] 阶段五：手机端与引流闭环
- [ ] 阶段六：部署包
- [ ] 阶段七：测试与收尾

## 遗留问题 / BLOCKED 项
- 当前无 BLOCKED 项。
