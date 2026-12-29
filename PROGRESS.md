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

### ✅ 阶段四：AI 接口国内化与兜底（已完成）
- **核心改动**：
  1. `OPENAI_BASE_URL`、`OPENAI_API_KEY`、`OPENAI_MODEL`、`OPENAI_TIMEOUT_MS` 全部走 `.env` 配置并支持热读，自动归一化末尾 `/chat/completions` 并按模型族区分 `temperature` / `reasoning_effort` 参数，兼容通义千问 DashScope 兼容模式、DeepSeek、中转站与 OpenAI 接口；兼容解析带 ```` ```json ```` 代码框的模型输出。
  2. 大模型单次请求默认 45 秒超时（前端 AI 接口请求超时同步提升至 100 秒以覆盖重试窗口），首次请求或结构/红线校验失败自动重试 1 次（同一逻辑请求不重复扣减预算）；连续失败、未配置密钥或达到预算上限时均返回 HTTP 200 本地规则报告（`fallback: true`），用户零报错中断。
  3. 每日 AI 花费封顶（`.env` `DAILY_AI_BUDGET_CNY` 与后台 `dailyBudgetCny` 取严）实时生效并防止并发超支；`db.ai` 新增 `fallbacks` 计数，管理后台第五面板实时展示**今日 AI 调用次数、今日预估花费 / 封顶金额、今日自动降级次数**，并支持后台调整封顶值。
  4. 四套系统提示词统一「随便 Lab」品牌并严守日常习惯练习边界。
- **验证结果**：`npm run build` 与 `npm test`（118/118 测试）全部通过。

---

## 待完成阶段
- [ ] 阶段五：手机端与引流闭环
- [ ] 阶段六：部署包
- [ ] 阶段七：测试与收尾

## 遗留问题 / BLOCKED 项
- 当前无 BLOCKED 项。
