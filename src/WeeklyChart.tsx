import { useState } from 'react'
import { BarChart3, FileText, Keyboard, Smartphone } from 'lucide-react'
import type { Account } from './commerce.ts'
import type { ApiClient } from './apiClient.ts'
import { SkeletonBlock } from './v3MotionUI.tsx'
import { formatTime, trainingWeek, type InputMode, type WeekDay, type WeeklyReview } from './v3Training.ts'

const chartStyles = `
  .v3-weekly-chart .v3-chart-overview {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 360px), 1fr));
    gap: 24px 32px;
  }

  .v3-weekly-chart .v3-chart-well {
    min-width: 0;
    margin-top: 12px;
    padding: 12px 8px;
    border-radius: 18px;
    background: var(--base);
    box-shadow: var(--inset);
  }

  .v3-chart-well svg {
    display: block;
    width: 100%;
    height: auto;
  }

  .v3-chart-well .v3-chart-grid {
    stroke: var(--line);
  }

  .v3-chart-well .v3-chart-axis {
    stroke: var(--muted);
  }

  .v3-chart-well .v3-chart-dates {
    display: flex;
    justify-content: space-between;
    padding-inline: 4.12%;
    color: var(--muted);
    font-size: clamp(11px, 1.2vw, 14px);
  }

  .v3-chart-dates span {
    width: 0;
    display: flex;
    justify-content: center;
    white-space: nowrap;
  }

  .v3-weekly-chart .v3-chart-metric {
    border: 0;
  }

  .v3-chart-well .v3-chart-empty {
    text-align: center;
    margin-top: 8px;
  }
`

type Point = { x: number; y: number }
function trace(days: WeekDay[], value: (day: WeekDay) => number | null, low = 0, high?: number, width = 680): Point[][] {
  const values = days.map(value)
  const finite = values.filter((x): x is number => x !== null)
  if (!finite.length) return []
  const max = high ?? Math.max(1, ...finite, low + 1)
  const x = (i: number) => 28 + i * (width - 56) / Math.max(1, days.length - 1)
  const y = (v: number) => 83 - (v - low) / Math.max(1, max - low) * 67
  const lines: Point[][] = []
  let line: Point[] = []
  values.forEach((v, i) => {
    if (v === null) {
      if (line.length) lines.push(line)
      line = []
    } else line.push({ x: x(i), y: y(v) })
  })
  if (line.length) lines.push(line)
  return lines
}
function svgPath(points: Point[]) { return points.map((p, i) => (i ? 'L ' : 'M ') + p.x.toFixed(1) + ' ' + p.y.toFixed(1)).join(' ') }
function dateLabel(day: number) { return new Date(day * 86400000).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) }

function Metric({ title, unit, days, value, color, high }: {
  title: string; unit: string; days: WeekDay[]; value: (day: WeekDay) => number | null; color: string; high?: number
}) {
  const series = trace(days, value, 0, high)
  return <section className="v3-chart-metric">
    <header><h3>{title}</h3><small>{unit}</small></header>
    <div className="v3-chart-well">
      <svg viewBox="0 0 680 94" role="img" aria-label={title + '近七天变化趋势'}>
        <path d="M28 16V84H652" className="v3-chart-axis" />
        {[16, 49, 83].map(y => <path key={y} d={'M28 ' + y + 'H652'} className="v3-chart-grid" />)}
        {series.map((line, i) => <path key={i} d={svgPath(line)} className="v3-chart-line" style={{ stroke: color }} />)}
        {series.flat().map(point => (
          <circle key={point.x} cx={point.x} cy={point.y} r="4" className="v3-chart-point" style={{ fill: color }} />
        ))}
      </svg>
      <div className="v3-chart-dates">
        {days.map(day => <span key={day.day}>{dateLabel(day.day)}</span>)}
      </div>
      {!series.length && <p className="v3-chart-empty">这几天还没有记录。</p>}
    </div>
  </section>
}

export function WeeklyChart({ account, api }: { account: Account; api: ApiClient }) {
  const days = trainingWeek(account)
  const [input, setInput] = useState<InputMode>('touch')
  const [review, setReview] = useState<WeeklyReview>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = days.filter(day => day.rounds > 0)
  const total = active.reduce((n, day) => n + (day.seconds ?? 0), 0)

  async function summarize() {
    setBusy(true)
    setError('')
    try {
      setReview(await api.generateWeeklyReview(days))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '小结没做好，请再试一次。')
    } finally {
      setBusy(false)
    }
  }
  return <section className="v3-stage v3-weekly-chart border-trace">
    <style>{chartStyles}</style>
    <header className="v3-stage-heading"><span className="v3-stage-symbol"><BarChart3 /></span>
      <div><h2>这一周的变化</h2><p>{active.length} 天练习 · 原速阅读 {formatTime(total)} · 连续打卡 {days.at(-1)?.streak ?? 0} 天</p></div></header>
    <div className="v3-chart-overview">
      <Metric title="原速看干货" unit="秒" days={days} value={d => d.seconds} color="#277358" />
      <Metric title="抗打断训练准确率" unit="%" days={days} value={d => d.interruption} color="#cf8350" high={100} />
      <Metric title="条件回想完整率" unit="%" days={days} value={d => d.condition} color="#527eaa" high={100} />
      <Metric title="连续打卡" unit="天" days={days} value={d => d.streak} color="#b15641" />
    </div>
    <section className="v3-chart-speed">
      <header><h3>正确反应平均用时</h3><div className="v3-segments" aria-label="输入方式">
        {(['touch', 'keyboard'] as const).map(id => <button key={id} aria-pressed={input === id} data-selected={input === id} onClick={() => setInput(id)}>
          {id === 'touch' ? <Smartphone /> : <Keyboard />}{id === 'touch' ? '触屏记录' : '键盘记录'}
        </button>)}</div></header>
      <Metric title={input === 'touch' ? '触屏答题速度' : '键盘答题速度'} unit="毫秒"
        days={days} value={d => d[input]} color={input === 'touch' ? '#718847' : '#8d6598'} />
    </section>
    <button className="v3-primary" disabled={busy} onClick={() => void summarize()}><FileText />{busy ? '正在整理这一周…' : '生成本周小结'}</button>
    {error && <p role="alert">{error}</p>}
    {busy && <SkeletonBlock lines={2} />}
    {!busy && review && <aside className="v3-week-review"><h3>这周看见的变化</h3><p>{review.highlight}</p><h3>下一次可以试</h3><p>{review.next_tweak}</p></aside>}
  </section>
}
