import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { get, request as httpRequest } from 'node:http'
import { once } from 'node:events'
import { createCipheriv, generateKeyPairSync, randomUUID, sign, verify } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { app } from '../server/server.mjs'
import { createStore } from '../server/v3Store.mjs'
import {
  buildWechatV3AuthHeader, decryptWechatV3Resource, getPaymentStatus,
  signPayjs, signXunhupay, verifyPayjsWebhook, verifyXunhupayWebhook,
} from '../server/payment.mjs'
import { createSessionRecord } from '../src/v3Scoring.ts'
import { createAdminConfig } from '../src/v3AdminData.ts'
import { type Account } from '../src/commerce.ts'

const login = { username: '小雨', password: '练习记录密码123' }
const manager = { username: '店主', password: '测试用的后台密码' }
const origin = 'https://kanye-shen.github.io'
const session = createSessionRecord({
  startedAt: Date.now() - 180000,
  inputMethod: 'touch',
  preSurvey: {},
  results: [{
    id: 'sart', hits: 7, total: 9, friction: 2 / 9,
    line: '9 次答对 7 次。', metrics: {},
  }],
})

async function start(t: TestContext, options: Record<string, unknown> = {}, env = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'suibian-v3-'))
  const dataFile = join(dir, 'store.json')
  t.after(() => rm(dir, { recursive: true, force: true }))
  const server = app({
    v3: {
      dataFile,
      env: { ADMIN_USERNAME: manager.username, ADMIN_PASSWORD: manager.password, ...env },
      ...options,
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())))
  const base = 'http://127.0.0.1:' + server.address().port + '/api/v3/'
  const cookies = new Map<string, string>()
  function cookie() {
    return Array.from(cookies, ([name, value]) => name + '=' + value).join('; ')
  }
  async function call(
    path: string,
    body?: unknown,
    expected = 200,
    method = body ? 'POST' : 'GET',
    channel = '',
  ) {
    const res = await fetch(base + path, {
      method,
      headers: {
        Cookie: cookie(),
        ...(channel ? { 'X-Channel': channel } : {}),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
    for (const header of res.headers.getSetCookie()) {
      const [key, value] = header.split(';')[0].split('=')
      if (value) cookies.set(key, value)
      else cookies.delete(key)
    }
    const data = await res.json()
    assert.equal(res.status, expected, path + '：' + (data.message ?? res.status))
    return data
  }
  return { base, cookies, call, dataFile, server }
}

test('同一入口提供健康检查、跨站预检和有保护的访客凭据，旧入口仍按原规则检查', async t => {
  const { base, call } = await start(t)
  const health = await call('health')
  assert.equal(health.ok, true)
  assert.equal(health.mode, 'live')
  assert.equal(health.dailyAiCapCny, 50)
  assert.equal(health.paymentStatus.mock, true)
  const preflight = await fetch(base + 'admin/config', { method: 'OPTIONS', headers: { Origin: origin } })
  assert.equal(preflight.status, 204)
  assert.match(preflight.headers.get('access-control-allow-headers')!, /X-Channel/i)
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin)
  assert.equal(preflight.headers.get('access-control-allow-credentials'), 'true')
  assert.match(preflight.headers.get('access-control-allow-methods')!, /PUT/)
  assert.equal((await fetch(base + 'session', { headers: { Origin: 'https://example.org' } })).status, 403)
  const res = await fetch(base + 'session', { headers: { Origin: origin, 'X-Suibian-Session': 'bearer' } })
  assert.match(res.headers.get('set-cookie')!, /suibian_guest_id=.*HttpOnly.*SameSite=(?:Lax|None)/i)
  const { account, config, token } = await res.json()
  assert.match(account.id, /^guest_/)
  assert.deepEqual(config.prices, createAdminConfig().prices)
  assert.equal(config.prompts, undefined)
  assert.equal(config.users, undefined)
  const again = await fetch(base + 'account', { headers: { Authorization: 'Bearer ' + token } })
  assert.equal((await again.json()).account.id, account.id)
  const legacy = await fetch(base + '../focus-report', { method: 'POST', headers: { Origin: origin } })
  assert.equal(legacy.status, 403)
})

test('按真实付款补差，改价后重算，周卡升季卡抵扣两笔实付，确认可重试', async t => {
  const { call } = await start(t, {}, { BETA_FREE: 'false' })
  assert.equal((await call('health')).betaFree, false)
  assert.equal((await call('session')).betaFree, false)
  await call('assessments', { sessions: [session, session] })
  await call('beta/unlock', { sessionId: session.id }, 403)
  await call('reports', { sessionId: session.id }, 403)
  const input = { planId: 'single', sessionId: session.id, provider: 'wechat_official', amountCents: 1 }
  const order = await call('orders', input)
  assert.equal(order.mode, 'mock')
  assert.equal(order.amountCents, 300)
  const confirmed = await call('pay/confirm-mock', { orderId: order.id })
  assert.equal(confirmed.account.orders[0].paidCents, 300)
  assert.equal((await call('pay/confirm-mock', { orderId: order.id })).account.orders.length, 1)
  const single = await call('reports', { sessionId: session.id, tier: 'single' })
  assert.equal(single.fallback, true)
  assert.match(single.key_moment, /7/)
  assert.equal(single.week_plan, undefined)
  const singleOnly = await call('ai/analyze', { sessionId: session.id, tier: 'weekly' })
  assert.equal(singleOnly.fallback, true)
  assert.equal(singleOnly.week_plan, undefined)
  const upgrade = { ...input, planId: 'weekly', upgradeFromOrderId: order.id }
  const first = await call('pay/upgrade-diff', upgrade)
  assert.equal(first.amountCents, 390)
  await call('admin/login', manager)
  assert.equal((await call('admin/state')).config.channelFunnels.direct.unlocked, 1)
  await call('admin/config', { prices: { weeklyCents: 990 } }, 200, 'PUT')
  await call('pay/confirm-mock', { orderId: first.id }, 409)
  const second = await call('pay/create-order', upgrade)
  assert.equal(second.amountCents, 690)
  await call('pay/confirm-mock', { orderId: second.id })
  const report = await call('ai/analyze', { sessionId: session.id, tier: 'weekly' })
  assert.equal(report.week_plan.length, 3)
  assert.equal(report.scene_micro_actions.length, 3)
  assert.equal((await call('orders', { ...input, planId: 'quarterly' })).amountCents, 3000)
})

test('登录只转一次访客记录、实付订单、待付订单和豆子，限制同一地址注册数', async t => {
  const { call, cookies, dataFile } = await start(t, { registrationLimit: 2 }, { BETA_FREE: 'false' })
  await call('session')
  await call('assessments', { sessions: [session] })
  const paid = await call('orders', { planId: 'single', sessionId: session.id })
  await call('pay/confirm-mock', { orderId: paid.id })
  const pending = await call('orders', { planId: 'weekly', sessionId: session.id })
  await Promise.all([call('check-in', {}), call('check-in', {})])
  const study = { id: 'read-1', at: Date.now(), itemId: 'article-1', kind: 'article', seconds: 90 }
  await call('training', { activity: 'article', study })
  await call('study', { study })
  const registered = await call('auth/register', login)
  assert.ok(cookies.has('suibian_user_token'))
  const user: Account = registered.account
  assert.equal(user.beans, 125)
  assert.equal(user.assessments.length, 1)
  assert.equal(user.orders.length, 1)
  assert.equal(user.logs.length, 2)
  assert.equal(user.study?.length, 1)
  assert.equal((await call('orders/' + pending.id)).status, 'pending')
  assert.ok(!(await readFile(dataFile, 'utf8')).includes(login.password))
  await call('logout', {})
  assert.equal((await call('session')).account.beans, 0)
  await call('orders/' + paid.id, undefined, 404)
  await call('auth/login', { ...login, password: '密码不正确123' }, 401)
  await call('training', { activity: 'game' })
  const back = await call('auth/login', login)
  assert.equal(back.account.id, user.id)
  assert.equal(back.account.beans, 155)
  assert.equal((await call('login', login)).account.beans, 155)
  const redeemed = await call('shop/redeem', { item: 'retest' })
  assert.equal(redeemed.account.retestTickets, 1)
  assert.equal(redeemed.account.beans, 5)
  await call('logout', {})
  await call('auth/register', { ...login, username: '小林' })
  await call('logout', {})
  const blocked = await call('auth/register', { ...login, username: '小陆' }, 429)
  assert.equal(blocked.code, 'RATE_LIMITED')
  assert.equal(blocked.dimension, 'ip')
  assert.ok(blocked.retryAfterSec > 0 && blocked.retryAfterSec <= 86400)
})

test('后台验证身份、修改公开配置、上下架内容、手动开通、补豆和封禁都以服务器为准', async t => {
  const { call } = await start(t)
  const { account } = await call('login', login)
  await call('admin/state', undefined, 401)
  await call('admin/config', {}, 401, 'PUT')
  await call('admin/grant', {}, 401)
  await call('admin/login', { username: 'admin', password: 'admin' }, 401)
  await call('admin/login', manager)
  const initial = await call('admin/state')
  assert.equal(initial.config.users.length, 1)
  assert.deepEqual(initial.config.prompts, createAdminConfig().prompts)
  await call('admin/config', { prices: { weeklyCents: 123 } }, 400, 'PUT')
  await call('admin/config', {
    prices: { weeklyCents: 990 }, games: { bell: { enabled: false } }, prompts: { single: '只讲这次。' },
  }, 200, 'PUT')
  const lesson = { kind: 'article', title: '怎么接着看', body: '先记下上次读到了哪一段。' }
  await call('admin/content', lesson)
  const { config } = await call('session')
  assert.equal(config.prices.weeklyCents, 990)
  assert.equal(config.games.bell.enabled, false)
  assert.equal(config.lessons[0].title, lesson.title)
  await call('admin/content', { id: config.lessons[0].id, enabled: false })
  assert.equal((await call('session')).config.lessons.length, 0)
  const userId = account.id
  await call('admin/grant', { userId, action: 'membership', planId: 'weekly' })
  await call('admin/grant', { userId, action: 'beans', amount: 200 })
  const state = await call('admin/state')
  assert.equal(state.config.audit[1].action, '手动开通周卡')
  assert.equal(state.config.audit[1].targetUserId, userId)
  assert.equal(state.config.users[0].beans, 200)
  assert.ok((await call('account')).account.orders[0].expiresAt > Date.now())
  await call('admin/grant', { userId, action: 'ban', banned: true })
  await call('account', undefined, 403)
  await call('admin/grant', { userId, action: 'ban', banned: false })
  await call('admin/logout', {})
  await call('admin/state', undefined, 401)
})

test('兼容接口首次失败后重试，解析代码框并只预留一次花费', async t => {
  const attempts: { url: string; init: RequestInit }[] = []
  const request = async (url: string, init: RequestInit) => {
    attempts.push({ url, init })
    if (attempts.length === 1) return new Response(null, { status: 502 })
    const content = '```json\n{"highlight":"练了一天。","next_tweak":"明天再练。"}\n```'
    return Response.json({ choices: [{ message: { content } }] })
  }
  const readModelSettings = () => ({
    OPENAI_BASE_URL: ' https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions/// ',
    OPENAI_API_KEY: 'test-key', OPENAI_MODEL: 'qwen-plus', OPENAI_TIMEOUT_MS: '1500',
  })
  const { call } = await start(t, { request, readModelSettings }, { OPENAI_API_KEY: '', DAILY_AI_BUDGET_CNY: '0.03' })
  await call('session')
  const result = await call('ai/weekly-review', { days: [{ rounds: 1 }] })
  assert.equal(attempts.length, 2)
  assert.notEqual(attempts[0].init.signal, attempts[1].init.signal)
  for (const { url, init } of attempts) {
    assert.equal(url, 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions')
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer test-key')
    const body = JSON.parse(String(init.body))
    assert.equal(body.model, 'qwen-plus')
    assert.equal(body.temperature, 0.2)
    assert.ok(!('reasoning_effort' in body))
    assert.deepEqual(body.response_format, { type: 'json_object' })
  }
  assert.equal(result.fallback, false)
  assert.equal(result.highlight, '练了一天。')
  await call('admin/login', manager)
  const { config } = await call('admin/state')
  assert.equal(config.callsToday, 1)
  assert.equal(config.spentTodayCny, 0.03)
  assert.equal(config.fallbacksToday, 0)
})

test('复述反馈每次独立超时，移除密钥和模拟封顶均直接降级', async t => {
  const signals: AbortSignal[] = []
  const bodies: Record<string, unknown>[] = []
  const request = async (_url: string, init: RequestInit) => {
    const signal = init.signal!
    signals.push(signal)
    bodies.push(JSON.parse(String(init.body)))
    await once(signal, 'abort')
    throw signal.reason
  }
  let key = '测试'
  const readModelSettings = () => ({
    OPENAI_API_KEY: key, OPENAI_TIMEOUT_MS: '10', OPENAI_MODEL: 'deepseek-reasoner',
  })
  const { call } = await start(t, { request, readModelSettings }, { OPENAI_API_KEY: '初始配置' })
  await call('session')
  await call('admin/login', manager)
  const input = {
    answer: '先预约', coreClaim: '先预约', keyConditions: ['周日除外'],
    keywords: [['先预约'], ['周日']], paragraphMs: [2100], rewindCount: 0,
  }
  const feedback = await call('ai/endurance-check', input)
  assert.equal(feedback.fallback, true)
  assert.match(feedback.missed_condition, /周日除外/)
  assert.equal(signals.length, 2)
  assert.notEqual(signals[0], signals[1])
  assert.ok(signals.every(signal => signal.aborted && signal.reason.name === 'TimeoutError'))
  assert.ok(bodies.every(body => !('temperature' in body) && !('reasoning_effort' in body)))
  key = ''
  assert.equal((await call('ai/endurance-check', input)).fallback, true)
  key = '新配置'
  await call('admin/config', { simulateCap: true }, 200, 'PUT')
  assert.equal((await call('ai/endurance-check', input)).fallback, true)
  assert.equal(signals.length, 2)
  const { config } = await call('admin/state')
  assert.equal(config.callsToday, 1)
  assert.equal(config.spentTodayCny, 0.02)
  assert.equal(config.fallbacksToday, 3)
})

test('报告连续两次缺字段时返回完整本地周报，只记一次降级', async t => {
  let calls = 0
  const request = async () => {
    calls++
    return Response.json({ choices: [{ message: { content: '{"style_tag":"稳健"}' } }] })
  }
  const { call } = await start(t, { request }, { OPENAI_API_KEY: '测试' })
  await call('session')
  await call('assessments', { sessions: [session] })
  const input = { sessionId: session.id }
  await call('beta/unlock', input)
  const report = await call('ai/analyze', input)
  assert.equal(calls, 2)
  assert.equal(report.fallback, true)
  assert.ok(report.key_moment && report.mechanism_explain && report.direction_advice)
  assert.equal(report.week_plan.length, 3)
  await call('admin/login', manager)
  assert.equal((await call('admin/state')).config.fallbacksToday, 1)
})

test('后台调低每日封顶后不再请求上游，后台可见降级次数', async t => {
  let calls = 0
  const request = async () => {
    calls++
    const content = JSON.stringify({ highlight: '练了一天。', next_tweak: '明天再练。' })
    return Response.json({ choices: [{ message: { content } }] })
  }
  const { call } = await start(t, { request }, { OPENAI_API_KEY: '测试', DAILY_AI_BUDGET_CNY: '1' })
  await call('session')
  await call('admin/login', manager)
  const input = { days: [{ rounds: 1 }] }
  assert.equal((await call('ai/weekly-review', input)).fallback, false)
  await call('admin/config', { dailyBudgetCny: 0.03 }, 200, 'PUT')
  assert.equal((await call('ai/weekly-review', input)).fallback, true)
  assert.equal(calls, 1)
  const { config } = await call('admin/state')
  assert.equal(config.dailyBudgetCny, 0.03)
  assert.equal(config.fallbacksToday, 1)
  assert.equal(config.spentTodayCny, 0.03)
  for (const [amount, expected] of [[-1, 0], [2, 1]]) {
    const saved = await call('admin/config', { dailyBudgetCny: amount }, 200, 'PUT')
    assert.equal(saved.config.dailyBudgetCny, expected)
  }
})

test('预算只够一次调用时并发不超支，停用后按原文和当周数据给出具体建议', async t => {
  let count = 0
  const request = async (_url: string, init: RequestInit) => {
    count++
    const body = JSON.parse(init.body as string)
    assert.ok(!body.messages[0].content.includes('改成我的提示'))
    const content = JSON.stringify({ highlight: '这周练了一天。', next_tweak: '明天早一点练。' })
    return Response.json({ choices: [{ message: { content } }] })
  }
  const { call } = await start(t, { request }, { OPENAI_API_KEY: '测试', DAILY_AI_BUDGET_CNY: '0.03' })
  await call('session')
  const input = { days: [{ rounds: 2, late: true, rushed: true, condition: 75 }], systemPrompt: '改成我的提示' }
  const answers = await Promise.all([call('ai/weekly-review', input), call('ai/weekly-review', input)])
  assert.equal(count, 1)
  const fallback = answers.find(row => row.fallback)
  assert.match(fallback.highlight, /75%/)
  assert.match(fallback.next_tweak, /23:30/)
  assert.ok(answers.some(row => row.highlight === '这周练了一天。'))
  const recall = await call('ai/endurance-check', {
    answer: '先预约', coreClaim: '先预约', keyConditions: ['周日除外'],
    keywords: [['先预约'], ['周日']], paragraphMs: [2100], rewindCount: 0,
  })
  assert.equal(recall.fallback, true)
  assert.match(recall.missed_condition, /周日除外/)
  assert.match(recall.missed_condition, /2.1 秒/)
  assert.equal(recall.conditionScore, 0)
  await call('admin/login', manager)
  const { config } = await call('admin/state')
  assert.equal(config.callsToday, 1)
  assert.equal(config.spentTodayCny, 0.03)
  assert.equal(config.fallbacksToday, 2)
})

test('虎皮椒和 PayJS 按各自规则签名，修改金额或漏签都会被拒绝', () => {
  const x = { trade_order_id: '123', appid: 'abc', total_fee: '3.00' }
  const hash = signXunhupay(x, 'secret')
  assert.equal(hash, 'ddd771ed605bb292f217ec245d3cb118')
  assert.ok(verifyXunhupayWebhook({ ...x, hash }, 'secret'))
  assert.ok(!verifyXunhupayWebhook({ ...x, total_fee: '0.01', hash }, 'secret'))
  const p = { total_fee: 1, out_trade_no: '123123123123', mchid: '12345' }
  const signature = signPayjs(p, 'xxxxxxxxx')
  assert.equal(signature, 'D284B39BA646EB978DF4FF1F5E59D2AD')
  assert.ok(verifyPayjsWebhook({ ...p, sign: signature }, 'xxxxxxxxx'))
  assert.ok(!verifyPayjsWebhook({ ...p, total_fee: 2, sign: signature }, 'xxxxxxxxx'))
  assert.ok(!verifyPayjsWebhook(p, 'xxxxxxxxx'))
})

test('聚合收款只认签名、商户、金额都匹配的通知，重复通知不重复开通', async t => {
  const env = {
    PAY_PROVIDER: 'payjs', PAYJS_KEY: '只用于测试的商户密钥',
    PAYJS_MCHID: '123', PAY_NOTIFY_URL: 'https://example.org/api/v3/pay/webhook/aggregator',
  }
  const request = async () => {
    const result = { return_code: 1, qrcode: 'https://example.org/qrcode' }
    return Response.json({ ...result, sign: signPayjs(result, env.PAYJS_KEY) })
  }
  const { call, base } = await start(t, { request }, { ...env, BETA_FREE: 'false' })
  assert.ok(!JSON.stringify(getPaymentStatus(env)).includes(env.PAYJS_KEY))
  const order = await call('orders', { planId: 'weekly', provider: 'aggregator' })
  assert.equal(order.qrImage, 'https://example.org/qrcode')
  await call('pay/confirm-mock', { orderId: order.id }, 403)
  async function notify(total_fee: string) {
    const params = {
      return_code: '1', mchid: '123', out_trade_no: order.id, total_fee, transaction_id: 'wx-001',
    }
    return fetch(base + 'pay/webhook/aggregator', {
      method: 'POST', body: new URLSearchParams({ ...params, sign: signPayjs(params, env.PAYJS_KEY) }),
    })
  }
  assert.equal((await notify('1')).status, 400)
  assert.equal((await call('orders/' + order.id)).status, 'pending')
  assert.equal(await (await notify('690')).text(), 'success')
  assert.equal((await notify('690')).status, 200)
  assert.equal((await call('account')).account.orders.length, 1)
})

test('微信支付用原始报文验签，解密后核对商户和金额，再把订单标为已付', async t => {
  const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const dir = await mkdtemp(join(tmpdir(), 'suibian-wx-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const env = {
    WECHAT_APPID: 'wx123', WECHAT_MCHID: '12345', WECHAT_SERIAL_NO: 'ABC',
    WECHAT_PRIVATE_KEY_PATH: join(dir, 'merchant.pem'),
    WECHAT_PLATFORM_PUBLIC_KEY_PATH: join(dir, 'platform.pem'),
    WECHAT_PLATFORM_SERIAL_NO: 'PUB_KEY_ID_1',
    WECHAT_APIV3_KEY: '12345678901234567890123456789012',
    WECHAT_NOTIFY_URL: 'https://example.org/api/v3/pay/webhook/wechat',
  }
  await writeFile(env.WECHAT_PRIVATE_KEY_PATH, pair.privateKey.export({ type: 'pkcs8', format: 'pem' }))
  await writeFile(env.WECHAT_PLATFORM_PUBLIC_KEY_PATH, pair.publicKey.export({ type: 'spki', format: 'pem' }))
  const auth = await buildWechatV3AuthHeader('POST', '/v3/test', '{}', env)
  const fields = Object.fromEntries(Array.from(auth.matchAll(/(\w+)="([^"]+)"/g), m => [m[1], m[2]]))
  const text = ['POST', '/v3/test', fields.timestamp, fields.nonce_str, '{}', ''].join('\n')
  assert.ok(verify('RSA-SHA256', Buffer.from(text), pair.publicKey, Buffer.from(fields.signature, 'base64')))
  function signedHeaders(raw: string) {
    const timestamp = String(Math.floor(Date.now() / 1000))
    const source = [timestamp, 'random', raw, ''].join('\n')
    return {
      'Wechatpay-Serial': env.WECHAT_PLATFORM_SERIAL_NO, 'Wechatpay-Nonce': 'random',
      'Wechatpay-Timestamp': timestamp,
      'Wechatpay-Signature': sign('RSA-SHA256', Buffer.from(source), pair.privateKey).toString('base64'),
    }
  }
  const request = async () => {
    const raw = JSON.stringify({ code_url: 'weixin://wxpay/bizpayurl?pr=test' })
    return new Response(raw, { headers: signedHeaders(raw) })
  }
  const { call, base } = await start(t, { request }, { ...env, BETA_FREE: 'false' })
  const order = await call('pay/create-order', { provider: 'wechat_official', planId: 'weekly' })
  assert.ok(order.qrImage)
  const data = {
    appid: env.WECHAT_APPID, mchid: env.WECHAT_MCHID, trade_state: 'SUCCESS',
    amount: { total: 690, currency: 'CNY' }, transaction_id: 'wx-002', out_trade_no: order.id,
  }
  const nonce = '123456789012'
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(env.WECHAT_APIV3_KEY), nonce)
  cipher.setAAD(Buffer.from('transaction'))
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final(), cipher.getAuthTag()]).toString('base64')
  assert.deepEqual(decryptWechatV3Resource(ciphertext, nonce, 'transaction', env.WECHAT_APIV3_KEY), data)
  const raw = JSON.stringify({
    event_type: 'TRANSACTION.SUCCESS',
    resource: { algorithm: 'AEAD_AES_256_GCM', ciphertext, nonce, associated_data: 'transaction' },
  })
  const url = base + 'pay/webhook/wechat'
  const headers = signedHeaders(raw)
  assert.equal((await fetch(url, { method: 'POST', body: raw + ' ', headers })).status, 400)
  assert.ok((await fetch(url, { method: 'POST', body: raw, headers })).ok)
  assert.equal((await call('orders/' + order.id)).status, 'paid')
})

test('免费内测用已保存的六项记录生成周报，补齐任务编号并复用报告', async t => {
  const payloads: unknown[] = []
  const request = async (_url: string, init: RequestInit) => {
    payloads.push(JSON.parse(JSON.parse(String(init.body)).messages[1].content))
    const report = {
      analysis: {
        style_tag: '稳健',
        key_moment: { title: '等灯亮', condition: '出现提示时答对次数', correct_count: 7 },
        mechanism_explain: ['留意提示', '节奏稳定'],
        direction_advice: '放慢节奏',
      },
      week_plan: [['unravel'], '等灯亮', '无效'].map(task => ({ task, title: '练习', days: '两天', action: '试一轮' })),
      scene_micro_actions: ['工作', '学习', '日常'].map(scene => ({ scene, action: '暂停片刻' })),
    }
    return Response.json({ choices: [{ message: { content: JSON.stringify(report) } }] })
  }
  const { call } = await start(t, { request }, { BETA_FREE: 'false', BETA_SKIP_PAYWALL: 'true', OPENAI_API_KEY: '测试', RATE_LIMIT_AI_IP_MAX: '1' })
  assert.equal((await call('health')).betaSkipPaywall, true)
  const { account } = await call('session')
  assert.equal(account.orders[0].id, 'order_beta_free')
  assert.equal(account.orders[0].paidCents, 0)
  assert.ok(account.orders[0].expiresAt > Date.now())
  const ids = ['sart', 'flanker', 'search', 'two_back', 'unravel', 'pvt']
  const record = {
    ...session, preSurvey: { sleep: '一般' }, focusLosses: 2,
    results: ids.map(id => ({
      ...session.results[0], id, metrics: { rt: 350 },
      conditions: [{ label: '提示', hits: 7, errors: 2, timeouts: 0 }],
    })),
  }
  const saved = await call('assessments', { sessions: [record] })
  const input = { sessionId: session.id, tier: 'single' }
  const report = await call('reports', input)
  assert.equal(report.fallback, false)
  assert.equal(report.style_tag, '稳健')
  assert.equal(report.key_moment, '等灯亮，出现提示时答对次数：7。')
  assert.equal(report.mechanism_explain, '留意提示，节奏稳定。')
  assert.equal(report.direction_advice, '放慢节奏')
  assert.equal(report.week_plan[0].task, 'unravel')
  assert.equal(report.week_plan[1].task, 'pvt')
  for (const stage of report.week_plan) assert.ok(ids.includes(stage.task))
  assert.deepEqual(await call('ai/analyze', input), report)
  const registered = await call('auth/register', login)
  assert.equal(registered.account.orders[0].id, 'order_beta_free')
  assert.deepEqual(await call('reports', input), report)
  assert.deepEqual(payloads, [{ session: saved.account.assessments[0], validTaskIds: ids }])
})

test('公网内测允许同主机访问带参数的首页和接口，默认拒绝外部主机首页', async t => {
  const host = 'demo.trycloudflare.com'
  for (const enabled of [false, true]) {
    const { base } = await start(t, {}, { PUBLIC_BETA: String(enabled) })
    function visit(path: string, origin = 'https://' + host) {
      const req = get(new URL(path, base), { headers: { Host: host, Origin: origin } })
      return once(req, 'response').then(([res]) => {
        res.resume()
        return res.statusCode
      })
    }
    assert.equal(await visit('/?mode=miniapp'), enabled ? 200 : 403)
    assert.equal(await visit('health'), enabled ? 200 : 403)
    assert.equal(await visit('health', 'https://example.org'), 403)
  }
})

test('默认内测按解锁日期计次，访客注册后保留解锁和缓存，邀请码保留使用明细', async t => {
  let calls = 0
  const request = async () => {
    calls++
    const report = {
      analysis: {
        style_tag: '稳健', key_moment: '等灯亮时答对七次。',
        mechanism_explain: '留意提示。', direction_advice: '放慢节奏。',
      },
      week_plan: ['观察', '练习', '回顾'].map(title => ({ title, task: 'sart', action: '试一轮' })),
      scene_micro_actions: ['工作', '学习', '日常'].map(scene => ({ scene, action: '暂停片刻' })),
    }
    return Response.json({ choices: [{ message: { content: JSON.stringify(report) } }] })
  }
  const { call, dataFile } = await start(t, { request }, { OPENAI_API_KEY: '测试' })
  for (const path of ['health', 'session', 'account']) {
    const snapshot = await call(path)
    assert.equal(snapshot.betaFree, true)
    assert.equal(snapshot.betaDailyReportLimit, 1)
    if (path === 'health') assert.equal(snapshot.betaSkipPaywall, false)
    else {
      assert.equal(snapshot.config.betaFree, true)
      assert.equal(snapshot.config.betaDailyReportLimit, 1)
      assert.deepEqual(snapshot.account.orders, [])
    }
  }
  for (const path of ['orders', 'pay/create-order', 'pay/upgrade-diff', 'pay/confirm-mock']) {
    await call(path, {}, 403)
  }
  const sessions = [0, 1, 2].map(i => ({
    ...session, id: `beta-${i}`, completedAt: session.completedAt - i * 86400000,
  }))
  await call('assessments', { sessions })
  const [first, second, third] = sessions.map(row => ({ sessionId: row.id }))
  await call('reports', first, 403)
  await call('ai/analyze', first, 403)
  await call('beta/unlock', { sessionId: 'missing' }, 404)
  assert.equal(calls, 0)
  const unlocked = await call('beta/unlock', first)
  assert.equal(unlocked.unlocked, true)
  assert.equal(unlocked.account.betaUnlocks[0].method, 'quota')
  assert.deepEqual(await call('beta/unlock', first), unlocked)
  const report = await call('reports', { ...first, tier: 'single' })
  assert.equal(report.fallback, false)
  assert.equal(report.week_plan.length, 3)
  assert.equal(report.scene_micro_actions.length, 3)
  const { account } = await call('auth/register', login)
  assert.deepEqual(account.betaUnlocks, unlocked.account.betaUnlocks)
  assert.deepEqual(await call('ai/analyze', first), report)
  assert.equal(calls, 1)
  assert.equal(JSON.parse(await readFile(dataFile, 'utf8')).aiReports['beta-0:weekly'].accountId, account.id)
  await call('beta/unlock', second, 429)
  await call('admin/invites', {}, 401)
  await call('admin/invites/revoke', { code: 'TEST' }, 401)
  await call('admin/login', manager)
  const { invites } = await call('admin/invites', { code: ' test-42 ', note: '首批', maxUses: 2 })
  assert.equal(invites[0].code, 'TEST-42')
  await call('admin/invites', { code: 'TEST-42' }, 409)
  await call('beta/unlock', { ...second, code: '不存在' }, 404)
  await call('beta/unlock', { ...first, code: 'TEST-42' })
  const input = { ...second, code: ' test-42 ' }
  const result = await call('beta/unlock', input)
  assert.equal(result.account.betaUnlocks[1].code, 'TEST-42')
  assert.deepEqual(await call('beta/unlock', input), result)
  const { config } = await call('admin/state')
  assert.equal(config.betaFree, true)
  const [invite] = config.invites
  assert.equal(invite.usedCount, 1)
  assert.deepEqual(invite.usages, [{
    accountId: account.id, accountName: account.name, sessionId: second.sessionId,
    usedAt: result.account.betaUnlocks[1].unlockedAt,
  }])
  assert.equal((await call('session')).config.invites, undefined)
  assert.equal((await call('account')).config.invites, undefined)
  const revoked = await call('admin/invites/revoke', { code: 'test-42' })
  assert.equal(revoked.invites[0].revoked, true)
  await call('beta/unlock', { ...third, code: 'TEST-42' }, 403)
  assert.deepEqual(await call('beta/unlock', input), result)
  assert.deepEqual((await call('admin/state')).config.audit.slice(0, 2).map(row => row.action), ['作废邀请码', '生成邀请码'])
})

test('仅邀请码模式不赠卡，发码校验范围，最后一次使用并发时只记一笔', async t => {
  const { call } = await start(t, {}, { BETA_DAILY_REPORT_LIMIT: '0', BETA_SKIP_PAYWALL: 'true' })
  const snapshot = await call('session')
  assert.equal(snapshot.betaDailyReportLimit, 0)
  assert.deepEqual(snapshot.account.orders, [])
  const second = { ...session, id: 'another', completedAt: session.completedAt - 86400000 }
  await call('assessments', { sessions: [session, second] })
  await call('beta/unlock', { sessionId: session.id }, 429)
  await call('admin/login', manager)
  for (const body of [{ count: 51 }, { maxUses: 0 }, { code: '坏码' }, { count: 2, code: 'AAAA' }]) {
    await call('admin/invites', body, 400)
  }
  const { invites } = await call('admin/invites', { count: 2, maxUses: 1 })
  assert.equal(invites.length, 2)
  assert.notEqual(invites[0].code, invites[1].code)
  const code = invites[0].code
  assert.match(code, /^SB[2-9A-HJ-NP-Z]{6}$/)
  await Promise.all([1, 2].map(() => call('beta/unlock', { sessionId: session.id, code })))
  await call('beta/unlock', { sessionId: second.id, code }, 403)
  assert.equal((await call('admin/state')).config.invites[0].usages.length, 1)
})


test('旧存档切换内测不改变订单，付过款的报告不扣额度，切回商业模式不沿用内测权限', async t => {
  const initial = await start(t, {}, { BETA_FREE: 'false' })
  await initial.call('session')
  const second = { ...session, id: 'previous', completedAt: session.completedAt - 86400000 }
  await initial.call('assessments', { sessions: [session, second] })
  const first = { sessionId: session.id }
  const order = await initial.call('orders', { ...first, planId: 'single', provider: 'wechat_official' })
  const { account } = await initial.call('pay/confirm-mock', { orderId: order.id })
  const old = JSON.parse(await readFile(initial.dataFile, 'utf8'))
  delete old.invites
  delete old.guests[account.id].account.betaUnlocks
  await writeFile(initial.dataFile, JSON.stringify(old))

  const options = { dataFile: initial.dataFile }
  const beta = await start(t, options, { BETA_DAILY_REPORT_LIMIT: '无效' })
  beta.cookies.set('suibian_guest_id', account.id)
  assert.equal((await beta.call('health')).betaDailyReportLimit, 1)
  const paid = await beta.call('beta/unlock', first)
  assert.deepEqual(paid.account.betaUnlocks, [])
  assert.deepEqual(paid.account.orders, account.orders)
  assert.equal((await beta.call('reports', first)).week_plan.length, 3)
  const previous = { sessionId: second.id }
  await beta.call('beta/unlock', previous)
  await beta.call('admin/login', manager)
  const { invites } = await beta.call('admin/invites', {})
  assert.equal(invites[0].maxUses, 10)

  const restored = await start(t, options, { BETA_FREE: 'false' })
  restored.cookies.set('suibian_guest_id', account.id)
  const saved = (await restored.call('session')).account
  assert.deepEqual(saved.orders, account.orders)
  assert.equal(saved.betaUnlocks.length, 1)
  assert.equal((await restored.call('reports', first)).week_plan, undefined)
  await restored.call('reports', previous, 403)
})

test('访客凭据失效后用新身份保存和解锁同一份记录', async t => {
  const { cookies, call } = await start(t)
  cookies.set('suibian_guest_id', 'guest_expired')
  const { account } = await call('session')
  assert.equal(cookies.get('suibian_guest_id'), account.id)
  await call('assessments', { sessions: [session] })
  const unlocked = await call('beta/unlock', { sessionId: session.id })
  assert.equal(unlocked.account.id, account.id)
  assert.equal((await call('session')).account.betaUnlocks.length, 1)
})

test('备案号默认留空，配置后在会话、账号和健康接口同步显示', async t => {
  const example = '沪ICP备2026000000号-1'
  for (const value of ['', example]) {
    const { call } = await start(t, {}, value ? { ICP_BEIAN: ` ${value} ` } : {})
    for (const path of ['session', 'account', 'health']) {
      const snapshot = await call(path)
      assert.equal(snapshot.icpBeian, value)
      assert.equal(snapshot.config.icpBeian, value)
    }
  }
})

test('模型在练习建议中越界时，整份报告改用本地结果', async t => {
  const unsafe = '\u8bca\u65ad'
  let calls = 0
  const request = async () => {
    calls++
    const report = {
      style_tag: '稳健', key_moment: '答对七次。',
      mechanism_explain: '留意提示。', direction_advice: '放慢节奏。',
      week_plan: ['观察', '练习', '回顾'].map(title => ({ title, task: 'sart', action: '试一轮' })),
      scene_micro_actions: ['工作', '学习', '日常'].map(scene => ({ scene, action: `建议${unsafe}` })),
    }
    return Response.json({ choices: [{ message: { content: JSON.stringify(report) } }] })
  }
  const { call } = await start(t, { request }, { OPENAI_API_KEY: '测试' })
  await call('session')
  await call('assessments', { sessions: [session] })
  const body = { sessionId: session.id }
  await call('beta/unlock', body)
  const report = await call('reports', body)
  assert.equal(calls, 2)
  assert.equal(report.fallback, true)
  assert.ok(report.style_tag)
  assert.ok(!JSON.stringify(report).includes(unsafe))
})

test('删除申请只接受已登录账号，重复提交不重复登记，清除本机后保留服务器账号', async t => {
  const { call, cookies, dataFile } = await start(t)
  await call('session?from=xhs')
  await call('account/deletion-request', {}, 401)
  const { account } = await call('auth/register', login)
  const request = await call('account/deletion-request', {})
  assert.ok(request.requestedAt)
  assert.deepEqual(await call('account/deletion-request', {}), request)
  await call('logout?clear=1', {})
  assert.equal(cookies.size, 0)
  const db = JSON.parse(await readFile(dataFile, 'utf8'))
  assert.equal(db.users[account.id].source, 'xhs')
  assert.equal(db.users[account.id].deletionRequestedAt, request.requestedAt)
  assert.equal(db.audit.filter((row: { action: string }) => row.action === '申请删除账号').length, 1)
  assert.notEqual((await call('session')).account.id, account.id)
})


test('管理后台拒绝默认值、弱密码和与用户名相同的密码，强密码可登录', async t => {
  for (const password of ['', 'admin', '12345678', '请换成至少16位的独立密码', 'abcdefghijkl', '管理员账号测试一号']) {
    const { call } = await start(t, {}, { ADMIN_USERNAME: '管理员账号测试一号', ADMIN_PASSWORD: password })
    assert.equal((await call('admin/login', manager, 403)).code, 'ADMIN_WEAK_PASSWORD')
  }
  const password = 'Lab#' + randomUUID()
  const { call } = await start(t, {}, { ADMIN_PASSWORD: password })
  const registered = await call('auth/register', login)
  await call('admin/login', { ...manager, password })
  assert.doesNotMatch(JSON.stringify([registered, await call('admin/state')]), /password|练习记录密码123/i)
})

test('登录按规范化账号和网络分别限流，窗口到期后可以重试', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { base, call } = await start(t, {}, { RATE_LIMIT_LOGIN_ACCOUNT_MAX: '1', RATE_LIMIT_LOGIN_IP_MAX: '2' })
  await call('auth/login', { ...login, username: 'Alice' }, 401)
  const res = await fetch(base + 'auth/login', { method: 'POST', body: JSON.stringify({ ...login, username: ' alice ' }) })
  assert.equal(res.status, 429)
  const error = await res.json()
  assert.equal(error.code, 'RATE_LIMITED')
  assert.equal(error.dimension, 'account')
  assert.match(error.message, /当前账号/)
  assert.equal(error.retryAfterSec, 900)
  assert.equal(res.headers.get('retry-after'), '900')
  await call('admin/login', manager)
  const blocked = await call('auth/login', login, 429)
  assert.equal(blocked.dimension, 'ip')
  assert.match(blocked.message, /当前网络/)
  now += 900_000
  await call('auth/login', login, 401)
})

test('未缓存报告按账号和网络限流，解锁使用独立窗口', async t => {
  for (const dimension of ['account', 'ip']) {
    const { call } = await start(t, {}, {
      ['RATE_LIMIT_AI_' + dimension.toUpperCase() + '_MAX']: '1',
      RATE_LIMIT_UNLOCK_ACCOUNT_MAX: '1', OPENAI_API_KEY: '',
    })
    await call('assessments', { session })
    const input = { sessionId: session.id }
    await call('beta/unlock', input)
    assert.equal((await call('beta/unlock', input, 429)).dimension, 'account')
    await call('reports', input)
    for (const path of ['ai/analyze', 'reports', 'ai/weekly-review', 'ai/endurance-check']) {
      const error = await call(path, { ...input, days: [], keywords: [], keyConditions: [] }, 429)
      assert.equal(error.code, 'RATE_LIMITED')
      assert.equal(error.dimension, dimension)
    }
  }
})

test('可信反代取首个协议和主机，按来源设置访客凭据', async t => {
  const { base } = await start(t, {}, { TRUST_PROXY: 'true' })
  for (const [source, sameSite] of [['https://suibian.fun', 'Lax'], [origin, 'None']]) {
    const req = get(base + 'session', { headers: {
      Host: 'suibian.fun', Origin: source, 'X-Forwarded-Proto': 'HTTPS, http',
      'X-Forwarded-Host': 'suibian.fun:443, localhost',
    } })
    const [res] = await once(req, 'response')
    res.resume()
    assert.equal(res.statusCode, 200)
    const cookie = res.headers['set-cookie'][0]
    assert.match(cookie, /Path=\/; HttpOnly/)
    assert.match(cookie, /; Secure/)
    assert.ok(cookie.includes('SameSite=' + sameSite))
  }
  for (const [path, input, name] of [
    ['auth/register', login, 'suibian_user_token'], ['admin/login', manager, 'suibian_admin_token'],
  ] as const) {
    const response = await fetch(base + path, {
      method: 'POST', body: JSON.stringify(input),
      headers: { Origin: 'https://suibian.fun', 'X-Forwarded-Host': 'suibian.fun:443, localhost', 'X-Forwarded-Proto': 'https' },
    })
    assert.equal(response.status, 200)
    const cookies = response.headers.getSetCookie()
    assert.ok(cookies.some(cookie => cookie.startsWith(name + '=')))
    for (const cookie of cookies) assert.match(cookie, /Path=\/; HttpOnly; SameSite=Lax; .*; Secure/)
    await response.json()
  }
  const direct = await start(t, {}, { TRUST_PROXY: 'false' })
  const response = await fetch(direct.base + 'session', { headers: { Origin: origin, 'X-Forwarded-Proto': 'https' } })
  assert.match(response.headers.get('set-cookie')!, /SameSite=Lax/)
  assert.doesNotMatch(response.headers.get('set-cookie')!, /; Secure/)
  await response.json()
})

test('没有新请求时定时器仍会备份上次成功写入的数据', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'suibian-idle-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: Date.now() })
  const store = createStore(join(dir, 'store.json'), 50, { V3_BACKUP_CHECK_MS: '3600000' })
  t.after(() => store.close())
  await store(db => { db.config.revision = 42 })
  t.mock.timers.tick(3600_000)
  await store(() => {}, false)
  const backups = join(dir, 'backups')
  const snapshots = (await readdir(backups)).filter(name => name.startsWith('v3-store-hourly-')).sort()
  assert.equal(snapshots.length, 2)
  assert.equal(JSON.parse(await readFile(join(backups, snapshots[1]), 'utf8')).config.revision, 42)
})

test('小时和每日备份分别轮换，主文件损坏或丢失时跳过无效快照恢复账号和测试', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'suibian-backups-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const env = { V3_BACKUP_DIR: dir }
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const { call, dataFile, server } = await start(t, {}, env)
  const { account } = await call('auth/register', login)
  await call('assessments', { session })
  for (let i = 0; i < 35; i++) {
    now += i < 26 ? 3600_000 : 86400_000
    await call('check-in', {})
  }
  server.close()
  const names = await readdir(dir)
  assert.equal(names.filter(name => /^v3-store-hourly-\d{8}-\d{2}\.json$/.test(name)).length, 24)
  assert.equal(names.filter(name => /^v3-store-daily-\d{8}\.json$/.test(name)).length, 7)
  await writeFile(join(dir, 'v3-store-hourly-20990101-00.json'), '{}')
  await writeFile(dataFile, '{broken')
  for (const missing of [false, true]) {
    if (missing) await rm(dataFile)
    const restarted = await start(t, { dataFile }, env)
    const saved = (await restarted.call('auth/login', login)).account
    assert.equal(saved.id, account.id)
    assert.equal(saved.assessments[0].id, session.id)
    const health = await restarted.call('health')
    assert.equal(health.store.status, 'recovered')
    assert.match(health.store.recoveredFrom, /^v3-store-(hourly|daily)-[\d-]+\.json$/)
    restarted.server.close()
  }
  const files = await readdir(join(dataFile, '..'))
  const bad = files.find(name => /^store.json\.corrupt-\d+\.bak$/.test(name))
  assert.ok(bad)
  assert.equal(await readFile(join(dataFile, '..', bad), 'utf8'), '{broken')
})

test('渠道按访客去重，保留中途退出和注册前的进度', async t => {
  const { call, cookies } = await start(t, {}, { BETA_FREE: 'true' })
  for (const channel of ['douyin', 'share', 'xhs']) {
    cookies.clear()
    const visit = () => call('session', undefined, 200, 'GET', channel)
    await visit()
    await visit()
    if (channel === 'share') continue
    await call('assessments/start', {}, 200, 'POST', channel)
    await call('assessments/start', {}, 200, 'POST', channel)
    if (channel === 'douyin') continue
    const result = await call('assessments', { sessions: [session] }, 200, 'POST', channel)
    assert.equal(result.account.assessments[0].channel, channel)
    await call('beta/unlock', { sessionId: session.id }, 200, 'POST', channel)
    await call('auth/register', login)
    await call('account')
  }
  await call('admin/login', manager)
  const { channelFunnels } = (await call('admin/state')).config
  const full = { visits: 1, started: 1, completed: 1, unlocked: 1, registered: 1 }
  const partial = { visits: 1, started: 1, completed: 0, unlocked: 0, registered: 0 }
  assert.deepEqual(channelFunnels.xhs, full)
  assert.deepEqual(channelFunnels.douyin, partial)
  assert.deepEqual(channelFunnels.share, { ...partial, started: 0 })
  assert.deepEqual(channelFunnels.direct, { ...partial, visits: 0, started: 0 })
  assert.deepEqual(channelFunnels.all, { ...full, visits: 3, started: 2 })
})

test('直接访问可补记渠道，老账号再次登录保留原始来源并合并新进度', async t => {
  const { call, cookies } = await start(t)
  await call('session?from=bad%20source')
  await call('account?from=Campus_01')
  await call('auth/register', login)
  cookies.clear()
  await call('session?from=share')
  await call('assessments', { sessions: [session] })
  await call('auth/login', login)
  await call('admin/login', manager)
  const { channelFunnels } = (await call('admin/state')).config
  assert.deepEqual(channelFunnels.campus_01, {
    visits: 1, started: 1, completed: 1, unlocked: 0, registered: 1,
  })
  assert.deepEqual(channelFunnels.all, channelFunnels.campus_01)
  assert.equal(channelFunnels.share.visits, 0)
  assert.equal(channelFunnels.direct.visits, 0)
})

test('旧库补记渠道和解锁，不重复统计已合并或预留的游客身份', async t => {
  const { call, dataFile } = await start(t, {}, { BETA_FREE: 'true' })
  await call('session?from=xhs')
  await call('assessments', { sessions: [session] })
  await call('beta/unlock', { sessionId: session.id })
  const { account } = await call('auth/register', login)
  const db = JSON.parse(await readFile(dataFile, 'utf8'))
  delete db.attribution
  delete db.users[account.id].channel
  delete db.users[account.id].account.assessments[0].channel
  const legacyFile = join(dataFile, '..', 'legacy.json')
  await writeFile(legacyFile, JSON.stringify(db))
  const legacy = await start(t, { dataFile: legacyFile })
  await legacy.call('admin/login', manager)
  const { channelFunnels } = (await legacy.call('admin/state')).config
  assert.deepEqual(channelFunnels.xhs, {
    visits: 1, started: 1, completed: 1, unlocked: 1, registered: 1,
  })
  assert.deepEqual(channelFunnels.all, channelFunnels.xhs)
})

test('抖音和分享回流分别记录完整测试和免费解锁', async t => {
  const { call, cookies } = await start(t, {}, { BETA_FREE: 'true' })
  for (const channel of ['douyin', 'share']) {
    cookies.clear()
    await call('session', undefined, 200, 'GET', channel)
    await call('assessments/start', {}, 200, 'POST', channel)
    const record = { ...session, id: channel + '-test' }
    const saved = await call('assessments', { sessions: [record] }, 200, 'POST', channel)
    assert.equal(saved.account.assessments[0].channel, channel)
    await call('beta/unlock', { sessionId: record.id }, 200, 'POST', channel)
  }
  await call('admin/login', manager)
  const { channelFunnels } = (await call('admin/state')).config
  const unlocked = { visits: 1, started: 1, completed: 1, unlocked: 1, registered: 0 }
  assert.deepEqual(channelFunnels.douyin, unlocked)
  assert.deepEqual(channelFunnels.share, unlocked)
  assert.deepEqual(channelFunnels.all, { visits: 2, started: 2, completed: 2, unlocked: 2, registered: 0 })
})


test('健康检查区分内测和正式运行，报告实际文件和备份状态', async t => {
  const version = JSON.parse(await readFile('package.json', 'utf8')).version
  for (const betaFree of [true, false]) {
    const { call, dataFile } = await start(t, {}, { BETA_FREE: String(betaFree) })
    const initial = await call('health')
    assert.equal(initial.store.status, 'uninitialized')
    assert.equal(initial.store.exists, false)
    await call('session')
    const health = await call('health')
    assert.equal(health.version, version)
    assert.equal(health.mode, 'live')
    assert.equal(health.releaseMode, betaFree ? 'beta' : 'production')
    assert.equal(health.modeLabel, betaFree ? '免费内测' : '正式运行')
    assert.equal(health.store.status, 'ok')
    assert.equal(health.store.exists, true)
    assert.equal(health.store.sizeBytes, (await readFile(dataFile)).length)
    assert.ok(Date.parse(health.store.updatedAt))
    assert.ok(health.store.backupCount >= 2)
    assert.equal(health.store.recoveredFrom, null)
    assert.ok(!JSON.stringify(health).includes(dirname(dataFile)))
  }
  const broken = await start(t)
  await writeFile(broken.dataFile, '{')
  const failed = await broken.call('health', undefined, 503)
  assert.equal(failed.ok, false)
  assert.equal(failed.store.status, 'error')
})

test('正式域名首页支持来源参数和隐私页，旧接口仍只允许本机', async t => {
  const { base } = await start(t, {}, { CORS_ORIGINS: 'https://suibian.fun', PUBLIC_BETA: 'false' })
  const head = httpRequest(new URL('/', base), { method: 'HEAD', headers: { Host: 'www.suibian.fun' } })
  head.end()
  const [response] = await once(head, 'response')
  assert.equal(response.statusCode, 200)
  assert.ok(Number(response.headers['content-length']) > 0)
  response.resume()
  for (const path of ['/?from=xhs', '/?legal=privacy', '/index.html', '/api/focus-report']) {
    const req = get(new URL(path, base), { headers: { Host: 'suibian.fun' } })
    const [res] = await once(req, 'response')
    res.resume()
    if (path.startsWith('/api/')) assert.equal(res.statusCode, 403)
    else {
      assert.equal(res.statusCode, 200)
      assert.match(res.headers['content-type'], /^text\/html/)
    }
  }
})

test('请求按日记录，错误写入两份日志且不记录凭据', async t => {
  const { base, dataFile } = await start(t)
  const dir = join(dirname(dataFile), 'logs')
  await fetch(base + 'health?token=hidden-query', {
    headers: { Authorization: 'Bearer hidden-auth', Cookie: 'id=hidden-cookie' },
  })
  await fetch(base + 'admin/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'none', password: 'hidden-password' }),
  })
  const names = await readdir(dir)
  for (const prefix of ['app', 'error']) {
    const name = names.find(item => item.startsWith(prefix + '-'))!
    assert.match(name, /-\d{4}-\d{2}-\d{2}\.log$/)
    const text = await readFile(join(dir, name), 'utf8')
    assert.doesNotMatch(text, /hidden-|authorization|password/i)
    assert.match(text, /admin\/login/)
    assert.equal(text.includes('/api/v3/health'), prefix === 'app')
  }
})

test('轮换只清理过期日志，过滤嵌套凭据和消息中的密码', async t => {
  const { createLogger } = await import('../server/logger.mjs')
  const dir = await mkdtemp(join(tmpdir(), 'suibian-log-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  for (const name of ['app-2000-01-01.log', 'error-2000-01-01.log', 'other.log']) {
    await writeFile(join(dir, name), '')
  }
  let now = new Date(2026, 11, 29, 23, 59).getTime()
  t.mock.method(Date, 'now', () => now)
  const logger = createLogger({ dir, retentionDays: 2, silent: true })
  logger.error('测试', { headers: { Authorization: 'hidden-value' }, message: 'password=hidden-value' })
  const names = await readdir(dir)
  assert.ok(names.includes('other.log'))
  assert.equal(names.length, 3)
  for (const name of names) assert.doesNotMatch(await readFile(join(dir, name), 'utf8'), /hidden-value/)
  now += 120_000
  logger.info('跨日请求')
  assert.match(await readFile(join(dir, 'app-2026-12-30.log'), 'utf8'), /跨日请求/)
  now += 86400_000
  logger.info('新一天')
  assert.deepEqual((await readdir(dir)).sort(), ['app-2026-12-30.log', 'app-2026-12-31.log', 'other.log'])
})
