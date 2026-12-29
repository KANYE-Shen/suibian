import type { V3SessionRecord } from './v3Scoring.ts'
import type { StudyRow } from './v3Training.ts'
import type { PlanPrices } from './v3AdminData.ts'

export const dayMs = 86400000
export const plans = {
  single: { name: '单次 AI 测试分析', days: 0, cents: 300 },
  weekly: { name: 'AI 分析 + 一周训练计划', days: 7, cents: 690 },
  quarterly: { name: '季卡', days: 90, cents: 3990 },
  yearly: { name: '年卡', days: 365, cents: 6900 },
} as const
export type PlanId = keyof typeof plans
export type Tier = 'free' | PlanId
export type Provider = 'wechat_official' | 'aggregator'
export type Profile = { age: string; role: string; mbti?: string }

export const shop = {
  protection: { name: '断签保护卡', price: 200 },
  retest: { name: '同日额外重测券', price: 150 },
  exam: { name: '考公审题防漏条件特辑', price: 240 },
  afternoon: { name: '防下午犯困饮食特辑', price: 240 },
  sage: { name: '松林晨雾', price: 180 },
  apricot: { name: '暖杏书页', price: 180 },
} as const

export type Item = keyof typeof shop
export type Pack = 'exam' | 'afternoon'
export type Skin = 'sage' | 'apricot'
export type Activity = 'game' | 'article' | 'video'

export interface Order {
  id: string
  planId: PlanId
  sessionId: string
  provider: Provider
  paidCents: number
  paidAt: number
  expiresAt?: number
  upgradeFromOrderId?: string
}

interface Log {
  id: string
  at: number
  kind: 'checkIn' | 'protected' | 'redeem' | 'retest' | Activity
  beans: number
  item?: Item
}

export interface BetaUnlock {
  sessionId: string
  unlockedAt: number
  method: 'quota' | 'invite'
  code?: string
}

export interface Account {
  betaUnlocks?: BetaUnlock[]
  id: string
  name?: string
  assessments: V3SessionRecord[]
  orders: Order[]
  logs: Log[]
  study?: StudyRow[]
  beans: number
  retestTickets: number
  protectionCards: number
  packs: Pack[]
  skins: Skin[]
  theme: Skin | 'cream'
  mergedGuests: string[]
  profile?: Profile
}

export function newId(prefix: string) {
  return prefix + '_' + (crypto.randomUUID?.() ?? crypto.getRandomValues(new Uint32Array(4)).join('-'))
}

export function createAccount(id = newId('guest'), name?: string): Account {
  return {
    id, name, assessments: [], betaUnlocks: [], orders: [], logs: [], study: [], beans: 0,
    retestTickets: 0, protectionCards: 0, packs: [], skins: [],
    theme: 'cream', mergedGuests: [],
  }
}

export function mergeGuest(user: Account, guest: Account): Account {
  if (!guest.id.startsWith('guest_') || user.mergedGuests.includes(guest.id)) return user
  function combine<T extends { id: string }>(a: T[], b: T[]) {
    return [...new Map([...b, ...a].map(row => [row.id, row])).values()]
  }
  const unlocks = new Map<string, BetaUnlock>()
  for (const row of [...(user.betaUnlocks ?? []), ...(guest.betaUnlocks ?? [])]) {
    const previous = unlocks.get(row.sessionId)
    if (!previous || row.unlockedAt < previous.unlockedAt) unlocks.set(row.sessionId, row)
  }
  return {
    ...user,
    betaUnlocks: [...unlocks.values()].sort((a, b) => a.unlockedAt - b.unlockedAt),
    assessments: combine(user.assessments, guest.assessments).sort((a, b) => b.completedAt - a.completedAt),
    orders: combine(user.orders, guest.orders).sort((a, b) => a.paidAt - b.paidAt),
    logs: combine(user.logs, guest.logs).sort((a, b) => a.at - b.at),
    study: combine(user.study ?? [], guest.study ?? []).sort((a, b) => a.at - b.at),
    beans: user.beans + guest.beans,
    protectionCards: user.protectionCards + guest.protectionCards,
    retestTickets: user.retestTickets + guest.retestTickets,
    packs: [...new Set([...user.packs, ...guest.packs])],
    skins: [...new Set([...user.skins, ...guest.skins])],
    theme: guest.theme === 'cream' ? user.theme : guest.theme,
    profile: user.profile ?? guest.profile,
    mergedGuests: [...user.mergedGuests, guest.id],
  }
}

export function money(cents: number) {
  return '¥' + (cents / 100).toFixed(cents % 10 ? 2 : 1)
}

export function activePass(user: Account, now = Date.now()) {
  return user.orders
    .filter(o => o.planId !== 'single' && o.paidAt <= now && (o.expiresAt ?? 0) > now)
    .sort((a, b) => plans[b.planId].days - plans[a.planId].days)[0] as Order | undefined
}

function singleFor(user: Account, sessionId: string, now: number) {
  return user.orders.find(o => o.planId === 'single' && o.sessionId === sessionId && o.paidAt <= now)
}

export function reportTier(user: Account, sessionId: string, now = Date.now()): Tier {
  return activePass(user, now)?.planId ?? (singleFor(user, sessionId, now) ? 'single' : 'free')
}

export function quotePlan(
  user: Account,
  planId: PlanId,
  sessionId: string,
  weeklyPriceCents: number = plans.weekly.cents,
  now = Date.now(),
  prices?: Partial<PlanPrices>,
) {
  const configured = planId === 'single' ? prices?.singleCents
    : planId === 'weekly' ? weeklyPriceCents
      : planId === 'quarterly' ? prices?.quarterCents : prices?.yearCents
  const priceCents = configured ?? plans[planId].cents
  const single = singleFor(user, sessionId, now)
  const pass = activePass(user, now)
  let from: Order | undefined
  let credit = 0
  if (planId === 'weekly' && single && now - single.paidAt < 72 * 3600000) {
    from = single
    credit = single.paidCents
  }
  if ((planId === 'quarterly' || planId === 'yearly') && pass?.planId === 'weekly') {
    from = pass
    // 补差买的周卡，包含之前单次报告实际付过的金额，和今天的标价无关。
    const prior = user.orders.find(o => o.id === pass.upgradeFromOrderId)
    credit = pass.paidCents + (prior?.paidCents ?? 0)
  }
  if (from && user.orders.some(o => o.upgradeFromOrderId === from?.id)) {
    from = undefined
    credit = 0
  }
  return { priceCents, amountCents: priceCents - credit, upgradeFromOrderId: from?.id }
}

export function payDemoOrder(
  user: Account,
  planId: PlanId,
  sessionId: string,
  weeklyPriceCents: number,
  now = Date.now(),
  provider: Provider = 'wechat_official',
  id = newId('order'),
  prices?: Partial<PlanPrices>,
): Account {
  if (user.orders.some(o => o.id === id)) return user
  const pass = activePass(user, now)
  if (pass && !(pass.planId === 'weekly' && ['quarterly', 'yearly'].includes(planId))) {
    throw new Error('你的会员卡还在有效期内。')
  }
  if (planId === 'single' && (!sessionId || singleFor(user, sessionId, now))) {
    throw new Error('请先查看这次报告的解锁状态。')
  }
  const quote = quotePlan(user, planId, sessionId, weeklyPriceCents, now, prices)
  const days = plans[planId].days
  const order: Order = {
    id, planId, sessionId, provider,
    paidCents: quote.amountCents,
    paidAt: now,
    expiresAt: days ? now + days * dayMs : undefined,
    upgradeFromOrderId: quote.upgradeFromOrderId,
  }
  return { ...user, orders: [...user.orders, order] }
}

// 用本地年月日计数，夏令时换钟不多算或少算一天。
export function localDay(at: number) {
  const d = new Date(at)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / dayMs
}

export function isBetaReportUnlocked(user: Account, sessionId: string, now = Date.now()): boolean {
  return Boolean(user.betaUnlocks?.some(row => row.sessionId === sessionId)) || reportTier(user, sessionId, now) !== 'free'
}

export function betaQuotaUsedToday(user: Account, now = Date.now()): number {
  const today = localDay(now)
  return (user.betaUnlocks ?? []).filter(row => row.method === 'quota' && localDay(row.unlockedAt) === today).length
}

function log(user: Account, kind: Log['kind'], beans: number, at: number, item?: Item): Account {
  return {
    ...user,
    beans: user.beans + beans,
    logs: [...user.logs, { id: newId('log'), kind, beans, at, item }],
  }
}

export function dailyAccess(user: Account, now = Date.now()) {
  if (activePass(user, now)) return 'pass'
  if (!user.assessments.some(s => localDay(s.completedAt) === localDay(now))) return 'free'
  return user.retestTickets ? 'ticket' : 'blocked'
}

export function completeAssessment(user: Account, session: V3SessionRecord): Account {
  if (user.assessments.some(s => s.id === session.id)) return user
  const access = dailyAccess(user, session.completedAt)
  if (access === 'blocked') throw new Error('今天已测过一次，再测需要一张重测券。')
  const next = { ...user, assessments: [session, ...user.assessments] }
  if (access !== 'ticket') return next
  next.retestTickets--
  return log(next, 'retest', 0, session.completedAt)
}

export function signedDays(user: Account) {
  return new Set(user.logs.filter(l => l.kind === 'checkIn' || l.kind === 'protected').map(l => localDay(l.at)))
}

export function streak(user: Account, at = Date.now()) {
  const days = signedDays(user)
  let last = localDay(at)
  if (!days.has(last)) last--
  let count = 0
  while (days.has(last - count)) count++
  return count
}

export function signIn(user: Account, at = Date.now()): Account {
  const today = localDay(at)
  const days = signedDays(user)
  if (days.has(today)) return user
  let next = user
  if (!days.has(today - 1) && days.has(today - 2) && user.protectionCards > 0) {
    const yesterday = new Date(at)
    yesterday.setDate(yesterday.getDate() - 1)
    next = log({ ...user, protectionCards: user.protectionCards - 1 }, 'protected', 0, +yesterday)
  }
  const n = (streak(next, at) + 1) % 7
  return log(next, 'checkIn', 80 + (n === 3 ? 60 : n === 0 ? 150 : 0), at)
}

export function finishTraining(user: Account, kind: Activity, at = Date.now(), row?: StudyRow): Account {
  if (row) {
    const study = user.study ?? []
    if (study.some(entry => entry.id === row.id)) return user
    if (row.kind !== kind || row.at !== at) throw new Error('练习记录和本次内容不一致。')
    return log({ ...user, study: [...study, row] }, kind, kind === 'game' ? 30 : 45, at)
  }
  // 没有逐次记录的旧版入口仍按每天首次结算。
  if (user.logs.some(l => l.kind === kind && localDay(l.at) === localDay(at))) return user
  return log(user, kind, kind === 'game' ? 30 : 50, at)
}

export function redeem(user: Account, item: Item, at = Date.now()): Account {
  if (!Object.hasOwn(shop, item)) throw new Error('能量豆只能兑换屋里的物品。')
  const { price } = shop[item]
  if (user.beans < price) throw new Error('能量豆不够，先去签到或做个小练习吧。')
  const next = log(user, 'redeem', -price, at, item)
  switch (item) {
    case 'protection':
      next.protectionCards++
      break
    case 'retest':
      next.retestTickets++
      break
    case 'exam':
    case 'afternoon':
      if (user.packs.includes(item)) throw new Error('这个专题已经有了。')
      next.packs = [...user.packs, item]
      break
    case 'sage':
    case 'apricot':
      if (user.skins.includes(item)) throw new Error('这个皮肤已经有了。')
      next.skins = [...user.skins, item]
      next.theme = item
      break
  }
  return next
}
