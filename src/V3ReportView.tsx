import { useEffect, useState, type ReactNode } from 'react'
import { ArrowRight, CalendarDays, Keyboard, Share2, Smartphone } from 'lucide-react'
import {
  activePass, betaQuotaUsedToday, dayMs, isBetaReportUnlocked, localDay, money,
  plans, quotePlan, reportTier, type PlanId, type Tier,
} from './commerce.ts'
import { generateGroundedAiReport, type ApiClient } from './apiClient.ts'
import { basicSummary, resultText, type DetailedReport } from './v3Analysis.ts'
import { groups, titles, type TaskId } from './v3Tasks.ts'
import type { Result, V3SessionRecord } from './v3Scoring.ts'
import { Artwork, Heading } from './ui.tsx'
import { Annotate, SkeletonBlock } from './v3MotionUI.tsx'

const reportStyles = `
  .v3-report .v3-style-tag {
    margin: 20px 0 8px;
    font-size: 24px;
  }

  .v3-report .v3-results {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 32px;
  }

  .v3-result-card .bar-track {
    height: 14px;
    padding: 3px;
  }

  .v3-report .v3-lock {
    backdrop-filter: blur(8px);
  }

  @media (max-width: 800px) {
    .v3-report .v3-results {
      grid-template-columns: minmax(0, 1fr);
    }
  }
`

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
        <button className="border-trace" onClick={() => props.buy('single')}>
          <b>{plans.single.name}</b>
          <strong>{money(props.api.priceFor('single'))} <small>/ 次</small></strong>
          <span>只解开这次报告的毛玻璃看原因和注意方向，不含每日带练课表</span>
        </button>
        <button className="v3-featured border-trace" onClick={() => props.buy('weekly')}>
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
  const groupIndex = groups.findIndex(group => group.ids.includes(r.id))
  return (
    <li className="v3-result-card border-trace">
      <div className="v3-result-head">
        <Artwork id={groupIndex} />
        <div className="v3-row">
          <h3><span>0{index + 1}</span>{titles[r.id]}</h3>
          <b>{r.skipped ? '已跳过' : `答对 ${r.hits} / ${r.total}`}</b>
        </div>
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
              <span>{resultText(r, c.label)}</span>
              <div className="v3-bar bar-track" role="img" aria-label={counts}>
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
      <p>{resultText(r)}</p>
    </li>
  )
}

function ReportParagraphs({ text }: { text: string }) {
  const paragraphs = text.split(/\n+/).map(line => line.trim()).filter(Boolean)
  return paragraphs.map((paragraph, i) => <p key={i}>{paragraph}</p>)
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
          <ReportParagraphs text={text} />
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
            <ReportParagraphs text={stage.action} />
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

function BetaLockedPreview({ api, session, now, sync }: ReportProps) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState<'quota' | 'invite'>()
  const [error, setError] = useState('')
  const limit = api.betaDailyReportLimit
  const remaining = Math.max(0, limit - betaQuotaUsedToday(api.account, now))
  const preview = generateGroundedAiReport(session, 'weekly')

  async function unlock(method: 'quota' | 'invite') {
    if (busy) return
    setError('')
    setBusy(method)
    try {
      await api.unlockBetaReport(session.id, method === 'invite' ? code.trim() : undefined)
      sync()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '解锁没成功，请稍后再试。')
    } finally {
      setBusy(undefined)
    }
  }

  return (
    <section className="v3-glass">
      <div className="v3-preview" inert aria-hidden="true">
        <Analysis report={preview} />
        <Schedule report={preview} today={1} />
      </div>
      <div className="v3-lock v3-beta-lock">
        <h2>🔒 免费内测 · 解锁 AI 详细原因分析与 7 天练习安排</h2>
        {limit > 0 && (
          <>
            <p>今日免费解锁次数：剩余 <b>{remaining} / {limit}</b> 次</p>
            <button className="v3-primary" disabled={!!busy || !remaining} onClick={() => unlock('quota')}>
              {busy === 'quota' ? '正在解锁…' : '免费解锁本次 AI 详细报告'}
            </button>
            {!remaining && <p>今日免费额度已用完，输入内测邀请码可继续解锁</p>}
          </>
        )}
        <form onSubmit={event => {
          event.preventDefault()
          void unlock('invite')
        }}>
          <input aria-label="输入内测邀请码" placeholder="输入内测邀请码" value={code}
            disabled={!!busy} maxLength={40} autoCapitalize="characters" autoComplete="off"
            onChange={event => { setCode(event.target.value); setError('') }} />
          <button className={limit > 0 ? 'v3-secondary' : 'v3-primary'} disabled={!!busy || !code.trim()}>
            {busy === 'invite' ? '正在解锁…' : '用邀请码解锁'}
          </button>
        </form>
        {error && <p role="alert">{error}</p>}
      </div>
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
            <div>
              <h3>{stage.title}</h3>
              <ReportParagraphs text={stage.action} />
            </div>
          </div>
        ))}
      </div>
      <strong>🔒 7 天练习安排</strong>
    </section>
  )
}

function PaidSection({ api, session, buy, start, now, tier }: ReportProps & { tier: Tier }) {
  const id = session.id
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
  if (!data) return <SkeletonBlock lines={4} />
  const weekly = tier === 'single'
    ? quotePlan(api.account, 'weekly', id, api.weeklyPriceCents, now, api.prices)
    : undefined
  const pass = activePass(api.account, now)
  const unlockedAt = api.betaFree ? api.account.betaUnlocks?.find(row => row.sessionId === id)?.unlockedAt : undefined
  const first = Math.max(unlockedAt ?? pass?.paidAt ?? 0, session.completedAt)
  const elapsed = Math.min(localDay(now) - localDay(first), Math.floor((now - first) / dayMs) + 1)
  return (
    <>
      <div className="v3-detail elastic-scale">
        {api.mode === 'demo' && <small>本机演示 · 以下内容按这轮的实际记录整理</small>}
        <Analysis report={data} />
      </div>
      {weekly ? (
        <div className="v3-upgrade">
          <h2>🔒 7 天练习安排</h2>
          <LockedSchedule session={session} />
          {weekly.upgradeFromOrderId ? (
            <p>
              觉得说得挺准？72 小时内补差价{' '}
              <Annotate note="72小时内直抵">{`+${money(weekly.amountCents)}`}</Annotate>
              （原价 {money(weekly.priceCents)}）即可直接拿到 7 天练习安排并开放全部日常训练
            </p>
          ) : (
            <p>单次分析已解锁。开通周卡可以查看 7 天练习安排，练习不限次。</p>
          )}
          <button className="v3-primary" onClick={() => buy('weekly')}>
            {weekly.upgradeFromOrderId ? '补差价升级 +' : '开通周卡 '}{money(weekly.amountCents)}
          </button>
          <LongerPlans {...offer} />
        </div>
      ) : (
        <div className="v3-detail elastic-scale">
          <Schedule report={data} today={Math.max(0, elapsed) % 7 + 1} start={start} />
          {!api.betaFree && tier === 'weekly' && (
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
  sync: () => void
  restart: () => void
  share: () => void
  onSaveAccount: () => void
  buy: (plan: PlanId) => void
  start: (task: TaskId) => void
}

export function V3ReportView(props: ReportProps) {
  const { api, session, now, tools, restart } = props
  const done = session.results.length
  const touch = session.inputMethod === 'touch'
  const tier = api.betaFree
    ? isBetaReportUnlocked(api.account, session.id, now) ? 'weekly' : 'free'
    : reportTier(api.account, session.id, now)
  return (
    <main className="wrap v3 v3-page v3-report">
      <style>{reportStyles}</style>
      <header className="v3-hero">
        <Heading>本次测试报告</Heading>
        <div className="v3-report-badges">
          <span className="v3-badge">免费基础结果</span>
          <span className="v3-badge">已完成 {done} / 6 项</span>
          <span className="v3-badge">
            {touch ? <Smartphone /> : <Keyboard />}
            {touch ? '触屏记录' : '键盘记录'}
          </span>
        </div>
        <h2 className="v3-style-tag">
          <Annotate note="按本轮实测生成">{session.styleTag}</Annotate>
        </h2>
        <p>触屏和键盘的答对用时分开记录。</p>
      </header>
      {tools}
      <section className="v3-overview">
        <h2>基础表现小结</h2>
        <p>{basicSummary(session)}</p>
        <button className="v3-link" onClick={props.share}><Share2 />保存专注分享长图</button>
      </section>
      {api.account.id.startsWith('guest_') && (
        <section className="v3-card v3-save-score">
          <p>{api.mode === 'demo'
            ? '💾 这次成绩暂存在当前浏览器，演示账号仅能在本机保存记录。'
            : '💾 这次成绩暂存在当前浏览器 · 免费注册账号保存记录，换设备或在微信清理缓存也不丢'}</p>
          <button className="v3-primary" onClick={props.onSaveAccount}>注册 / 登录并保存成绩</button>
        </section>
      )}
      {api.betaFree && tier === 'free' ? (
        <BetaLockedPreview key={session.id + api.account.id} {...props} />
      ) : (
        <PaidSection key={session.id + tier + api.account.id} {...props} tier={tier} />
      )}
      <section className="v3-report-breakdown">
        <div className="v3-legend">
          <h2>逐项看结果</h2>
          <span><i />答对</span><span><i />答错</span><span><i />超时</span>
        </div>
        <ol className="v3-results">
          {session.results.map((r, i) => <TaskCard key={r.id} result={r} index={i} />)}
        </ol>
      </section>
      <button className="v3-link" onClick={restart}>再测一轮</button>
    </main>
  )
}
