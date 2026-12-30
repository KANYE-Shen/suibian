# 随便 Lab 部署指南｜suibian.fun

目标主机：腾讯云上海轻量应用服务器，4 核 4 GB，Ubuntu 22.04 或 24.04 LTS。公网只经 Nginx 访问，应用入口为 `127.0.0.1:8787`。AI 报告采用**「OpenAI 官方接口主力（经本机 Clash/Mihomo `127.0.0.1:7890` 中转）+ 通义千问 Qwen 百炼接口兜底（国内直连）」**双模型路由架构。

> **部署方式选择说明**：由于本机 Clash/Mihomo 代理严格只监听宿主机回环地址 `127.0.0.1:7890`（绝不绑 `0.0.0.0` 或桥接网卡），**生产环境强烈推荐采用「方式一：Node.js 22 与 systemd 直跑」**，使 Node 进程与本机代理直接通过 `127.0.0.1` 回环通信，无需暴露任何跨网桥代理端口。两种运行方式只能启动一种，单个数据文件只能有一个写入进程。

以下命令在全新服务器的同一个 Bash 会话中执行，使用有 sudo 权限的普通运维账号。命令失败先停下排查。已有实例请先看第 9 节，不要覆盖原 `.env`、代理配置或存档。

---

## 1. 公网防火墙与备案

1. **腾讯云轻量控制台 → 实例 → 防火墙**：
   - `TCP 22`：仅允许你自己的运维管理 IP；
   - `TCP 80`、`TCP 443`：用于证书验证和网站 HTTPS 访问；
   - **严禁放行 `8787`（Node 后端端口）、`7890`（本机代理端口）和 `9090`（本机代理控制端口）**！若服务器启用了 UFW，同样只放行 `22 / 80 / 443`。
2. 在腾讯云备案控制台核对实例资格、域名实名和个人主体信息办理备案。网站名称、内容与申报一致；个人备案免费内测期间保持 `BETA_FREE=true`，不开启任何商业收款。获批后填入真实 `ICP_BEIAN`。
3. DNS 添加两条 `A` 记录：`@`、`www` 均指向实例公网 IPv4。签发证书前确认两条记录均已生效。

---

## 2. 初始化系统与拉取代码

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git gzip openssl gnupg dnsutils nano
sudo timedatectl set-timezone Asia/Shanghai
dig +short A suibian.fun
dig +short A www.suibian.fun
id suibian >/dev/null 2>&1 || sudo useradd --system --user-group --home-dir /srv/suibian --no-create-home --shell /usr/sbin/nologin suibian
sudo install -d -o "$(id -un)" -g suibian -m 0750 /srv/suibian
cd /srv/suibian
umask 022
git clone --branch feat/v3-commercial --single-branch https://github.com/KANYE-Shen/suibian.git .
test -f deploy/suibian.service && test -f server/proxyFetch.mjs && test -f server/logger.mjs
```

---

## 3. 部署本机无头 Clash（Mihomo）服务（仅代理 `api.openai.com`）

### 3.1 Windows 桌面版与 Linux 服务器无头版迁移差异

从本机 Windows 桌面客户端（如 Clash Verge Rev / Clash for Windows）迁移到上海 Linux 服务器时，**切勿直接整份复制桌面端导出的运行时配置**，必须按以下差异裁剪：

| 配置类别 | Windows 桌面版（如 Clash Verge Rev） | 上海 Linux 无头服务器版（Mihomo） | 是否迁移 |
|---|---|---|---|
| **TUN 虚拟网卡** | 常开 `enable_tun_mode: true` / `tun.enable: true` 接管全机流量 | **必须关闭（`tun.enable: false` 或不写）**，防止劫持云服务器 SSH 与国内入站连接 | **不迁移** |
| **系统代理（SysProxy）** | 桌面端自动改写操作系统全局代理 | **不设置任何系统全局 `HTTP_PROXY`/`HTTPS_PROXY`**，仅由 Node 按请求单点调用 `127.0.0.1:7890` | **不迁移** |
| **控制接口** | Windows 命名管道 `\\.\pipe\verge-mihomo...` 或无鉴权端口 | 仅绑回环 `external-controller: 127.0.0.1:9090` 并配置随机强 `secret` | **不迁移** |
| **监听地址与局域网开关** | 部分桌面配置开 `allow-lan: true` 或绑 `0.0.0.0` | **强制 `allow-lan: false`、`bind-address: 127.0.0.1`、`mixed-port: 7890`** | **按服务器收紧** |
| **节点选择策略** | 常含香港节点或 `url-test` 自动频繁切节点 | **固定选择日本 / 新加坡 / 美国 / 韩国等 OpenAI 支持地区低延迟节点**，不用香港/大陆出口，不开自动频繁切换 | **只迁订阅源并固定节点** |
| **分流规则（Rules）** | 几千条 GeoIP / GeoSite 桌面翻墙规则 | **极简白名单：仅 `api.openai.com`（及 `openai.com`）走代理，其余 `MATCH,DIRECT` 全部直连** | **只保留 OpenAI 规则** |

### 3.2 安装无头 Mihomo 核心与 `600` 权限配置文件

创建独立无登录权限的 `mihomo` 系统用户，配置目录 `/etc/mihomo` 权限设为 `0700`，配置文件 `/etc/mihomo/config.yaml` 权限严格设为 **`0600`**（**订阅地址与节点凭据只在服务器上手动填入，绝不写进代码或 Git 仓库**）：

```bash
id mihomo >/dev/null 2>&1 || sudo useradd --system --user-group --home-dir /var/lib/mihomo --create-home --shell /usr/sbin/nologin mihomo
sudo install -d -o mihomo -g mihomo -m 0700 /etc/mihomo /var/lib/mihomo

# 下载对应架构的 Mihomo 稳定版二进制到 /usr/local/bin/mihomo（以 amd64 为例，可在官方 Release 核对最新版本号）
arch=$(dpkg --print-architecture)
ver="v1.19.3"
curl -fL "https://github.com/MetaCubeX/mihomo/releases/download/${ver}/mihomo-linux-${arch}-${ver}.gz" -o /tmp/mihomo.gz
gunzip -c /tmp/mihomo.gz | sudo tee /usr/local/bin/mihomo >/dev/null
rm -f /tmp/mihomo.gz
sudo chmod 0755 /usr/local/bin/mihomo
/usr/local/bin/mihomo -v
```

生成随机控制器口令并创建权限为 **`0600`** 的 `/etc/mihomo/config.yaml`（把 `<YOUR_CLASH_SUBSCRIPTION_URL>` 替换为你自己的订阅地址，并用 `filter` 只筛出日本/新加坡/美国/韩国等支持 OpenAI 的节点）：

```bash
ctl_secret=$(openssl rand -hex 24)
sudo install -o mihomo -g mihomo -m 0600 /dev/null /etc/mihomo/config.yaml
sudo tee /etc/mihomo/config.yaml >/dev/null <<EOF
mixed-port: 7890
allow-lan: false
bind-address: 127.0.0.1
mode: rule
log-level: warning
ipv6: false
external-controller: 127.0.0.1:9090
secret: "${ctl_secret}"

tun:
  enable: false

dns:
  enable: true
  ipv6: false
  enhanced-mode: normal
  nameserver:
    - 223.5.5.5
    - 119.29.29.29

proxy-providers:
  openai-sub:
    type: http
    url: "<YOUR_CLASH_SUBSCRIPTION_URL>"
    interval: 86400
    path: ./providers/openai-sub.yaml
    filter: "(?i)(日本|JP|Japan|新加坡|SG|Singapore|美国|US|USA|韩国|KR|Korea)"
    exclude-filter: "(?i)(香港|HK|Hong|中国|CN|台湾|TW|到期|剩余|流量|官网)"
    health-check:
      enable: true
      url: https://api.openai.com/cdn-cgi/trace
      interval: 600

proxy-groups:
  - name: OPENAI-FIXED
    type: select
    use:
      - openai-sub

rules:
  - DOMAIN,api.openai.com,OPENAI-FIXED
  - DOMAIN-SUFFIX,openai.com,OPENAI-FIXED
  - MATCH,DIRECT
EOF

sudo chown mihomo:mihomo /etc/mihomo/config.yaml
sudo chmod 0600 /etc/mihomo/config.yaml
sudo nano /etc/mihomo/config.yaml
```

> **提示**：如果你倾向于不使用远程订阅链接，也可以在桌面客户端的单个稳定节点（日本/新加坡/美国/韩国）中把该单节点写入 `proxies:` 列表，并在 `OPENAI-FIXED` 中直接指向该单节点名称，同样保持 `/etc/mihomo/config.yaml` 权限 `0600`。

### 3.3 使用 `systemd` 托管 Mihomo 并固定出口节点

```bash
sudo tee /etc/systemd/system/mihomo.service >/dev/null <<'EOF'
[Unit]
Description=Mihomo Local Loopback Proxy for OpenAI Only
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=mihomo
Group=mihomo
WorkingDirectory=/var/lib/mihomo
ExecStart=/usr/local/bin/mihomo -d /var/lib/mihomo -f /etc/mihomo/config.yaml
Restart=on-failure
RestartSec=3
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/var/lib/mihomo
ReadOnlyPaths=/etc/mihomo

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now mihomo
sudo systemctl status mihomo --no-pager

# 核验 7890 与 9090 严格只监听 127.0.0.1（绝不能出现 0.0.0.0 或 :::）
sudo ss -lntp | grep -E ':(7890|9090)\b'
stat -c '%a %U:%G %n' /etc/mihomo/config.yaml
```

如需在多个候选支持地区节点中固定指定某一个低延迟节点（不自动频繁漂移），可在本机通过 `127.0.0.1:9090` 查看并固定选择（注意不要把节点地址贴到公开日志）：

```bash
# 仅在本机查看候选节点名并固定选中其一（将 <SECRET> 与 <NODE_NAME> 替换为本机实际值）
curl -fsS -H "Authorization: Bearer <SECRET>" http://127.0.0.1:9090/proxies/OPENAI-FIXED
curl -fsS -X PUT -H "Authorization: Bearer <SECRET>" -H "Content-Type: application/json" \
  -d '{"name":"<NODE_NAME>"}' http://127.0.0.1:9090/proxies/OPENAI-FIXED
```

---

## 4. 配置应用 `.env`（双模型路由与分项预算）

```bash
cd /srv/suibian
install -m 0600 .env.example .env
openssl rand -hex 32
nano .env
```

将随机输出填入 `ADMIN_PASSWORD`，并核对以下生产配置（所有密钥均只填在服务器 `.env`，切勿提交仓库）：

```dotenv
HOST=127.0.0.1
PORT=8787
SITE_DOMAIN=suibian.fun
PUBLIC_BETA=false
TRUST_PROXY=true
CORS_ORIGINS=https://suibian.fun,https://www.suibian.fun
BETA_FREE=true
BETA_DAILY_REPORT_LIMIT=1
BETA_SKIP_PAYWALL=false
ALLOW_MOCK_PAY=false
SUIBIAN_PROD=true
SUIBIAN_API_BASE=
ICP_BEIAN=

# 主力接口：OpenAI 官方（仅此接口走本机 127.0.0.1:7890 Clash CONNECT 隧道）
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_API_KEY=sk-replace-with-your-real-openai-key
OPENAI_MODEL=gpt-6.3-astra
OPENAI_PROXY_URL=http://127.0.0.1:7890
ALLOW_NON_LOOPBACK_PROXY=false
# 默认 20000ms（20 秒快速兜底）；若希望千字深度长周报优先等待 gpt-6.3-astra 完成可设为 35000
OPENAI_TIMEOUT_MS=20000
OPENAI_REASONING_EFFORT=low
OPENAI_CIRCUIT_FAILURE_THRESHOLD=3
OPENAI_CIRCUIT_COOLDOWN_MS=180000

# 兜底接口：阿里云百炼通义千问（始终国内直连，不经过 Clash 代理；请在百炼控制台核对精确 Model ID）
QWEN_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
QWEN_API_KEY=sk-replace-with-your-real-dashscope-key
QWEN_MODEL=qwen-flash
QWEN_TIMEOUT_MS=30000

# 每账号每日模型配额与双接口每日预算封顶（元）
BETA_DAILY_PRIMARY_LIMIT=1
BETA_DAILY_TOTAL_LIMIT=5
DAILY_PRIMARY_BUDGET_CNY=30
DAILY_FALLBACK_BUDGET_CNY=20
```

---

## 5. 方式一：Node.js 22 与 systemd（推荐，与本机 `127.0.0.1:7890` 直接回环互通）

使用 NodeSource 22.x 安装 Node.js（22.18+）：

```bash
sudo install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | sudo gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
echo 'deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main' | sudo tee /etc/apt/sources.list.d/nodesource.list
sudo apt-get update && sudo apt-get install -y nodejs
/usr/bin/node -v
cd /srv/suibian
npm ci && npm run build && npm test
```

构建与全部测试通过后启动 `suibian` 服务：

```bash
sudo chgrp suibian .env && chmod 0640 .env
sudo install -d -o suibian -g suibian -m 0750 server/data server/logs
sudo -u suibian test -r server/server.mjs && sudo -u suibian test -r index.html
sudo install -m 0644 deploy/suibian.service /etc/systemd/system/suibian.service
sudo systemctl daemon-reload
sudo systemctl enable --now suibian
sudo systemctl status suibian --no-pager
curl -fsS http://127.0.0.1:8787/api/v3/health
```

直跑启动成功后直接跳到第 7 节配置 Nginx。

---

## 6. 方式二：Docker 与 Compose（可选）

> **注意**：默认桥接容器内的 `127.0.0.1` 指向容器自身而非宿主机。由于安全规范要求宿主机 Mihomo 严格只绑 `127.0.0.1:7890`（不绑网桥 IP），若必须使用 Docker，请将 Mihomo 作为同网络命名空间 sidecar 容器运行或改用上面的 **方式一：systemd 直跑**。

```bash
sudo install -d -m 0755 /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
cd /srv/suibian
sudo docker compose build
uid=$(sudo docker compose run --rm --no-deps --entrypoint id suibian-lab -u)
gid=$(sudo docker compose run --rm --no-deps --entrypoint id suibian-lab -g)
sudo install -d -o "$uid" -g "$gid" -m 0750 server/data server/logs
sudo docker compose up -d --build
curl -fsS http://127.0.0.1:8787/api/v3/health
```

---

## 7. Nginx 与 HTTPS 证书

```bash
cd /srv/suibian
sudo apt-get install -y nginx certbot
sudo mkdir -p /var/www/certbot/.well-known/acme-challenge
conf=/etc/nginx/conf.d/suibian.fun.conf
sed -n '1,/^}/p' deploy/nginx-suibian.fun.conf | sudo tee "$conf" >/dev/null
sudo nginx -t && sudo systemctl enable --now nginx && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/certbot --cert-name suibian.fun -d suibian.fun -d www.suibian.fun

sudo install -m 0644 deploy/nginx-suibian.fun.conf /etc/nginx/conf.d/suibian.fun.conf
sudo nginx -t && sudo systemctl reload nginx
sudo install -d /etc/letsencrypt/renewal-hooks/deploy
printf '%s\n' '#!/bin/sh' '/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx' | sudo tee /etc/letsencrypt/renewal-hooks/deploy/suibian-nginx >/dev/null
sudo chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/suibian-nginx
sudo systemctl enable --now certbot.timer
sudo certbot renew --dry-run
```

---

## 8. 上线与双模型通路专项验收清单

### 8.1 双模型与代理三态验收（必做）

```bash
# 1) 验证端口绑定安全：8787、7890、9090 必须全部仅绑 127.0.0.1
sudo ss -lntp | grep -E ':(8787|7890|9090)\b'

# 2) 验证直连阿里云百炼 Qwen 通路正常（不走代理、不带 Key 预期返回 401）
curl --noproxy '*' -s -o /dev/null -w 'Qwen_Direct_HTTP=%{http_code} time=%{time_total}s\n' \
  https://dashscope.aliyuncs.com/compatible-mode/v1/models

# 3) 验证经本机 127.0.0.1:7890 代理访问 OpenAI 通路正常（不带 Key 预期返回 401；若返回 403 说明节点落在了不支持地区需换日本/新加坡/美国/韩国节点）
curl -x http://127.0.0.1:7890 -s -o /dev/null -w 'OpenAI_Via_Clash_HTTP=%{http_code} time=%{time_total}s\n' \
  https://api.openai.com/v1/models

# 4) 仅查看出口地区代码（切勿打印 ip 字段）
curl -x http://127.0.0.1:7890 -fsS https://api.openai.com/cdn-cgi/trace | grep -E '^(loc|colo|tls)='
```

接着验证**主接口运行、同日二次切千问、以及代理停机无感兜底**：

1. **首份报告走 OpenAI 主力**：用手机打开 `https://suibian.fun/?from=xhs` 完成一次测试并免费解锁详细报告 → 登录管理后台「AI 每日用量与支付通道」面板，确认 **OpenAI 主力接口** 调用 `1` 次、成功率 `100%`、代理状态为 `连接正常`、熔断器为 `正常闭合`。
2. **同日第二份走 Qwen 直连**：在后台生成一张邀请码，同一手机账号再测一轮并用邀请码解锁报告 → 后台确认 OpenAI 调用数仍为 `1`，**通义千问兜底接口** 调用增加 `1` 次且成功率 `100%`。
3. **停掉代理自动兜底 Qwen（零报错）**：
   ```bash
   sudo systemctl stop mihomo
   ```
   用新无痕窗口（新访客）完成一次测试并解锁报告 → 页面无任何报错、数秒内直接返回由 Qwen 生成的完整报告；后台面板可见代理状态变为 `连接异常`、兜底触发次数 `+1`，且该新访客的当日主接口次数未被消耗。验证完毕立即恢复代理：
   ```bash
   sudo systemctl start mihomo
   ```

### 8.2 常规站点、日志与备份验收

```bash
curl -I 'http://www.suibian.fun/?from=xhs'
curl -fsS https://suibian.fun/api/v3/health
sudo ls -lh server/data server/data/backups server/logs
sudo tail -n 5 "server/logs/app-$(date +%F).log"
```

- [ ] 健康接口返回 `200`、`ok=true`、`releaseMode=beta`、`store.status=ok`。
- [ ] `server/logs/` 日志中无任何 `sk-` API Key、密码、Cookie 或代理订阅信息。

---

## 9. 日常升级与回滚

```bash
cd /srv/suibian
git status --short
git fetch origin feat/v3-commercial
sudo systemctl stop suibian
snap=/var/backups/suibian/$(date +%Y%m%d-%H%M%S)
sudo install -d -m 0700 "$snap"
git rev-parse HEAD | sudo tee "$snap/revision" >/dev/null
sudo tar -czf "$snap/site.tar.gz" .env server/data index.html server/v3Rules.mjs
git restore --worktree -- index.html server/v3Rules.mjs
git merge --ff-only origin/feat/v3-commercial
npm ci && npm run build && npm test && sudo systemctl restart suibian
curl -fsS https://suibian.fun/api/v3/health
```
