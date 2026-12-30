import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'
import { stat } from 'node:fs/promises'
import { createLogger } from './logger.mjs'
import { atomicWrite, createRotation, listBackups, loadStore, readStore, validateStoreData } from './backup.mjs'
import {
  activePass, addAudit, completeAssessment, dayMs, defaultLinks, finishTraining, games,
  grantBeans, grantMembership, groups, summarizeSession, titles,
} from './v3Rules.mjs'
import { prompts } from './prompts.mjs'

export { validateStoreData }

export function check(condition, message = '请检查填写的内容。', status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status })
}

export function string(value, limit = 100) {
  check(typeof value === 'string' && value.trim() && value.length <= limit)
  return value.trim()
}

export function number(value, max, min = 0) {
  check(Number.isSafeInteger(value) && value >= min && value <= max)
  return value
}

export function today(at) {
  const date = new Date(at)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-')
}

function settings(ids, offset = 0) {
  return Object.fromEntries(ids.map((id, i) => [
    id, { enabled: true, weight: (i + offset) % 3 + 1, completed: 0, quit: 0 },
  ]))
}

function emptyStore(cap) {
  const config = {
    prices: { singleCents: 300, weeklyCents: 690, quarterCents: 3990, yearCents: 6900 },
    links: structuredClone(defaultLinks),
    tasks: settings(groups.flatMap(group => group.ids)),
    games: settings(games.map(game => game.id), 15),
    lessons: [], prompts: { ...prompts }, dailyBudgetCny: cap, simulateCap: false, revision: 0,
  }
  return {
    users: {}, guests: {}, sessions: {}, registrations: [], orders: {}, invites: {}, config, audit: [],
    aiAccountUsage: {}, aiReports: {},
    ai: { date: '', calls: 0, spentCents: 0, fallbacks: 0 },
  }
}

// 写操作串行执行。只有替换成功才更新内存，失败后下一笔仍从上一次成功的版本开始。
export function createStore(file, cap, env = process.env, logger = createLogger({
  dir: env.LOG_DIR || join(dirname(file), 'logs'), retentionDays: env.LOG_RETENTION_DAYS,
})) {
  let recoveredFrom = null
  const dir = env.V3_BACKUP_DIR || join(dirname(file), 'backups')
  const rotate = createRotation(dir)
  const interval = Number(env.V3_BACKUP_CHECK_MS)
  const period = Number.isSafeInteger(interval) && interval > 0 && interval <= 2147483647 ? interval : 3600_000
  let current
  let timer
  let queue = Promise.resolve()

  function enqueue(run) {
    const task = queue.then(run)
    queue = task.catch(() => {})
    return task
  }

  async function backup(force = false) {
    try {
      await rotate(current, force)
    } catch (error) {
      // 主文件已经提交，不能让调用方因备份失败重复提交订单。
      logger.error('备份失败', { message: error.code })
    }
  }

  async function initialize() {
    if (current) return
    const loaded = await loadStore(file, dir, () => emptyStore(cap), logger)
    recoveredFrom = loaded.recoveredFrom
    current = loaded.data
    current.invites ??= {}
    backfill(current)
    await backup()
    timer = setInterval(() => enqueue(() => backup(true)), period)
    timer.unref()
  }

  function transact(change, write = true) {
    return enqueue(async () => {
      await initialize()
      if (!write) return change(current)
      const draft = structuredClone(current)
      const result = change(draft)
      if (!validateStoreData(draft)) throw new Error('数据格式不正确，已取消保存。')
      await atomicWrite(file, JSON.stringify(draft))
      current = draft
      await backup()
      return result
    })
  }
  transact.health = () => enqueue(async () => {
    const info = {
      status: 'uninitialized', exists: false, sizeBytes: 0, updatedAt: null,
      backupCount: 0, recoveredFrom,
    }
    async function countBackups() {
      try {
        info.backupCount = (await listBackups(dir)).length
      } catch {
        logger.error('备份目录不可读')
        // 有可读主文件时继续服务；缺少主文件时不能把未知的备份状态当成新库。
        if (!info.exists) throw new Error('无法确认备份状态。')
      }
    }
    async function inspect() {
      const meta = await stat(file)
      info.exists = true
      info.sizeBytes = meta.size
      info.updatedAt = meta.mtime.toISOString()
    }
    try {
      try {
        await inspect()
      } catch (error) {
        if (error.code !== 'ENOENT' || current) throw error
      }
      await countBackups()
      if (!info.exists && !info.backupCount) return { info, budget: cap }
      if (!current) {
        await initialize()
        await inspect()
        await countBackups()
      } else if (!await readStore(file)) {
        throw new Error('主文件无法读取。')
      }
      info.recoveredFrom = recoveredFrom
      info.status = recoveredFrom ? 'recovered' : 'ok'
    } catch {
      info.status = 'error'
      logger.error('存档检查失败')
    }
    return { info, budget: current?.config.dailyBudgetCny ?? cap }
  })
  transact.close = () => clearInterval(timer)
  return transact
}

export function dailyUsage(db, now) {
  const date = today(now)
  const current = db.ai.date === date ? db.ai : {}
  // 旧库只有一组调用记录，全部归入主力，不重置当天已用预算。
  const empty = { calls: 0, successes: 0, failures: 0, spentCents: 0 }
  const primary = current.primary ?? { ...empty, calls: current.calls ?? 0, spentCents: current.spentCents ?? 0 }
  const fallback = current.fallback ?? { ...empty, fallbackTriggers: 0 }
  return {
    date, primary, fallback, fallbacks: current.fallbacks ?? 0,
    calls: primary.calls + fallback.calls, spentCents: primary.spentCents + fallback.spentCents,
  }
}

export function accountUsage(db, id, now) {
  db.aiAccountUsage ??= {}
  const date = today(now)
  if (db.aiAccountUsage[id]?.date !== date) {
    db.aiAccountUsage[id] = { date, primaryReports: 0, totalReports: 0 }
  }
  return db.aiAccountUsage[id]
}

export function mergeAiUsage(db, guestId, id, now) {
  const guest = db.aiAccountUsage?.[guestId]
  if (!guest) return
  if (guest.date === today(now)) {
    const saved = accountUsage(db, id, now)
    saved.primaryReports += guest.primaryReports
    saved.totalReports += guest.totalReports
  }
  delete db.aiAccountUsage[guestId]
}

export function providerBudget(config, provider, cap) {
  const amount = provider === 'primary'
    ? config.dailyPrimaryBudgetCny ?? config.dailyBudgetCny
    : config.dailyFallbackBudgetCny ?? cap / 100
  return Math.min(cap, Math.round(amount * 100))
}

function providerStats(stats, settings, budget) {
  return {
    name: settings.name, model: settings.model, configured: Boolean(settings.apiKey),
    calls: stats.calls, successes: stats.successes, failures: stats.failures,
    successRate: stats.calls ? Math.round(stats.successes * 10000 / stats.calls) / 100 : null,
    spentCny: stats.spentCents / 100, budgetCny: budget / 100,
  }
}

export function recordAiFallback(db, now) {
  const usage = dailyUsage(db, now)
  db.ai = { ...usage, fallbacks: usage.fallbacks + 1 }
}

export function publicConfig({ prices, links, tasks, games, lessons, revision }) {
  return { prices, links: links.filter(row => row.enabled), tasks, games, lessons: lessons.filter(row => row.enabled), revision }
}

export function accountById(db, id) {
  return Object.hasOwn(db.users, id) ? db.users[id] : Object.hasOwn(db.guests, id) ? db.guests[id] : null
}

function adminUser(record, now) {
  const { account, banned, createdAt } = record
  const { id, name, profile, beans, assessments, logs, study, orders } = account
  const pass = activePass(account, now)
  const lastActive = Math.max(createdAt, assessments[0]?.completedAt ?? 0, logs.at(-1)?.at ?? 0, orders.at(-1)?.paidAt ?? 0)
  const cohort = now - lastActive > 14 * dayMs ? '两周未练习'
    : pass ? '会员有效' : orders.length ? '买过单次报告'
      : assessments.length ? '完成过测试' : '还没测试'
  return {
    id, name: name || '访客 ' + id.slice(-6),
    ageGroup: profile?.age || '暂未填写', role: profile?.role || '暂未填写',
    behavior: `${assessments.length} 份测试，${study.length} 次训练，${orders.length} 笔订单`,
    cohort, lastActive, beans, memberUntil: pass?.expiresAt, banned: Boolean(banned),
  }
}

export function listInvites(db) {
  return Object.values(db.invites ?? {}).sort((a, b) => b.createdAt - a.createdAt)
}

export function normalizeChannel(value) {
  const channel = String(value ?? '').trim().toLowerCase()
  return /^[a-z0-9_-]{1,24}$/.test(channel) ? channel : 'direct'
}

const milestones = {
  visits: 'visitedAt', started: 'startedAt', completed: 'completedAt',
  unlocked: 'unlockedAt', registered: 'registeredAt',
}

function firstTime(row, field, at) {
  if (Number.isFinite(at)) row[field] = Math.min(row[field] ?? at, at)
}

export function track(db, record, channel, field, at) {
  // 注册前已发出的请求可能迟到，只合并统计，不改变请求的账号权限。
  const actor = record.mergedTo || record.account.id
  const row = db.attribution[actor] ??= {}
  const original = row.channel || record.channel || record.source
  row.channel = normalizeChannel(original && original !== 'direct' ? original : channel)
  record.channel = row.channel
  delete record.reserved
  firstTime(row, 'visitedAt', at)
  if (field === 'completedAt') firstTime(row, 'startedAt', at)
  firstTime(row, field, at)
  return row
}

export function mergeAttribution(db, saved, guest, channel, now) {
  const previous = db.attribution[guest.account.id]
  const source = previous?.channel || guest.channel || guest.source
  const row = track(db, saved, source && source !== 'direct' ? source : channel, 'visitedAt', now)
  for (const field of Object.values(milestones)) firstTime(row, field, previous?.[field])
  delete db.attribution[guest.account.id]
}

function backfill(db) {
  db.attribution ??= {}
  for (const record of [...Object.values(db.users), ...Object.values(db.guests)]) {
    const { account, createdAt, source, channel } = record
    if (record.mergedTo || db.attribution[account.id]) continue
    const registered = Object.hasOwn(db.users, account.id)
    // 登录和退出时预留的空游客身份，只有真正访问后才计数。
    if (record.reserved && !account.assessments.length && !account.orders.length && !account.betaUnlocks?.length) continue
    const origin = channel || source || account.assessments.at(-1)?.channel
    track(db, record, origin, registered ? 'registeredAt' : 'visitedAt', createdAt)
    for (const session of account.assessments) track(db, record, origin, 'completedAt', session.completedAt)
    for (const unlock of account.betaUnlocks ?? []) track(db, record, origin, 'unlockedAt', unlock.unlockedAt)
    for (const order of account.orders) {
      if (order.paidAt && order.paidCents > 0) track(db, record, origin, 'unlockedAt', order.paidAt)
    }
  }
}

function channelFunnels(db) {
  const counts = Object.create(null)
  function bucket(key) {
    return counts[key] ??= { visits: 0, started: 0, completed: 0, unlocked: 0, registered: 0 }
  }
  for (const key of ['all', 'xhs', 'douyin', 'share', 'direct']) bucket(key)
  for (const row of Object.values(db.attribution)) {
    const group = bucket(row.channel === 'all' ? 'from:all' : row.channel)
    for (const [metric, field] of Object.entries(milestones)) {
      if (row[field] == null) continue
      counts.all[metric]++
      group[metric]++
    }
  }
  return counts
}

export function adminState(db, status, now, routing, extra = {}) {
  const accounts = Object.values(db.users)
  const users = accounts.map(record => adminUser(record, now)).sort((a, b) => b.lastActive - a.lastActive)
  const orders = Object.values(db.orders)
  const paid = orders.filter(order => order.status === 'paid')
  const usage = dailyUsage(db, now)
  const { primary, fallback, dailyPrimaryLimit, dailyTotalLimit, health } = routing
  const primaryBudget = providerBudget(db.config, 'primary', primary.cap)
  const fallbackBudget = providerBudget(db.config, 'fallback', fallback.cap)
  const aiRouting = {
    primary: { ...providerStats(usage.primary, primary, primaryBudget), ...health },
    fallback: {
      ...providerStats(usage.fallback, fallback, fallbackBudget),
      fallbackTriggers: usage.fallback.fallbackTriggers,
    },
    localFallbacksToday: usage.fallbacks, dailyPrimaryLimit, dailyTotalLimit,
  }
  const count = fn => accounts.filter(fn).length
  const funnel = {
    visits: users.length,
    completed: count(record => record.account.assessments.length),
    reportStay: count(record => record.reportStay),
    singleClicks: orders.filter(order => order.planId === 'single').length,
    weeklyClicks: orders.filter(order => order.planId === 'weekly').length,
    paid: paid.length,
    upgraded: paid.filter(order => order.planId === 'weekly' && order.upgradeFromOrderId).length,
  }
  const cohorts = [
    ['正式账号', Object.keys(db.users).length, '已登录并保存过记录'],
    ['会员有效', users.filter(row => row.memberUntil).length, '含管理员手动开通'],
    ['最近七天练习过', count(row => row.account.study.some(entry => entry.at >= now - 7 * dayMs)), '按完成记录统计'],
    ['两周未练习', users.filter(row => row.cohort === '两周未练习').length, '可以从一个短练习重新开始'],
  ].map(([name, count, note]) => ({ name, count, note }))
  const gateway = (name, channel) => ({ name, enabled: channel.configured, note: channel.note })
  return {
    ...db.config, ...extra, users, audit: db.audit, funnel, channelFunnels: channelFunnels(db), cohorts, invites: listInvites(db),
    callsToday: usage.calls, fallbacksToday: usage.fallbacks, spentTodayCny: usage.spentCents / 100,
    aiRouting, dailyBudgetCny: primaryBudget / 100,
    dailyPrimaryBudgetCny: primaryBudget / 100, dailyFallbackBudgetCny: fallbackBudget / 100,
    revenueCents: paid.reduce((sum, order) => sum + (order.mode === 'mock' ? 0 : order.amountCents), 0),
    gateways: {
      wechat: gateway('微信官方支付 V3', status.wechat_official),
      aggregator: gateway('虎皮椒 / PayJS 聚合支付', status.aggregator),
    },
  }
}

function secureUrl(value) {
  const url = string(value, 2048)
  check(URL.canParse(url) && new URL(url).protocol === 'https:', '请填写以 https:// 开头的完整网址。')
  return url
}

function toggle(value) {
  check(typeof value === 'boolean')
  return value
}

export function updateConfig(config, patch, limit, fallbackLimit) {
  if (patch.revision !== undefined) {
    check(patch.revision === config.revision, '设置已经改过，请重新打开后台再保存。', 409)
  }
  if (patch.prices) {
    const prices = config.prices
    for (const key of Object.keys(prices)) {
      if (key in patch.prices) prices[key] = number(patch.prices[key], 9999999, 1)
    }
    check([690, 990].includes(prices.weeklyCents), '周卡只能选 6.9 元或 9.9 元。')
    check(prices.singleCents < prices.weeklyCents && prices.quarterCents > prices.weeklyCents &&
      prices.yearCents > prices.weeklyCents, '单次价格应低于周卡，季卡和年卡价格应高于周卡。')
  }
  for (const group of ['tasks', 'games']) {
    for (const [key, row] of Object.entries(patch[group] ?? {})) {
      check(Object.hasOwn(config[group], key) && row && typeof row === 'object')
      if ('enabled' in row) config[group][key].enabled = toggle(row.enabled)
      if ('weight' in row) config[group][key].weight = number(row.weight, 5, 1)
    }
  }
  if (patch.links !== undefined) {
    check(Array.isArray(patch.links) && patch.links.length <= 200)
    const clicks = new Map(config.links.map(link => [link.id, link.clicks]))
    config.links = patch.links.map(link => ({
      id: string(link.id), title: string(link.title, 200), source: string(link.source, 200),
      takeaway: string(link.takeaway, 1000), enabled: toggle(link.enabled), url: secureUrl(link.url),
      clicks: clicks.get(link.id) ?? 0,
    }))
    check(new Set(config.links.map(link => link.id)).size === config.links.length, '链接编号不能重复。')
  }
  for (const [key, value] of Object.entries(patch.prompts ?? {})) {
    check(Object.hasOwn(prompts, key))
    config.prompts[key] = string(value, 8000)
  }
  if (patch.simulateCap !== undefined) config.simulateCap = toggle(patch.simulateCap)
  if (patch.lessons !== undefined) {
    check(Array.isArray(patch.lessons) && patch.lessons.length <= 500)
    config.lessons = patch.lessons.map(row => {
      const previous = config.lessons.find(item => item.id === row.id)
      if (previous) return { ...previous, enabled: toggle(row.enabled) }
      const videoUrl = row.kind === 'video' ? secureUrl(row.videoUrl) : ''
      check(['article', 'video'].includes(row.kind))
      return {
        id: string(row.id, 200), kind: row.kind, title: string(row.title, 160),
        body: string(row.body, 20000), source: string(row.source || '自建内容', 200),
        videoUrl, enabled: toggle(row.enabled),
      }
    })
  }
  const cap = patch.dailyPrimaryBudgetCny ?? patch.dailyBudgetCny ?? patch.dailyAiCapCny
  const amount = (value, max) => Math.round(Math.max(0, Math.min(max, Number(value) || 0)) * 100) / 100
  if (cap !== undefined) {
    config.dailyPrimaryBudgetCny = amount(cap, limit)
    config.dailyBudgetCny = config.dailyPrimaryBudgetCny
  }
  if (patch.dailyFallbackBudgetCny !== undefined) {
    config.dailyFallbackBudgetCny = amount(patch.dailyFallbackBudgetCny, fallbackLimit)
  }
  config.revision++
}

export function updateLesson(config, body) {
  const item = body.lesson ?? body
  const existing = config.lessons.find(row => row.id === item.id)
  if (existing) {
    existing.enabled = toggle(item.enabled ?? !existing.enabled)
  } else {
    check(['video', 'article'].includes(item.kind), '请选择文章或视频。')
    const videoUrl = item.kind === 'video' ? secureUrl(item.videoUrl) : ''
    check(!videoUrl || /\.mp4$/i.test(new URL(videoUrl).pathname), '请填写能播放的 mp4 视频地址。')
    config.lessons.unshift({
      id: 'lesson-' + randomUUID(), kind: item.kind, title: string(item.title, 160), body: string(item.body, 20000),
      source: item.source ? string(item.source, 200) : '自建内容', videoUrl, enabled: true,
    })
  }
  config.revision++
}

export function grant(db, body, now, operator) {
  const id = string(body.userId ?? body.targetUserId)
  const record = accountById(db, id)
  check(record, '没有找到这个账号。', 404)
  const original = { audit: db.audit }
  let result
  if (body.action === 'membership') {
    check(['weekly', 'quarterly', 'yearly'].includes(body.planId), '请选择要开通的会员卡。')
    result = grantMembership(original, record.account, body.planId, now)
  } else if (body.action === 'beans') {
    result = grantBeans(original, record.account, number(body.amount ?? body.beans, 100000, 1), now)
  } else {
    check(body.action === 'ban', '请选择要做的操作。')
    record.banned = toggle(body.banned)
    const action = record.banned ? '封禁账号' : '解除封禁'
    result = { user: record.account, config: addAudit(original, id, action, '管理员手动处理', now) }
  }
  record.account = result.user
  db.audit = result.config.audit
  db.audit[0].operator = operator
  return record.account
}

export function saveStudy(db, account, body, now) {
  const row = body.study ?? (body.itemId ? body : undefined)
  const kind = body.activity ?? row?.kind
  check(['game', 'article', 'video'].includes(kind), '请选择练习类型。')
  if (row) {
    string(row.id)
    string(row.itemId, 200)
    number(row.at, now + 60000, 1)
    check(row.kind === kind && Number.isFinite(row.seconds) && row.seconds >= 0 && row.seconds <= 86400)
    if (row.conditionScore !== undefined) number(row.conditionScore, 100)
    if (row.total !== undefined) number(row.hits ?? 0, number(row.total, 100000))
    for (const values of [row.paragraphMs, row.reactions?.touch, row.reactions?.keyboard]) {
      if (values !== undefined) check(Array.isArray(values) && values.every(n => Number.isFinite(n) && n >= 0))
    }
    if (account.study.some(item => item.id === row.id)) return account
    if (kind === 'game' && Object.hasOwn(db.config.games, row.itemId)) db.config.games[row.itemId].completed++
  }
  return applyRule(() => finishTraining(account, kind, row?.at ?? now, row))
}

export function applyRule(fn) {
  try {
    return fn()
  } catch (error) {
    check(false, error.message, 409)
  }
}

export function saveAssessments(db, account, body, now, channel) {
  const rows = body.sessions ?? [body.session ?? body.assessment ?? body]
  check(Array.isArray(rows) && rows.length > 0 && rows.length <= 50)
  for (const item of [...rows].reverse()) {
    check(item && typeof item === 'object')
    const id = string(item.id)
    if (account.assessments.some(row => row.id === id)) continue
    const completedAt = number(item.completedAt, now + 60000, 1)
    const results = item.results
    check(Array.isArray(results) && results.length > 0 && results.length <= 6, '请提交完整的测试记录。')
    check(new Set(results.map(row => row?.id)).size === results.length)
    for (const result of results) {
      check(result && Object.hasOwn(titles, result.id), '题目编号不对。')
      number(result.hits, number(result.total, 10000))
      check(Number.isFinite(result.friction) && typeof result.line === 'string')
      if (result.conditions !== undefined) check(Array.isArray(result.conditions) && result.conditions.every(c =>
        c && typeof c.label === 'string' && [c.hits, c.errors, c.timeouts].every(n => Number.isSafeInteger(n) && n >= 0)))
      db.config.tasks[result.id][result.skipped ? 'quit' : 'completed']++
    }
    const preSurvey = item.preSurvey ?? {}
    check(typeof preSurvey === 'object' && Object.values(preSurvey).every(value => typeof value === 'string'))
    const summary = summarizeSession(results, item.inputMethod === 'touch' ? 'touch' : 'keyboard', preSurvey)
    const row = {
      ...summary, id, completedAt, channel: normalizeChannel(item.channel || channel), draw: results.map(result => result.id),
      durationSec: number(item.durationSec ?? 0, 31536000), focusLosses: number(item.focusLosses ?? 0, 100000),
    }
    account = applyRule(() => completeAssessment(account, row))
  }
  return account
}
