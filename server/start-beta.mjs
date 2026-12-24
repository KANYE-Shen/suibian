import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { setGlobalProxyFromEnv } from 'node:http'
import { createConnection } from 'node:net'
import { createInterface } from 'node:readline'
import { loadServerEnv } from './v3Server.mjs'
import { app } from './server.mjs'

const serverOnly = process.argv.includes('--server-only')

function isOpen(port) {
  return new Promise(resolve => {
    const socket = createConnection({ host: '127.0.0.1', port })
    function finish(open) {
      socket.destroy()
      resolve(open)
    }
    socket.setTimeout(400, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

async function findProxy(env) {
  const configured = env.CLASH_PROXY || env.HTTPS_PROXY || env.HTTP_PROXY
  if (configured) return configured.includes('://') ? configured : `http://${configured}`
  for (const port of [7897, 7890, 7891, 10809, 10808]) {
    if (await isOpen(port)) return `http://127.0.0.1:${port}`
  }
  return null
}

const readModelSettings = await loadServerEnv()
const env = process.env
env.PUBLIC_BETA ||= 'true'
env.BETA_SKIP_PAYWALL ||= 'true'
env.TRUST_PROXY ||= 'true'
env.PORT ||= '8787'
env.OPENAI_MODEL ||= 'gpt-6.3-astra'
const proxyUrl = await findProxy(env)
const proxy = proxyUrl ? new URL(proxyUrl).origin : null
if (proxyUrl) {
  env.HTTP_PROXY = proxyUrl
  env.HTTPS_PROXY = proxyUrl
  env.NODE_USE_ENV_PROXY = '1'
  env.NO_PROXY = '127.0.0.1,localhost'
  setGlobalProxyFromEnv(env)
}

const directory = new URL('./data/', import.meta.url)
mkdirSync(directory, { recursive: true })
const statusPath = new URL('beta-status.json', directory)

const server = app({
  apiKey: env.OPENAI_API_KEY,
  model: env.OPENAI_MODEL,
  v3: { readModelSettings },
})

for (let attempt = 0; attempt < 25; attempt++) {
  try {
    server.listen(Number(env.PORT), '127.0.0.1')
    await once(server, 'listening')
    break
  } catch (err) {
    if (err?.code === 'EADDRINUSE' && attempt < 24) {
      await new Promise(r => setTimeout(r, 200))
      continue
    }
    throw err
  }
}

const { port } = server.address()
const local = `http://127.0.0.1:${port}`
const startedAt = new Date().toISOString()

function status(url, extra = {}) {
  const data = { url, port, proxy, pid: process.pid, startedAt, ...extra }
  writeFileSync(statusPath, JSON.stringify(data, null, 2) + '\n')
}

if (serverOnly) {
  let prev = {}
  try { prev = JSON.parse(readFileSync(statusPath, 'utf8')) } catch {}
  status(prev.url || null, { startedAt: prev.startedAt || startedAt, reloadedAt: startedAt })
  console.log(`随便Lab · 热重载后端成功：${local}，模型：${env.OPENAI_MODEL}，沿用隧道：${prev.url || '无'}`)
  process.on('SIGINT', () => { server.close(); server.closeAllConnections() })
  process.on('SIGTERM', () => { server.close(); server.closeAllConnections() })
} else {
  const installed = String.raw`C:\Program Files (x86)\cloudflared\cloudflared.exe`
  const executable = existsSync(installed) ? installed : 'cloudflared'
  const tunnelEnv = {
    PATH: env.PATH, SystemRoot: env.SystemRoot, USERPROFILE: env.USERPROFILE,
    HOME: env.HOME, TEMP: env.TEMP, TMP: env.TMP,
  }
  let tunnel
  let retry
  let stopping = false

  function connect() {
    status(null)
    tunnel = spawn(executable, ['tunnel', '--no-autoupdate', '--protocol', 'http2', '--url', local], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: tunnelEnv,
    })
    let published
    for (const stream of [tunnel.stdout, tunnel.stderr]) {
      createInterface({ input: stream }).on('line', line => {
        const url = line.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com\b/)?.[0]
        if (!url || stopping || published === url) return
        published = url
        status(url)
        console.log(`\n随便Lab · 公网内测地址\n${url}\n按 Ctrl+C 停止服务。\n`)
      })
    }
    tunnel.on('error', error => console.error('无法启动公网通道：', error.message))
    tunnel.once('close', () => {
      if (stopping) return
      status(null)
      console.warn('公网通道已断开，3 秒后重新连接。')
      retry = setTimeout(connect, 3000)
    })
  }

  function shutdown() {
    if (stopping) return
    stopping = true
    clearTimeout(retry)
    tunnel?.kill()
    server.close()
    server.closeAllConnections()
    status(null)
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  console.log(`本机地址：${local}，报告服务代理：${proxy || '直连'}`)
  if (!env.OPENAI_API_KEY) console.warn('未配置 OPENAI_API_KEY，将使用本地报告。')
  connect()
}
