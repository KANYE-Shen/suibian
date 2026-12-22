import {
  completeAssessment, createAccount, finishTraining, mergeGuest, newId, payDemoOrder,
  quotePlan, redeem, signIn, type Account, type Activity, type Item, type PlanId,
  type Profile, type Provider,
} from './commerce.ts'
import type { V3SessionRecord } from './v3Scoring.ts'
import { generateGroundedAiReport, type DetailedReport } from './v3Analysis.ts'
import {
  evaluateRecall, reviewWeek, type RecallInput, type RecallFeedback,
  type StudyRow, type WeekDay, type WeeklyReview,
} from './v3Training.ts'
import { aiBudgetReached, loadAdminConfig, saveAdminConfig, type PlanPrices } from './v3AdminData.ts'

export { generateGroundedAiReport }

declare global {
  interface Window {
    __SUIBIAN_API_BASE__?: string
  }
}

type Login = { method: 'wechat' } | { method: 'password'; username: string; password: string }
type OrderRequest = {
  planId: PlanId
  provider: Provider
  sessionId?: string
  upgradeFromOrderId?: string
}

export type Cashier = OrderRequest & {
  id: string
  amountCents: number
  demo?: boolean
  payUrl?: string
  qrImage?: string
  miniProgram?: { path: string; appId?: string }
}

type Snapshot = { account: Account; weeklyPriceCents?: number }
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

export class ApiClient {
  base = (window.__SUIBIAN_API_BASE__ || localStorage.getItem('suibian.apiBase') || '').replace(/\/+$/, '')
  private liveKey = prefix + 'live.' + this.base + '.'
  private guestId = localStorage.getItem(guestKey) || newId('guest')
  account = createAccount(this.guestId)
  mode: 'loading' | 'demo' | 'live' = 'loading'
  pending?: Cashier

  get adminConfig() {
    return loadAdminConfig()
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
    saveAdminConfig({ ...current, prices })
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

  private async request<T>(path: string, body?: unknown): Promise<T> {
    const res = await fetch(this.base + '/api/v3/' + path, {
      credentials: 'include',
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'X-Guest-Id': this.guestId,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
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
      this.accept(await this.request<Snapshot>('account'))
      this.pending = read<Cashier>(this.liveKey + 'pending.' + this.account.id)
      await this.syncSessions()
    } else {
      this.mode = 'demo'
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

  private accept({ account, weeklyPriceCents }: Snapshot) {
    if (!account?.id) throw new Error('没有读到账号记录，请重新连接。')
    if (weeklyPriceCents === 690 || weeklyPriceCents === 990) this.setAdminPrices({ weeklyCents: weeklyPriceCents })
    this.account = account
  }

  private save(user: Account) {
    if (this.mode !== 'demo') throw new Error('请先连接服务。')
    write(demoKey + user.id, user)
    this.account = user
  }

  async login(data: Login) {
    if (this.mode === 'live') {
      await this.syncSessions()
      const result = await this.request<Snapshot & { loginUrl?: string }>('login', {
        ...data, guestId: this.guestId, returnUrl: location.href,
      })
      if (result.loginUrl) {
        location.assign(safeLink(result.loginUrl))
        return
      }
      this.accept(result)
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

  async logout() {
    if (this.mode === 'live') await this.request('logout', {})
    else localStorage.removeItem(demoKey + 'current')
    this.guestId = newId('guest')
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

  async record(session: V3SessionRecord) {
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
    if (this.mode === 'demo' || this.aiLimitReached) return evaluateRecall(input)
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
    if (this.mode === 'demo' || this.aiLimitReached) return reviewWeek(days)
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

  async report(session: V3SessionRecord, tier: PlanId): Promise<DetailedReport> {
    if (this.mode === 'demo' || this.aiLimitReached) return generateGroundedAiReport(session, tier)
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
    if (this.mode === 'demo' && order.demo) {
      const next = payDemoOrder(this.account, order.planId, order.sessionId ?? '', this.weeklyPriceCents,
        Date.now(), order.provider, order.id, this.prices)
      if (next.orders.at(-1)?.paidCents !== order.amountCents) throw new Error('价格已变，请重新下单。')
      this.save(next)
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
