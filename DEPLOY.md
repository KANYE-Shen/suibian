# 随便 Lab 部署指南｜suibian.fun

目标主机：腾讯云上海轻量应用服务器，4 核 4 GB，Ubuntu 22.04 或 24.04 LTS。公网只经 Nginx 访问，应用入口为 `127.0.0.1:8787`。推荐 **systemd 直跑**，少一层网络和目录权限映射。需要镜像交付时选 Docker。两种方式只能启动一种，单个数据文件只能有一个写入进程。

以下命令在全新服务器的同一个 Bash 会话中执行，使用有 sudo 权限的普通运维账号。命令失败先停下排查。已有实例请先看第 8 节，不要覆盖原 `.env` 或存档。

## 1. 公网与备案

1. 腾讯云轻量控制台 → 实例 → 防火墙：TCP 22 仅允许自己的管理地址；TCP 80、443 用于证书验证和网站访问。不要放行 8787。若启用了 UFW，同步放行这三个端口，改规则前保留当前 SSH 会话。
2. 在腾讯云备案控制台核对实例资格、域名实名和个人主体信息，按主体所在地要求办理首次备案或接入备案。网站名称、内容与申报一致；个人备案不要直接开启商业收款。获批前仅做本机验证，按审核要求安排解析与开放时间。获批后填真实的 `ICP_BEIAN`，核对页脚链接，并按当地要求办理后续手续。
3. DNS 添加两条 A 记录：`@`、`www` 均指向实例公网 IPv4。以下配置只监听 IPv4，未部署 IPv6 时不要保留 AAAA 记录。签证书前确认两条记录均已生效。

## 2. 初始化系统与代码

```bash
sudo apt-get update
sudo apt-get install -y ca-certificates curl git openssl gnupg dnsutils nano
sudo timedatectl set-timezone Asia/Shanghai
dig +short A suibian.fun
dig +short A www.suibian.fun
id suibian >/dev/null 2>&1 || sudo useradd --system --user-group --home-dir /srv/suibian --no-create-home --shell /usr/sbin/nologin suibian
sudo install -d -o "$(id -un)" -g suibian -m 0750 /srv/suibian
cd /srv/suibian
umask 022
git clone --branch feat/v3-commercial --single-branch https://github.com/KANYE-Shen/suibian.git .
test -f deploy/suibian.service && test -f server/logger.mjs && test -f Dockerfile
```

仓库受限时使用已有的只读凭据，不把令牌写进地址。若检查缺文件，先确认远端分支已有阶段六文件，再继续。运维账号管理代码，服务账号只需读代码、写数据和日志。

## 3. 配置 `.env`

```bash
cd /srv/suibian
install -m 0600 .env.example .env
openssl rand -hex 32
nano .env
```

将随机输出保存到密码管理器，并替换 `ADMIN_PASSWORD` 整行的示例值。每项只保留一行，等号两侧不加空格。不要把 `.env` 提交到仓库、当作脚本执行或发进群。核对以下设置：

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
```

`SUIBIAN_PROD` 隐藏演示台，`BETA_FREE` 决定免费内测，两者可以同时为真。同域部署保持接口地址为空。仅在 Nginx 覆盖转发头、后端端口不对公网开放时信任反代。直跑保持 `TRUST_PROXY_IP` 为空。

首次可将 `OPENAI_API_KEY` 留空，使用本地报告。接入通义千问时，按服务控制台核对地域、密钥和模型权限，以下为北京地域的兼容接口示例：

```dotenv
OPENAI_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
OPENAI_MODEL=qwen-plus
OPENAI_API_KEY=sk-example-replace-with-your-own-key
OPENAI_TIMEOUT_MS=28000
DAILY_AI_BUDGET_CNY=50
```

示例密钥不能使用。更换兼容服务时同时换地址、模型、密钥，不追加 `/chat/completions`。单次最多重试一次，给 65 秒反代超时留余量。预算按应用估算，另在供应商侧设消费限制。支付凭据全部留空。

## 4. 方式一：Node.js 22 与 systemd（推荐）

使用 NodeSource 的 22.x 软件源，安装到 `/usr/bin/node`。使用 22.18 或更高的 22.x 补丁版，确保可直接运行 TypeScript 测试。

```bash
sudo install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | sudo gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
echo 'deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main' | sudo tee /etc/apt/sources.list.d/nodesource.list
sudo apt-get update && sudo apt-get install -y nodejs
/usr/bin/node -v
cd /srv/suibian
npm ci && npm run build && npm test
```

构建、测试都通过后执行：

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

失败查看 `sudo journalctl -u suibian -n 80 --no-pager`。保持默认数据、备份和日志路径；改用其他目录时需同步调整 `ReadWritePaths` 和目录权限。直跑完成后跳到第 6 节。

## 5. 方式二：Docker 与 Compose

在未安装 Docker 的 Ubuntu 上执行。已有 Docker Engine 和 Compose 插件时直接检查版本。

```bash
sudo install -d -m 0755 /etc/apt/keyrings
sudo curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
sudo chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" | sudo tee /etc/apt/sources.list.d/docker.list
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker
sudo docker compose version
cd /srv/suibian
ip route
```

确认 `172.29.87.0/24` 与现有网络不重叠；冲突时同步修改 Compose 的 `subnet`、`gateway` 和 `TRUST_PROXY_IP`，后两者必须相同。宿主机回环端口经该网关进入容器。不要把整段内网地址设为可信代理。

```bash
sudo docker compose build
uid=$(sudo docker compose run --rm --no-deps --entrypoint id suibian-lab -u)
gid=$(sudo docker compose run --rm --no-deps --entrypoint id suibian-lab -g)
sudo install -d -o "$uid" -g "$gid" -m 0750 server/data server/logs
sudo docker compose up -d --build
sudo docker compose ps
sudo docker compose logs --tail=60 suibian-lab
curl -fsS http://127.0.0.1:8787/api/v3/health
```

镜像构建已执行 `npm ci` 和 `npm run build`，宿主机无需 Node.js。挂载目录会覆盖镜像内的权限，因此要核对实际用户。容器限 2 核、1536 MB。`.env` 不进入镜像，Compose 只把公开网页参数传给构建阶段。运行配置修改后用 `sudo docker compose up -d --force-recreate`，不要只重启旧容器。

## 6. Nginx 与 HTTPS

两个域名都需证书。第一次只装配置中的 HTTP 段，避免证书尚不存在导致 Nginx 无法启动。确认备案、DNS 和公网 80 端口已就绪。

```bash
cd /srv/suibian
sudo apt-get install -y nginx certbot
sudo mkdir -p /var/www/certbot/.well-known/acme-challenge
conf=/etc/nginx/conf.d/suibian.fun.conf
sed -n '1,/^}/p' deploy/nginx-suibian.fun.conf | sudo tee "$conf" >/dev/null
sudo nginx -t && sudo systemctl enable --now nginx && sudo systemctl reload nginx
sudo certbot certonly --webroot -w /var/www/certbot --cert-name suibian.fun -d suibian.fun -d www.suibian.fun
```

按提示填写自己的续期通知邮箱并阅读条款。签发成功后再启用完整配置：

```bash
sudo install -m 0644 deploy/nginx-suibian.fun.conf /etc/nginx/conf.d/suibian.fun.conf
sudo nginx -t && sudo systemctl reload nginx
sudo install -d /etc/letsencrypt/renewal-hooks/deploy
printf '%s\n' '#!/bin/sh' '/usr/sbin/nginx -t && /usr/bin/systemctl reload nginx' | sudo tee /etc/letsencrypt/renewal-hooks/deploy/suibian-nginx >/dev/null
sudo chmod 0755 /etc/letsencrypt/renewal-hooks/deploy/suibian-nginx
sudo systemctl enable --now certbot.timer
sudo certbot renew --dry-run
```

保留 80 端口的验证目录。`www` 和普通 HTTP 请求均跳到 HTTPS 主域，保留路径和参数。网页每次重新验证，接口不缓存；带长期缓存的图片或字体换内容时要换文件名。

## 7. 上线验收

```bash
sudo ss -lntp | grep ':8787'
curl -fsSI -H 'Host: suibian.fun' 'http://127.0.0.1:8787/?from=xhs'
curl -I 'http://www.suibian.fun/?from=xhs'
curl -I 'https://www.suibian.fun/?from=xhs'
curl -fsSI https://suibian.fun/index.html
curl -fsS https://suibian.fun/api/v3/health
```

- [ ] 宿主机 8787 只绑定回环地址；两个跳转均为 301，目标是 `https://suibian.fun/?from=xhs`；首页和 `/index.html` 返回 200、`text/html`。
- [ ] 健康检查为 200，`ok=true`、`mode=live`、`version` 与 `package.json` 一致、`releaseMode=beta`、`modeLabel=免费内测`、`paymentStatus.mock=false`。`aiConfigured` 只表示填了密钥，实际生成还要看是否降级。
- [ ] 手机微信打开 `https://suibian.fun/?from=xhs`，完成一次测试并用免费次数解锁。打开 `/?legal=privacy`，核对页脚备案号与链接，确认没有演示台。
- [ ] 电脑点页脚盾牌登录管理后台，生成一个仅可使用一次的邀请码。手机同一账号完成第二次测试，输入邀请码解锁；刷新后仍可查看，后台使用明细增加一次，再开新报告不能重复用码。
- [ ] 访问后再查健康接口。新库允许 `uninitialized`；首次会话后应为 `ok`、`exists=true`、`sizeBytes>0`、`backupCount>=2`。`recovered` 表示本次进程从 `recoveredFrom` 指定的快照恢复，立即核对近期记录。`error` 返回 503，先停写，检查磁盘、权限和备份，禁止手动创建空库。

```bash
sudo ls -lh server/data server/data/backups server/logs
curl -s -o /dev/null -w '%{http_code}\n' -H 'Origin: https://example.invalid' https://suibian.fun/api/v3/health
sudo tail -n 3 "server/logs/app-$(date +%F).log" "server/logs/error-$(date +%F).log"
```

最后一条请求应返回 403，两份日志都有记录。检查手机请求的 `ip` 是实际来源而非网桥地址。日志默认保留含当天的 14 天，每天首次写入清理旧文件。备份默认每小时检查，保留 24 个小时快照和 7 个每日快照；另将受保护的备份复制到异机，定期演练恢复。

## 8. 日常升级与回滚

先安排维护窗口。以下命令假设部署目录只用于发布、分支为 `feat/v3-commercial`。检查 `git status`，若有人工改动先保存并停止升级。构建会改写已跟踪的 `index.html` 和 `server/v3Rules.mjs`，下方仅在备份后还原这两个生成物。

```bash
cd /srv/suibian
git status --short
git fetch origin feat/v3-commercial
# 二选一停服：直跑执行下一行，容器改用 sudo docker compose stop
sudo systemctl stop suibian
snap=/var/backups/suibian/$(date +%Y%m%d-%H%M%S)
sudo install -d -m 0700 "$snap"
git rev-parse HEAD | sudo tee "$snap/revision" >/dev/null
sudo tar -czf "$snap/site.tar.gz" .env server/data index.html server/v3Rules.mjs
sudo tar -tzf "$snap/site.tar.gz" >/dev/null
echo "$snap"
git restore --worktree -- index.html server/v3Rules.mjs
git merge --ff-only origin/feat/v3-commercial
```

记下输出的备份目录。核对新增配置项后按所选方式启动：

```bash
# 直跑
npm ci && npm run build && npm test && sudo systemctl restart suibian
# 容器改用以下命令，不执行上面的直跑命令
# sudo docker compose up -d --build
curl -fsS https://suibian.fun/api/v3/health
```

若服务单元有变化，重新安装并执行 `sudo systemctl daemon-reload` 后再重启；反代配置有变化，按第 6 节重新安装完整配置并验证后重载。修改 `ICP_BEIAN`、`BETA_FREE`、`BETA_DAILY_REPORT_LIMIT`、`SUIBIAN_PROD` 或 `SUIBIAN_API_BASE` 后必须重建网页或镜像。

**回滚代码**：继续使用上面记录的 `snap`（换会话时先重新赋值）。停服，确认只有构建产物变化，再执行：

```bash
cd /srv/suibian
old=$(sudo cat "$snap/revision")
git restore --worktree -- index.html server/v3Rules.mjs
git switch --detach "$old"
```

按上方所选方式重建、启动并复查第 7 节。保持旧版本期间不要执行升级合并；再次升级前停服、保存现场并还原两个生成物，再 `git switch feat/v3-commercial`。代码回滚默认保留新数据。只有确认必须还原存档且接受快照以后的记录丢失时，才在停服后执行：

```bash
sudo mv server/data "$snap/data.failed-$(date +%Y%m%d-%H%M%S)"
sudo tar -xzf "$snap/site.tar.gz" -C /srv/suibian server/data
```

故障副本保留在备份目录中。重启并核对账号、邀请码和报告。若需同时回退配置，先另存当前 `.env`，再从同一归档单独提取 `.env`，核对权限与密钥有效性。
