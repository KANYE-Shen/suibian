import { useEffect, useMemo, useState } from 'react'
import { Activity, Check, Copy, Plus, Save, Search, Shield, UserRound } from 'lucide-react'
import { activePass, createAccount, money, type PlanId } from './commerce.ts'
import type { ApiClient } from './apiClient.ts'
import {
  addAudit,
  grantBeans,
  grantMembership,
  saveAdminConfig,
  setAdminPrice,
  setScienceEnabled,
  type AiProviderStats,
  type AiRoutingStatus,
  type AdminLesson,
  type AdminUser,
  type CuratedLink,
  type InviteCode,
  type ChannelFunnel,
  type V3AdminConfig,
} from './v3AdminData.ts'
import { Heading } from './ui.tsx'
import { SkeletonBlock } from './v3MotionUI.tsx'
import { games, type GameId } from './v3Training.ts'
import { groups, titles, type TaskId } from './v3Tasks.ts'

function ProviderUsage({ stats }: { stats: AiProviderStats }) {
  return <>
    <strong>{stats.model}{!stats.configured && '（未配置）'}</strong>
    <span>今日调用 {stats.calls} 次 · 成功率 {stats.successRate === null ? '—' : `${stats.successRate}%`}</span>
    <b>¥{stats.spentCny.toFixed(2)} / ¥{stats.budgetCny.toFixed(2)}</b>
    <span>今日预估花费 / 每日封顶</span>
  </>
}

function RoutingCards({ routing }: { routing: AiRoutingStatus }) {
  const { primary, fallback, localFallbacksToday, dailyPrimaryLimit, dailyTotalLimit } = routing
  const connection = primary.bindLoopbackOnly ? '本机 Clash 代理' : '外部代理'
  const proxy = { direct: '直连', standby: '待命', healthy: '正常', error: '连接异常' }
  const circuit = { closed: '正常闭合', open: '已熔断，直走千问', half_open: '半开试探中' }
  return <div className="v3-ai-usage">
    <article className="border-trace">
      <strong>主力接口 · OpenAI</strong>
      <span>{primary.proxyConfigured ? `${connection} · ` : ''}{proxy[primary.proxyStatus]}</span>
      <ProviderUsage stats={primary} />
      <strong>熔断器：{circuit[primary.circuitState]}</strong>
      <span>连续失败 {primary.consecutiveFailures} 次，{primary.failureThreshold} 次触发熔断</span>
      {primary.circuitState === 'open' && primary.circuitOpenUntil &&
        <span>{new Date(primary.circuitOpenUntil).toLocaleTimeString('zh-CN')} 后可试探</span>}
    </article>
    <article className="border-trace">
      <strong>兜底接口 · 通义千问 Qwen</strong>
      <span>国内直连</span>
      <ProviderUsage stats={fallback} />
      <strong>今日触发兜底 {fallback.fallbackTriggers ?? 0} 次</strong>
    </article>
    <article className="border-trace">
      <strong>本地规则报告</strong>
      <span>外部接口不可用或达到上限时使用</span>
      <b>今日降级 {localFallbacksToday} 次</b>
      <strong>每账号每日详细报告配额</strong>
      <span>主力最多 {dailyPrimaryLimit} 次，两接口合计最多 {dailyTotalLimit} 次。</span>
      <span>邀请码只解锁报告，不增加配额。</span>
    </article>
  </div>
}

const panels = [
  '哪一步跑掉了人', '不同人群和成绩对比', '内容和题库开关', '单个用户与手动开通', '每日花费、提示词与支付', '内测邀请码',
]
const taskIds = groups.flatMap(group => group.ids)
const prices: { key: 'singleCents' | 'quarterCents' | 'yearCents'; label: string }[] = [
  { key: 'singleCents', label: '单次报告' },
  { key: 'quarterCents', label: '季卡' },
  { key: 'yearCents', label: '年卡' },
]

function adminPrice(config: V3AdminConfig, key: keyof V3AdminConfig['prices'], value: number) {
  return setAdminPrice(config, key, value)
}

function localUser(api: ApiClient, config: V3AdminConfig): AdminUser {
  const account = api.account
  const pass = activePass(account)
  const cohort = pass?.planId === 'weekly' ? '买过周卡'
    : account.orders.some(order => order.planId === 'single') ? '买过单次报告'
      : account.assessments.length ? '做完测试但还没打开报告' : '超过两周没回来'
  return {
    id: account.id,
    name: account.name || '本机访客',
    ageGroup: account.profile?.age || '暂未填写',
    role: account.profile?.role || '暂未填写',
    behavior: `${account.assessments.length} 份测试，${account.study?.length ?? 0} 次训练，${account.orders.length} 笔订单`,
    cohort,
    lastActive: Math.max(account.assessments[0]?.completedAt ?? 0, account.logs.at(-1)?.at ?? 0),
    beans: account.beans,
    memberUntil: pass?.expiresAt,
    banned: config.users.find(user => user.id === account.id)?.banned ?? false,
  }
}

function titleForPlan(plan: Exclude<PlanId, 'single'>) {
  return plan === 'weekly' ? '周卡' : plan === 'quarterly' ? '季卡' : '年卡'
}

export interface AdminSandboxActions {
  onGenerateReport: () => void
  onSwitchIdentity: (id: 'visitor' | 'single' | 'weekly') => void
  onGiveBeans: () => void
  onReconnectApi: (baseUrl: string) => Promise<void> | void
  onExitAdmin: () => void
  apiMode: string
  apiBase: string
}

const adminStyles = `
  main.wrap.v3-page.v3-admin {
    max-width: 1080px;
    margin: 0 auto;
  }

  .v3-admin :is(.v3-admin-panel, .v3-sandbox) {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 20px;
    background: var(--base);
    box-shadow: var(--raised);
  }

  .v3-admin .v3-sandbox-actions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
    gap: 16px;
  }

  .v3-sandbox form, .v3-sandbox label {
    display: grid;
    width: 100%;
    min-width: 0;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px;
    color: var(--ink);
    font-size: 15px;
  }

  .v3-admin .v3-sandbox input[type=url] {
    width: 100%;
    min-height: 48px;
    box-shadow: var(--inset);
  }

  .v3-admin .v3-sandbox button {
    padding: 10px 14px;
    color: var(--accent);
    box-shadow: var(--near);
  }

  .v3-sandbox form button {
    justify-self: start;
  }

  .v3-admin .v3-admin-tabs {
    grid-area: auto;
    gap: 12px;
  }

  .v3-admin .v3-admin-tabs button {
    height: auto;
    font-size: 14px;
  }
`

function AdminSandbox({ actions, betaFree }: { actions: AdminSandboxActions; betaFree: boolean }) {
  const [base, setBase] = useState(actions.apiBase)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const local = actions.apiMode === 'demo'

  async function reconnect(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    setStatus('')
    try {
      await actions.onReconnectApi(base.trim())
      setStatus(base.trim() ? '已连接到新地址。' : '已恢复默认连接。')
    } catch (reason) {
      setStatus(reason instanceof Error ? reason.message : '连接失败，请检查地址。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="v3-sandbox border-trace" aria-labelledby="sandbox-title">
      <h2 id="sandbox-title">测试与演示沙盒（仅管理员可见）</h2>
      <div className="v3-sandbox-actions">
        <button onClick={actions.onGenerateReport}>生成 15 选 6 记录并打开报告</button>
        <button disabled={!local} onClick={() => actions.onSwitchIdentity('visitor')}>
          {betaFree ? '新访客' : '未付费新访客'}
        </button>
        {!betaFree && <>
          <button disabled={!local} onClick={() => actions.onSwitchIdentity('single')}>已付 3 元 · 看补差价</button>
          <button disabled={!local} onClick={() => actions.onSwitchIdentity('weekly')}>已开周卡</button>
        </>}
        <button disabled={!local} onClick={actions.onGiveBeans}>送 500 颗能量豆</button>
        <button onClick={actions.onExitAdmin}>退出管理模式</button>
      </div>
      {!local && <p>已连接服务器。切换身份和赠送体验豆仅在本机演示时可用。</p>}
      <form onSubmit={reconnect}>
        <label>
          后端服务器地址
          <input
            type="url"
            placeholder="https://api.example.com"
            value={base}
            disabled={busy}
            onChange={event => setBase(event.target.value)}
          />
        </label>
        <button disabled={busy}>{busy ? '正在连接…' : '保存并重新连接'}</button>
        {busy && <SkeletonBlock lines={2} />}
        {status && <p role="status">{status}</p>}
      </form>
    </section>
  )
}

function InviteManager({ api, invites, onChange }: {
  api: ApiClient
  invites: InviteCode[]
  onChange: (config: V3AdminConfig) => void
}) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (api.mode !== 'live') return
    let active = true
    setBusy(true)
    api.refreshAdmin().then(config => {
      if (active) onChange(config)
    }).catch(reason => {
      if (active) setError(reason instanceof Error ? reason.message : '使用记录没能更新，请重试。')
    }).finally(() => {
      if (active) setBusy(false)
    })
    return () => { active = false }
  }, [api, onChange])

  async function run(action: () => Promise<string>) {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      setMessage(await action())
      onChange(api.adminConfig)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '操作没成功，请重试。')
    } finally {
      setBusy(false)
    }
  }

  function generate(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const count = Number(data.get('count'))
    void run(async () => {
      await api.createAdminInvites({
        count, maxUses: Number(data.get('maxUses')),
        note: String(data.get('note')), code: String(data.get('code')).trim(),
      })
      form.reset()
      return `已生成 ${count} 个邀请码。`
    })
  }

  async function copy(code: string) {
    setError('')
    setMessage('')
    try {
      await navigator.clipboard.writeText(code)
      setMessage(`已复制 ${code}`)
    } catch {
      setError(`请手动复制邀请码：${code}`)
    }
  }

  return (
    <section className="v3-admin-panel v3-invites border-trace">
      <div className="v3-invite-row">
        <h2>内测邀请码管理</h2>
        {api.mode === 'live' && <button disabled={busy} onClick={() => run(async () => {
          await api.refreshAdmin()
          return '使用记录已更新。'
        })}>刷新使用记录</button>}
      </div>
      <form className="v3-invite-form" onSubmit={generate}>
        <label>备注<input name="note" maxLength={100} placeholder="备注，如：小红书首批发码" /></label>
        <label>自定义邀请码<input name="code" maxLength={32} placeholder="自定义邀请码，留空自动生成" /></label>
        <label>可用次数<input name="maxUses" type="number" min={1} max={10000} defaultValue={10} required /></label>
        <label>生成数量<input name="count" type="number" min={1} max={50} defaultValue={1} required /></label>
        <button className="v3-primary" disabled={busy}><Plus />生成邀请码</button>
      </form>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {!invites.length && <p className="v3-admin-note">还没有生成邀请码。</p>}
      {invites.map(item => {
        const status = item.revoked ? '已作废' : item.usedCount >= item.maxUses ? '已用完' : '有效'
        return (
          <article key={item.code} className="v3-invite-entry">
            <div className="v3-invite-row">
              <strong>{item.code}</strong>
              <span className="v3-badge" data-valid={status === '有效'}>{status}</span>
              <span>已用 {item.usedCount} / {item.maxUses} 次</span>
              <button className="v3-link" onClick={() => copy(item.code)}><Copy />复制</button>
              <button disabled={busy || item.revoked} onClick={() => run(async () => {
                await api.revokeAdminInvite(item.code)
                return `邀请码 ${item.code} 已作废。`
              })}>作废</button>
            </div>
            {item.note && <p>{item.note}</p>}
            <details>
              <summary>使用者（{item.usages.length}）</summary>
              {item.usages.map((usage, index) => (
                <p key={index}>
                  {usage.accountName}（{usage.accountId}） · {new Date(usage.usedAt).toLocaleString('zh-CN')}
                </p>
              ))}
            </details>
          </article>
        )
      })}
    </section>
  )
}

type AdminProps = {
  api: ApiClient
  sync: () => void
  sandbox?: AdminSandboxActions
}

export function AdminConsole(props: AdminProps) {
  return (
    <main className="wrap v3-page v3-admin">
      <style>{adminStyles}</style>
      {props.api.mode === 'loading' ? (
        <>
          <Heading>管理后台</Heading>
          <SkeletonBlock />
        </>
      ) : (
        <AdminPanels key={props.api.base} {...props} />
      )}
    </main>
  )
}

const channelLabels = new Map([
  ['all', '全部'], ['xhs', '小红书 (xhs)'], ['douyin', '抖音 (douyin)'],
  ['share', '分享回流 (share)'], ['direct', '直接访问 (direct)'],
])
const stages = [
  ['visits', '访问'], ['started', '开测'], ['completed', '测完'],
  ['unlocked', '解锁报告'], ['registered', '注册账号'],
] as const

function ChannelOverview({ funnels }: { funnels: Record<string, ChannelFunnel> }) {
  const [selected, setSelected] = useState('all')
  const current = funnels[selected] ?? funnels.all
  const channels = [...channelLabels.keys(), ...Object.keys(funnels).filter(key => !channelLabels.has(key))]
  return (
    <section className="v3-channels">
      <h3>渠道转化人数</h3>
      <p>按首次非直接来源归类，同一人每步只记一次。注册后合并游客记录。</p>
      <div className="v3-channel-filters">
        {channels.map(key => (
          <button key={key} aria-pressed={key === selected} onClick={() => setSelected(key)}>
            {channelLabels.get(key) ?? key}
          </button>
        ))}
      </div>
      <div className="v3-funnel">
        {stages.map(([key, label]) => (
          <div className="v3-funnel-row" key={key}>
            <span>{label}</span>
            <i><b style={{ width: (current[key] / Math.max(1, current.visits)) * 100 + '%' }} /></i>
            <strong>{current[key]}</strong>
          </div>
        ))}
      </div>
      <div className="v3-channel-table">
        <table aria-label="各渠道转化人数对比">
          <thead><tr><th>渠道</th>{stages.map(([key, label]) => <th key={key}>{label}</th>)}</tr></thead>
          <tbody>
            {channels.map(key => (
              <tr key={key} data-selected={selected === key}>
                <th scope="row">{channelLabels.get(key) ?? key}</th>
                {stages.map(([field]) => <td key={field}>{funnels[key][field]}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function AdminPanels({ api, sync, sandbox }: AdminProps) {
  const [panel, setPanel] = useState(0)
  const [config, setConfig] = useState(() => api.adminConfig)
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState('')
  const [notice, setNotice] = useState('')
  const [grantPlan, setGrantPlan] = useState<Exclude<PlanId, 'single'>>('weekly')
  const [beanCount, setBeanCount] = useState(100)
  const [lessonDraft, setLessonDraft] = useState({ kind: 'article' as AdminLesson['kind'], title: '', body: '', source: '', videoUrl: '' })
  const [linkDraft, setLinkDraft] = useState({ title: '', takeaway: '', source: '', url: '' })
  const current = localUser(api, config)
  const users = useMemo(() => [current, ...config.users.filter(user => user.id !== current.id)], [current, config.users])
  const filteredUsers = users.filter(user => `${user.name} ${user.id} ${user.cohort}`.toLowerCase().includes(query.toLowerCase()))
  const selected = users.find(user => user.id === selectedId) ?? filteredUsers[0]

  function commit(next: V3AdminConfig, message = '已保存') {
    if (api.mode === 'live') {
      setNotice('正在保存…')
      api.updateAdminConfig(next).then(saved => {
        setConfig(saved)
        setNotice(message)
      }).catch(error => setNotice(error instanceof Error ? error.message : '没能保存，请重试。'))
      return
    }
    saveAdminConfig(next)
    setConfig(next)
    setNotice(message)
  }

  function toggleActivity(kind: 'tasks' | 'games', id: TaskId | (typeof games)[number]['id']) {
    if (kind === 'tasks') {
      const key = id as TaskId
      const setting = config.tasks[key]
      commit({ ...config, tasks: { ...config.tasks, [key]: { ...setting, enabled: !setting.enabled } } })
      return
    }
    const key = id as GameId
    const setting = config.games[key]
    commit({ ...config, games: { ...config.games, [key]: { ...setting, enabled: !setting.enabled } } })
  }

  function updateWeight(kind: 'tasks' | 'games', id: TaskId | GameId, weight: number) {
    const value = Math.max(1, Math.min(5, Math.round(weight)))
    if (kind === 'tasks') {
      const key = id as TaskId
      commit({ ...config, tasks: { ...config.tasks, [key]: { ...config.tasks[key], weight: value } } })
      return
    }
    const key = id as GameId
    commit({ ...config, games: { ...config.games, [key]: { ...config.games[key], weight: value } } })
  }

  function grant() {
    if (!selected) return
    if (api.mode === 'live') {
      api.adminGrant({ userId: selected.id, action: 'membership', planId: grantPlan })
        .then((result: { account: ReturnType<typeof createAccount> }) => {
          if (selected.id === api.account.id) api.updateAdminAccount(result.account)
          return api.refreshAdmin()
        }).then(saved => { setConfig(saved); sync() })
        .catch(error => setNotice(error instanceof Error ? error.message : '没能开通会员。'))
      return
    }
    if (selected.id === api.account.id) {
      const result = grantMembership(config, api.account, grantPlan)
      api.updateAdminAccount(result.user)
      sync()
      const pass = activePass(result.user)
      const updated = { ...selected, memberUntil: pass?.expiresAt }
      commit({ ...result.config, users: [updated, ...result.config.users.filter(row => row.id !== updated.id)] })
      return
    }
    const record = createAccount(selected.id, selected.name)
    const result = grantMembership(config, record, grantPlan)
    const updated = { ...selected, memberUntil: result.user.orders.at(-1)?.expiresAt }
    commit({ ...result.config, users: [updated, ...result.config.users.filter(row => row.id !== updated.id)] })
  }

  function sendBeans() {
    if (!selected) return
    if (api.mode === 'live') {
      api.adminGrant({ userId: selected.id, action: 'beans', amount: beanCount })
        .then((result: { account: ReturnType<typeof createAccount> }) => {
          if (selected.id === api.account.id) api.updateAdminAccount(result.account)
          return api.refreshAdmin()
        }).then(saved => { setConfig(saved); sync() })
        .catch(error => setNotice(error instanceof Error ? error.message : '没能补发能量豆。'))
      return
    }
    if (selected.id === api.account.id) {
      const result = grantBeans(config, api.account, beanCount)
      api.updateAdminAccount(result.user)
      sync()
      commit({ ...result.config, users: [{ ...selected, beans: result.user.beans }, ...result.config.users.filter(row => row.id !== selected.id)] })
      return
    }
    const result = grantBeans(config, createAccount(selected.id, selected.name), beanCount)
    const updated = { ...selected, beans: result.user.beans }
    commit({ ...result.config, users: [updated, ...result.config.users.filter(row => row.id !== updated.id)] })
  }

  function toggleBan() {
    if (!selected) return
    const banned = !selected.banned
    if (api.mode === 'live') {
      api.adminGrant({ userId: selected.id, action: 'ban', banned })
        .then(() => api.refreshAdmin()).then(setConfig)
        .catch(error => setNotice(error instanceof Error ? error.message : '没能更新账号状态。'))
      return
    }
    const next = addAudit(config, selected.id, banned ? '封禁账号' : '解除封禁', banned ? '管理员手动封禁' : '管理员手动解封')
    commit({ ...next, users: [{ ...selected, banned }, ...next.users.filter(user => user.id !== selected.id)] })
  }

  function addLesson(event: React.FormEvent) {
    event.preventDefault()
    if (!lessonDraft.title.trim() || !lessonDraft.body.trim()) return
    if (lessonDraft.kind === 'video' && !/\.mp4(?:$|\?)/i.test(lessonDraft.videoUrl.trim())) {
      setNotice('视频地址需要以 .mp4 结尾。')
      return
    }
    const nextLesson: AdminLesson = {
      ...lessonDraft,
      id: `lesson-${Date.now()}`,
      title: lessonDraft.title.trim(),
      source: lessonDraft.source.trim() || '自建内容',
      videoUrl: lessonDraft.kind === 'video' ? lessonDraft.videoUrl.trim() : '',
      enabled: true,
    }
    commit({ ...config, lessons: [nextLesson, ...config.lessons] }, '训练内容已添加')
    setLessonDraft({ kind: 'article', title: '', body: '', source: '', videoUrl: '' })
  }

  function addLink(event: React.FormEvent) {
    event.preventDefault()
    try {
      const url = new URL(linkDraft.url)
      if (url.protocol !== 'https:') throw new Error('只能添加安全的网页地址。')
      const item: CuratedLink = { ...linkDraft, id: `link-${Date.now()}`, enabled: true, clicks: 0 }
      commit({ ...config, links: [item, ...config.links] }, '精选链接已添加')
      setLinkDraft({ title: '', takeaway: '', source: '', url: '' })
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '链接格式不正确。')
    }
  }

  async function copyPost() {
    const text = '做完小测试后，别只看一个总分。可以回到具体题目，看看哪类条件容易漏掉，再选一件明天能试的小事。睡眠、饮食和工作节奏都值得记录几天再比较，别只凭一次体验下结论。'
    try {
      await navigator.clipboard.writeText(text)
      setNotice('科普帖文案已复制')
    } catch {
      setNotice(text)
    }
  }

  return (
    <>
      <header className="v3-admin-heading">
        <Heading>管理后台</Heading>
        {!sandbox && api.mode === 'live' && <button className="v3-secondary" onClick={() => {
          api.adminLogout().then(() => window.location.reload())
            .catch(error => setNotice(error instanceof Error ? error.message : '退出没成功，请重试。'))
        }}><Shield/>退出管理后台</button>}
        <div className="v3-admin-summary"><b>{config.funnel.visits.toLocaleString('zh-CN')}</b><span>{api.mode === 'live' ? '账号' : '样例用户'}</span><b>{api.account.assessments.length}</b><span>{api.mode === 'live' ? '当前账号测试' : '本机测试记录'}</span></div>
      </header>
      {sandbox && <AdminSandbox actions={sandbox} betaFree={api.betaFree} />}
      <nav className="v3-admin-tabs" aria-label="管理后台面板">
        {panels.map((name, index) => <button key={name} aria-current={panel === index ? 'page' : undefined} onClick={() => setPanel(index)}>{name}</button>)}
      </nav>
      {notice && <p className="v3-admin-notice" role="status">{notice}</p>}

      {panel === 0 && <section className="v3-admin-panel border-trace">
        <h2>{api.betaFree ? '转化漏斗' : '转化漏斗与套餐价格'}</h2>
        <p className="v3-admin-note">{api.mode === 'live' ? '统计来自服务器保存的账号、订单和训练记录。' : '以下数字是样例统计，用于检查页面展示。'}</p>
        {config.channelFunnels && <ChannelOverview funnels={config.channelFunnels} />}
        <h3>正式账号与订单</h3>
        <div className="v3-funnel">
          {[
            ['正式账号', config.funnel.visits], ['有测试记录', config.funnel.completed], ['报告停留超过 15 秒', config.funnel.reportStay],
            ...(api.betaFree ? [] : [
              ['点单次报告', config.funnel.singleClicks], ['点周卡', config.funnel.weeklyClicks],
              ['付款成功', config.funnel.paid], ['单次补差升级', config.funnel.upgraded],
            ]),
          ].map(([label, count]) => <div className="v3-funnel-row" key={label}>
            <span>{label}</span><i><b style={{ width: `${Math.min(100, Number(count) / Math.max(1, config.funnel.visits) * 100)}%` }} /></i><strong>{Number(count).toLocaleString('zh-CN')}</strong>
          </div>)}
        </div>
        {api.betaFree ? (
          <p className="v3-admin-notice">当前为免费内测模式（BETA_FREE=true），前端已隐藏全部价格与支付入口</p>
        ) : (
          <>
            <div className="v3-admin-prices">
              {prices.map(price => <label key={price.key}>{price.label}（分）<input type="number" min="0" step="10" value={config.prices[price.key]} onChange={event => commit(adminPrice(config, price.key, Number(event.target.value)))}/></label>)}
              <label>周卡（7 天）<select value={config.prices.weeklyCents} onChange={event => commit(adminPrice(config, 'weeklyCents', Number(event.target.value)))}><option value={690}>¥6.9</option><option value={990}>¥9.9</option></select></label>
            </div>
            <button className="v3-primary" onClick={() => { api.setAdminPrices(config.prices); commit(config, '价格已保存并立即生效') }}><Save />保存并立即生效</button>
            <p className="v3-admin-note">单次报告按实际付款金额抵扣；周卡调价后，补差价会随新周价重算。</p>
          </>
        )}
      </section>}

      {panel === 1 && <section className="v3-admin-panel border-trace">
        <h2>{api.mode === 'live' ? '账号与练习情况' : '样例用户画像'}</h2>
        <div className="v3-portrait-grid">
          <section><h3>基本情况</h3><p>{api.mode === 'live' ? `保存了 ${config.funnel.visits} 个账号；用户只显示账号名和编号。` : '样例 1,860 人，主要来自在校学生、上班族和自由职业者。体验用户只用编号显示。'}</p></section>
          <section><h3>常见行为</h3><p>{api.mode === 'live' ? '可对照测试完成、订单、训练次数和最近活动时间。' : '可对照测试完成、报告停留、训练次数和回访时间；这些是样例统计，不代表本机真实用户。'}</p></section>
          <section><h3>当前账号</h3><p>{current.name} · {current.behavior} · {current.cohort}</p></section>
        </div>
        <div className="v3-cohort-list">
          {config.cohorts.map(item => <article className="border-trace" key={item.name}><b>{item.name}</b><strong>{item.count}</strong><p>{item.note}</p></article>)}
        </div>
        {!api.betaFree && (
          <div className="v3-insight-list">
            <p>单次用户可在付款后 72 小时内补差；周卡用户可把已付金额计入季卡或年卡。</p>
            <p>先展示免费结果，再让用户决定是否继续查看付费内容。</p>
          </div>
        )}
        <button className="v3-secondary" onClick={copyPost}><Copy />一键复制小红书科普帖文案</button>
      </section>}

      {panel === 2 && <section className="v3-admin-panel border-trace">
        <h2>题库、小训练、文章和首页精选</h2>
        <p className="v3-admin-note">每组至少留一道题；小训练至少留四款。关得太多时，会按原目录补足。</p>
        <div className="v3-switch-columns">
          <section>
            <h3>15 项测试</h3>
            {taskIds.map(id => (
              <label className="v3-admin-toggle" key={id}>
                <input
                  type="checkbox"
                  checked={config.tasks[id].enabled}
                  onChange={() => toggleActivity('tasks', id)}
                />
                <span>{titles[id]}</span>
                <input
                  className="v3-admin-weight"
                  type="number"
                  min="1"
                  max="5"
                  aria-label={`${titles[id]}抽取权重`}
                  value={config.tasks[id].weight}
                  onChange={event => updateWeight('tasks', id, Number(event.target.value))}
                />
                <small>{config.tasks[id].completed} 次完成 · {config.tasks[id].quit} 次退出</small>
              </label>
            ))}
          </section>
          <section>
            <h3>小训练</h3>
            {games.map(game => (
              <label className="v3-admin-toggle" key={game.id}>
                <input
                  type="checkbox"
                  checked={config.games[game.id].enabled}
                  onChange={() => toggleActivity('games', game.id)}
                />
                <span>{game.name}</span>
                <input
                  className="v3-admin-weight"
                  type="number"
                  min="1"
                  max="5"
                  aria-label={`${game.name}抽取权重`}
                  value={config.games[game.id].weight}
                  onChange={event => updateWeight('games', game.id, Number(event.target.value))}
                />
                <small>{config.games[game.id].completed} 次完成 · {config.games[game.id].quit} 次退出</small>
              </label>
            ))}
          </section>
        </div>
        <form className="v3-admin-form" onSubmit={addLesson}>
          <h3>添加训练文章或 mp4 视频</h3>
          <label>内容形式<select value={lessonDraft.kind} onChange={event => setLessonDraft({ ...lessonDraft, kind: event.target.value as AdminLesson['kind'] })}><option value="article">文章</option><option value="video">mp4 视频</option></select></label>
          <label>标题<input required value={lessonDraft.title} onChange={event => setLessonDraft({ ...lessonDraft, title: event.target.value })}/></label>
          <label>来源<input value={lessonDraft.source} onChange={event => setLessonDraft({ ...lessonDraft, source: event.target.value })}/></label>
          {lessonDraft.kind === 'video' && <label>视频地址<input required type="url" placeholder="https://…/lesson.mp4" value={lessonDraft.videoUrl} onChange={event => setLessonDraft({ ...lessonDraft, videoUrl: event.target.value })}/></label>}
          <label>复述要点<textarea required rows={3} value={lessonDraft.body} onChange={event => setLessonDraft({ ...lessonDraft, body: event.target.value })}/></label>
          <button className="v3-primary"><Plus />添加到每日训练</button>
        </form>
        <ul className="v3-admin-items">{config.lessons.map(item => <li key={item.id}><span>{item.kind === 'video' ? '视频' : '文章'} · {item.title}</span><button onClick={() => commit({ ...config, lessons: config.lessons.map(row => row.id === item.id ? { ...row, enabled: !row.enabled } : row) })}>{item.enabled ? '停用' : '启用'}</button></li>)}</ul>
        <form className="v3-admin-form" onSubmit={addLink}>
          <h3>添加首页精选链接</h3>
          <label>标题<input required value={linkDraft.title} onChange={event => setLinkDraft({ ...linkDraft, title: event.target.value })}/></label>
          <label>一句话内容<input required value={linkDraft.takeaway} onChange={event => setLinkDraft({ ...linkDraft, takeaway: event.target.value })}/></label>
          <label>来源<input required value={linkDraft.source} onChange={event => setLinkDraft({ ...linkDraft, source: event.target.value })}/></label>
          <label>安全网页地址<input required type="url" value={linkDraft.url} onChange={event => setLinkDraft({ ...linkDraft, url: event.target.value })}/></label>
          <button className="v3-primary"><Plus />添加精选链接</button>
        </form>
        <ul className="v3-admin-items">{config.links.map(link => <li key={link.id}><span>{link.title} · {link.clicks} 次打开</span><button onClick={() => commit(setScienceEnabled(config, link.id, !link.enabled))}>{link.enabled ? '停用' : '启用'}</button></li>)}</ul>
      </section>}

      {panel === 3 && <section className="v3-admin-panel border-trace">
        <h2>查找用户与手动处理</h2>
        <label className="v3-admin-search"><Search/><input placeholder="搜索姓名、编号或人群" value={query} onChange={event => setQuery(event.target.value)}/></label>
        <div className="v3-user-layout">
          <ul className="v3-user-list">{filteredUsers.slice(0, 30).map(user => <li key={user.id}><button aria-pressed={selected?.id === user.id} onClick={() => setSelectedId(user.id)}><UserRound/><span>{user.name}<small>{user.cohort}</small></span></button></li>)}</ul>
          {selected && <section className="v3-user-detail"><h3>{selected.name}</h3><p>{selected.id}</p><dl><div><dt>基本情况</dt><dd>{selected.ageGroup} · {selected.role}</dd></div><div><dt>行为记录</dt><dd>{selected.behavior}</dd></div><div><dt>{api.mode === 'live' ? '账号归类' : '样例人群'}</dt><dd>{selected.cohort}</dd></div><div><dt>会员状态</dt><dd>{selected.memberUntil && selected.memberUntil > Date.now() ? `有效至 ${new Date(selected.memberUntil).toLocaleString('zh-CN')}` : '未开通'}</dd></div><div><dt>能量豆</dt><dd>{selected.beans}</dd></div><div><dt>账号</dt><dd>{selected.banned ? '已封禁' : '正常'}</dd></div></dl>
            <label>会员时长<select value={grantPlan} onChange={event => setGrantPlan(event.target.value as Exclude<PlanId, 'single'>)}><option value="weekly">7 天</option><option value="quarterly">季卡</option><option value="yearly">年卡</option></select></label>
            <button className="v3-secondary" onClick={grant}><Shield/>手动开通 / 延长{titleForPlan(grantPlan)}</button>
            <label>补发能量豆<input type="number" min="1" value={beanCount} onChange={event => setBeanCount(Number(event.target.value))}/></label>
            <button className="v3-secondary" onClick={sendBeans}>补发能量豆</button>
            <button className="v3-secondary" onClick={toggleBan}>{selected.banned ? '解封账号' : '封禁账号'}</button>
          </section>}
        </div>
        <h3>管理员手动操作记录</h3>
        <div className="v3-audit-table"><div className="v3-audit-head"><span>时间</span><span>用户</span><span>操作</span><span>说明</span></div>{config.audit.map(entry => <div key={entry.id}><span>{new Date(entry.at).toLocaleString('zh-CN')}</span><span>{users.find(user => user.id === entry.targetUserId)?.name ?? entry.targetUserId}</span><span>{entry.action}</span><span>{entry.detail}</span></div>)}</div>
      </section>}

      {panel === 4 && <section className="v3-admin-panel border-trace">
        <h2>AI 每日用量与支付通道</h2>
        {config.aiRouting ? <RoutingCards routing={config.aiRouting} /> : (
          <p className="v3-admin-note">
            今日调用 {config.callsToday ?? 0} 次，预估花费 ¥{config.spentTodayCny.toFixed(2)}，
            降级 {config.fallbacksToday ?? 0} 次。
          </p>
        )}
        <form className="v3-admin-form" key={config.revision} onSubmit={event => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          const dailyBudgetCny = Number(values.get('dailyPrimaryBudgetCny'))
          const budgets = config.aiRouting ? {
            dailyPrimaryBudgetCny: dailyBudgetCny,
            dailyFallbackBudgetCny: Number(values.get('dailyFallbackBudgetCny')),
          } : {}
          commit({ ...config, dailyBudgetCny, ...budgets }, '每日花费封顶已保存')
        }}>
          <label>{config.aiRouting ? '主力接口' : 'AI'}每日封顶（元）
            <input
              name="dailyPrimaryBudgetCny" type="number" min="0" step="0.01" required
              defaultValue={(config.dailyPrimaryBudgetCny ?? config.dailyBudgetCny).toFixed(2)}
            />
          </label>
          {config.aiRouting && <label>兜底接口每日封顶（元）
            <input
              name="dailyFallbackBudgetCny" type="number" min="0" step="0.01" required
              defaultValue={config.aiRouting.fallback.budgetCny.toFixed(2)}
            />
          </label>}
          <button type="submit" className="v3-primary"><Save />保存封顶金额</button>
        </form>
        <label className="v3-admin-cap"><input type="checkbox" checked={config.simulateCap} onChange={event => commit({ ...config, simulateCap: event.target.checked })}/>模拟达到上限，切换到本地报告</label>
        {config.simulateCap && <p className="v3-admin-note">新的请求将使用本地报告。</p>}
        <h3>四套系统提示词</h3>
        {Object.entries(config.prompts).map(([key, prompt], index) => <label className="v3-admin-prompt" key={key}>{[
          api.betaFree ? '单次报告' : `${money(config.prices.singleCents)} 单次报告`,
          api.betaFree ? '报告和 7 天计划' : `${money(config.prices.weeklyCents)} 报告和 7 天计划`,
          '原速看干货 20 秒抓漏', '每周练习折线小结',
        ][index]}<textarea rows={4} value={prompt} onChange={event => commit({ ...config, prompts: { ...config.prompts, [key]: event.target.value } })}/></label>)}
        <h3>支付通道</h3>
        <p className="v3-admin-note">{api.mode === 'live'
          ? `已付订单金额：${money(config.revenueCents ?? 0)}`
          : `样例收入估算：${money(Math.round(config.funnel.paid * (config.prices.singleCents * 0.45 + config.prices.weeklyCents * 0.55)))}`}
        </p>
        <div className="v3-gateway-list">{Object.values(config.gateways).map(gateway => <article className="border-trace" key={gateway.name}><Activity/><div><b>{gateway.name}</b><span>{gateway.enabled ? '已配置' : '尚未接入'}</span><small>{gateway.note}</small></div></article>)}</div>
        <p className="v3-admin-note">支付通道状态只显示配置进度；真实收款仍由服务端确认。</p>
      </section>}
      {panel === 5 && <InviteManager api={api} invites={config.invites ?? []} onChange={setConfig} />}
      <footer className="v3-admin-footer"><span><Check/>{api.mode === 'live' ? '设置保存在服务器' : '设置保存在本机'}</span><span>{config.audit.length} 条手动操作记录</span></footer>
    </>
  )
}
