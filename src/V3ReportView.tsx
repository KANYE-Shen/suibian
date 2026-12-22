import { useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, CalendarDays, Keyboard, Share2, Smartphone } from 'lucide-react'
import { activePass, dayMs, localDay, money, plans, quotePlan, reportTier, type PlanId } from './commerce.ts'
import { generateGroundedAiReport, type ApiClient } from './apiClient.ts'
import { basicSummary, type DetailedReport } from './v3Analysis.ts'
import { titles, type TaskId } from './v3Tasks.ts'
import type { Result, V3SessionRecord } from './v3Scoring.ts'
import { Landscape } from './V3Assessment.tsx'

type OfferProps = {
  api: ApiClient
  sessionId: string
  buy: (plan: PlanId) => void
}

export function LongerPlans({ api, sessionId, buy }: OfferProps) {
  return (
    <details className="v3-long">
      <summary>选择季卡 / 年卡</summary>
      <div className="v3-offers">
        {(['quarterly', 'yearly'] as const).map(id => {
          const price = quotePlan(api.account, id, sessionId, api.weeklyPriceCents, Date.now(), api.prices)
          return (
            <button key={id} onClick={() => buy(id)}>
              <b>{plans[id].name} · {money(price.priceCents)} / {plans[id].days}天</b>
              {price.upgradeFromOrderId && (
                <span>抵掉周卡 {money(price.priceCents - price.amountCents)}，仅需补 {money(price.amountCents)}</span>
              )}
            </button>
          )
        })}
      </div>
    </details>
  )
}

function Offers(props: OfferProps) {
  return (
    <div className="v3-lock">
      <h2>🔒 你的详细原因分析与 7 天练习安排已备好</h2>
      <div className="v3-offers">
        <button onClick={() => props.buy('single')}>
          <b>{plans.single.name}</b>
          <strong>{money(props.api.priceFor('single'))} <small>/ 次</small></strong>
          <span>只解开这次报告的毛玻璃看原因和注意方向，不含每日带练课表</span>
        </button>
        <button className="v3-featured" onClick={() => props.buy('weekly')}>
          <b>{plans.weekly.name}</b>
          <strong>{money(props.api.weeklyPriceCents)} <small>/ 7天</small></strong>
          <span>含本次完整 AI 分析 + 排好 7 天练习表 + 开放全部换新小训练与原速看干货</span>
        </button>
      </div>
      <LongerPlans {...props} />
    </div>
  )
}

function TaskCard({ result: r, index }: { result: Result; index: number }) {
  return (
    <li>
      <div className="v3-row">
        <h3><span>0{index + 1}</span>{titles[r.id]}</h3>
        <b>{r.skipped ? '已跳过' : `答对 ${r.hits} / ${r.total}`}</b>
      </div>
      {r.conditions?.map(c => {
        const counts = `答对 ${c.hits}，答错 ${c.errors}，超时 ${c.timeouts}`
        const speeds = [
          c.touchMedianMs !== null && `触屏 ${c.touchMedianMs} 毫秒`,
          c.keyboardMedianMs !== null && `键盘 ${c.keyboardMedianMs} 毫秒`,
        ].filter(Boolean)
        return (
          <div key={c.kind}>
            <div className="v3-condition" title={counts}>
              <span>{c.label}</span>
              <div className="v3-bar" role="img" aria-label={counts}>
                <i style={{ flex: c.hits }} />
                <i style={{ flex: c.errors }} />
                <i style={{ flex: c.timeouts }} />
              </div>
              <span aria-hidden="true">{c.hits} · {c.errors} · {c.timeouts}</span>
            </div>
            {speeds.length > 0 && <small className="v3-condition-speed">{speeds.join('　·　')}</small>}
          </div>
        )
      })}
      <p>{r.line}</p>
    </li>
  )
}

function Analysis({ report }: { report: DetailedReport }) {
  return (
    <section className="v3-analysis">
      <h2>AI 详细原因分析</h2>
      {([
        ['这次的作答习惯', report.style_tag],
        ['最值得回看的一刻', report.key_moment],
        ['为什么会这样', report.mechanism_explain],
        ['下次试试看', report.direction_advice],
      ]).map(([title, text]) => (
        <div key={title}>
          <h3>{title}</h3>
          <p>{text}</p>
        </div>
      ))}
    </section>
  )
}

function Schedule({ report, today, start }: {
  report: DetailedReport
  today: number
  start?: (task: TaskId) => void
}) {
  const current = today <= 2 ? 0 : today <= 5 ? 1 : 2
  return (
    <section className="v3-week">
      <h2><CalendarDays />7 天练习安排</h2>
      {report.week_plan?.map((stage, i) => (
        <div className="v3-phase" key={stage.days} data-today={current === i}>
          <b>{stage.days}</b>
          <div>
            <h3>{stage.title}</h3>
            <p>{stage.action}</p>
          </div>
        </div>
      ))}
      <h3>平时可以这样试</h3>
      {report.scene_micro_actions?.map(item => (
        <p key={item.scene}><b>{item.scene}</b>　{item.action}</p>
      ))}
      {start && report.week_plan?.[current] && (
        <button className="v3-primary" onClick={() => start(report.week_plan![current].task)}>
          去开始今天的训练 <ArrowRight />
        </button>
      )}
    </section>
  )
}

function LockedPreview({ session, ...props }: OfferProps & { session: V3SessionRecord }) {
  // 锁定时只画本机预览，不向服务端请求付费内容。
  const preview = generateGroundedAiReport(session, 'weekly')
  return (
    <section className="v3-glass">
      <div className="v3-preview" inert aria-hidden="true">
        <Analysis report={preview} />
        <Schedule report={preview} today={1} />
      </div>
      <Offers {...props} />
    </section>
  )
}

function LockedSchedule({ session }: { session: V3SessionRecord }) {
  const plan = generateGroundedAiReport(session, 'weekly').week_plan ?? []
  return (
    <section className="v3-locked-schedule">
      <div inert aria-hidden="true">
        {plan.map(stage => (
          <div className="v3-phase" key={stage.days}>
            <b>{stage.days}</b>
            <div><h3>{stage.title}</h3><p>{stage.action}</p></div>
          </div>
        ))}
      </div>
      <strong>🔒 7 天练习安排</strong>
    </section>
  )
}

function PaidSection({ api, session, buy, start, share, now }: ReportProps) {
  const id = session.id
  const tier = reportTier(api.account, id, now)
  const [data, setData] = useState<DetailedReport>()
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (tier === 'free') return
    let current = true
    setError(false)
    api.report(session, tier).then(report => {
      if (tier !== 'single' && (!report.week_plan?.length || !report.scene_micro_actions?.length)) {
        throw new Error('还没有收到练习安排。')
      }
      if (current) setData(report)
    }).catch(() => {
      if (current) setError(true)
    })
    return () => { current = false }
  }, [api, session, tier, retry])
  const offer = { api, sessionId: id, buy }
  if (tier === 'free') return <LockedPreview {...offer} session={session} />
  if (error) return (
    <button onClick={() => setRetry(retry + 1)}>没有读到详细报告，点这里重新加载</button>
  )
  if (!data) return <p role="status">正在打开你的报告…</p>
  const weekly = quotePlan(api.account, 'weekly', id, api.weeklyPriceCents, now, api.prices)
  const pass = activePass(api.account, now)
  const first = Math.max(pass?.paidAt ?? 0, session.completedAt)
  const elapsed = Math.min(localDay(now) - localDay(first), Math.floor((now - first) / dayMs) + 1)
  return (
    <>
      <div className="v3-detail">
        {api.mode === 'demo' && <small>本机演示 · 以下内容按这轮的实际记录整理</small>}
        <Analysis report={data} />
        <button className="v3-link" onClick={share}><Share2 />保存专注分享长图</button>
      </div>
      {tier === 'single' ? (
        <div className="v3-upgrade">
          <h2>🔒 7 天练习安排</h2>
          <LockedSchedule session={session} />
          <p>{weekly.upgradeFromOrderId
            ? `觉得说得挺准？72 小时内补差价 +${money(weekly.amountCents)}（原价 ${money(weekly.priceCents)}）即可直接拿到 7 天练习安排并开放全部日常训练`
            : '单次分析已解锁。开通周卡可以查看 7 天练习安排，练习不限次。'}</p>
          <button className="v3-primary" onClick={() => buy('weekly')}>
            {weekly.upgradeFromOrderId ? '补差价升级 +' : '开通周卡 '}{money(weekly.amountCents)}
          </button>
          <LongerPlans {...offer} />
        </div>
      ) : (
        <div className="v3-detail">
          <Schedule report={data} today={Math.max(0, elapsed) % 7 + 1} start={start} />
          {tier === 'weekly' && (
            <div className="v3-upgrade">
              <h3>想多练一阵？周卡实付金额可以抵扣</h3>
              <LongerPlans {...offer} />
            </div>
          )}
        </div>
      )}
    </>
  )
}

interface ReportProps {
  api: ApiClient
  session: V3SessionRecord
  now: number
  tools: ReactNode
  restart: () => void
  share: () => void
  buy: (plan: PlanId) => void
  start: (task: TaskId) => void
}

export function V3ReportView(props: ReportProps) {
  const { api, session, now, tools, restart } = props
  const done = session.results.length
  const touch = session.inputMethod === 'touch'
  const tier = reportTier(api.account, session.id, now)
  return (
    <main className="v3 v3-report">
      <section className="v3-card">
        <header className="v3-hero">
          <Landscape />
          <span className="v3-badge">免费基础结果</span>
          <h1>已完成 {done} / 6 项</h1>
          <div className="v3-badge">
            {touch ? <Smartphone /> : <Keyboard />}{touch ? '触屏记录' : '键盘记录'}
          </div>
          <p>触屏和键盘的答对用时分开记录。</p>
        </header>
        {tools}
        <section className="v3-overview">
          <h2>基础表现小结</h2>
          <p>{basicSummary(session)}</p>
        </section>
        <div className="v3-legend">
          <h2>逐项看结果</h2>
          <span><i />答对</span><span><i />答错</span><span><i />超时</span>
        </div>
        <ol className="v3-results">
          {session.results.map((r, i) => <TaskCard key={r.id} result={r} index={i} />)}
        </ol>
      </section>
      <PaidSection key={session.id + tier + api.account.id} {...props} />
      <button className="v3-link" onClick={restart}>再测一轮</button>
    </main>
  )
}
