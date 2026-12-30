import { isLoopbackProxy, proxyFetch, validateProxy } from './proxyFetch.mjs'
import { dirname, join } from 'node:path'
import { createLogger } from './logger.mjs'
import manifest from '../package.json' with { type: 'json' }
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseEnv } from 'node:util'
import { createRateLimits } from './rateLimit.mjs'
import { reportTaskGuide } from './prompts.mjs'
import { loadEnvFile } from './env.mjs'
import { createAggregatorOrder, createWechatOrder, getPaymentStatus, verifyAggregatorWebhook, verifyWechatWebhook } from './payment.mjs'
import {
  accountById, adminState, applyRule, check, createStore, dailyUsage, grant, listInvites,
  mergeAttribution, normalizeChannel, track, accountUsage, mergeAiUsage, providerBudget, today,
  number, publicConfig, recordAiFallback, saveAssessments, saveStudy, string, updateConfig, updateLesson,
} from './v3Store.mjs'
import {
  activePass, createAccount, createInvites, isBetaReportUnlocked, unlockBetaSession, dayMs, evaluateRecall, generateGroundedAiReport, mergeGuest,
  payDemoOrder, quotePlan, redeem, reportTier, reviewWeek, signIn, titles,
} from './v3Rules.mjs'

// 外部环境变量优先，每次生成前从同一份文件读取接口配置。
export async function loadServerEnv(file = new URL('../.env', import.meta.url)) {
  const keys = [
    'OPENAI_BASE_URL', 'OPENAI_API_KEY', 'OPENAI_MODEL', 'OPENAI_TIMEOUT_MS', 'OPENAI_REASONING_EFFORT',
    'OPENAI_PROXY_URL', 'ALLOW_NON_LOOPBACK_PROXY', 'OPENAI_CIRCUIT_FAILURE_THRESHOLD', 'OPENAI_CIRCUIT_COOLDOWN_MS',
    'QWEN_BASE_URL', 'QWEN_API_KEY', 'QWEN_MODEL', 'QWEN_TIMEOUT_MS',
    'BETA_DAILY_REPORT_LIMIT', 'BETA_DAILY_PRIMARY_LIMIT', 'BETA_DAILY_TOTAL_LIMIT',
    'DAILY_PRIMARY_BUDGET_CNY', 'DAILY_FALLBACK_BUDGET_CNY', 'DAILY_AI_BUDGET_CNY',
  ]
  const overrides = Object.fromEntries(keys.map(key => [key, process.env[key]]))
  await loadEnvFile(file)
  return async function readModelSettings() {
    const text = await readFile(file, 'utf8').catch(error => {
      if (error.code === 'ENOENT') return ''
      throw error
    })
    const settings = parseEnv(text)
    return Object.fromEntries(keys.map(key => [key, overrides[key] ?? settings[key]]))
  }
}

const cents = value => Math.round(Math.max(0, Number(value) || 0) * 100)
const primaryCapCents = env => cents(env.DAILY_PRIMARY_BUDGET_CNY ?? env.DAILY_AI_BUDGET_CNY ?? 50)
function integer(value, fallback, min = 0) {
  const n = Number(value)
  return Number.isSafeInteger(n) && n >= min ? n : fallback
}

function routingSettings(env) {
  function provider(prefix, name, base, model, timeout, cap) {
    const key = env[prefix + '_API_KEY']?.trim() ?? ''
    return {
      name, cap, primary: prefix === 'OPENAI', apiKey: key.startsWith('sk-example-') ? '' : key,
      base: (env[prefix + '_BASE_URL']?.trim() || base).replace(/\/+$/, '').replace(/\/chat\/completions$/i, ''),
      model: env[prefix + '_MODEL']?.trim() || model,
      timeoutMs: integer(env[prefix + '_TIMEOUT_MS'], timeout, 1),
    }
  }
  const legacyGateway = env.OPENAI_BASE_URL && !/^https:\/\/api\.openai\.com(?:\/|$)/i.test(env.OPENAI_BASE_URL.trim()) &&
    !env.OPENAI_PROXY_URL && !env.QWEN_API_KEY && env.BETA_DAILY_PRIMARY_LIMIT == null &&
    env.BETA_DAILY_TOTAL_LIMIT == null && env.DAILY_PRIMARY_BUDGET_CNY == null && env.DAILY_FALLBACK_BUDGET_CNY == null
  return {
    primary: {
      legacyGateway,
      ...provider('OPENAI', 'OpenAI', 'https://api.openai.com/v1', 'gpt-6.3-astra', 20000, primaryCapCents(env)),
      effort: env.OPENAI_REASONING_EFFORT || 'low', proxyUrl: env.OPENAI_PROXY_URL?.trim() || '',
      allowRemote: env.ALLOW_NON_LOOPBACK_PROXY === 'true',
      threshold: integer(env.OPENAI_CIRCUIT_FAILURE_THRESHOLD, 3, 1),
      cooldown: integer(env.OPENAI_CIRCUIT_COOLDOWN_MS, 180000),
    },
    fallback: provider('QWEN', '通义千问', 'https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen-flash', 30000,
      cents(env.DAILY_FALLBACK_BUDGET_CNY ?? 20)),
    dailyPrimaryLimit: integer(env.BETA_DAILY_PRIMARY_LIMIT, 1),
    dailyTotalLimit: integer(env.BETA_DAILY_TOTAL_LIMIT, 10),
  }
}

function createCircuit(clock) {
  let state = 'closed'
  let consecutiveFailures = 0
  let openedAt = null
  let openUntil = null
  let probeInFlight = false
  let generation = 0
  let lastCheckedAt = null
  let lastOkAt = null
  let lastErrorCode = null

  function refresh() {
    if (state === 'open' && clock() >= openUntil) state = 'half_open'
  }
  function acquire() {
    refresh()
    if (state === 'open' || probeInFlight) return null
    probeInFlight = state === 'half_open'
    return { generation, probe: probeInFlight }
  }
  function settle(ticket, settings, errorCode) {
    // 熔断前发出的慢请求不能覆盖新一轮试探的结果。
    if (ticket.generation !== generation) return
    const now = clock()
    probeInFlight = false
    if (settings.proxyUrl) {
      lastCheckedAt = now
      lastErrorCode = errorCode
      if (!errorCode) lastOkAt = now
    }
    if (!errorCode) {
      state = 'closed'
      consecutiveFailures = 0
      openedAt = openUntil = null
      if (ticket.probe) generation++
    } else if (++consecutiveFailures >= settings.threshold || ticket.probe) {
      state = 'open'
      openedAt = now
      openUntil = now + settings.cooldown
      generation++
    }
  }
  function status(settings) {
    refresh()
    const configured = Boolean(settings.proxyUrl)
    return {
      proxyConfigured: configured, bindLoopbackOnly: !configured || isLoopbackProxy(settings.proxyUrl),
      proxyStatus: !configured ? 'direct' : lastCheckedAt === null ? 'standby' : lastErrorCode ? 'error' : 'healthy',
      proxyLastError: configured && lastErrorCode || undefined, lastCheckedAt, lastOkAt, lastErrorCode,
      circuitState: state, consecutiveFailures, failureThreshold: settings.threshold,
      circuitOpenedAt: openedAt, circuitOpenUntil: openUntil, probeInFlight,
    }
  }
  function cancel(ticket) {
    if (ticket?.probe && ticket.generation === generation) probeInFlight = false
  }
  return { acquire, settle, status, cancel }
}

const cookieParse = header => Object.fromEntries((header ?? '').split(';').flatMap(part => {
  const at = part.indexOf('=')
  return at > 0 ? [[part.slice(0, at).trim(), part.slice(at + 1).trim()]] : []
}))
const cookieLine = (name, value, maxAge, secure, sameSite = 'Lax') =>
  `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=${sameSite}; Max-Age=${maxAge}${secure ? '; Secure' : ''}`
function requestPolicy(req, url, env) {
  const remote = req.socket.remoteAddress || 'unknown'
  const trustedProxy = env.TRUST_PROXY === 'true' &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1', env.TRUST_PROXY_IP].includes(remote)
  const first = value => String(value ?? '').split(',')[0].trim()
  const forwardedProto = trustedProxy ? first(req.headers['x-forwarded-proto']).toLowerCase() : ''
  const secure = forwardedProto === 'https' || url.protocol === 'https:'
  const authority = trustedProxy && req.headers['x-forwarded-host']
    ? first(req.headers['x-forwarded-host']) : req.headers.host
  const host = authority.toLowerCase().replace(/:\d+$/, '')
  const origin = URL.canParse(req.headers.origin) ? new URL(req.headers.origin) : null
  return {
    secure, sameSite: secure && origin && origin.hostname !== host ? 'None' : 'Lax',
    ip: trustedProxy ? first(req.headers['x-real-ip']) || remote : remote,
    sameOrigin: secure && origin?.origin === 'https://' + authority.toLowerCase().replace(/:443$/, ''),
  }
}

const weakPasswords = new Set([
  'admin', 'admin123', 'admin888', 'password', '123456', '12345678', 'suibian',
  'changeme', 'change-me', '请换成至少16位的独立密码',
])

export function isStrongAdminPassword(password, username = 'admin') {
  if (typeof password !== 'string') return false
  const value = password.trim()
  const lower = value.toLowerCase()
  if (weakPasswords.has(lower) || lower === username.trim().toLowerCase()) return false
  if (value.length < 8 || Buffer.byteLength(value, 'utf8') < 12) return false
  if (/^[\x20-\x7E]+$/.test(value)) {
    const categories = [/[a-zA-Z]/, /[0-9]/, /[^a-zA-Z0-9]/]
    return value.length >= 12 && categories.filter(pattern => pattern.test(value)).length >= 2
  }
  return true
}

const safeEqual = (left, right) => {
  if (typeof left !== 'string') return false
  const a = Buffer.from(left)
  const b = Buffer.from(String(right))
  return a.length === b.length && timingSafeEqual(a, b)
}
const passwordHash = password => {
  const salt = randomBytes(16)
  return salt.toString('hex') + ':' + scryptSync(password, salt, 64).toString('hex')
}
const passwordMatches = (password, saved) => {
  const [salt, expected] = (saved ?? '').split(':')
  if (!/^[0-9a-f]{32}$/.test(salt ?? '') || !/^[0-9a-f]{128}$/.test(expected ?? '')) return false
  const actual = scryptSync(password, Buffer.from(salt, 'hex'), 64)
  return timingSafeEqual(actual, Buffer.from(expected, 'hex'))
}
const token = () => randomBytes(32).toString('base64url')

function completePayment(db, payment, now) {
  const order = db.orders[payment.id]
  check(order, '没有找到这笔付款。', 404)
  check(order.provider === payment.channel && order.amountCents === payment.amount, '付款金额或渠道对不上。', 400)
  if (order.status === 'paid') return { ok: true }
  check(order.status === 'pending' && now < order.expiresAt, '这笔订单已过期。', 409)
  const record = db.users[order.accountId] ?? db.guests[order.accountId]
  check(record && !record.banned, '没有找到可接收付款的账号。', 404)
  const days = order.planId === 'weekly' ? 7 : order.planId === 'quarterly' ? 90 : order.planId === 'yearly' ? 365 : 0
  record.account.orders.push({
    id: order.id, planId: order.planId, sessionId: order.sessionId, provider: order.provider,
    paidCents: order.amountCents, paidAt: now,
    expiresAt: days ? now + days * dayMs : undefined,
    upgradeFromOrderId: order.upgradeFromOrderId,
  })
  order.status = 'paid'
  order.paidAt = now
  track(db, record, record.channel, 'unlockedAt', now)
  order.transactionId = payment.transaction
  return { ok: true }
}

export function createV3Handler(options = {}) {
  const env = options.env ?? process.env
  const file = options.dataFile ?? options.storeFile ?? env.V3_DATA_FILE ?? fileURLToPath(new URL('./data/v3-store.json', import.meta.url))
  const logger = options.logger ?? createLogger({
    dir: env.LOG_DIR || (options.dataFile || options.storeFile ? join(dirname(file), 'logs') : undefined),
    retentionDays: env.LOG_RETENTION_DAYS,
  })
  const store = createStore(file, primaryCapCents(env) / 100, env, logger)
  const limits = createRateLimits(env, options.registrationLimit)
  const adminName = env.ADMIN_USERNAME || 'admin'
  const adminPassword = env.ADMIN_PASSWORD
  const adminEnabled = isStrongAdminPassword(adminPassword, adminName)
  if (!adminEnabled) {
    console.warn('[随便 Lab][WARN] ADMIN_PASSWORD 未配置或强度不足，管理后台已锁定，请在 .env 中配置强密码。')
  }
  const betaFree = env.BETA_FREE !== 'false' && env.BETA_FREE !== '0'
  const legacySkipPaywall = !betaFree && env.BETA_SKIP_PAYWALL === 'true'
  const clock = options.now ?? Date.now
  const circuit = createCircuit(clock)
  const icpBeian = String(env.ICP_BEIAN ?? '').trim()
  const adminConfig = (db, now, settings, beta) => adminState(db, getPaymentStatus(env), now, {
    ...settings, health: circuit.status(settings.primary),
  }, beta)
  const pendingReports = new Map()

  function ensureBetaPass(account, now) {
    if (!legacySkipPaywall || activePass(account, now)) return account
    const pass = {
      id: 'order_beta_free', planId: 'weekly', sessionId: 'beta', provider: 'aggregator',
      paidCents: 0, paidAt: now - 1000, expiresAt: now + 30 * dayMs,
    }
    return { ...account, orders: [...account.orders, pass] }
  }

  // 只有旧版跳过付费开关使用临时赠卡，不写入正式订单。
  function saveWithPass(record, now, save) {
    const account = ensureBetaPass(record.account, now)
    const updated = save(account)
    record.account = account === record.account ? updated : { ...updated, orders: record.account.orders }
  }

  const cors = (env.CORS_ORIGINS ?? '').split(',').map(value => value.trim()).filter(Boolean)
  const allowed = new Set(cors.length ? cors : [
    'http://localhost:5173', 'http://localhost:4173', 'http://127.0.0.1:5173',
    'http://127.0.0.1:4173', 'https://kanye-shen.github.io',
  ])
  const requestProvider = options.directRequest ?? options.request ?? fetch
  function sendModelRequest(url, init, settings) {
    const { proxyUrl, allowRemote } = settings
    if (!proxyUrl) {
      const request = settings.primary ? options.request ?? requestProvider : requestProvider
      return request(url, init)
    }
    validateProxy(proxyUrl, allowRemote)
    if (options.proxyRequest) return options.proxyRequest(url, init, proxyUrl)
    // 服务入口也会传入原生 fetch，它不识别单次请求的代理参数。
    if (options.request && options.request !== fetch) return options.request(url, { ...init, proxyUrl })
    return proxyFetch(url, init, proxyUrl, allowRemote)
  }

  // 未完成的请求只在进程内占位，避免并发越限或重启后留下永久占位。
  const reservations = new Set()
  const owner = (db, id) => db.guests[id]?.mergedTo || id
  function reserveProviderBudget(db, routing, provider, cost, detail) {
    const now = clock()
    const usage = dailyUsage(db, now)
    const settings = routing[provider]
    const stats = usage[provider]
    if (detail) {
      const id = owner(db, detail.id)
      const account = accountUsage(db, id, now)
      const pending = [...reservations].filter(row => row.date === usage.date && owner(db, row.id) === id)
      if (account.totalReports + pending.length >= routing.dailyTotalLimit) return
      const primaryPending = pending.filter(row => row.provider === 'primary').length
      if (provider === 'primary' && account.primaryReports + primaryPending >= routing.dailyPrimaryLimit) return
    }
    if (db.config.simulateCap || stats.spentCents + cost > providerBudget(db.config, provider, settings.cap)) return
    const ticket = provider === 'primary' ? circuit.acquire() : null
    if (provider === 'primary' && !ticket) return
    stats.calls++
    stats.spentCents += cost
    if (provider === 'fallback') stats.fallbackTriggers++
    db.ai = { ...usage, calls: usage.calls + 1, spentCents: usage.spentCents + cost }
    const reservation = { id: detail?.id, date: usage.date, provider, ticket }
    if (detail) reservations.add(reservation)
    return reservation
  }

  function settleReport(db, reservation, settings, detail, report, refund) {
    const { date, provider } = reservation
    const now = clock()
    if (db.ai.date === date) {
      const stats = db.ai[provider]
      if (report) stats.successes++
      else stats.failures++
      stats.spentCents -= refund
      db.ai.spentCents -= refund
    }
    if (report && detail) {
      const accountId = owner(db, detail.id)
      if (today(now) === date) {
        const usage = accountUsage(db, accountId, now)
        usage.totalReports++
        if (provider === 'primary') usage.primaryReports++
      }
      db.aiReports ??= {}
      const source = {
        provider: provider === 'primary' ? 'openai' : 'qwen', model: settings.model,
        usedProxy: Boolean(settings.proxyUrl), generatedAt: now,
      }
      // 旧版自定义单接口的缓存读者严格校验字段，来源按同一编号单独保存。
      if (settings.legacyGateway) {
        db.aiReportSources ??= {}
        db.aiReportSources[detail.key] = source
        db.aiReports[detail.key] = { accountId, report }
      } else {
        if (db.aiReportSources) delete db.aiReportSources[detail.key]
        db.aiReports[detail.key] = { accountId, ...source, report }
      }
    }
    reservations.delete(reservation)
  }

  async function runAi({ input, prompt, estimate, validate, local, detail, routing }) {
    for (const provider of ['primary', 'fallback']) {
      const settings = routing[provider]
      if (!settings.apiKey || (detail && !routing.dailyTotalLimit)) continue
      const cost = provider === 'primary' ? estimate : Math.max(1, Math.ceil(estimate / 2))
      let reservation
      try {
        await store(db => {
          reservation = reserveProviderBudget(db, routing, provider, cost, detail)
        })
      } catch (error) {
        reservations.delete(reservation)
        circuit.cancel(reservation?.ticket)
        throw error
      }
      if (!reservation) continue
      let report, errorCode, ticket = reservation.ticket
      // 旧版单接口重试仍算一次生成、一次预留。双接口时立即切换。
      const attempts = provider === 'primary' && !routing.fallback.apiKey && !ticket.probe ? 2 : 1
      for (let attempt = 0; attempt < attempts; attempt++) {
        if (attempt && !(ticket = circuit.acquire())) break
        try {
          const result = await aiRequest(input, prompt, settings)
          report = { ...validate(result), fallback: false }
          errorCode = null
        } catch (error) {
          const allowed = ['PROXY_INVALID', 'PROXY_TIMEOUT', 'ABORT_ERR', 'PROXY_CONNECT_FAILED', 'UPSTREAM_TLS_ERROR', 'ECONNREFUSED']
          errorCode = error?.name === 'TimeoutError' ? 'PROXY_TIMEOUT'
            : allowed.includes(error?.code) ? error.code : 'UPSTREAM_FAILED'
        }
        if (ticket) circuit.settle(ticket, settings, errorCode)
        if (report) break
      }
      // 隧道建立前失败不计费；已发送的请求即便结果无效也可能产生费用。
      const refund = ['PROXY_INVALID', 'PROXY_CONNECT_FAILED', 'ECONNREFUSED', 'UPSTREAM_TLS_ERROR'].includes(errorCode) ? cost : 0
      await store(db => settleReport(db, reservation, settings, detail, report, refund))
      if (report) return report
    }
    logger.warn('改用本地报告')
    await store(draft => recordAiFallback(draft, clock()))
    return { ...local(), fallback: true }
  }

  const unsafeOutput = /\u8111\u9f84|\u524d\u989d\u53f6|\u8bca\u65ad|\u6cbb\u7597|\u8111\u635f\u4f24|\u591a\u52a8\u75c7|\u75be\u75c5|\u75c5\u75c7|\u7597\u6548|\u0061\u0064\u0068\u0064|\u969c\u788d|\u667a\u5546|\u6291\u90c1|\u4eba\u683c\u7f3a\u9677|\u533b\u7597|\u7528\u836f|\u75c7\u72b6|\u5c31\u533b|\u836f\u7269/i

  function isSafeOutput(result) {
    const text = JSON.stringify(result).normalize('NFKC').replace(/\\[nrt]|[\s\u200b-\u200d]/g, '')
    return !unsafeOutput.test(text)
  }

  async function aiRequest(input, systemPrompt, settings) {
    const signal = AbortSignal.timeout(settings.timeoutMs)
    let abort
    const timeout = new Promise((_, reject) => {
      abort = () => reject(signal.reason)
      signal.addEventListener('abort', abort, { once: true })
    })
    try {
      return await Promise.race([readModel(input, systemPrompt, settings, signal), timeout])
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }

  async function readModel(input, systemPrompt, settings, signal) {
    const { base, apiKey, model, effort } = settings
    // 同时过滤嵌套记录中附带的身份字段。
    const privateField = /^(?:systemPrompt|prompt|username|name|password|passwordHash|ip|clientIp|accountId|guestId|token|profile)$/i
    const payload = JSON.stringify(input, (key, value) => privateField.test(key) ? undefined : value)
    const body = {
      model,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: payload },
      ],
    }
    if (/^(gpt-4|qwen|deepseek|glm|moonshot|yi-)/i.test(model) && !/^deepseek-reasoner/i.test(model)) {
      body.temperature = 0.2
    }
    if (/^gpt-[56]/i.test(model)) body.reasoning_effort = effort

    const response = await sendModelRequest(base + '/chat/completions', {
      method: 'POST', redirect: 'error', signal,
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }, settings)
    check(response.ok, '大模型这次没有返回内容。', 502)
    const data = await response.json()
    const content = data.choices?.[0]?.message?.content?.trim()
    const fenced = content?.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
    const result = JSON.parse(fenced?.[1] ?? content)
    check(result && typeof result === 'object' && !Array.isArray(result), '大模型返回内容不完整。', 502)
    check(isSafeOutput(result), '内容超出练习范围。', 502)
    return result
  }

  function textFields(result, fields, maxLength) {
    check(result && typeof result === 'object' && !Array.isArray(result), '返回内容不完整。', 502)
    const output = {}
    for (const field of fields) {
      const value = result[field]
      check(typeof value === 'string' && value.trim() && value.length <= maxLength, '返回内容不完整。', 502)
      output[field] = value.trim()
    }
    check(Object.values(output).join('').length <= maxLength, '返回内容过长。', 502)
    return output
  }

  function reportText(value) {
    if (!value || typeof value !== 'object') return value
    let text = ''
    for (const part of Object.values(value)) {
      if (typeof part !== 'string' && typeof part !== 'number') continue
      const fragment = String(part).trim()
      if (!fragment) continue
      if (text && !/[，。！？；：、]$/.test(text)) {
        text += typeof part === 'number' ? '：' : '，'
      }
      text += fragment
    }
    if (!text) return undefined
    return /[。！？]$/.test(text) ? text : text + '。'
  }

  function generateReport(db, session, selected, detail, routing) {
    const aiPayload = {
      session,
      validTaskIds: session.draw?.length ? session.draw : session.results.map(row => row.id),
    }
    const prompt = db.config.prompts[selected]
    const systemPrompt = [
      prompt,
      // 旧版或自定义提示词可能没有题目对照表。
      prompt.includes(reportTaskGuide) ? '' : reportTaskGuide,
      'JSON 顶层直接写字符串字段 style_tag、key_moment、mechanism_explain、direction_advice，不套在 analysis 里。',
      selected === 'weekly' ? '每段计划的 task 填 validTaskIds 中的单个编号字符串。' : '只返回上述四个字段。',
    ].filter(Boolean).join('\n')
    return runAi({
      input: aiPayload, detail, routing,
      prompt: systemPrompt,
      estimate: 5,
      local: () => generateGroundedAiReport(session, selected),
      validate: result => validateReport(result, selected, session, aiPayload.validTaskIds),
    })
  }

  function validateReport(result, selected, session, validTaskIds) {
    // 仅旧版嵌套格式允许把分段内容整理为正文。
    const report = {}
    for (const field of ['style_tag', 'key_moment', 'mechanism_explain', 'direction_advice']) {
      const text = result[field] ?? reportText(result.analysis?.[field])
      check(typeof text === 'string' && text.trim() && text.length < 4500, '这份分析还没写完整。', 502)
      report[field] = text
    }
    if (selected === 'single') return report

    const days = ['第 1–2 天', '第 3–5 天', '第 6–7 天']
    const scenes = ['工作', '学习', '日常']
    check(Array.isArray(result.week_plan) && result.week_plan.length === days.length &&
      Array.isArray(result.scene_micro_actions) && result.scene_micro_actions.length === scenes.length,
      '这份练习安排还没写完整。', 502)

    // 兼容旧提示词返回的题名和数组。需要补全编号时优先用已做过的题。
    const completed = session.results.filter(row => !row.skipped).map(row => row.id)
    const ids = completed.length ? completed : validTaskIds
    report.week_plan = result.week_plan.map((stage, index) => {
      const { title } = textFields(stage, ['title'], 100)
      const { action } = textFields(stage, ['action'], 140)
      if (result.style_tag !== undefined || stage.days !== undefined) textFields(stage, ['days'], 30)
      const requested = Array.isArray(stage.task) ? stage.task[0] : stage.task
      check(typeof requested === 'string' && requested.trim() && requested.length <= 100, '缺少练习编号。', 502)
      const task = ids.find(id => id === requested || titles[id] === requested) ?? ids[index % ids.length]
      return { days: days[index], title, task, action }
    })
    report.scene_micro_actions = scenes.map(scene => {
      const item = result.scene_micro_actions.find(entry => entry.scene === scene)
      return { scene, ...textFields(item, ['action'], 65) }
    })
    return report
  }

  async function body(req) {
    const chunks = []
    let length = 0
    for await (const chunk of req) {
      length += chunk.length
      check(length <= 250000, '提交内容太大。', 413)
      chunks.push(chunk)
    }
    if (!length) return {}
    const raw = Buffer.concat(chunks).toString('utf8')
    try {
      if (req.headers['content-type']?.includes('application/x-www-form-urlencoded')) {
        return Object.fromEntries(new URLSearchParams(raw))
      }
      return JSON.parse(raw)
    } catch {
      check(false, '请提交格式正确的数据。')
    }
  }

  async function route(req, res, url, policy) {
    const method = req.method
    const pathname = decodeURIComponent(url.pathname.slice('/api/v3/'.length).replace(/\/$/, ''))
    const needsSettings = ['health', 'session', 'account', 'beta/unlock', 'admin/state', 'admin/config', 'admin/content',
      'auth/register', 'auth/login', 'login', 'auth/wechat',
      'reports', 'ai/analyze', 'ai/endurance-check', 'ai/weekly-review'].includes(pathname)
    let settings = env
    if (needsSettings && options.readModelSettings) {
      try {
        settings = { ...env, ...await options.readModelSettings() }
      } catch {
        settings = { ...env, OPENAI_API_KEY: '', QWEN_API_KEY: '' }
      }
    }
    const routing = routingSettings(settings)
    const betaDailyReportLimit = integer(settings.BETA_DAILY_REPORT_LIMIT, 1)
    const betaSettings = { betaFree, betaDailyReportLimit, icpBeian }
    const clientConfig = config => ({ ...publicConfig(config), ...betaSettings })
    if (pathname === 'health' && method === 'GET') {
      const { info, budget } = await store.health()
      const ok = info.status !== 'error'
      if (!ok) res.statusCode = 503
      return {
        ok, version: manifest.version, mode: 'live',
        releaseMode: betaFree ? 'beta' : 'production',
        modeLabel: betaFree ? '免费内测' : '正式运行',
        ...betaSettings, store: info, config: { icpBeian }, betaSkipPaywall: legacySkipPaywall,
        aiConfigured: Boolean(routing.primary.apiKey || routing.fallback.apiKey),
        paymentStatus: getPaymentStatus(env), dailyAiCapCny: Math.min(routing.primary.cap / 100, budget),
      }
    }
    const channel = normalizeChannel(req.headers['x-channel'] || url.searchParams.get('from'))
    const isAdminRoute = pathname.startsWith('admin/')
    const cookies = cookieParse(req.headers.cookie)
    const authorization = String(req.headers.authorization ?? '')
    const bearer = authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
    const guestId = cookies.suibian_guest_id || req.headers['x-guest-id'] ||
      (pathname === 'account' && bearer.startsWith('guest_') ? bearer : undefined)
    const userToken = cookies.suibian_user_token || (pathname === 'account' ? bearer : '')
    const adminToken = cookies.suibian_admin_token || (isAdminRoute ? bearer : '')
    const { ip } = policy
    if (pathname === 'admin/login' && method === 'POST' && !adminEnabled) {
      throw Object.assign(new Error('管理员后台尚未在 .env 中设置强密码（至少 12 位字母数字组合），请先在服务器配置后再登录。'), {
        status: 403, code: 'ADMIN_WEAK_PASSWORD',
      })
    }
    const now = Date.now()
    const current = await store(db => {
      const savedSession = db.sessions[userToken]
      const accountId = savedSession && savedSession.expiresAt > now
        ? savedSession.accountId
        : guestId?.startsWith('guest_') ? guestId : undefined
      const record = accountId ? (db.users[accountId] ?? db.guests[accountId]) : null
      return {
        account: record?.account ?? null,
        record,
        isUser: Boolean(accountId && db.users[accountId]),
        admin: Boolean(adminEnabled && adminToken && db.sessions[adminToken]?.admin && db.sessions[adminToken].expiresAt > now),
        revision: db.config.revision,
      }
    }, false)
    if (current.record?.banned && !isAdminRoute) check(false, '这个账号目前不能使用，请联系管理员。', 403)
    const guest = current.account ?? createAccount('guest_' + randomBytes(18).toString('base64url'))
    const authenticated = Boolean(userToken && current.isUser && current.record &&
      current.account === current.record.account)

    const visiting = pathname === 'session' || pathname === 'account'
    if (!visiting && !authenticated && !current.account && !isAdminRoute && !pathname.startsWith('auth/') && pathname !== 'login') {
      await store(db => {
        if (!db.guests[guest.id]) {
          db.guests[guest.id] = { account: guest, banned: false, createdAt: now, reserved: true }
        }
      })
      res.setHeader('Set-Cookie', cookieLine('suibian_guest_id', guest.id, 31536000, policy.secure, policy.sameSite))
    }
    if (visiting) {
      const isNewGuest = !authenticated && cookies.suibian_guest_id !== guest.id
      const snapshot = await store(db => {
        const record = authenticated ? db.users[guest.id] : (db.guests[guest.id] ??= {
          account: guest, banned: false, createdAt: now,
        })
        if (channel !== 'direct') record.source ??= channel
        track(db, record, channel, 'visitedAt', now)
        return {
          account: record.account,
          ...betaSettings,
          config: clientConfig(db.config),
          ...(pathname === 'account' ? { weeklyPriceCents: db.config.prices.weeklyCents } : {}),
          ...(pathname === 'session' ? { isAdmin: current.admin } : {}),
          token: authenticated ? userToken : guest.id,
        }
      })
      if (isNewGuest) {
        res.setHeader('Set-Cookie', cookieLine('suibian_guest_id', guest.id, 31536000, policy.secure, policy.sameSite))
      }
      return snapshot
    }

    if (pathname === 'admin/login') {
      check(method === 'POST')
      const input = await body(req)
      limits.login(ip, 'admin:' + String(input.username ?? '').trim().toLowerCase())
      check(safeEqual(input.username, adminName) && safeEqual(input.password, adminPassword), '管理员账号或密码不对。', 401)
      const key = token()
      await store(db => { db.sessions[key] = { admin: true, expiresAt: now + 8 * 3600000 } })
      res.setHeader('Set-Cookie', cookieLine('suibian_admin_token', key, 28800, policy.secure, policy.sameSite))
      return { ok: true, token: key }
    }

    if (pathname === 'admin/logout') {
      check(current.admin, '请先登录管理后台。', 401)
      await store(db => { delete db.sessions[adminToken] })
      res.setHeader('Set-Cookie', cookieLine('suibian_admin_token', '', 0, policy.secure, policy.sameSite))
      return { ok: true }
    }
    if (isAdminRoute) {
      check(current.admin, '请先登录管理后台。', 401)
      if (pathname === 'admin/state' && method === 'GET') {
        const db = await store(value => value, false)
        return { config: adminConfig(db, clock(), routing, betaSettings), status: getPaymentStatus(env) }
      }
      if (method === 'POST' && ['admin/invites', 'admin/invites/revoke'].includes(pathname)) {
        const input = await body(req)
        return store(db => {
          const revoke = pathname === 'admin/invites/revoke'
          let detail
          if (revoke) {
            const code = string(input.code, 40).toUpperCase()
            const invite = db.invites[code]
            check(invite, '邀请码不存在，请核对后再试。', 404)
            invite.revoked = true
            detail = code
          } else {
            detail = createInvites(db.invites, input, now).join('、')
          }
          db.audit.unshift({
            id: 'invite-' + randomUUID(), at: now, operator: 'admin',
            action: revoke ? '作废邀请码' : '生成邀请码', detail,
          })
          return { invites: listInvites(db) }
        })
      }
      if (pathname === 'admin/config' && method === 'PUT') {
        const patch = await body(req)
        return store(db => {
          const before = JSON.stringify(db.config)
          updateConfig(db.config, patch, routing.primary.cap / 100, routing.fallback.cap / 100)
          if (before !== JSON.stringify(db.config)) db.audit.unshift({
            id: 'config-' + randomBytes(8).toString('hex'), at: now,
            action: '修改系统设置', detail: '保存了价格、内容、开关或提示词', operator: 'admin',
          })
          return { config: adminConfig(db, clock(), routing, betaSettings), revision: db.config.revision }
        })
      }
      if (pathname === 'admin/content' && method === 'POST') {
        const item = await body(req)
        return store(db => { updateLesson(db.config, item); return clientConfig(db.config) })
      }
      if (pathname === 'admin/grant' && method === 'POST') {
        const input = await body(req)
        return store(db => ({ account: grant(db, input, now, 'admin') }))
      }
    }

    if (['auth/register', 'auth/login', 'login', 'auth/wechat'].includes(pathname) && method === 'POST') {
      const input = await body(req)
      const registering = pathname === 'auth/register'
      let username
      let name
      let password
      let wxOpenid
      if (pathname === 'auth/wechat') {
        check(input.code && env.WECHAT_APPID && env.WECHAT_APPSECRET,
          '微信快捷登录还没配置，请使用用户名和密码登录。', 503)
        const query = new URLSearchParams({
          appid: env.WECHAT_APPID, secret: env.WECHAT_APPSECRET,
          js_code: input.code, grant_type: 'authorization_code',
        })
        const response = await requestProvider('https://api.weixin.qq.com/sns/jscode2session?' + query, {
          signal: AbortSignal.timeout(10000), redirect: 'error',
        })
        const result = await response.json()
        check(response.ok && result.openid && !result.errcode, '微信登录没成功，请重试。', 401)
        wxOpenid = result.openid
        username = 'wx_' + result.openid
        limits.login(ip, username.toLowerCase())
        name = '微信用户'
      } else {
        username = string(input.username, 80)
        if (!registering) limits.login(ip, username.toLowerCase())
        check(username.length >= 2, '用户名至少要有两个字。')
        password = string(input.password, 256)
        check(password.length >= 8, '密码至少要有八个字符。')
      }
      const key = token()
      const response = await store(db => {
        let saved = Object.values(db.users).find(row => row.username?.toLowerCase() === username.toLowerCase())
        const shouldRegister = registering || pathname === 'login' && !saved || pathname === 'auth/wechat' && !saved
        if (shouldRegister) {
          limits.register(db, ip, now)
          check(!saved, '这个用户名已经有人用了。', 409)
          const id = 'user_' + randomUUID()
          saved = {
            username, passwordHash: password ? passwordHash(password) : undefined,
            account: createAccount(id, name ?? username),
            banned: false, createdAt: now,
          }
          db.users[id] = saved
          db.registrations.push({ ip, at: now })
        } else {
          check(saved && (pathname === 'auth/wechat' || passwordMatches(password, saved.passwordHash)),
            '账号或密码不对。', 401)
          check(!saved.banned, '这个账号目前不能使用，请联系管理员。', 403)
        }
        if (wxOpenid) saved.wechatOpenid = wxOpenid
        const id = saved.account.id
        const guestRecord = db.guests[guest.id]
        if (guestRecord && !guestRecord.mergedTo && guest.id.startsWith('guest_') && !saved.account.mergedGuests.includes(guest.id)) {
          for (const assessment of guestRecord.account.assessments) {
            for (const tier of ['single', 'weekly']) {
              const cached = db.aiReports?.[`${assessment.id}:${tier}`]
              if (cached?.accountId === guest.id) cached.accountId = id
            }
          }
          if (guestRecord.source) saved.source ??= guestRecord.source
          mergeAttribution(db, saved, guestRecord, channel, now)
          mergeAiUsage(db, guest.id, id, clock())
          saved.account = mergeGuest(saved.account, guestRecord.account)
          db.guests[guest.id] = {
            account: createAccount(guest.id), banned: false, createdAt: guestRecord.createdAt, mergedTo: id,
          }
          for (const order of Object.values(db.orders)) if (order.accountId === guest.id) order.accountId = id
        }
        track(db, saved, channel, 'registeredAt', saved.createdAt)
        const nextGuestId = 'guest_' + randomBytes(18).toString('base64url')
        db.guests[nextGuestId] = { account: createAccount(nextGuestId), banned: false, createdAt: now, reserved: true }
        db.sessions[key] = { accountId: id, expiresAt: now + 30 * dayMs }
        return { account: saved.account, nextGuestId, config: clientConfig(db.config) }
      })
      res.setHeader('Set-Cookie', [
        cookieLine('suibian_user_token', key, 2592000, policy.secure, policy.sameSite),
        cookieLine('suibian_guest_id', response.nextGuestId, 31536000, policy.secure, policy.sameSite),
      ])
      return {
        account: response.account, token: key, guestId: response.nextGuestId, config: response.config,
        weeklyPriceCents: response.config.prices.weeklyCents,
      }
    }

    if (pathname === 'account/deletion-request' && method === 'POST') {
      check(authenticated, '请先登录要删除的账号。', 401)
      return store(db => {
        const session = db.sessions[userToken]
        check(session?.accountId === guest.id && session.expiresAt > now, '请重新登录。', 401)
        const record = db.users[guest.id]
        if (!record.deletionRequestedAt) {
          record.deletionRequestedAt = now
          db.audit.unshift({
            id: 'deletion-' + randomUUID(), at: now, operator: guest.id,
            action: '申请删除账号', detail: '请核实账号 ' + guest.id + ' 的归属并清除记录和滚动备份',
          })
        }
        return { requestedAt: record.deletionRequestedAt }
      })
    }
    if (pathname === 'logout' && method === 'POST') {
      if (url.searchParams.get('clear') === '1') {
        await store(db => {
          if (userToken) delete db.sessions[userToken]
          if (adminToken) delete db.sessions[adminToken]
        })
        res.setHeader('Set-Cookie', ['suibian_user_token', 'suibian_guest_id', 'suibian_admin_token'].map(
          name => cookieLine(name, '', 0, policy.secure, policy.sameSite),
        ))
        return { ok: true }
      }
      const nextGuestId = 'guest_' + randomBytes(18).toString('base64url')
      await store(db => {
        if (userToken) delete db.sessions[userToken]
        db.guests[nextGuestId] = { account: createAccount(nextGuestId), banned: false, createdAt: now, reserved: true }
      })
      res.setHeader('Set-Cookie', [
        cookieLine('suibian_user_token', '', 0, policy.secure, policy.sameSite),
        cookieLine('suibian_guest_id', nextGuestId, 31536000, policy.secure, policy.sameSite),
      ])
      return { ok: true, guestId: nextGuestId }
    }
    if (pathname === 'assessments/start' && method === 'POST') {
      return store(db => {
        const record = accountById(db, guest.id)
        check(record && !record.banned, '请重新打开账号记录。', 401)
        track(db, record, channel, 'startedAt', now)
        return { ok: true }
      })
    }
    if (pathname === 'assessments' && method === 'POST') {
      const input = await body(req)
      return store(db => {
        const record = db.users[guest.id] ?? db.guests[guest.id]
        check(record && !record.banned, '请重新打开账号记录。', 401)
        const row = track(db, record, channel, 'completedAt', now)
        saveWithPass(record, now, account => saveAssessments(db, account, input, now, row.channel))
        return { account: record.account, weeklyPriceCents: db.config.prices.weeklyCents }
      })
    }
    if (pathname === 'check-in' && method === 'POST') {
      return store(db => {
        const record = db.users[guest.id] ?? db.guests[guest.id]
        check(record, '请重新打开账号记录。', 401)
        record.account = signIn(record.account, now)
        return { account: record.account }
      })
    }
    if (pathname === 'training' && method === 'POST' || pathname === 'study' && method === 'POST') {
      const input = await body(req)
      return store(db => {
        const record = db.users[guest.id] ?? db.guests[guest.id]
        check(record, '请重新打开账号记录。', 401)
        const data = pathname === 'study' ? { study: input.study ?? input } : input
        saveWithPass(record, now, account => saveStudy(db, account, data, now))
        return { account: record.account }
      })
    }
    if (pathname === 'profile' && method === 'POST') {
      const input = await body(req)
      check(input && typeof input.age === 'string' && typeof input.role === 'string', '请检查资料。')
      return store(db => {
        const record = db.users[guest.id] ?? db.guests[guest.id]
        check(record, '请重新打开账号记录。', 401)
        record.account.profile = { age: input.age.slice(0, 80), role: input.role.slice(0, 100), mbti: input.mbti?.slice(0, 8) }
        return { account: record.account }
      })
    }
    if (pathname === 'theme' && method === 'POST') {
      const input = await body(req)
      check(['cream', 'sage', 'apricot'].includes(input.theme), '请选择有效的主题。')
      return store(db => {
        const record = db.users[guest.id] ?? db.guests[guest.id]
        check(record, '请重新打开账号记录。', 401)
        check(input.theme === 'cream' || record.account.skins.includes(input.theme), '请先兑换这款皮肤。')
        record.account.theme = input.theme
        return { account: record.account }
      })
    }
    if (pathname === 'shop/redeem' && method === 'POST') {
      const input = await body(req)
      return store(db => {
        const record = db.users[guest.id] ?? db.guests[guest.id]
        check(record, '请重新打开账号记录。', 401)
        record.account = applyRule(() => redeem(record.account, input.item, now))
        return { account: record.account }
      })
    }
    if (pathname === 'links/click' && method === 'POST') {
      const input = await body(req)
      const id = string(input.id)
      return store(db => {
        const link = db.config.links.find(item => item.id === id && item.enabled)
        check(link, '这个链接目前不可用。', 404)
        link.clicks++
        return { ok: true }
      })
    }

    if (pathname === 'beta/unlock' && method === 'POST') {
      check(betaFree, '当前未开启免费内测解锁。', 403)
      limits.unlock(ip, guest.id)
      const input = await body(req)
      return store(db => {
        const record = accountById(db, guest.id)
        check(record, '请重新打开账号记录。', 401)
        const code = input.method === 'invite' ? input.code ?? '' : input.code
        unlockBetaSession(record.account, db.invites, input.sessionId, betaDailyReportLimit, now, code)
        track(db, record, channel, 'unlockedAt', now)
        return { account: record.account, unlocked: true }
      })
    }
    if (method === 'POST' && ['orders', 'pay/create-order', 'pay/upgrade-diff', 'pay/confirm-mock'].includes(pathname)) {
      check(!betaFree, '当前处于免费内测期间，暂不开放付费购买。', 403)
    }
    if (['orders', 'pay/create-order', 'pay/upgrade-diff'].includes(pathname) && method === 'POST') {
      const input = await body(req)
      check(['single', 'weekly', 'quarterly', 'yearly'].includes(input.planId), '请选择有效的套餐。')
      if (pathname === 'pay/upgrade-diff') {
        check(input.planId === 'weekly', '补差订单只能用于升级周卡。')
      }
      const providerStatus = getPaymentStatus(env)
      const selectedAggregator = ['xunhupay', 'payjs'].includes(env.PAY_PROVIDER)
      const provider = env.PAY_PROVIDER === 'mock' ? 'aggregator'
        : providerStatus.wechat_official.configured && !selectedAggregator
        ? 'wechat_official' : 'aggregator'
      const order = await store(db => {
        const record = db.users[guest.id] ?? db.guests[guest.id]
        check(record && !record.banned, '请先登录。', 401)
        const sessionId = typeof input.sessionId === 'string' ? input.sessionId : ''
        const quote = quotePlan(record.account, input.planId, sessionId, db.config.prices.weeklyCents, now, db.config.prices)
        check(quote.amountCents > 0, '这张卡已经开通，不需要再付款。', 409)
        if (input.planId === 'single') check(sessionId && record.account.assessments.some(item => item.id === sessionId),
          '没有找到这次测试记录。', 404)
        const pass = activePass(record.account, now)
        check(!pass || (pass.planId === 'weekly' && ['quarterly', 'yearly'].includes(input.planId)),
          '会员还在有效期内，暂时不能购买这张卡。', 409)
        const existing = Object.values(db.orders).find(item => item.accountId === record.account.id &&
          item.planId === input.planId && item.sessionId === sessionId && item.status === 'pending' && now < item.expiresAt)
        for (const item of Object.values(db.orders)) {
          if (item.accountId === record.account.id && item.status === 'pending' && now >= item.expiresAt) item.status = 'expired'
        }
        if (existing) {
          if (existing.amountCents === quote.amountCents &&
              existing.upgradeFromOrderId === quote.upgradeFromOrderId) {
            check(false, '已有一笔相同的待付款订单。', 409)
          }
          existing.status = 'superseded'
        }
        const row = {
          id: 'order_' + randomUUID(), accountId: record.account.id, planId: input.planId, sessionId,
          provider, amountCents: quote.amountCents, upgradeFromOrderId: quote.upgradeFromOrderId,
          createdAt: now, expiresAt: now + 20 * 60000, status: 'pending',
        }
        if (input.tradeType && ['jsapi', 'miniapp', 'native'].includes(input.tradeType)) {
          row.tradeType = input.tradeType
          row.openid = record.wechatOpenid
          check(input.tradeType === 'native' || row.openid, '请先用微信快捷登录。', 401)
        }
        db.orders[row.id] = row
        return row
      })
      const descriptor = {
        ...order,
        description: {
          single: '随便 Lab单次报告',
          weekly: '随便 Lab周卡',
          quarterly: '随便 Lab季卡',
          yearly: '随便 Lab年卡',
        }[order.planId],
      }
      let cashier
      try {
        cashier = provider === 'wechat_official'
          ? await createWechatOrder(descriptor, env, requestProvider)
          : await createAggregatorOrder(descriptor, env, requestProvider)
      } catch (error) {
        await store(db => {
          if (db.orders[order.id]?.status === 'pending') db.orders[order.id].status = 'failed'
        })
        throw error
      }
      await store(db => {
        db.orders[order.id].mode = cashier.mode
        db.orders[order.id].payChannel = cashier.channel
      })
      const miniProgram = cashier.jsapi
        ? { path: '/pages/pay/index?' + new URLSearchParams(cashier.jsapi), ...cashier.jsapi }
        : undefined
      return {
        id: order.id, planId: order.planId, sessionId: order.sessionId, provider,
        amountCents: order.amountCents, upgradeFromOrderId: order.upgradeFromOrderId,
        mode: cashier.mode,
        ...(cashier.payUrl ? { payUrl: cashier.payUrl } : {}),
        ...(cashier.qrImage ? { qrImage: cashier.qrImage } : {}),
        ...(miniProgram ? { miniProgram } : {}),
        ...(cashier.message ? { message: cashier.message } : {}),
      }
    }
    if (pathname === 'pay/confirm-mock' && method === 'POST') {
      const input = await body(req)
      return store(db => {
        const record = db.users[guest.id] ?? db.guests[guest.id]
        const order = db.orders[input.orderId]
        check(record && order && order.accountId === record.account.id, '没有找到这笔订单。', 404)
        if (order.status === 'paid') return { account: record.account, status: 'paid' }
        check(order.mode === 'mock', '只有模拟订单可以在本机确认。', 403)
        const quote = quotePlan(record.account, order.planId, order.sessionId, db.config.prices.weeklyCents, now, db.config.prices)
        check(now < order.expiresAt && quote.amountCents === order.amountCents &&
          quote.upgradeFromOrderId === order.upgradeFromOrderId, '价格已更新，请重新下单。', 409)
        record.account = applyRule(() => payDemoOrder(
          record.account, order.planId, order.sessionId, db.config.prices.weeklyCents, now,
          order.provider, order.id, db.config.prices,
        ))
        order.status = 'paid'
        order.paidAt = now
        track(db, record, channel, 'unlockedAt', now)
        return { account: record.account, status: 'paid' }
      })
    }
    if (pathname.startsWith('orders/') && method === 'GET') {
      const id = pathname.slice('orders/'.length)
      return store(db => {
        const record = db.users[guest.id] ?? db.guests[guest.id]
        const order = db.orders[id]
        check(record && order?.accountId === record.account.id, '没有找到这笔订单。', 404)
        return { account: record.account, status: order.status, amountCents: order.amountCents }
      }, false)
    }
    if (pathname === 'pay/webhook/aggregator' && method === 'POST') {
      const input = await body(req)
      const payment = verifyAggregatorWebhook(input, env)
      check(payment, '付款通知签名不对。', 400)
      return store(db => {
        const order = db.orders[payment.id]
        check(order?.provider === 'aggregator', '没有找到这笔付款。', 404)
        payment.channel = 'aggregator'
        return completePayment(db, payment, now)
      })
    }
    if (pathname === 'pay/webhook/wechat' && method === 'POST') {
      const chunks = []
      for await (const chunk of req) chunks.push(chunk)
      const raw = Buffer.concat(chunks).toString('utf8')
      const headers = { get(name) { return req.headers[name.toLowerCase()] } }
      const payment = await verifyWechatWebhook(headers, raw, env).catch(() => null)
      check(payment, '微信付款通知签名不对。', 400)
      return store(db => completePayment(db, payment, now))
    }

    if (['reports', 'ai/analyze'].includes(pathname) && method === 'POST') {
      const input = await body(req)
      const db = await store(value => value, false)
      const record = db.users[guest.id] ?? db.guests[guest.id]
      check(record, '请重新打开账号记录。', 401)
      const session = record.account.assessments.find(item => item.id === input.sessionId)
      check(session, '没有找到这次测试记录。', 404)
      const account = ensureBetaPass(record.account, now)
      if (betaFree) {
        check(isBetaReportUnlocked(account, session.id, now), '请先使用今日免费额度或邀请码解锁本次 AI 详细报告。', 403)
      }
      const tier = betaFree ? 'weekly' : reportTier(account, session.id, now)
      check(tier !== 'free', '先选择单次分析或周卡。', 403)
      const selected = tier === 'single' ? 'single' : 'weekly'
      const key = `${session.id}:${selected}`
      // 测试编号由客户端提供，必须同时核对报告归属。
      const cached = db.aiReports?.[key]
      if (cached?.accountId === account.id && isSafeOutput(cached.report)) return cached.report
      const pendingKey = `${account.id}:${key}`
      if (pendingReports.has(pendingKey)) return pendingReports.get(pendingKey)
      limits.ai(ip, account.id)
      const task = generateReport(db, session, selected, { id: record.mergedTo || account.id, key }, routing)
        .finally(() => pendingReports.delete(pendingKey))
      pendingReports.set(pendingKey, task)
      return task
    }
    if (pathname === 'ai/endurance-check' && method === 'POST') {
      limits.ai(ip, guest.id)
      const input = await body(req)
      check(Array.isArray(input.keyConditions) && Array.isArray(input.keywords), '请提交文章内容和复述记录。')
      const { coreClaim, keyConditions, keywords, answer, paragraphMs, rewindCount, blurCount } = input
      return runAi({
        routing,
        input: { coreClaim, keyConditions, keywords, answer, paragraphMs, rewindCount, blurCount },
        prompt: await store(db => db.config.prompts.endurance, false),
        estimate: 2,
        validate: result => textFields(result, ['caught_well', 'missed_condition', 'next_cue'], 110),
        local: () => evaluateRecall(input),
      })
    }
    if (pathname === 'ai/weekly-review' && method === 'POST') {
      limits.ai(ip, guest.id)
      const input = await body(req)
      check(Array.isArray(input.days), '请提交最近七天的练习记录。')
      const days = input.days.slice(-7)
      return runAi({
        routing,
        input: { days },
        prompt: await store(db => db.config.prompts.weeklyReview, false),
        estimate: 3,
        validate: result => textFields(result, ['highlight', 'next_tweak'], 140),
        local: () => reviewWeek(days),
      })
    }
    check(false, '没有找到这个接口。', 404)
  }

  async function handle(req, res) {
    const started = performance.now()
    let ip = req.socket.remoteAddress
    let path = '/api/v3/'
    res.once('finish', () => {
      const status = res.statusCode
      const log = status >= 400 ? logger.error : logger.info
      log('接口请求', {
        method: req.method, path, status, ip,
        ms: Math.round(performance.now() - started),
      })
    })
    try {
      const url = new URL(req.url, (req.socket.encrypted ? 'https://' : 'http://') + req.headers.host)
      const policy = requestPolicy(req, url, env)
      ip = policy.ip
      path = url.pathname.replace(/^(\/api\/v3\/orders\/).+$/, '$1:id')
      const origin = req.headers.origin
      if (origin) {
        const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
        const sameHost = env.PUBLIC_BETA === 'true' && URL.canParse(origin) && new URL(origin).host === req.headers.host
        if (!allowed.has(origin) && !(local && !cors.length) && !sameHost && !policy.sameOrigin) {
          res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ message: '这个网页地址不在允许列表里。' }))
          return
        }
        res.setHeader('Access-Control-Allow-Origin', origin)
        res.setHeader('Access-Control-Allow-Credentials', 'true')
        res.setHeader('Vary', 'Origin')
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, X-Guest-Id, X-Channel, Authorization',
          'Access-Control-Max-Age': '600',
        })
        res.end()
        return
      }
      const result = await route(req, res, url, policy)
      if (legacySkipPaywall && result?.account && !url.pathname.startsWith('/api/v3/admin/')) {
        result.account = ensureBetaPass(result.account, Date.now())
      }
      if (url.pathname === '/api/v3/pay/webhook/aggregator') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
        if (!res.writableEnded) res.end('success')
        return
      }
      if (url.pathname === '/api/v3/pay/webhook/wechat') {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
        if (!res.writableEnded) res.end(JSON.stringify({ code: 'SUCCESS', message: '成功' }))
        return
      }
      if (!res.headersSent) {
        res.writeHead(res.statusCode, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      }
      if (!res.writableEnded) res.end(JSON.stringify(result ?? {}, (key, value) =>
        /^(password|passwordHash)$/i.test(key) ? undefined : value))
    } catch (error) {
      if (!error.status) logger.error('接口异常', { path, message: error.name })
      if (req.url === '/api/v3/pay/webhook/wechat' && !res.headersSent) {
        res.writeHead(error.status ? 400 : 500, { 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ code: 'FAIL', message: error.status ? '通知未通过核对' : '服务暂时无法处理' }))
        return
      }
      const { code, dimension, retryAfterSec } = error
      if (!res.headersSent && retryAfterSec) res.setHeader('Retry-After', String(retryAfterSec))
      if (!res.headersSent) res.writeHead(error.status || 400, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
      if (!res.writableEnded) res.end(JSON.stringify({
        message: error.status ? error.message : '请求没完成，请稍后重试。',
        code: error.status ? code : undefined, dimension, retryAfterSec,
      }))
    }
  }
  handle.close = store.close
  return handle
}

export async function handleV3(req, res, options) {
  const handler = options?.handler ?? createV3Handler(options ?? {})
  try {
    await handler(req, res)
  } finally {
    if (!options?.handler) handler.close()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const readModelSettings = await loadServerEnv()
  const { createServer } = await import('node:http')
  const handler = createV3Handler({ readModelSettings })
  const server = createServer((req, res) => {
    if (!req.url.startsWith('/api/v3/')) {
      res.writeHead(404).end('没有找到这个页面。')
      return
    }
    void handler(req, res)
  })
  server.once('close', handler.close)
  server.listen(Number(process.env.PORT || 8787), process.env.HOST || '0.0.0.0')
}
