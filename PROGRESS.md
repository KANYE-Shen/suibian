# 随便 Lab（suibian.fun）改造进度记录与最终汇报（PROGRESS.md）

分支：`main`（原 `feat/v3-commercial` 已快进合入并收口为唯一主线）  
目标：面向个人 ICP 备案与国内免费内测上线的七阶段完整改造 + OpenAI（经本机 Clash 中转）主力与通义千问 Qwen（国内直连）兜底双模型路由升级。

---

## 一、七阶段基础改造记录

- **✅ 阶段一：免费内测模式（Commit `c180ec8`）**：新增 `BETA_FREE`（默认 `true`）与 `BETA_DAILY_REPORT_LIMIT`，隐藏前端价格/收款入口并拦截下单接口，支持每账号每日免费额度与后台邀请码生成/核销/作废；关闭开关可完整恢复原商业化付费墙。（`105/105` 测试通过）
- **✅ 阶段二：合规页面与文案（Commit `94004d6`）**：新增隐私政策、用户协议、免责声明三页及自助清除/账号删除申请；页脚接入 `ICP_BEIAN` 动态控制；全仓统一「随便 Lab」并清除旧品牌名及全部医学越界词。（`108/108` 测试通过）
- **✅ 阶段三：数据与账号安全（Commit `4ccbb3a`）**：`v3-store.json` 同目录临时文件 + `fsync` 原子落盘，每小时 24 份 + 每天 7 份自动备份与损坏自愈；管理员未设强密码锁定后台；注册/登录/AI/解锁双维度限流；反代 HTTPS Cookie 加固。（`114/114` 测试通过）
- **✅ 阶段四：AI 接口国内化与兜底（Commit `30164bc`）**：兼容 OpenAI 格式接口、超时重试、Markdown 代码框容错、结构与红线词校验无感降级本地规则报告、每日花费封顶。（`118/118` 测试通过）
- **✅ 阶段五：手机端与引流闭环（Commit `28c21cd`）**：首屏 3 秒核心标签直达与测后注册合并引导；手机/微信防误触、6 小时切后台/刷新恢复进度、微信 `speechSynthesis` 1800ms 看门狗降级字幕；零敏感信息 `1080 × 1440` 六维雷达分享长图；`?from=xhs/douyin/share` 五步渠道漏斗。（`122/122` 测试通过）
- **✅ 阶段六：部署包（Commit `2b0dc75`）**：提供 `Dockerfile`/`docker-compose.yml` 与 `deploy/suibian.service`（`systemd`）、`deploy/nginx-suibian.fun.conf`、增强 `/api/v3/health`、按天轮换与独立错误日志 `server/logger.mjs`、全量 `.env.example` 与 `DEPLOY.md`。（`126/126` 测试通过）
- **✅ 阶段七：测试与收尾（Commit `6f88562`）**：新增全链路冒烟测试与 50 用户并发压测、重构 `README.md`。（`128/128` 测试通过）

---

## 二、AI 报告双模型路由升级（OpenAI 经 Clash 主力 + Qwen 直连兜底）

### 1. 核心架构与路由规则实现
1. **双通道独立配置（全走 `.env` 并支持热读）**：
   - 主力接口：`OPENAI_BASE_URL=https://api.openai.com/v1`、`OPENAI_MODEL=gpt-6.3-astra`、`OPENAI_API_KEY`、`OPENAI_PROXY_URL=http://127.0.0.1:7890`（强制仅允许本机回环地址 `127.0.0.1` / `localhost` / `[::1]`）、`OPENAI_TIMEOUT_MS=20000`（默认 20 秒，含代理建连与响应读取总耗时）。
   - 兜底接口：`QWEN_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1`、`QWEN_MODEL=qwen-flash`、`QWEN_API_KEY`、`QWEN_TIMEOUT_MS=30000`（**始终走国内直连，绝不经过 `OPENAI_PROXY_URL`**）。
   - 配额与双预算：`BETA_DAILY_PRIMARY_LIMIT=1`（每账号每天 OpenAI 详细报告上限）、`BETA_DAILY_TOTAL_LIMIT=5`（每账号每天详细报告总上限）、`DAILY_PRIMARY_BUDGET_CNY` 与 `DAILY_FALLBACK_BUDGET_CNY` 独立每日预算封顶。
2. **六条路由与熔断规则**：
   - 每账号每天第 1 份详细报告优先走 OpenAI `gpt-6.3-astra`（经本机 Clash 中转）；同日后续报告直接走直连 Qwen Flash；邀请码解锁共享同一计数规则，不额外赠送 OpenAI 主接口次数，访客注册合并账号时自动继承当日已用计数。
   - OpenAI 超时、Clash 代理连接失败、5xx、JSON 结构异常或红线词拦截时，同一请求无感自动切换直连 Qwen，用户无报错中断；**OpenAI 失败不扣减该账号当天主接口次数**，Qwen 兜底成功计入当天总次数。
   - OpenAI 或代理连续失败达到阈值（`OPENAI_CIRCUIT_FAILURE_THRESHOLD=3`）自动进入 `open` 熔断状态，熔断期内新请求 0 等待直走 Qwen；冷却时间（`OPENAI_CIRCUIT_COOLDOWN_MS`）到期后进入 `half_open` 单请求半开试探，成功即恢复 `closed`，失败则重新开启冷却。
   - 两接口均不可用、达到总次数上限或双预算均封顶时，无感降级为本地规则报告（`fallback: true`）。
   - 报告缓存记录实际生成模型、接口通道与是否走代理（`provider`、`model`、`usedProxy`）；管理后台「AI 每日用量与支付通道」面板完整展示两接口调用次数、成功率、兜底触发次数、熔断状态、代理健康状态及各自预估花费与预算封顶编辑。
   - 日志模块 [server/logger.mjs](server/logger.mjs) 强化脱敏规则，严禁任何 API Key、代理凭据、订阅链接与节点协议串落盘。

### 2. 代理实现四项核查结论
1. **Node `fetch` 走 HTTP 代理的选型及依赖影响**：
   - 核查结论：未引入外部 `undici` npm 包，而是基于 Node 原生 `node:http` + `node:tls` + `node:https` 实现零外部依赖的单请求隧道模块 [server/proxyFetch.mjs](server/proxyFetch.mjs)（封装返回标准 Web `Response`），并且**不使用任何进程级全局代理（如 `setGlobalProxyFromEnv` 或全局 `HTTPS_PROXY`）**。
   - 选型优势：① 保持后端运行时零第三方网络库依赖，避免国内服务器构建拉包失败及跨 Realm `Response` 兼容问题；② 代理严格限定在单次 OpenAI 请求套接字内，从根源上保证通义千问 Qwen、微信接口与站内其他请求 100% 纯直连不受污染；③ 强制校验代理地址必须为本机回环地址（`127.0.0.1` / `localhost` / `[::1]`）且禁止在 URL 中携带凭据。
2. **DNS 解析路径与防直连泄漏核查**：
   - 核查结论：`proxyFetch.mjs` 仅向本机回环代理（如 `127.0.0.1:7890`）发起 TCP 连接，并发送字面域名报文 `CONNECT api.openai.com:443 HTTP/1.1`；隧道建立后通过 `tls.connect({ socket, servername: 'api.openai.com' })` 在同一隧道套接字上完成 TLS 握手，再通过 `https.request({ createConnection: () => tlsSocket })` 复用该连接。
   - Node 进程本机**全程不调用 `dns.lookup('api.openai.com')`**，`api.openai.com` 的域名解析与 TCP 建连均由 Clash/Mihomo 经代理通道完成，既规避本机 DNS 污染，也保证当本机 Clash 停止时请求立刻以 `PROXY_CONNECT_FAILED` 失败并切向 Qwen，**绝不会发生回退本机直连泄漏**。
3. **Clash 规则仅代理 `api.openai.com` 的服务器无头配置方案**：
   - 已在 [DEPLOY.md](DEPLOY.md) 第 3 节编写完整的上海 Ubuntu 服务器无头 Mihomo 部署清单：使用独立无登录权限系统账号 `mihomo`，`allow-lan: false`、`bind-address: 127.0.0.1`、`mixed-port: 7890`、`tun.enable: false`，`/etc/mihomo/config.yaml` 权限强制设为 `0600`（订阅地址仅留占位符由部署者手动填入），`rules` 仅保留 `DOMAIN,api.openai.com,OPENAI-FIXED`、`DOMAIN-SUFFIX,openai.com,OPENAI-FIXED` 与 `MATCH,DIRECT`，并通过 `systemd` 常驻托管；同时完整列出了 Windows 桌面版（TUN、系统代理、命名管道、全局规则集）与 Linux 无头版的裁剪差异。
4. **本机 Clash 通路验证与双模型三态联调结果（已脱敏，不含任何凭据或节点地址）**：
   - **本机代理环境**：Clash Verge Rev（Mihomo 核心），只读复用现有配置（未修改任何本地配置文件），本地混合端口 `127.0.0.1:7897`，当前固定出口节点地区为 **韩国首尔（`KR / ICN`）**（属 OpenAI 支持地区，固定选择模式、未开自动测速频繁切换）。
   - **双通路无密钥连通性探测**：
     - 经本机代理 `http://127.0.0.1:7897` 请求 `https://api.openai.com/v1/models`（无 Key）：返回 **HTTP `401`**，耗时 **`299 ms`**（`proxyFetch` 独立冷启动复测 HTTP `401`，耗时 `753 ms`），证明隧道、远端 DNS 与出口地区全部正常。
     - 不走代理直连阿里云百炼 `https://dashscope.aliyuncs.com/compatible-mode/v1/models`（无 Key）：返回 **HTTP `401`**，耗时 **`145 ms`**（复测 `157 ms`），证明国内直连百炼通路正常。
   - **双模型路由三态本地实测联调**：
     1. **OpenAI 主力请求经本机 Clash 代理**：访客当日第 1 份报告经 `http://127.0.0.1:7897` 调用真实 OpenAI `gpt-6.3-astra` 成功，返回 **HTTP `200`**（`fallback: false`，生成完整千字多维周报耗时 `31,753 ms`），缓存精确记录 `provider: 'openai', model: 'gpt-6.3-astra', usedProxy: true`，后台显示代理状态 `healthy`、熔断器 `closed`。*（注：代码与 `.env.example` 按规范默认 `OPENAI_TIMEOUT_MS=20000`；生产环境若希望千字长报告优先等待 `gpt-6.3-astra` 输出完毕，可在服务器 `.env` 设为 `35000`。）*
     2. **同日第 2 份报告（邀请码解锁）直连 Qwen**：同一访客当日第 2 份报告自动跳过 OpenAI 代理通道，直接命中直连 Qwen 兼容端返回 **HTTP `200`**（耗时 `33 ms`，`fallback: false`），缓存记录 `provider: 'qwen', model: 'qwen-flash', usedProxy: false`，后台 OpenAI 调用次数保持 `1` 不变、Qwen 调用次数 `+1`。
     3. **代理停掉后自动无感兜底 Qwen**：将代理指向未监听本地端口模拟本机 Clash 停止，访客请求首份报告时 `proxyFetch` 立即以 `PROXY_CONNECT_FAILED` 快速失败（零直连泄漏），在 **`33 ms`** 内无感兜底直连 Qwen 返回 **HTTP `200`**（`fallback: false`），前端零报错，后台记录 `proxyStatus: 'error'`、`fallbackTriggers: 1`，且该账号当日 OpenAI 主接口配额保持 `0 / 1` 未被消耗。

### 3. 自动化测试结果
- `npm run build`：通过（退出码 `0`，生成 `index.html` `1996 KiB`）。
- `npm test`：**`141 / 141` 全部通过（0 失败，0 跳过）**，其中新增 [tests/v3-dual-router.test.ts](tests/v3-dual-router.test.ts)（13 项测试）完整覆盖：OpenAI 经 CONNECT 代理成功、同日第二次直走 Qwen、OpenAI 超时自动兜底且不扣主配额、代理断连自动兜底、连续失败熔断与冷却半开恢复、双预算封顶降级本地报告、邀请码共享计数及注册合并继承等全部场景，零外部真实额度消耗。
