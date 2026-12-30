import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import dns from 'node:dns'
import { once } from 'node:events'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import https from 'node:https'
import { connect, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import tls from 'node:tls'
import { app } from '../server/server.mjs'
import { isLoopbackProxy, proxyFetch } from '../server/proxyFetch.mjs'
import { createSessionRecord } from '../src/v3Scoring.ts'

const host = '127.0.0.1'
const random = () => randomBytes(20).toString('hex')
const report = {
  style_tag: '稳健', key_moment: '先看提示。', mechanism_explain: '节奏平稳。', direction_advice: '继续练习。',
  week_plan: ['第 1–2 天', '第 3–5 天', '第 6–7 天'].map(days => ({
    days, title: '观察', task: 'sart', action: '记下错题。',
  })),
  scene_micro_actions: ['工作', '学习', '日常'].map(scene => ({ scene, action: '稍作停顿。' })),
}
const reply = () => Response.json({ choices: [{ message: { content: JSON.stringify(report) } }] })
const session = createSessionRecord({
  startedAt: Date.now() - 180000, inputMethod: 'touch', preSurvey: {},
  results: [{ id: 'sart', hits: 7, total: 9, friction: 2 / 9, line: '答对七次。', metrics: {} }],
})

async function listen(t: TestContext, server: Server) {
  server.listen(0, host)
  await once(server, 'listening')
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  return (server.address() as AddressInfo).port
}

async function setup(t: TestContext, env = {}, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'suibian-router-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const dataFile = join(dir, 'store.json')
  const manager = { username: '管理员', password: 'Aa9!' + random() }
  const direct: string[] = []
  const primary: string[] = []
  const port = await listen(t, app({ v3: {
    dataFile,
    env: {
      ADMIN_USERNAME: manager.username, ADMIN_PASSWORD: manager.password,
      OPENAI_API_KEY: random(), QWEN_API_KEY: random(), BETA_DAILY_REPORT_LIMIT: '10',
      OPENAI_PROXY_URL: 'http://localhost', OPENAI_MODEL: '', QWEN_MODEL: '',
      OPENAI_BASE_URL: '', QWEN_BASE_URL: '', ...env,
    },
    proxyRequest: async (_url: string, init: RequestInit) => {
      primary.push(JSON.parse(String(init.body)).model)
      return reply()
    },
    directRequest: async (url: string, init: RequestInit) => {
      assert.equal('proxyUrl' in init, false)
      assert.equal(url, 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions')
      direct.push(JSON.parse(String(init.body)).model)
      return reply()
    },
    ...options,
  } }))
  const cookies = new Map<string, string>()
  async function call(path: string, body?: unknown, method = body ? 'POST' : 'GET') {
    const response = await fetch(`http://${host}:${port}/api/v3/${path}`, {
      method, body: JSON.stringify(body),
      headers: { Cookie: [...cookies.values()].join('; '), 'Content-Type': 'application/json' },
    })
    for (const header of response.headers.getSetCookie()) cookies.set(header.split('=')[0], header.split(';')[0])
    const data = await response.json()
    assert.equal(response.status, 200, path + '：' + data.message)
    return data
  }
  const { account } = await call('session')
  await call('admin/login', manager)
  const sessions = Array.from({ length: 8 }, (_, i) => ({ ...session, id: `case-${i}`, completedAt: session.completedAt - i * 86400000 }))
  await call('assessments', { sessions })
  async function generate(i: number, code?: string) {
    const sessionId = sessions[i].id
    await call('beta/unlock', { sessionId, code })
    return call('reports', { sessionId })
  }
  const db = async () => JSON.parse(await readFile(dataFile, 'utf8'))
  const stats = async () => (await call('admin/state')).config.aiRouting
  return { call, generate, db, stats, primary, direct, id: account.id }
}

test('首份报告通过真实本机隧道传递域名，校验证书并缓存来源', async t => {
  // 证书和密钥只在本次测试的内存中使用，不改变系统信任设置。
  const pem = execFileSync('openssl', [
    'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
    '-keyout', '-', '-out', '-', '-days', '1', '-subj', '/CN=api.openai.com',
    '-addext', 'subjectAltName=DNS:api.openai.com', '-config', '-',
  ], { input: '[req]\ndistinguished_name=dn\n[dn]\n', stdio: ['pipe', 'pipe', 'ignore'] })
  const lookup = dns.lookup
  const targets: string[] = []
  t.mock.method(dns, 'lookup', (name: string, ...args: unknown[]) => {
    targets.push(name)
    if (name === 'api.openai.com') throw new Error('目标域名不应在本机解析')
    return Reflect.apply(lookup, dns, [name, ...args])
  })
  const original = tls.connect
  t.mock.method(tls, 'connect', (options: tls.ConnectionOptions) => original({ ...options, ca: pem }))
  let model = ''
  const upstream = await listen(t, https.createServer({ key: pem, cert: pem }, async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    model = JSON.parse(body).model
    res.end(await reply().text())
  }))
  const tunnels: string[] = []
  const proxy = createServer()
  proxy.on('connect', (req, client) => {
    tunnels.push(`${req.method} ${req.url}`)
    assert.equal(req.headers.host, req.url)
    const remote = connect(upstream, host, () => {
      client.write('HTTP/1.1 200 OK\r\n\r\n')
      client.pipe(remote).pipe(client)
    })
    client.on('end', () => client.destroy())
    remote.on('close', () => client.destroy())
    client.on('close', () => remote.destroy())
  })
  const port = await listen(t, proxy)
  const api = await setup(t, { OPENAI_PROXY_URL: `http://${host}:${port}` }, { proxyRequest: undefined })
  assert.deepEqual(await api.generate(0), { ...report, fallback: false })
  assert.deepEqual(tunnels, ['CONNECT api.openai.com:443'])
  assert.ok(!targets.includes('api.openai.com'))
  assert.equal(model, 'gpt-6.3-astra')
  const cache = (await api.db()).aiReports['case-0:weekly']
  assert.equal(cache.provider, 'openai')
  assert.equal(cache.model, model)
  assert.equal(cache.usedProxy, true)
  assert.equal((await api.stats()).primary.proxyStatus, 'healthy')
  assert.deepEqual(api.direct, [])
})

test('同日第二份报告直连千问，缓存命中不重复计费', async t => {
  const api = await setup(t)
  await api.generate(0)
  assert.deepEqual(await api.generate(1), { ...report, fallback: false })
  await api.call('ai/analyze', { sessionId: 'case-1' })
  assert.deepEqual(api.primary, ['gpt-6.3-astra'])
  assert.deepEqual(api.direct, ['qwen-flash'])
  const cache = (await api.db()).aiReports['case-1:weekly']
  assert.equal(cache.provider, 'qwen')
  assert.equal(cache.model, 'qwen-flash')
  assert.equal(cache.usedProxy, false)
})

test('主力超时只等一次，千问成功只计总次数', async t => {
  let calls = 0
  const api = await setup(t, { OPENAI_TIMEOUT_MS: '30' }, {
    proxyRequest: async () => ++calls === 1 ? new Promise(() => {}) : reply(),
  })
  assert.deepEqual(await api.generate(0), { ...report, fallback: false })
  assert.equal(calls, 1)
  const usage = (await api.db()).aiAccountUsage[api.id]
  assert.equal(usage.primaryReports, 0)
  assert.equal(usage.totalReports, 1)
  await api.generate(1)
  assert.equal((await api.db()).aiAccountUsage[api.id].primaryReports, 1)
})

test('本机代理停止时不直连主力，后台只显示安全错误码', async t => {
  const stopped = createServer()
  const port = await listen(t, stopped)
  await new Promise<void>(resolve => stopped.close(() => resolve()))
  const api = await setup(t, { OPENAI_PROXY_URL: `http://${host}:${port}` }, { proxyRequest: undefined })
  assert.deepEqual(await api.generate(0), { ...report, fallback: false })
  assert.deepEqual(api.direct, ['qwen-flash'])
  const { primary } = await api.stats()
  assert.equal(primary.proxyStatus, 'error')
  assert.match(primary.proxyLastError, /^(ECONNREFUSED|PROXY_CONNECT_FAILED)$/)
})

test('连续三次失败后熔断，冷却后单次试探恢复', async t => {
  let now = Date.now()
  let calls = 0
  const api = await setup(t, {}, {
    now: () => now,
    proxyRequest: async () => ++calls <= 3 ? Response.json({}, { status: 503 }) : reply(),
  })
  for (let i = 0; i < 4; i++) await api.generate(i)
  assert.equal(calls, 3)
  assert.equal((await api.stats()).primary.circuitState, 'open')
  now += 180000
  assert.equal((await api.stats()).primary.circuitState, 'half_open')
  await api.generate(4)
  const { primary, fallback } = await api.stats()
  assert.equal(primary.circuitState, 'closed')
  assert.equal(primary.consecutiveFailures, 0)
  assert.equal(primary.calls, 4)
  assert.equal(primary.successRate, 25)
  assert.equal(fallback.calls, 4)
  assert.equal(fallback.successRate, 100)
  assert.equal(fallback.fallbackTriggers, 4)
})

test('两项预算独立封顶，耗尽后返回本地报告', async t => {
  const api = await setup(t, { DAILY_PRIMARY_BUDGET_CNY: '0.05', DAILY_FALLBACK_BUDGET_CNY: '0.03', BETA_DAILY_PRIMARY_LIMIT: '5' })
  await api.generate(0)
  await api.generate(1)
  assert.equal((await api.generate(2)).fallback, true)
  assert.equal(api.primary.length, 1)
  assert.equal(api.direct.length, 1)
  assert.equal((await api.stats()).localFallbacksToday, 1)
  const { config } = await api.call('admin/config', { dailyPrimaryBudgetCny: 0, dailyFallbackBudgetCny: 0 }, 'PUT')
  assert.equal(config.aiRouting.primary.budgetCny, 0)
  assert.equal(config.aiRouting.fallback.budgetCny, 0)
})

test('邀请码不增加配额，访客注册后继承当日用量', async t => {
  const api = await setup(t, { BETA_DAILY_REPORT_LIMIT: '0', BETA_DAILY_TOTAL_LIMIT: '2' })
  const code = 'LAB-123'
  await api.call('admin/invites', { code, maxUses: 3 })
  await api.generate(0, code)
  const { account } = await api.call('auth/register', { username: '小雨', password: random() })
  await api.generate(1, code)
  assert.equal((await api.generate(2, code)).fallback, true)
  assert.equal(api.primary.length, 1)
  assert.equal(api.direct.length, 1)
  const usage = (await api.db()).aiAccountUsage[account.id]
  assert.equal(usage.primaryReports, 1)
  assert.equal(usage.totalReports, 2)
})

test('代理只接受本机地址，握手中止时关闭连接', async t => {
  assert.ok(isLoopbackProxy('http://[::1]'))
  assert.ok(!isLoopbackProxy('http://example.invalid'))
  const proxy = createServer()
  const port = await listen(t, proxy)
  const controller = new AbortController()
  proxy.on('connect', (_req, socket) => {
    socket.resume()
    socket.on('end', () => socket.destroy())
    controller.abort()
  })
  await assert.rejects(proxyFetch('https://api.openai.com', { signal: controller.signal }, `http://${host}:${port}`), { code: 'ABORT_ERR' })
})

test('并发请求共享主力和总配额，未完成的请求也占位', async t => {
  const api = await setup(t, { BETA_DAILY_TOTAL_LIMIT: '2' })
  const results = await Promise.all([0, 1, 2].map(i => api.generate(i)))
  assert.equal(results.filter(row => row.fallback).length, 1)
  assert.equal(api.primary.length, 1)
  assert.equal(api.direct.length, 1)
})

test('热更新总额度为零时只使用本地报告，次日重置用量', async t => {
  let now = Date.now()
  let limit = '1'
  const api = await setup(t, {}, {
    now: () => now,
    readModelSettings: () => ({ BETA_DAILY_TOTAL_LIMIT: limit }),
  })
  await api.generate(0)
  now += 86400000
  limit = '0'
  assert.equal((await api.generate(1)).fallback, true)
  assert.equal((await api.stats()).primary.calls, 0)
  limit = '1'
  assert.equal((await api.generate(1)).fallback, false)
  assert.equal(api.primary.length, 2)
  assert.equal(api.direct.length, 0)
})

test('半开只允许一个探测请求，探测失败重新熔断', async t => {
  let now = Date.now()
  let calls = 0
  const started = Promise.withResolvers<void>()
  const result = Promise.withResolvers<Response>()
  const api = await setup(t, { OPENAI_CIRCUIT_FAILURE_THRESHOLD: '1' }, {
    now: () => now,
    proxyRequest: async () => {
      if (++calls === 1) return Response.json({})
      started.resolve()
      return result.promise
    },
  })
  await api.generate(0)
  now += 180000
  const probe = api.generate(1)
  await started.promise
  assert.equal((await api.generate(2)).fallback, false)
  assert.equal(calls, 2)
  result.resolve(Response.json({}))
  await probe
  const { primary } = await api.stats()
  assert.equal(primary.circuitState, 'open')
  assert.equal(primary.circuitOpenUntil, now + 180000)
  assert.equal(api.direct.length, 3)
})

test('两接口均返回无效结果时不缓存、不占用账号次数', async t => {
  const api = await setup(t, {}, {
    proxyRequest: async () => Response.json({ choices: [{ message: { content: '{}' } }] }),
    directRequest: async () => new Response('无效内容'),
  })
  assert.equal((await api.generate(0)).fallback, true)
  const db = await api.db()
  assert.equal(db.aiAccountUsage[api.id].totalReports, 0)
  assert.equal(db.aiReports['case-0:weekly'], undefined)
  const { primary, fallback, localFallbacksToday } = await api.stats()
  assert.equal(primary.failures, 1)
  assert.equal(fallback.failures, 1)
  assert.equal(localFallbacksToday, 1)
})

test('明文隧道读取响应时中止，代理连接随即关闭', async t => {
  const proxy = createServer()
  const port = await listen(t, proxy)
  const controller = new AbortController()
  const closed = Promise.withResolvers<void>()
  proxy.on('connect', (req, socket) => {
    assert.equal(req.url, 'upstream.invalid:80')
    socket.write('HTTP/1.1 200 OK\r\n\r\n')
    socket.once('data', () => {
      socket.write('HTTP/1.1 200 OK\r\nContent-Length: 20\r\n\r\nabc')
      setTimeout(() => controller.abort(), 15)
    })
    socket.on('end', () => {
      socket.destroy()
      closed.resolve()
    })
  })
  await assert.rejects(proxyFetch('http://upstream.invalid', {
    signal: controller.signal,
  }, `http://${host}:${port}`), { code: 'ABORT_ERR' })
  await closed.promise
})
