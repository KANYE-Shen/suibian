import { activePass, betaQuotaUsedToday, dayMs, isBetaReportUnlocked, newId, type Account, type PlanId } from './commerce.ts'
import { games, type GameId } from './v3Training.ts'
import { groups, titles, type TaskId } from './v3Tasks.ts'
import { prompts } from '../server/prompts.mjs'

export type PlanPrices = {
  singleCents: number
  weeklyCents: number
  quarterCents: number
  yearCents: number
}

export type CuratedLink = {
  id: string
  title: string
  takeaway: string
  source: string
  url: string
  enabled: boolean
  clicks: number
}

export type ActivitySetting = {
  enabled: boolean
  weight: number
  completed: number
  quit: number
}

export type AdminLesson = {
  id: string
  kind: 'article' | 'video'
  title: string
  body: string
  source: string
  videoUrl: string
  enabled: boolean
}

export type AdminUser = {
  id: string
  name: string
  ageGroup: string
  role: string
  behavior: string
  cohort: string
  lastActive: number
  beans: number
  memberUntil?: number
  banned: boolean
}

export type AuditEntry = {
  id: string
  at: number
  targetUserId: string
  action: string
  detail: string
}

export type InviteUsage = {
  accountId: string
  accountName: string
  sessionId: string
  usedAt: number
}

export type InviteCode = {
  code: string
  note: string
  maxUses: number
  usedCount: number
  revoked: boolean
  createdAt: number
  usages: InviteUsage[]
}

export type InviteInput = {
  count?: number
  maxUses?: number
  note?: string
  code?: string
}

export type ChannelFunnel = {
  visits: number
  started: number
  completed: number
  unlocked: number
  registered: number
}

export type AiProviderStats = {
  name: string
  model: string
  configured: boolean
  calls: number
  successes: number
  failures: number
  successRate: number | null
  fallbackTriggers?: number
  spentCny: number
  budgetCny: number
}

export type AiRoutingStatus = {
  primary: AiProviderStats & {
    proxyConfigured: boolean
    bindLoopbackOnly: boolean
    lastCheckedAt: number | null
    lastOkAt: number | null
    lastErrorCode: string | null
    proxyStatus: 'direct' | 'standby' | 'healthy' | 'error'
    proxyLastError?: string
    circuitState: 'closed' | 'open' | 'half_open'
    consecutiveFailures: number
    failureThreshold: number
    circuitOpenUntil: number | null
  }
  fallback: AiProviderStats
  localFallbacksToday: number
  dailyPrimaryLimit: number
  dailyTotalLimit: number
}

export type V3AdminConfig = {
  aiRouting?: AiRoutingStatus
  dailyPrimaryBudgetCny?: number
  dailyFallbackBudgetCny?: number
  channelFunnels?: Record<string, ChannelFunnel>
  invites?: InviteCode[]
  betaFree?: boolean
  betaDailyReportLimit?: number
  prices: PlanPrices
  funnel: { visits: number; completed: number; reportStay: number; singleClicks: number; weeklyClicks: number; paid: number; upgraded: number }
  cohorts: { name: string; count: number; note: string }[]
  links: CuratedLink[]
  tasks: Record<TaskId, ActivitySetting>
  games: Record<GameId, ActivitySetting>
  lessons: AdminLesson[]
  users: AdminUser[]
  audit: AuditEntry[]
  dailyBudgetCny: number
  spentTodayCny: number
  callsToday?: number
  fallbacksToday?: number
  revenueCents?: number
  revision?: number
  simulateCap: boolean
  prompts: Record<string, string>
  gateways: Record<'wechat' | 'aggregator', { name: string; enabled: boolean; note: string }>
}

export const adminStorageKey = 'suibian.v3.admin'

export const defaultLinks: CuratedLink[] = [
  {
    id: 'sleep-rhythm', title: '《睡眠时间与作息规律》',
    takeaway: '美国疾控中心建议固定就寝和起床时间；可以先记录几天睡眠时间和白天状态。',
    source: '美国 CDC · 健康科普',
    url: 'https://www.cdc.gov/sleep/about/', enabled: true, clicks: 0,
  },
  {
    id: 'after-meal', title: '《饭后犯困：一项小样本试验观察了什么》',
    takeaway: '一项含 19 名健康成年人的试验，只在一个餐后时点测出犯困差异，不能外推到所有人。',
    source: 'Physiology & Behavior · 研究摘要',
    url: 'https://pubmed.ncbi.nlm.nih.gov/9661987/', enabled: true, clicks: 0,
  },
  {
    id: 'retrieval-practice', title: '《读完先回想：提取练习与重复阅读》',
    takeaway: '一项课文材料研究发现，延后测验时，主动回想组比重复阅读组记得更多。',
    source: 'Psychological Science · 原始研究',
    url: 'https://doi.org/10.1111/j.1467-9280.2006.01693.x', enabled: true, clicks: 0,
  },
  {
    id: 'short-video', title: '《短视频切换与稍后要做的事》',
    takeaway: '一项实验观察到短视频切换与稍后记起任务有关；结果不代表每个人都会一样。',
    source: 'CHI 2023 · 原始研究',
    url: 'https://doi.org/10.1145/3544548.3580778', enabled: true, clicks: 0,
  },
  {
    id: 'resume-task', title: '《工作被打断后，怎样接回下一步》',
    takeaway: '暂停前写下正在做的步骤和接下来的动作，回来时就有清楚的提示。',
    source: 'Human Factors · 30 名护士实验',
    url: 'https://doi.org/10.1177/0018720816689513', enabled: true, clicks: 0,
  },
]

const cohorts = [
  '做完测试但还没打开报告', '买过单次报告', '买过周卡', '近七天做过训练', '超过两周没回来',
]

function activitySetting(index: number): ActivitySetting {
  return {
    enabled: true,
    weight: index % 3 + 1,
    completed: 480 + (index * 137) % 790,
    quit: 24 + (index * 19) % 113,
  }
}

function sampleUsers(): AdminUser[] {
  return Array.from({ length: 20 }, (_, index) => ({
    id: `sample-${String(index + 1).padStart(3, '0')}`,
    name: `体验用户 ${String(index + 1).padStart(3, '0')}`,
    ageGroup: ['18–24 岁', '25–32 岁', '33–45 岁'][index % 3],
    role: ['在校学生', '上班族', '自由职业'][index % 3],
    behavior: ['周末集中测试', '每次完成后阅读报告', '练习完成率较高', '常在晚间回来'][index % 4],
    cohort: cohorts[index % cohorts.length],
    lastActive: Date.now() - (index + 1) * 3600000,
    beans: 40 + (index * 47) % 360,
    memberUntil: index % 4 === 0 ? Date.now() + (index + 2) * dayMs : undefined,
    banned: false,
  }))
}

export function createAdminConfig(): V3AdminConfig {
  return {
    prices: { singleCents: 300, weeklyCents: 690, quarterCents: 3990, yearCents: 6900 },
    funnel: { visits: 1860, completed: 1432, reportStay: 972, singleClicks: 385, weeklyClicks: 543, paid: 362, upgraded: 76 },
    cohorts: [
      { name: cohorts[0], count: 410, note: '先展示免费基础结果，再说明付费内容' },
      { name: cohorts[1], count: 286, note: '报告内优先显示 72 小时补差价' },
      { name: cohorts[2], count: 194, note: '提醒查看七天训练安排' },
      { name: cohorts[3], count: 532, note: '邀请每周看一次练习小结' },
      { name: cohorts[4], count: 438, note: '先回到短时长内容' },
    ],
    links: structuredClone(defaultLinks),
    tasks: Object.fromEntries(groups.flatMap(group => group.ids).map((id, index) => [id, activitySetting(index)])) as Record<TaskId, ActivitySetting>,
    games: Object.fromEntries(games.map((item, index) => [item.id, activitySetting(index + 15)])) as Record<GameId, ActivitySetting>,
    lessons: [],
    invites: [],
    users: sampleUsers(),
    audit: [],
    dailyBudgetCny: 50,
    spentTodayCny: 23.4,
    callsToday: 104,
    fallbacksToday: 0,
    simulateCap: false,
    prompts: { ...prompts },
    gateways: {
      wechat: { name: '微信官方支付 V3', enabled: false, note: '尚未填写商户配置' },
      aggregator: { name: '虎皮椒 / PayJS 聚合支付', enabled: false, note: '尚未填写商户配置' },
    },
  }
}

export function loadAdminConfig(storage?: Pick<Storage, 'getItem'>): V3AdminConfig {
  const source = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage)
  if (!source) return createAdminConfig()
  try {
    const saved = source.getItem(adminStorageKey)
    if (!saved) return createAdminConfig()
    const parsed = JSON.parse(saved) as Partial<V3AdminConfig>
    const defaults = createAdminConfig()
    return {
      ...defaults,
      ...parsed,
      funnel: { ...defaults.funnel, ...parsed.funnel },
      cohorts: Array.isArray(parsed.cohorts) ? parsed.cohorts : defaults.cohorts,
      prices: { ...defaults.prices, ...parsed.prices },
      links: Array.isArray(parsed.links) ? parsed.links : defaults.links,
      tasks: { ...defaults.tasks, ...parsed.tasks },
      games: { ...defaults.games, ...parsed.games },
      lessons: Array.isArray(parsed.lessons) ? parsed.lessons : [],
      invites: Array.isArray(parsed.invites) ? parsed.invites : [],
      users: Array.isArray(parsed.users) ? parsed.users : defaults.users,
      audit: Array.isArray(parsed.audit) ? parsed.audit : [],
      prompts: { ...defaults.prompts, ...parsed.prompts },
      gateways: { ...defaults.gateways, ...parsed.gateways },
    }
  } catch {
    return createAdminConfig()
  }
}

export function saveAdminConfig(config: V3AdminConfig, storage?: Pick<Storage, 'setItem'>) {
  const target = storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage)
  if (!target) return
  target.setItem(adminStorageKey, JSON.stringify(config))
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('suibian:v3-admin-updated'))
}

function inviteError(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status })
}

function randomInviteCode() {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  const bytes = crypto.getRandomValues(new Uint8Array(6))
  return 'SB' + Array.from(bytes, byte => alphabet[byte % alphabet.length]).join('')
}

// 服务端在同一笔写入中检查和更新，演示模式对本机副本使用相同规则。
export function createInvites(invites: Record<string, InviteCode>, input: InviteInput, now: number) {
  const { count = 1, maxUses = 10, note = '', code = '' } = input
  if (!Number.isInteger(count) || count < 1 || count > 50) inviteError('生成数量应为 1 到 50 的整数。')
  if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 10000) inviteError('可用次数应为 1 到 10000 的整数。')
  if (typeof note !== 'string' || note.length > 100) inviteError('备注不能超过 100 个字。')
  if (typeof code !== 'string') inviteError('请填写有效的邀请码。')
  const custom = code.trim().toUpperCase()
  if (custom && count !== 1) inviteError('自定义邀请码时只能生成一个。')
  if (custom && !/^[A-Z0-9-]{4,32}$/.test(custom)) inviteError('邀请码为 4 到 32 位，只能使用英文字母、数字和短横线。')
  if (custom && Object.hasOwn(invites, custom)) inviteError('这个邀请码已存在。', 409)
  const created: string[] = []
  for (let i = 0; i < count; i++) {
    let key = custom || randomInviteCode()
    while (Object.hasOwn(invites, key)) key = randomInviteCode()
    invites[key] = {
      code: key, note: note.trim(), maxUses, usedCount: 0, revoked: false, createdAt: now, usages: [],
    }
    created.push(key)
  }
  return created
}

export function unlockBetaSession(
  account: Account, invites: Record<string, InviteCode>, sessionId: string,
  limit: number, now: number, code?: string,
) {
  if (!account.assessments.some(row => row.id === sessionId)) inviteError('没有找到这次测试记录。', 404)
  account.betaUnlocks ??= []
  if (isBetaReportUnlocked(account, sessionId, now)) return
  if (code !== undefined) {
    if (typeof code !== 'string' || !code.trim() || code.length > 40) inviteError('请输入内测邀请码。')
    const cleanCode = code.trim().toUpperCase()
    const invite = invites[cleanCode]
    if (!invite) inviteError('邀请码不存在，请核对后再试。', 404)
    if (invite.revoked) inviteError('这个邀请码已作废。', 403)
    if (invite.usedCount >= invite.maxUses) inviteError('这个邀请码的使用次数已达上限。', 403)
    invite.usedCount++
    invite.usages.push({
      accountId: account.id, accountName: account.name || '访客 ' + account.id.slice(-6), sessionId, usedAt: now,
    })
    account.betaUnlocks.push({ sessionId, unlockedAt: now, method: 'invite', code: cleanCode })
    return
  }
  if (limit <= 0) inviteError('当前内测报告仅限邀请码解锁，请输入邀请码。', 429)
  if (betaQuotaUsedToday(account, now) >= limit) {
    inviteError('今天的免费报告解锁额度已用完，可输入邀请码解锁或明天再来。', 429)
  }
  account.betaUnlocks.push({ sessionId, unlockedAt: now, method: 'quota' })
}

export function setAdminPrice(config: V3AdminConfig, key: keyof PlanPrices, cents: number) {
  const value = Math.max(0, Math.round(cents))
  if (key === 'weeklyCents' && value !== 690 && value !== 990) throw new Error('周卡价格只能设为 690 或 990 分。')
  return { ...config, prices: { ...config.prices, [key]: value } }
}

export function enabledScienceLinks(config: V3AdminConfig) {
  return config.links.filter(link => link.enabled)
}

export function setScienceEnabled(config: V3AdminConfig, id: string, enabled: boolean) {
  return { ...config, links: config.links.map(link => link.id === id ? { ...link, enabled } : link) }
}

export function recordScienceClick(config: V3AdminConfig, id: string) {
  return {
    ...config,
    links: config.links.map(link => link.id === id ? { ...link, clicks: link.clicks + 1 } : link),
  }
}

export function mergeEnduranceLessons(base: AdminLesson[], custom: AdminLesson[]) {
  const combined = [...base]
  for (const lesson of custom) {
    if (lesson.enabled !== false && !combined.some(item => item.id === lesson.id)) combined.push(lesson)
  }
  return combined
}

export function grantMembership(config: V3AdminConfig, user: Account, planId: Exclude<PlanId, 'single'>, at = Date.now()) {
  const duration = planId === 'weekly' ? 7 : planId === 'quarterly' ? 90 : 365
  const current = activePass(user, at)
  const expiresAt = Math.max(current?.expiresAt ?? 0, at) + duration * dayMs
  const label = planId === 'weekly' ? '周卡' : planId === 'quarterly' ? '季卡' : '年卡'
  const order = {
    id: newId('grant'), planId, sessionId: '', provider: 'wechat_official' as const,
    paidCents: 0, paidAt: at, expiresAt,
  }
  const account = { ...user, orders: [...user.orders, order] }
  const entry: AuditEntry = {
    id: order.id, at, targetUserId: user.id, action: `手动开通${label}`, detail: `有效至 ${new Date(expiresAt).toLocaleString('zh-CN')}`,
  }
  return { config: { ...config, audit: [entry, ...config.audit] }, user: account }
}

export function grantBeans(config: V3AdminConfig, user: Account, amount: number, at = Date.now()) {
  const count = Math.max(1, Math.round(amount))
  const entry: AuditEntry = {
    id: newId('grant'), at, targetUserId: user.id, action: '补发能量豆', detail: `补发 ${count} 颗`,
  }
  return { config: { ...config, audit: [entry, ...config.audit] }, user: { ...user, beans: user.beans + count } }
}

export function addAudit(config: V3AdminConfig, userId: string, action: string, detail: string, at = Date.now()) {
  return {
    ...config,
    audit: [{ id: newId('audit'), at, targetUserId: userId, action, detail }, ...config.audit],
  }
}

export function aiBudgetReached(config: V3AdminConfig) {
  if (config.aiRouting) {
    const { primary, fallback } = config.aiRouting
    return config.simulateCap || [primary, fallback].every(row => !row.configured || row.spentCny >= row.budgetCny)
  }
  return config.simulateCap || config.spentTodayCny >= config.dailyBudgetCny
}
