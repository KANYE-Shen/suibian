import { useEffect, useMemo, useState } from 'react'
import { Download, Share2, ShoppingBag, UserRound, X, ArrowRight, Coins, ClipboardList, Dumbbell, FileText, LockKeyhole } from 'lucide-react'
import {
  activePass, createAccount, dailyAccess, localDay, money, payDemoOrder, plans, quotePlan,
  type PlanId, type Profile, type Pack,
} from './commerce.ts'
import { ApiClient, safeLink, type Cashier } from './apiClient.ts'
import { BeanShopModal } from './BeanShopModal.tsx'
import { instructions, V3Assessment, V3SingleTaskTraining } from './V3Assessment.tsx'
import { V3ReportView } from './V3ReportView.tsx'
import { V3TrainingView } from './V3TrainingView.tsx'
import { titles, generateTrials, type TaskId } from './v3Tasks.ts'
import { createSessionRecord, scoreV3Task, type V3SessionRecord } from './v3Scoring.ts'
import { AdminConsole } from './AdminConsole.tsx'
import { V3HomepageSections } from './V3CuratedLinks.tsx'
import { V3DemoSwitcher } from './V3DemoSwitcher.tsx'

declare global {
  interface Window {
    wx?: {
      login?: (options: {
        success: (result: { code?: string }) => void
        fail: () => void
      }) => void
      miniProgram?: {
        navigateTo(options: { url: string; success?: () => void; fail?: () => void }): void
      }
    }
    __SUIBIAN_PROD__?: boolean
  }
}

function useApi() {
  const api = useMemo(() => new ApiClient(), [])
  const [, render] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api.connect().then(() => active && render(n => n + 1)).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : '连接没成功，请刷新再试。')
    })
    return () => { active = false }
  }, [api])
  async function configureBase(value: string) {
    setError('')
    try {
      await api.setApiBase(value)
      render(n => n + 1)
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : '连接没成功，请检查地址。'
      setError(message)
      throw reason
    }
  }
  return { api, ready: api.mode !== 'loading', error, refresh: () => render(n => n + 1), configureBase }
}

async function makeShareCard(name = '', age = '', role = '', mbti = '', session?: V3SessionRecord) {
  await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1440
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('这台设备不能生成分享卡。')
  ctx.fillStyle = '#f4efde'
  ctx.fillRect(0, 0, 1080, 1440)
  ctx.fillStyle = '#fffefa'
  ctx.fillRect(72, 72, 936, 1296)
  ctx.fillStyle = '#236f60'
  ctx.fillRect(72, 72, 16, 1296)
  ctx.fillStyle = '#d5a641'
  ctx.beginPath()
  ctx.arc(865, 195, 58, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#26372f'
  ctx.textBaseline = 'top'
  ctx.font = '600 34px system-ui, sans-serif'
  ctx.fillText('一刻专注 · 六项小测试', 132, 146)
  ctx.font = '600 48px system-ui, sans-serif'
  ctx.fillText('不拼总分，看看每一项', 132, 286)
  ctx.font = '400 34px system-ui, sans-serif'
  ctx.fillStyle = '#53655a'
  ctx.fillText('哪儿顺手，哪儿值得再练练', 132, 362)
  ctx.fillStyle = '#236f60'
  ctx.font = '500 28px system-ui, sans-serif'
  const lines = ['来自' + (name || '我的') + '的实际练习记录', [age, role, mbti].filter(Boolean).join(' · ')].filter(Boolean)
  lines.forEach((line, index) => ctx.fillText(line, 132, 470 + index * 54))
  ctx.strokeStyle = '#d8ddd0'
  ctx.beginPath()
  ctx.moveTo(132, 600)
  ctx.lineTo(948, 600)
  ctx.stroke()
  if (session) {
    const rows = [...session.results.filter(row => !row.skipped)].sort((a, b) => a.friction - b.friction)
    const selected = [...rows.slice(0, 3), ...rows.slice(-2)]
      .filter((row, index, all) => all.findIndex(other => other.id === row.id) === index)
    ctx.fillStyle = '#58665d'
    ctx.font = '500 27px system-ui, sans-serif'
    selected.forEach((row, index) => {
      ctx.fillText(titles[row.id] + '  ·  答对 ' + row.hits + ' / ' + row.total, 132, 690 + index * 72, 800)
    })
  }
  ctx.fillStyle = '#236f60'
  ctx.font = '500 25px system-ui, sans-serif'
  ctx.fillText('一刻专注', 132, 1260)
  return canvas.toDataURL('image/png')
}

function ShareSheet({ api, session, close, done }: {
  api: ApiClient
  session: V3SessionRecord
  close: () => void
  done: (image: string) => void
}) {
  const [age, setAge] = useState('')
  const [role, setRole] = useState('')
  const [mbti, setMbti] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function save() {
    if (!age && !role) return
    setBusy(true)
    try {
      await api.saveProfile({ age, role, mbti } as Profile)
      const image = await makeShareCard(api.account.name, age, role, mbti, session)
      localStorage.setItem('suibian.v3.shareSkip', '1')
      done(image)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '分享卡没做好，请再试一次。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="v3-sheet-scrim" onMouseDown={e => e.target === e.currentTarget && close()}>
      <section className="v3-share-sheet" role="dialog" aria-modal="true" aria-label="专注分享卡">
        <header><h2>顺手勾两项，领你的专注分享长图</h2><button aria-label="关闭" onClick={close}><X /></button></header>
        <p>选填，不填也可以直接跳过。</p>
        <label>年龄段
          <select value={age} onChange={e => setAge(e.target.value)}>
            <option value="">不填写</option>
            {['18岁以下', '18-24岁学生', '25-32岁上班族', '33-45岁', '45岁以上'].map(x => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label>平时身份
          <select value={role} onChange={e => setRole(e.target.value)}>
            <option value="">不填写</option>
            {['上班族', '考研考公备考', '在校学生', '自由职业', '家长带练'].map(x => <option key={x}>{x}</option>)}
          </select>
        </label>
        <label>MBTI（选填）
          <select value={mbti} onChange={e => setMbti(e.target.value)}>
            <option value="">不填写</option>
            {'ISTJ ISFJ INFJ INTJ ISTP ISFP INFP INTP ESTP ESFP ENFP ENTP ESTJ ESFJ ENFJ ENTJ'.split(' ').map(x => <option key={x}>{x}</option>)}
          </select>
        </label>
        {message && <p role="alert">{message}</p>}
        <button className="v3-primary" disabled={busy || (!age && !role)} onClick={save}>做好分享卡并下载</button>
        <button className="v3-link" onClick={close}>先跳过</button>
      </section>
    </div>
  )
}

function LoginSheet({ api, close, changed }: {
  api: ApiClient
  close: () => void
  changed: () => void
}) {
  const [mode, setMode] = useState<'choose' | 'login' | 'register'>('choose')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function login(data: { method: 'wechat' } | {
    method: 'password'
    username: string
    password: string
    action?: 'login' | 'register'
  }) {
    setBusy(true)
    try {
      await api.login(data)
      changed()
      close()
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : '登录没成功，请再试一次。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="v3-sheet-scrim" onMouseDown={e => e.target === e.currentTarget && close()}>
      <section className="v3-login-sheet" role="dialog" aria-modal="true" aria-label="登录并保存记录">
        <header><h2><UserRound />先保存这次记录</h2><button aria-label="关闭" onClick={close}><X /></button></header>
        <p>测过的题、订单和能量豆会一起带到账号里。</p>
        {mode === 'choose' ? (
          <>
            <button className="v3-primary" disabled={busy} onClick={() => login({ method: 'wechat' })}>
              {api.mode === 'demo' ? '微信快捷登录（演示）' : '微信一键快捷登录'}
            </button>
            <button onClick={() => setMode('login')}>已有账号登录</button>
            <button onClick={() => setMode('register')}>创建新账号</button>
            {api.mode === 'demo' && <button className="v3-link" onClick={close}>暂不绑号，先在本机体验</button>}
          </>
        ) : (
          <form onSubmit={e => {
            e.preventDefault()
            login({ method: 'password', username: name.trim(), password, action: mode })
          }}>
            <label>用户名<input required minLength={2} autoComplete="username" value={name} onChange={e => setName(e.target.value)} /></label>
            <label>密码<input required minLength={8} autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
            <button className="v3-primary" disabled={busy}>{mode === 'register' ? '创建账号并带走本机记录' : '登录并带走本机记录'}</button>
            <button type="button" className="v3-link" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>
              {mode === 'login' ? '第一次来？创建账号' : '已经有账号？去登录'}
            </button>
          </form>
        )}
        {message && <p role="alert">{message}</p>}
      </section>
    </div>
  )
}

function CheckoutSheet({ api, order, close, paid }: {
  api: ApiClient
  order: Cashier
  close: () => void
  paid: () => void
}) {
  const [message, setMessage] = useState('')
  const [polling, setPolling] = useState(false)
  function openPayment() {
    if (order.payUrl) {
      window.location.assign(safeLink(order.payUrl))
      return
    }
    if (order.miniProgram) {
      const path = order.miniProgram.path
      if (!path.startsWith('/') || path.startsWith('//')) {
        setMessage('收银台地址不可用，请重新下单。')
        return
      }
      const miniProgram = window.wx?.miniProgram
      if (miniProgram) {
        miniProgram.navigateTo({
          url: path,
          fail: () => setMessage('没有打开微信付款页，请回到小程序重试。'),
        })
      } else {
        setMessage('请在微信小程序内重新打开付款页：' + path)
      }
      return
    }
    setMessage('这是演示收银台，不会扣款。确认后只写入本机演示记录。')
  }
  async function confirm() {
    try {
      setPolling(true)
      await api.confirmPayment(order)
      paid()
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '还没收到付款结果，请稍后再查一次。')
    } finally {
      setPolling(false)
    }
  }
  return (
    <div className="v3-sheet-scrim">
      <section className="v3-login-sheet" role="dialog" aria-modal="true" aria-label="确认付款">
        <header><h2>确认这笔订单</h2><button aria-label="关闭" onClick={close}><X /></button></header>
        <p>{order.planId === 'single' ? '解锁本次详细分析' : plans[order.planId].name}</p>
        <strong>{money(order.amountCents)}</strong>
        <p>支付方式：{order.provider === 'wechat_official' ? '微信官方支付' : '虎皮椒 / PayJS 聚合支付'}</p>
        {order.qrImage && <img className="v3-qr" src={order.qrImage} alt="收银台付款码" />}
        <button className="v3-primary" onClick={openPayment}>
          {order.demo || order.mode === 'mock' ? '打开模拟收银台' : '打开微信收银台'}
        </button>
        <button disabled={polling} onClick={confirm}>{polling ? '正在查询…' : '我已完成付款，查看结果'}</button>
        {message && <p role="status">{message}</p>}
      </section>
    </div>
  )
}

export function V3App() {
  const { api, ready, error, refresh, configureBase } = useApi()
  const [sessionId, setSessionId] = useState('')
  const [shopOpen, setShopOpen] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [checkout, setCheckout] = useState<Cashier>()
  const [reportSession, setReportSession] = useState<V3SessionRecord>()
  const [profileOpen, setProfileOpen] = useState(false)
  const [shareImage, setShareImage] = useState('')
  const [shareAsk, setShareAsk] = useState(false)
  const [message, setMessage] = useState('')
  const [running, setRunning] = useState<TaskId>()
  const [walletPlan, setWalletPlan] = useState<PlanId>()
  const [clock, setClock] = useState(Date.now())
  const [showSaved, setShowSaved] = useState(true)
  const [tab, setTab] = useState<'assessment' | 'training' | 'report' | 'admin'>('assessment')
  const [adminUnlocked, setAdminUnlocked] = useState(() => sessionStorage.getItem('suibian.v3.adminUnlocked') === '1')
  const [adminGate, setAdminGate] = useState(false)
  const [adminName, setAdminName] = useState('admin')
  const [adminPassword, setAdminPassword] = useState('')
  const [adminError, setAdminError] = useState('')
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 640px)').matches)
  const [miniOverride, setMiniOverride] = useState<boolean | undefined>(() =>
    new URLSearchParams(location.search).get('mode') === 'miniapp' ? true : undefined,
  )
  const miniApp = miniOverride ?? narrow
  const sync = () => {
    setClock(Date.now())
    refresh()
  }
  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 60000)
    return () => window.clearInterval(timer)
  }, [])
  useEffect(() => {
    const query = window.matchMedia('(max-width: 640px)')
    const update = () => setNarrow(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    if (miniApp) document.documentElement.dataset.miniapp = 'true'
    else delete document.documentElement.dataset.miniapp
    document.documentElement.dataset.inputMethod = miniApp ? 'touch' : 'keyboard'
  }, [miniApp])
  useEffect(() => {
    document.documentElement.dataset.theme = api.account.theme
  }, [api.account.theme, ready])
  useEffect(() => {
    if (!ready || api.mode !== 'live' || api.adminAuthenticated || !adminUnlocked) return
    sessionStorage.removeItem('suibian.v3.adminUnlocked')
    setAdminUnlocked(false)
    if (tab === 'admin') setTab('assessment')
  }, [api, api.mode, api.adminAuthenticated, ready, adminUnlocked, tab])
  useEffect(() => {
    if (api.mode !== 'live' || !loggedIn || !ready) return
    const raw = sessionStorage.getItem('suibian.v3.resumeCheckout')
    if (!raw) return
    try {
      const saved = JSON.parse(raw) as { planId: PlanId; sessionId: string }
      const record = api.account.assessments.find(item => item.id === saved.sessionId)
      if (!record) return
      sessionStorage.removeItem('suibian.v3.resumeCheckout')
      setReportSession(record)
      const quote = quotePlan(api.account, saved.planId, record.id, api.weeklyPriceCents, Date.now(), api.prices)
      api.createPaymentOrder({
        planId: saved.planId,
        provider: 'wechat_official',
        sessionId: record.id,
        upgradeFromOrderId: quote.upgradeFromOrderId,
      }).then(setCheckout).catch(reason => setMessage(reason instanceof Error ? reason.message : '订单没创建好，请再试一次。'))
    } catch {
      sessionStorage.removeItem('suibian.v3.resumeCheckout')
    }
  }, [api, ready])
  useEffect(() => {
    if (sessionId || reportSession || !ready) return
    const id = new URLSearchParams(location.search).get('report')
    const saved = api.account.assessments.find(s => s.id === id) ?? api.account.assessments[0]
    if (saved) {
      setReportSession(saved)
      if (new URLSearchParams(location.search).has('report')) setTab('report')
    }
  }, [api, ready, sessionId, reportSession])
  const loggedIn = !api.account.id.startsWith('guest_')
  const tools = (
    <div className="v3-account-tools">
      <button title="查看签到和兑换" aria-label="查看专注能量豆" onClick={() => setShopOpen(true)}>
        <ShoppingBag />{api.account.beans} 豆
      </button>
      <button title="登录保存记录" onClick={() => setLoginOpen(true)}>
        <UserRound />{loggedIn ? api.account.name : '登录保存记录'}
      </button>
    </div>
  )
  if (error) return <main className="v3 v3-fault"><h1>暂时连不上账号记录</h1><p>{error}</p><button onClick={() => location.reload()}>重新打开</button></main>
  if (!ready) return <main className="v3"><p role="status">正在准备记录…</p></main>

  function purchase(plan: PlanId) {
    if (!reportSession) return
    setWalletPlan(plan)
    if (!loggedIn) {
      if (api.mode === 'live') {
        sessionStorage.setItem('suibian.v3.resumeCheckout', JSON.stringify({
          planId: plan,
          sessionId: reportSession.id,
        }))
      }
      setLoginOpen(true)
      return
    }
    const quote = quotePlan(api.account, plan, reportSession.id, api.weeklyPriceCents, Date.now(), api.prices)
    api.createPaymentOrder({
      planId: plan,
      provider: 'wechat_official',
      sessionId: reportSession.id,
      upgradeFromOrderId: quote.upgradeFromOrderId,
    }).then(setCheckout).catch(reason => setMessage(reason instanceof Error ? reason.message : '订单没创建好，请再试一次。'))
  }

  function upgradeTraining() {
    const sessionId = api.account.assessments[0]?.id ?? ''
    const quote = quotePlan(api.account, 'weekly', sessionId, api.weeklyPriceCents, Date.now(), api.prices)
    const order = {
      planId: 'weekly' as const,
      provider: 'wechat_official' as const,
      sessionId,
      upgradeFromOrderId: quote.upgradeFromOrderId,
    }
    if (!loggedIn) {
      setWalletPlan('weekly')
      setLoginOpen(true)
      return
    }
    api.createPaymentOrder(order)
      .then(setCheckout)
      .catch(reason => setMessage(reason instanceof Error ? reason.message : '订单没创建好，请再试一次。'))
  }

  function dismissLogin() {
    setLoginOpen(false)
    if (!walletPlan || api.mode !== 'demo') return
    const plan = walletPlan
    setWalletPlan(undefined)
    const sessionId = reportSession?.id ?? api.account.assessments[0]?.id ?? ''
    const quote = quotePlan(api.account, plan, sessionId, api.weeklyPriceCents, Date.now(), api.prices)
    api.createPaymentOrder({
      planId: plan,
      provider: 'wechat_official',
      sessionId,
      upgradeFromOrderId: quote.upgradeFromOrderId,
    }).then(setCheckout).catch(reason => setMessage(reason instanceof Error ? reason.message : '订单没创建好，请再试一次。'))
  }

  function afterLogin() {
    sync()
    setLoginOpen(false)
    if (!walletPlan) return
    const plan = walletPlan
    setWalletPlan(undefined)
    void (async () => {
      const sessionId = reportSession?.id ?? api.account.assessments[0]?.id ?? ''
      const quote = quotePlan(api.account, plan, sessionId, api.weeklyPriceCents, Date.now(), api.prices)
      const order = await api.createPaymentOrder({
        planId: plan, provider: 'wechat_official', sessionId,
        upgradeFromOrderId: quote.upgradeFromOrderId,
      })
      setCheckout(order)
    })().catch(reason => setMessage(reason instanceof Error ? reason.message : '订单没创建好，请再试一次。'))
  }

  async function completed(session: V3SessionRecord) {
    try {
      await api.record(session)
      sync()
      setSessionId(session.id)
      setReportSession(session)
      setTab('report')
      window.scrollTo(0, 0)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '这次记录没存上，请检查账号状态。')
    }
  }

  function canStart() {
    const access = dailyAccess(api.account)
    if (access === 'blocked') {
      setMessage('今天已测过一次。可以每天免费测一次，或去兑换一张重测券。')
      setShopOpen(true)
      return false
    }
    return true
  }

  function share() {
    if (localStorage.getItem('suibian.v3.shareSkip') === '1') {
      makeShareCard(api.account.name, api.account.profile?.age, api.account.profile?.role, api.account.profile?.mbti, reportSession)
        .then(setShareImage).catch(() => setMessage('分享卡没有做好，请再试一次。'))
    } else setProfileOpen(true)
  }

  function unlockAdmin() {
    if (api.mode === 'live') {
      setAdminGate(true)
      return
    }
    sessionStorage.setItem('suibian.v3.adminUnlocked', '1')
    setAdminUnlocked(true)
    setAdminGate(false)
    setTab('admin')
    window.scrollTo(0, 0)
  }

  async function submitAdminLogin(event: React.FormEvent) {
    event.preventDefault()
    try {
      if (api.mode === 'live') {
        await api.adminLogin(adminName.trim(), adminPassword)
      } else if (adminName.trim() !== 'admin' || adminPassword !== 'admin') {
        throw new Error('账号或密码不对。')
      }
      sessionStorage.setItem('suibian.v3.adminUnlocked', '1')
      setAdminUnlocked(true)
      setAdminGate(false)
      setAdminError('')
      setTab('admin')
      window.scrollTo(0, 0)
      setAdminPassword('')
    } catch (error) {
      setAdminError(error instanceof Error ? error.message : '管理员账号或密码不对。')
    }
  }

  function demoRecord() {
    const ids: TaskId[] = ['sart', 'flanker', 'search', 'corsi', 'unravel', 'reading']
    const results = ids.map((id, taskIndex) => {
      const trials = generateTrials(id)
      const answers = trials.map((trial, index) => ({
        value: index % 9 === taskIndex % 9 && trial.correct ? '' : trial.correct,
        ms: 360 + (index * 37) % 640,
        inputMethod: index % 3 ? 'keyboard' as const : 'touch' as const,
      }))
      return scoreV3Task(id, trials, answers)
    })
    const now = Date.now()
    return {
      ...createSessionRecord({
        results,
        inputMethod: 'touch',
        preSurvey: { sleep: '一般般', shortVideo: '每天 1 小时内', speed: '偶尔开 1.25–1.5x' },
        startedAt: now - 390000,
        completedAt: now,
      }),
      focusLosses: 2,
    }
  }

  function generateDemoReport() {
    const record = demoRecord()
    if (api.mode === 'demo') {
      api.setDemoAccount({ ...api.account, assessments: [record, ...api.account.assessments] })
      sync()
    }
    setSessionId(record.id)
    setReportSession(record)
    setTab('report')
    window.scrollTo(0, 0)
  }

  function switchDemoIdentity(identity: 'visitor' | 'single' | 'weekly') {
    if (api.mode !== 'demo') {
      setMessage('切换体验身份只在本机演示模式可用。')
      return
    }
    const record = demoRecord()
    let user = createAccount(identity === 'visitor' ? 'guest_demo' : `demo_${identity}`, identity === 'visitor' ? undefined : '体验用户')
    user = { ...user, assessments: [record] }
    if (identity === 'single') {
      user = payDemoOrder(user, 'single', record.id, api.weeklyPriceCents, Date.now(), 'wechat_official', undefined, api.prices)
    }
    if (identity === 'weekly') {
      user = payDemoOrder(user, 'weekly', record.id, api.weeklyPriceCents, Date.now(), 'wechat_official', undefined, api.prices)
    }
    api.setDemoAccount(user)
    setSessionId(record.id)
    setReportSession(record)
    setTab('report')
    sync()
  }

  function giveDemoBeans() {
    if (api.mode !== 'demo') {
      setMessage('体验豆只会加到本机演示账户。')
      return
    }
    api.setDemoAccount({ ...api.account, beans: api.account.beans + 500 })
    sync()
    setShopOpen(true)
  }

  return (
    <>
      <header className="v3-shell-header">
        <div className="v3-shell-brand"><span className="v3-shell-mark">一</span><b>一刻专注</b><small>测试、训练和记录</small></div>
        <button className="v3-shell-coins" onClick={() => setShopOpen(true)}><Coins />{api.account.beans} 颗能量豆</button>
      </header>
      <nav className="v3-main-tabs" aria-label="主要页面">
        <button aria-current={tab === 'assessment' ? 'page' : undefined} onClick={() => setTab('assessment')}><ClipboardList /><span>{miniApp ? '测试' : '注意力测试'}</span></button>
        <button aria-current={tab === 'training' ? 'page' : undefined} onClick={() => setTab('training')}><Dumbbell /><span>每日训练</span></button>
        <button aria-current={tab === 'report' ? 'page' : undefined} onClick={() => setTab('report')}><FileText /><span>{miniApp ? '报告与豆子' : '测试报告'}</span></button>
        <button aria-current={tab === 'admin' ? 'page' : undefined} onClick={() => {
          if (adminUnlocked) setTab('admin')
          else setAdminGate(true)
        }}><LockKeyhole /><span>管理后台</span></button>
      </nav>
      {tab === 'training' && <V3TrainingView api={api} sync={sync} upgrade={upgradeTraining}
        onShop={() => setShopOpen(true)} now={clock} />}
      {tab === 'assessment' && <>
      <V3Assessment key={`assessment-${sessionId}`} forceTouch={miniApp}
        beforeStart={canStart} onComplete={completed}
        onExit={() => { setReportSession(undefined); setSessionId('') }} tools={tools}
        taskSettings={api.adminConfig.tasks}
        afterIntro={<V3HomepageSections api={api} refresh={sync} openShop={() => setShopOpen(true)} />} />
      {api.account.assessments.length > 0 && showSaved && (
        <aside className="v3-saved"><h2>以前的测试结果</h2>
          {api.account.assessments.slice(0, 5).map(record => (
            <button key={record.id} onClick={() => { setReportSession(record); setTab('report') }}>
              {new Date(record.completedAt).toLocaleDateString('zh-CN')} · 已完成 {record.results.filter(r => !r.skipped).length} / 6 项
            </button>
          ))}
          <button className="v3-link" onClick={() => setShowSaved(false)}>收起以前的结果</button>
        </aside>
      )}
      {!showSaved && api.account.assessments.length > 0 &&
        <button className="v3-link" onClick={() => setShowSaved(true)}>打开以前的测试结果</button>}
      {api.account.packs.length > 0 && <ArticleShelf api={api} refresh={sync} />}
      </>}
      {tab === 'training' && activePass(api.account, clock) && <OriginalSpeedGuide api={api} refresh={sync} />}
      {tab === 'report' && running && <V3SingleTaskTraining task={running} onComplete={async () => {
        try { await api.train('game'); setRunning(undefined); sync() }
        catch (error) { setMessage(error instanceof Error ? error.message : '练习没记上，请再试一次。') }
      }} />}
      {tab === 'report' && !running && reportSession && <V3ReportView api={api} session={reportSession} now={clock} tools={tools}
        restart={() => { setReportSession(undefined); setSessionId(''); setTab('assessment') }}
        share={share} buy={purchase} start={(task: TaskId) => setRunning(task)} />}
      {tab === 'report' && !running && !reportSession && <main className="v3 v3-report-empty">
        <h1>还没有可查看的报告</h1><p>完成一次六项小测试后，报告会出现在这里。</p>
        <button className="v3-primary" onClick={() => setTab('assessment')}>开始测试<ArrowRight /></button>
      </main>}
      {tab === 'admin' && adminUnlocked && <AdminConsole api={api} sync={sync} />}
      {message && <p className="v3-app-message" role="status">{message}</p>}
      {shopOpen && <BeanShopModal api={api} sync={sync} close={() => setShopOpen(false)} />}
      {loginOpen && <LoginSheet api={api} close={dismissLogin} changed={afterLogin} />}
      {checkout && <CheckoutSheet api={api} order={checkout} close={() => setCheckout(undefined)}
        paid={() => {
          setCheckout(undefined)
          sync()
          setShareAsk(localStorage.getItem('suibian.v3.shareSkip') !== '1')
        }} />}
      {shareAsk && (
        <div className="v3-sheet-scrim"><section className="v3-share-sheet">
          <header><h2>顺手勾两项，领你的专注分享长图，也可跳过</h2><button onClick={() => setShareAsk(false)}><X /></button></header>
          <button className="v3-primary" onClick={() => { setShareAsk(false); setProfileOpen(true) }}>选两项，做分享长图</button>
          <button className="v3-link" onClick={() => {
            localStorage.setItem('suibian.v3.shareSkip', '1')
            setShareAsk(false)
          }}>跳过</button>
        </section></div>
      )}
      {profileOpen && reportSession && <ShareSheet api={api} session={reportSession} close={() => setProfileOpen(false)}
        done={image => { setProfileOpen(false); setShareImage(image) }} />}
      {shareImage && <div className="v3-sheet-scrim"><section className="v3-share-preview">
        <header><h2>专注分享长图</h2><button onClick={() => setShareImage('')}><X /></button></header>
        <img alt="专注分享长图" src={shareImage} />
        <a download="我的专注分享.png" href={shareImage}><Download />保存图片</a>
      </section></div>}
      {adminGate && !adminUnlocked && <div className="v3-sheet-scrim" onMouseDown={event => event.target === event.currentTarget && setAdminGate(false)}>
        <section className="v3-login-sheet" role="dialog" aria-modal="true" aria-label="管理员登录">
          <header><h2>管理员登录</h2><button aria-label="关闭" onClick={() => setAdminGate(false)}><X /></button></header>
          <form onSubmit={submitAdminLogin}>
            <label>账号<input autoComplete="username" value={adminName} onChange={event => setAdminName(event.target.value)} /></label>
            <label>密码<input type="password" autoComplete="current-password" value={adminPassword} onChange={event => setAdminPassword(event.target.value)} /></label>
            {adminError && <p role="alert">{adminError}</p>}
            <button className="v3-primary">登录管理后台</button>
          </form>
        </section>
      </div>}
      {window.__SUIBIAN_PROD__ !== true && <V3DemoSwitcher
        api={api} miniApp={miniApp} onGenerate={generateDemoReport}
        onIdentity={switchDemoIdentity} onGiveBeans={giveDemoBeans}
        onUnlockAdmin={unlockAdmin} onLoginAdmin={() => setAdminGate(true)}
        onToggleView={() => setMiniOverride(!miniApp)} onReconnect={configureBase}
      />}
    </>
  )
}

function OriginalSpeedGuide({ api, refresh }: { api: ApiClient; refresh: () => void }) {
  const [done, setDone] = useState(false)
  async function finish() {
    try {
      await api.train('article')
      setDone(true)
      refresh()
    } catch {
      setDone(false)
    }
  }
  const today = Date.now()
  const alreadyDone = api.account.logs.some(log =>
    log.kind === 'article' && localDay(log.at) === localDay(today),
  )
  return (
    <article className="v3-article-shelf">
      <h2>会员干货 · 试试原速看一段</h2>
      <p>挑一小段课或文章，先用 1.0 倍看完。合上页面，用自己的话说出两个要点，再回去对一遍。</p>
      <p>如果漏了一个条件，别从头倍速重看；只回到那句话，确认它前后在讲什么，再试着复述一次。</p>
      <button className="v3-primary" disabled={done || alreadyDone} onClick={finish}>
        {done || alreadyDone ? '今天已记好 +50 豆' : '看完了，领 50 豆'}
      </button>
    </article>
  )
}

const articles: Record<Pack, { title: string; parts: string[] }> = {
  exam: {
    title: '考公审题防漏条件特辑',
    parts: [
      '审题时先圈动作词、对象和范围，再圈时间、数量及例外条件。题目问“不能”，先在“不能”下画线。',
      '做完后只对照原文逐条找证据。每个答案标出对应条件；找不到依据时先不选。',
      '把题干的条件改成自己的话复述一次，再检查有没有把“至少”“最多”或“不包括”看反。',
    ],
  },
  afternoon: {
    title: '防下午犯困饮食特辑',
    parts: [
      '这份记录练习专注观察和日常习惯，不替代饮食或健康建议。今天先记下午饭内容和下午的精神状态。',
      '下一次午饭试着按平时习惯吃，不必特地改变饮食，再记下饭后状态。两天并排看，找出实际差别。',
      '别只凭某一次的状态下结论，再观察几天，看看有没有反复出现的变化。',
    ],
  },
}

function ArticleShelf({ api, refresh }: { api: ApiClient; refresh: () => void }) {
  const [open, setOpen] = useState<Pack>()
  const pack = open && api.account.packs.includes(open) ? articles[open] : undefined
  if (!pack || !open) return (
    <aside className="v3-article-shelf">
      <h2>已经解锁的干货</h2>
      {api.account.packs.map(id => (
        <button key={id} onClick={() => setOpen(id)}>{articles[id].title}<ArrowRight /></button>
      ))}
    </aside>
  )
  return (
    <article className="v3-article-shelf">
      <button className="v3-link" onClick={() => setOpen(undefined)}>全部专题</button>
      <h2>{pack.title}</h2>
      {pack.parts.map((text, index) => <p key={index}>{text}</p>)}
      <button className="v3-primary" onClick={async () => {
        await api.train('article')
        refresh()
        setOpen(undefined)
      }}>读完了，领 50 豆</button>
    </article>
  )
}
