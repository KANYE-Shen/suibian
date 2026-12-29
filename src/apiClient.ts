import {
  completeAssessment, createAccount, finishTraining, isBetaReportUnlocked, mergeGuest, newId, payDemoOrder,
  quotePlan, redeem, signIn, type Account, type Activity, type Item, type PlanId,
  type Profile, type Provider,
} from './commerce.ts'
import type { V3SessionRecord } from './v3Scoring.ts'
import { generateGroundedAiReport, type DetailedReport } from './v3Analysis.ts'
import {
  evaluateRecall, reviewWeek, type RecallInput, type RecallFeedback,
  type StudyRow, type WeekDay, type WeeklyReview,
} from './v3Training.ts'
import {
  addAudit, aiBudgetReached, createInvites, loadAdminConfig, recordScienceClick, saveAdminConfig, unlockBetaSession,
  type InviteCode, type InviteInput, type PlanPrices, type V3AdminConfig,
} from './v3AdminData.ts'

export { generateGroundedAiReport }

declare global {
  interface Window {
    __SUIBIAN_ICP_BEIAN__?: string
    __SUIBIAN_API_BASE__?: string
    __SUIBIAN_BETA_FREE__?: boolean
    __SUIBIAN_BETA_DAILY_LIMIT__?: number
    wx?: {
      login?: (options: {
        success: (result: { code?: string }) => void
        fail: () => void
      }) => void
      miniProgram?: {
        navigateTo(options: { url: string; success?: () => void; fail?: () => void }): void
      }
    }
  }
}

type Login = { method: 'wechat' } | {
  method: 'password'
  username: string
  password: string
  action?: 'login' | 'register'
}
type OrderRequest = {
  planId: PlanId
  provider: Provider
  sessionId?: string
  upgradeFromOrderId?: string
  tradeType?: 'native' | 'jsapi' | 'miniapp'
}

export type Cashier = OrderRequest & {
  id: string
  amountCents: number
  demo?: boolean
  mode?: 'mock' | 'live'
  payUrl?: string
  qrImage?: string
  miniProgram?: { path: string; appId?: string }
}

type Snapshot = {
  icpBeian?: string
  betaFree?: boolean
  betaDailyReportLimit?: number
  account: Account
  weeklyPriceCents?: number
  config?: Partial<ReturnType<typeof loadAdminConfig>> & { icpBeian?: string }
}
const prefix = 'suibian.v3.'
const guestKey = 'suibian.guestId'
const demoKey = prefix + 'demo.'
const priceKey = 'suibian.weeklyPriceCents'

function read<T>(key: string): T | undefined {
  const value = localStorage.getItem(key)
  return value ? JSON.parse(value) : undefined
}

function write(key: string, value: unknown) {
  localStorage.setItem(key, JSON.stringify(value))
}

async function passwordCheck(password: string, salt: string) {
  if (!crypto.subtle) throw new Error('请在安全连接下设置密码，或先在本机体验。')
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', salt: encoder.encode(salt), iterations: 600000, hash: 'SHA-256',
  }, key, 256)
  return btoa(String.fromCharCode(...new Uint8Array(bits)))
}

function visitChannel() {
  const key = 'suibian.v3.channel'
  const from = new URLSearchParams(location.search).get('from')?.trim().toLowerCase()
  const valid = /^[a-z0-9_-]{1,24}$/
  if (from && valid.test(from)) {
    localStorage.setItem(key, from)
    return from
  }
  const saved = localStorage.getItem(key)
  return saved && valid.test(saved) ? saved : 'direct'
}

export class ApiClient {
  readonly channel = visitChannel()
  base = (window.__SUIBIAN_API_BASE__ || localStorage.getItem('suibian.apiBase') || '').replace(/\/+$/, '')
  private liveKey = prefix + 'live.' + this.base + '.'
  private guestId = localStorage.getItem(guestKey) || newId('guest')
  account = createAccount(this.guestId)
  mode: 'loading' | 'demo' | 'live' = 'loading'
  icpBeian = window.__SUIBIAN_ICP_BEIAN__?.trim() ?? ''
  betaFree = window.__SUIBIAN_BETA_FREE__ ?? true
  betaDailyReportLimit = window.__SUIBIAN_BETA_DAILY_LIMIT__ ?? 1
  pending?: Cashier
  private liveAdmin = loadAdminConfig()
  private adminReady = false
  private adminQueue: Promise<unknown> = Promise.resolve()
  adminToken = ''

  get adminConfig() {
    return this.mode === 'live' ? this.liveAdmin : loadAdminConfig()
  }

  get adminAuthenticated() {
    return this.adminReady
  }

  get prices() {
    return this.adminConfig.prices
  }

  get weeklyPriceCents() {
    return this.prices.weeklyCents
  }

  set weeklyPriceCents(cents: number) {
    this.setAdminPrices({ weeklyCents: cents })
  }

  priceFor(planId: PlanId) {
    return planId === 'single' ? this.prices.singleCents
      : planId === 'weekly' ? this.prices.weeklyCents
        : planId === 'quarterly' ? this.prices.quarterCents : this.prices.yearCents
  }

  setAdminPrices(next: Partial<PlanPrices>) {
    const current = this.adminConfig
    const prices = { ...current.prices, ...next }
    if (prices.weeklyCents !== 690 && prices.weeklyCents !== 990) throw new Error('周卡价格只能设为 690 或 990 分。')
    if (this.mode === 'live') this.liveAdmin = { ...current, prices }
    else saveAdminConfig({ ...current, prices })
  }

  setDemoAccount(account: Account) {
    if (this.mode !== 'demo') throw new Error('体验身份只能在本机演示模式切换。')
    localStorage.setItem(demoKey + 'current', account.id)
    this.save(account)
  }

  updateAdminAccount(account: Account) {
    if (this.mode === 'demo') this.save(account)
    else this.account = account
  }

  constructor() {
    localStorage.setItem(guestKey, this.guestId)
  }

  async setApiBase(value: string) {
    const base = value.trim().replace(/\/+$/, '')
    if (base) {
      const url = new URL(base)
      if (url.protocol !== 'https:' && url.origin !== location.origin) throw new Error('后端地址请使用 HTTPS。')
    }
    this.base = base
    if (this.base) localStorage.setItem('suibian.apiBase', this.base)
    else localStorage.removeItem('suibian.apiBase')
    this.liveKey = prefix + 'live.' + this.base + '.'
    this.mode = 'loading'
    this.pending = undefined
    await this.connect()
  }

  private async request<T>(path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
    const timeoutMs = path === 'reports' || path.startsWith('ai/') ? 100000 : 40000
    const res = await fetch(this.base + '/api/v3/' + path, {
      credentials: 'include',
      method,
      headers: {
        'X-Channel': this.channel,
        'X-Guest-Id': this.guestId,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!res.ok) {
      const data = await res.json().catch(() => null)
      throw new Error(data?.message || '这次没能完成，请稍后再试。')
    }
    return res.json()
  }

  private async hasBackend() {
    if (this.base) return true
    if (location.protocol === 'file:') return false
    try {
      const res = await fetch('/api/v3/health', {
        credentials: 'include', signal: AbortSignal.timeout(3000),
      })
      if (res.status === 404 || res.headers.get('content-type')?.includes('text/html')) return false
      if (!res.ok) throw new Error('服务暂时不可用。')
      return true
    } catch (error) {
      if (error instanceof TypeError || (error instanceof DOMException && error.name === 'TimeoutError')) return false
      throw error
    }
  }

  async connect() {
    if (await this.hasBackend()) {
      this.mode = 'live'
      const session = await this.request<Snapshot & { isAdmin: boolean }>('session')
      this.accept(session)
      if (session.account.id.startsWith('guest_')) {
        this.guestId = session.account.id
        localStorage.setItem(guestKey, this.guestId)
      }
      if (session.isAdmin) {
        try { await this.refreshAdmin() } catch { this.adminReady = false }
      } else this.adminReady = false
      this.pending = this.betaFree ? undefined : read<Cashier>(this.liveKey + 'pending.' + this.account.id)
      await this.syncSessions()
    } else {
      this.mode = 'demo'
      this.icpBeian = window.__SUIBIAN_ICP_BEIAN__?.trim() ?? ''
      this.betaFree = window.__SUIBIAN_BETA_FREE__ ?? true
      this.betaDailyReportLimit = window.__SUIBIAN_BETA_DAILY_LIMIT__ ?? 1
      const id = localStorage.getItem(demoKey + 'current') || this.guestId
      this.account = read<Account>(demoKey + id) ?? createAccount(this.guestId)
      const savedPrice = localStorage.getItem(priceKey)
      if (savedPrice === '690' || savedPrice === '990') this.setAdminPrices({ weeklyCents: Number(savedPrice) })
    }
  }

  setDemoPrice(cents: 690 | 990) {
    if (this.mode !== 'demo') return
    localStorage.setItem(priceKey, String(cents))
    this.setAdminPrices({ weeklyCents: cents })
  }

  private accept({ account, weeklyPriceCents, config, icpBeian, betaFree, betaDailyReportLimit }: Snapshot) {
    if (!account?.id) throw new Error('没有读到账号记录，请重新连接。')
    if (config) this.liveAdmin = { ...this.liveAdmin, ...config }
    this.icpBeian = (icpBeian ?? config?.icpBeian ?? this.icpBeian).trim()
    this.betaFree = betaFree ?? config?.betaFree ?? this.betaFree
    this.betaDailyReportLimit = betaDailyReportLimit ?? config?.betaDailyReportLimit ?? this.betaDailyReportLimit
    if (this.mode === 'live' && weeklyPriceCents) {
      this.liveAdmin = { ...this.liveAdmin, prices: { ...this.liveAdmin.prices, weeklyCents: weeklyPriceCents } }
    }
    this.account = account
  }

  async adminLogin(username: string, password: string) {
    const response = await this.request<{ token: string }>('admin/login', { username, password })
    this.adminToken = response.token
    await this.refreshAdmin()
  }

  async refreshAdmin() {
    const result = await this.request<{ config: V3AdminConfig }>('admin/state')
    this.liveAdmin = result.config
    this.adminReady = true
    return result.config
  }

  async updateAdminConfig(config: V3AdminConfig) {
    if (this.mode !== 'live' || !this.adminReady) throw new Error('请先登录管理后台。')
    const task = this.adminQueue.then(async () => {
      const { invites, ...settings } = config
      const result = await this.request<{ config: V3AdminConfig }>('admin/config', {
        ...settings, revision: this.liveAdmin.revision ?? 0,
      }, 'PUT')
      this.liveAdmin = result.config
      return result.config
    })
    this.adminQueue = task.then(() => undefined, () => undefined)
    return task
  }

  async createAdminInvites(input: InviteInput): Promise<InviteCode[]> {
    return this.changeInvites('admin/invites', input)
  }

  async revokeAdminInvite(code: string): Promise<InviteCode[]> {
    return this.changeInvites('admin/invites/revoke', { code })
  }

  private async changeInvites(path: string, input: InviteInput): Promise<InviteCode[]> {
    if (this.mode === 'live') {
      if (!this.adminReady) throw new Error('请先登录管理后台。')
      const { invites } = await this.request<{ invites: InviteCode[] }>(path, input)
      this.liveAdmin = { ...this.liveAdmin, invites }
      return invites
    }
    if (this.mode !== 'demo') throw new Error('请先连接服务。')
    const config = this.adminConfig
    const records = Object.fromEntries((config.invites ?? []).map(item => [item.code, item]))
    const now = Date.now()
    const revoke = path === 'admin/invites/revoke'
    let detail: string
    if (revoke) {
      const code = input.code?.trim().toUpperCase() ?? ''
      if (!records[code]) throw new Error('邀请码不存在，请核对后再试。')
      records[code].revoked = true
      detail = code
    } else {
      detail = createInvites(records, input, now).join('、')
    }
    const invites = Object.values(records).sort((a, b) => b.createdAt - a.createdAt)
    saveAdminConfig(addAudit({ ...config, invites }, '内测', revoke ? '作废邀请码' : '生成邀请码', detail, now))
    return invites
  }

  async updateAdminContent(body: object) {
    if (this.mode !== 'live' || !this.adminReady) throw new Error('请先登录管理后台。')
    const task = this.adminQueue.then(async () => {
      await this.request('admin/content', body)
      return this.refreshAdmin()
    })
    this.adminQueue = task.then(() => undefined, () => undefined)
    return task
  }

  async adminGrant(body: object): Promise<{ account: Account }> {
    if (this.mode !== 'live' || !this.adminReady) throw new Error('请先登录管理后台。')
    return this.request('admin/grant', body)
  }

  async adminLogout() {
    if (this.mode === 'live' && this.adminReady) await this.request('admin/logout', {})
    this.adminReady = false
    this.adminToken = ''
  }

  async recordScienceClick(id: string) {
    if (this.mode === 'live') return this.request('links/click', { id })
    const next = recordScienceClick(this.adminConfig, id)
    saveAdminConfig(next)
    return next
  }

  async register(username: string, password: string) {
    if (this.mode !== 'live') throw new Error('本机体验不需要注册。')
    const result = await this.request<Snapshot & { guestId?: string }>('auth/register', { username, password })
    this.accept(result)
    if (result.guestId) this.guestId = result.guestId
  }

  private save(user: Account) {
    if (this.mode !== 'demo') throw new Error('请先连接服务。')
    write(demoKey + user.id, user)
    this.account = user
  }

  async login(data: Login) {
    if (this.mode === 'live') {
      await this.syncSessions()
      if (data.method === 'wechat') {
        const code = await new Promise<string>((resolve, reject) => {
          if (!window.wx?.login) return reject(new Error('请在微信小程序中使用微信快捷登录。'))
          window.wx.login({
            success: result => result.code ? resolve(result.code) : reject(new Error('微信没有返回登录编号。')),
            fail: () => reject(new Error('微信登录没成功，请重试。')),
          })
        })
        const result = await this.request<Snapshot>('auth/wechat', { code })
        this.accept(result)
        return
      }
      const path = data.action === 'register' ? 'auth/register' : 'auth/login'
      const result = await this.request<Snapshot & { loginUrl?: string; guestId?: string }>(path, data)
      if (result.loginUrl) {
        location.assign(safeLink(result.loginUrl))
        return
      }
      this.accept(result)
      if (result.guestId) this.guestId = result.guestId
      return
    }
    const name = data.method === 'wechat' ? '演示微信用户' : data.username.trim()
    const key = demoKey + 'login.' + data.method + '.' + name
    const stored = read<{ id: string; verifier?: string }>(key)
    const id = stored?.id ?? newId('user')
    const verifier = data.method === 'password' ? await passwordCheck(data.password, id) : undefined
    if (stored && stored.verifier !== verifier) throw new Error('密码不对，请再试一次。')
    const user = read<Account>(demoKey + id) ?? createAccount(id, name)
    this.save(mergeGuest(user, this.account))
    write(key, { id, verifier })
    localStorage.setItem(demoKey + 'current', id)
    localStorage.removeItem(demoKey + this.guestId)
  }

  async requestDeletion() {
    await this.request('account/deletion-request', {})
  }

  async clearLocalRecords() {
    for (const storage of [localStorage, sessionStorage]) {
      for (const key of Object.keys(storage)) {
        if (key.startsWith('suibian.')) storage.removeItem(key)
      }
    }
    if (this.mode === 'live') await this.request('logout?clear=1', {})
  }

  async logout() {
    if (this.mode === 'live') {
      const result = await this.request<{ guestId?: string }>('logout', {})
      if (result.guestId) this.guestId = result.guestId
    }
    else localStorage.removeItem(demoKey + 'current')
    if (this.mode !== 'live') this.guestId = newId('guest')
    localStorage.setItem(guestKey, this.guestId)
    this.account = createAccount(this.guestId)
    this.pending = undefined
    if (this.mode === 'live') await this.connect()
  }

  // 先存好整份免费结果。中途断网时，下次连接按记录编号补交，不重复扣券。
  private get queueKey() {
    return this.liveKey + 'sessions.' + this.account.id
  }

  private async syncSessions() {
    const key = this.queueKey
    const queue = read<V3SessionRecord[]>(key) ?? []
    if (!queue.length) return
    this.account = { ...this.account, assessments: [
      ...queue.filter(s => !this.account.assessments.some(a => a.id === s.id)),
      ...this.account.assessments,
    ] }
    const snapshot = await this.request<Snapshot>('assessments', { sessions: queue })
    this.accept(snapshot)
    localStorage.removeItem(key)
  }

  recordAssessmentStart() {
    if (this.mode !== 'live') return
    void this.request('assessments/start', {}).catch(() => {
      // 统计失败不打断答题，提交成绩时会补记开测。
    })
  }

  async record(session: V3SessionRecord) {
    session.channel ??= this.channel
    if (this.mode === 'demo') return this.save(completeAssessment(this.account, session))
    write(this.queueKey, [session, ...(read<V3SessionRecord[]>(this.queueKey) ?? [])])
    await this.syncSessions()
  }

  private async change(path: string, data: object, update: (user: Account) => Account) {
    if (this.mode === 'demo') return this.save(update(this.account))
    this.accept(await this.request<Snapshot>(path, data))
  }

  checkIn() {
    return this.change('check-in', {}, signIn)
  }

  train(activity: Activity, study?: StudyRow) {
    return this.change('training', { activity, study },
      user => finishTraining(user, activity, study?.at, study))
  }

  async evaluateEnduranceRecall(input: RecallInput): Promise<RecallFeedback> {
    if (this.mode === 'demo' || (this.mode !== 'live' && this.aiLimitReached)) return evaluateRecall(input)
    const feedback = await this.request<RecallFeedback>('ai/endurance-check', {
      ...input, prompt: '03', systemPrompt: this.adminConfig.prompts.endurance,
    })
    if (!feedback.caught_well || !feedback.missed_condition || !feedback.next_cue) {
      throw new Error('复述反馈没收全，请再试一次。')
    }
    // 只返回三句点评的服务版本，用相同的条件表计算图上的完整率。
    const score = feedback.conditionScore
    return {
      ...feedback,
      conditionScore: Number.isFinite(score) && score >= 0 && score <= 100
        ? score : evaluateRecall(input).conditionScore,
    }
  }

  async generateWeeklyReview(days: WeekDay[]): Promise<WeeklyReview> {
    if (this.mode === 'demo' || (this.mode !== 'live' && this.aiLimitReached)) return reviewWeek(days)
    const result = await this.request<WeeklyReview>('ai/weekly-review', {
      prompt: '04', systemPrompt: this.adminConfig.prompts.weeklyReview, days,
    })
    if (!result.highlight || !result.next_tweak) throw new Error('小结没收全，请再试一次。')
    return result
  }

  buy(item: Item) {
    return this.change('shop/redeem', { item }, user => redeem(user, item))
  }

  useSkin(theme: Account['theme']) {
    return this.change('theme', { theme }, user => {
      if (theme !== 'cream' && !user.skins.includes(theme)) throw new Error('请先兑换这款皮肤。')
      return { ...user, theme }
    })
  }

  saveProfile(profile: Profile) {
    return this.change('profile', profile, user => ({ ...user, profile }))
  }

  async unlockBetaReport(sessionId: string, code?: string): Promise<void> {
    if (!this.betaFree) throw new Error('当前未开启免费内测解锁。')
    if (this.mode === 'live') {
      await this.syncSessions()
      const result = await this.request<Snapshot>('beta/unlock', { sessionId, code })
      this.accept(result)
      return
    }
    if (this.mode !== 'demo') throw new Error('请先连接服务。')
    const account = structuredClone(this.account)
    const config = this.adminConfig
    const records = Object.fromEntries((config.invites ?? []).map(item => [item.code, item]))
    unlockBetaSession(account, records, sessionId, this.betaDailyReportLimit, Date.now(), code)
    if (code !== undefined) saveAdminConfig(config)
    this.save(account)
  }

  async report(session: V3SessionRecord, tier: PlanId): Promise<DetailedReport> {
    if (this.betaFree) {
      if (this.mode === 'demo' && !isBetaReportUnlocked(this.account, session.id)) {
        throw new Error('请先使用今日免费额度或邀请码解锁本次 AI 详细报告。')
      }
      tier = 'weekly'
    }
    if (this.mode === 'demo' || (this.mode !== 'live' && this.aiLimitReached)) return generateGroundedAiReport(session, tier)
    return this.request('reports', {
      sessionId: session.id,
      tier,
      systemPrompt: this.adminConfig.prompts[tier === 'single' ? 'single' : 'weekly'],
    })
  }

  private get aiLimitReached() {
    return aiBudgetReached(this.adminConfig)
  }

  async createPaymentOrder(input: OrderRequest): Promise<Cashier> {
    if (this.betaFree) throw new Error('当前处于免费内测期间，暂不开放付费购买。')
    const { planId, sessionId = '', upgradeFromOrderId } = input
    const { amountCents, upgradeFromOrderId: source } = quotePlan(
      this.account, planId, sessionId, this.weeklyPriceCents, Date.now(), this.prices,
    )
    if (upgradeFromOrderId !== source) throw new Error('抵扣金额有变，请重新选卡。')
    if (this.mode === 'demo') return { ...input, id: newId('order'), amountCents, demo: true }
    if (this.mode !== 'live' || !this.account.name) throw new Error('请先登录。')
    await this.syncSessions()
    const order = await this.request<Cashier>('orders', input)
    if (!order.id || order.amountCents !== amountCents) throw new Error('订单金额有变，请刷新后确认新价格。')
    this.pending = { ...input, ...order, demo: false }
    write(this.liveKey + 'pending.' + this.account.id, this.pending)
    return this.pending
  }

  async confirmPayment(order: Cashier) {
    if (this.betaFree && (order.demo || order.mode === 'mock')) {
      throw new Error('当前处于免费内测期间，暂不开放付费购买。')
    }
    if (this.mode === 'demo' && order.demo) {
      const next = payDemoOrder(this.account, order.planId, order.sessionId ?? '', this.weeklyPriceCents,
        Date.now(), order.provider, order.id, this.prices)
      if (next.orders.at(-1)?.paidCents !== order.amountCents) throw new Error('价格已变，请重新下单。')
      this.save(next)
      return
    }
    if (this.mode === 'live' && order.mode === 'mock') {
      const result = await this.request<Snapshot & { status: string }>('pay/confirm-mock', { orderId: order.id })
      if (result.status !== 'paid') throw new Error('模拟订单还没有确认。')
      this.accept(result)
      localStorage.removeItem(this.liveKey + 'pending.' + this.account.id)
      this.pending = undefined
      return
    }
    // 正式订单只认服务端查到的付款结果，返回页面本身不代表付款成功。
    const result = await this.request<Snapshot & { status: string }>('orders/' + encodeURIComponent(order.id))
    if (result.status !== 'paid' || !result.account?.orders.some(o => o.id === order.id)) {
      throw new Error('还没收到付款结果。付过款的话，稍后再查一次就好。')
    }
    this.accept(result)
    localStorage.removeItem(this.liveKey + 'pending.' + this.account.id)
    this.pending = undefined
  }
}

export function safeLink(value: string) {
  const url = new URL(value, location.href)
  if (url.protocol !== 'https:' && url.origin !== location.origin) throw new Error('收银台地址不可用。')
  return url.href
}
